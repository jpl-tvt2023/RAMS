const request = require('supertest');
const { createClient } = require('@libsql/client');
const app = require('../app');
const { db } = require('./helpers/db');
const { signIn, bearer } = require('./helpers/auth');
const {
  newAgent, agentPost, tallyCompany, voucher, enabledCompanies, backfilled,
} = require('./helpers/agent');
const { matchDue } = require('../src/matching/run');
const { autofillDue } = require('../src/matching/autofill');
const { narrationLookup } = require('../src/services/narration');
const { filesFor } = require('../src/services/files');
const { itemLines } = require('../src/matching/itemLines');

// Turso bills every row a statement reads, not the rows it returns. What runs
// every minute, and the lookups behind every report, must go through an index:
// these tests read the plans of the statements RAMS really sends, and check
// that the narrower statements still answer the same.

// The tables that grow, by the name or alias a plan gives them.
const GROWING = ['tally_vouchers', 'tally_vch_inventory_lines', 'tally_vch_ledger_lines', 'tally_sync_runs', 'voucher_files', 'autofill_items'];

// Runs work() and returns "table: plan line" for each growing table that a
// statement read from end to end.
async function fullScans(work) {
  const spy = jest.spyOn(db, 'execute');
  let sent;
  try {
    await work();
    sent = spy.mock.calls.map(([s]) => (typeof s === 'string' ? { sql: s, args: [] } : s));
  } finally { spy.mockRestore(); }
  const reads = sent.filter((s) => /^\s*SELECT/i.test(s.sql));
  expect(reads.length).toBeGreaterThan(0);
  const found = [];
  // On a connection of its own: with the local file, an EXPLAIN keeps its
  // connection's read lock, and the app's later writes would find it locked.
  const plans = createClient({ url: process.env.TURSO_DATABASE_URL });
  try {
    for (const { sql, args } of reads) {
      const { rows } = await plans.execute({ sql: `EXPLAIN QUERY PLAN ${sql}`, args });
      for (const table of GROWING) {
        const names = [table, ...[...sql.matchAll(new RegExp(`\\b${table}\\s+(?:AS\\s+)?([a-z]\\w*)\\b`, 'g'))].map((m) => m[1])];
        for (const r of rows) if (names.some((x) => new RegExp(`^SCAN ${x}\\b`).test(r.detail))) found.push(`${table}: ${r.detail}`);
      }
    }
  } finally { plans.close(); }
  return found;
}

let admin; let agent; let one; let two;
const GUID = `shared-${Date.now().toString(36)}`;
const PO = 'RC-POPUP';
const line = (item, qty, rate) => ({ item, qty, unit: 'Pcs', rate, amount: qty * rate, direction: '', godowns: [], orderNos: [] });
const romsEnv = { url: process.env.ROMS_API_URL, token: process.env.ROMS_INTEGRATION_TOKEN };
const setModes = (bill, cn) => db.execute({ sql: 'UPDATE autofill_settings SET bill_mode = ?, cn_mode = ? WHERE id = 1', args: [bill, cn] });
const addItem = (kind, id, state) => db.execute({
  sql: "INSERT INTO autofill_items (target_kind, target_id, po_id, field, kind, value, date, state) VALUES (?, ?, ?, ?, 'fill', 'X1', '2026-07-01', ?)",
  args: [kind, id, id, kind === 'po' ? 'bill_no' : 'cn_number', state],
});

beforeAll(async () => {
  admin = await signIn('admin');
  agent = await newAgent('Read cost PC');
  [one, two] = await enabledCompanies(agent, admin, [tallyCompany({ state: 'Haryana' }), tallyCompany({ state: 'West Bengal' })]);
  await backfilled(agent, one.id, { vouchers: [voucher(GUID, 5, { narration: 'first company', inventoryLines: [line('RC first', 2, 10)] })] });
  await backfilled(agent, two.id, { vouchers: [voucher(GUID, 5, { narration: '', inventoryLines: [line('RC second', 3, 20)] })] });
  // Connected as far as autofillDue looks; nothing is sent.
  process.env.ROMS_API_URL = 'http://127.0.0.1:9';
  process.env.ROMS_INTEGRATION_TOKEN = 'not-used';
  await db.execute('DELETE FROM autofill_items');
  // A PO with both companies' vouchers found for it, as a match would store it.
  const candidates = [one, two].map((c) => ({ company_id: c.id, guid: GUID, number: '607/RM/26-27', date: '2026-07-01', via: ['order_no'] }));
  await db.execute({
    sql: "INSERT INTO match_results (target_kind, target_id, po_id, outcome, reason, vendor, detail) VALUES ('po', ?, ?, 'review', 'several_invoices', 'Blinkit', ?)",
    args: [PO, PO, JSON.stringify({ candidates })],
  });
});

afterAll(async () => {
  await db.execute({ sql: 'DELETE FROM match_results WHERE target_id = ?', args: [PO] });
  // Suites share one database: leave auto-fill Off and nothing open behind.
  await setModes('off', 'off');
  await db.execute('DELETE FROM autofill_items');
  await db.execute("UPDATE autofill_runs SET status = 'failed' WHERE status = 'running'");
  for (const [k, v] of [['ROMS_API_URL', romsEnv.url], ['ROMS_INTEGRATION_TOKEN', romsEnv.token]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

describe('no table that grows is read from end to end', () => {
  test('the heartbeat, every minute', async () => {
    await setModes('preview', 'auto');
    const { rows: [{ mark }] } = await db.execute('SELECT COALESCE(MAX(id), 0) AS mark FROM tally_sync_runs');
    await db.execute({ sql: "INSERT INTO match_runs (trigger, status, started_at, finished_at, sync_mark) VALUES ('cli', 'ok', datetime('now'), datetime('now'), ?)", args: [mark] });
    await db.execute("INSERT INTO autofill_runs (trigger, status, finished_at) VALUES ('cli', 'ok', datetime('now'))");
    expect(await fullScans(async () => {
      expect((await agentPost(agent.token, '/heartbeat', { version: 'test', companies: [] })).status).toBe(200);
    })).toEqual([]);
  });

  test('the Dashboard\'s Tally sync card, every minute', async () => {
    expect(await fullScans(async () => {
      expect((await bearer(request(app).get('/api/sync/status'), admin.token)).status).toBe(200);
    })).toEqual([]);
  });

  test('a PO opened on Match review, with the invoices found for it', async () => {
    expect(await fullScans(async () => {
      const res = await bearer(request(app).get(`/api/matching/results/po/${PO}`), admin.token);
      expect(res.status).toBe(200);
      // Each company's own voucher, though the GUID is the same.
      expect(res.body.candidates.map((c) => [c.company_id, c.qty, c.lines.map((l) => l.item)])).toEqual([[one.id, 2, ['RC first']], [two.id, 3, ['RC second']]]);
    })).toEqual([]);
  });

  test('the search for another invoice there', async () => {
    expect(await fullScans(async () => {
      const res = await bearer(request(app).get('/api/matching/vouchers?kind=po&q=607'), admin.token);
      expect(res.status).toBe(200);
      expect(res.body.rows.length).toBeGreaterThan(0);
      // The search itself reads the vouchers once: it looks for the text anywhere
      // in a number or party. What it then looks up for each one found does not.
    })).toEqual(['tally_vouchers: SCAN v']);
  });

  test('the narration and files of a page of vouchers', async () => {
    const pairs = [[one.id, GUID], [two.id, GUID]];
    expect(await fullScans(async () => {
      await narrationLookup(db, pairs);
      await filesFor(db, { vouchers: pairs });
    })).toEqual([]);
  });
});

describe('the same GUID in two companies', () => {
  test('each keeps its own narration, and only the companies asked for are answered', async () => {
    const both = await narrationLookup(db, [[one.id, GUID], [two.id, GUID]]);
    expect(both(one.id, GUID).narration).toBe('first company');
    expect(both(two.id, GUID)).toEqual({ narration: null, narration_missing: true });
    const first = await narrationLookup(db, [[one.id, GUID]]);
    expect(first(one.id, GUID).narration).toBe('first company');
    expect(await narrationLookup(db, []).then((f) => f(one.id, GUID))).toEqual({ narration: null, narration_missing: false });
  });

  test('each keeps its own item lines', async () => {
    const first = await itemLines(db, [{ company_id: one.id, guid: GUID }]);
    expect(first(one.id, GUID).lines.map((l) => l.item)).toEqual(['RC first']);
    expect(first(two.id, GUID)).toEqual({ lines: [], gst_paise: null });
  });

  test('each keeps its own files', async () => {
    const up = await bearer(request(app).post(`/api/files?${new URLSearchParams({ company_id: two.id, voucher_guid: GUID, name: 'two.pdf' })}`), admin.token)
      .set('Content-Type', 'application/octet-stream').send(Buffer.from('%PDF-1.4 read cost'));
    expect(up.status).toBe(201);
    const files = await filesFor(db, { vouchers: [[one.id, GUID], [two.id, GUID]] });
    expect(files.voucher(one.id, GUID)).toEqual([]);
    const mine = files.voucher(two.id, GUID);
    expect(mine.map((f) => f.name)).toEqual(['two.pdf']);
    // Taken off again: other suites total the files held.
    expect((await bearer(request(app).delete(`/api/files/${mine[0].id}`), admin.token)).status).toBe(200);
  });
});

describe('is a match due', () => {
  const lastMatch = (mark) => db.execute({
    sql: "INSERT INTO match_runs (trigger, status, started_at, finished_at, sync_mark) VALUES ('cli', 'ok', datetime('now', '-5 minutes'), datetime('now', '-5 minutes'), ?)",
    args: [mark],
  });
  const syncRun = async (upserted, finished, status = 'ok') => Number((await db.execute({
    sql: "INSERT INTO tally_sync_runs (company_id, kind, status, vouchers_upserted, finished_at) VALUES (?, 'light', ?, ?, datetime('now', ?)) RETURNING id",
    args: [one.id, status, upserted, finished],
  })).rows[0].id);
  const WHY = 'Tally changed since the last match';

  test('with a mark: only a run after it that stored something', async () => {
    const mark = await syncRun(3, '-1 minutes');
    await lastMatch(mark);
    expect((await matchDue(db)).why).not.toBe(WHY);
    await syncRun(0, '-1 minutes');
    await syncRun(2, '-1 minutes', 'failed');
    expect((await matchDue(db)).why).not.toBe(WHY);
    await syncRun(1, '-1 minutes');
    expect(await matchDue(db)).toEqual({ due: true, why: WHY });
  });

  test('without one (a run from before marks): by time', async () => {
    await db.execute("UPDATE tally_sync_runs SET finished_at = datetime('now', '-1 hour') WHERE status = 'ok'");
    await lastMatch(null);
    expect((await matchDue(db)).why).not.toBe(WHY);
    await syncRun(1, '-1 minutes');
    expect(await matchDue(db)).toEqual({ due: true, why: WHY });
  });
});

describe('is auto-fill due', () => {
  const round = (status, started, finished = null) => db.execute({
    sql: "INSERT INTO autofill_runs (trigger, status, started_at, finished_at) VALUES ('cli', ?, datetime('now', ?), datetime('now', ?))",
    args: [status, started, finished],
  });
  const due = async () => (await autofillDue(db)).due;

  test('not while a round runs, nor just after one failed', async () => {
    await setModes('auto', 'auto');
    await addItem('po', 'RC1', 'to_check');
    await round('failed', '-3 minutes', '-2 minutes');
    expect(await due()).toBe(false);
    await round('ok', '-1 minutes', '-1 minutes'); // a round since then worked
    expect(await due()).toBe(true);
    await round('failed', '-30 minutes', '-20 minutes');
    expect(await due()).toBe(true);
    await round('running', '-1 minutes');
    expect(await due()).toBe(false);
    await db.execute("UPDATE autofill_runs SET started_at = datetime('now', '-20 minutes') WHERE status = 'running'"); // it died
    expect(await due()).toBe(true);
    await db.execute("UPDATE autofill_runs SET status = 'ok' WHERE status = 'running'");
  });

  test.each([
    // bill mode, CN mode, what is counted of: PO to_check, checked, to_write, refused; RTV checked
    ['preview', 'off', 1],
    ['approve', 'off', 2],
    ['auto', 'off', 3],
    ['preview', 'auto', 2],
    ['off', 'preview', 0],
    ['off', 'auto', 1],
  ])('bill %s, CN %s: %i due', async (bill, cn, count) => {
    await db.execute('DELETE FROM autofill_items');
    await round('ok', '-1 minutes', '-1 minutes');
    await setModes(bill, cn);
    for (const state of ['to_check', 'checked', 'to_write', 'refused']) await addItem('po', `RC-${state}`, state);
    await addItem('rtv', '990001', 'checked');
    expect((await autofillDue(db)).count || 0).toBe(count);
  });
});
