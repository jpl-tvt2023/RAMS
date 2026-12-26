const request = require('supertest');
const app = require('../app');
const { db } = require('./helpers/db');
const { signIn, bearer } = require('./helpers/auth');
const {
  newAgent, agentPost, tallyCompany, voucher, enabledCompanies, startRun,
} = require('./helpers/agent');
const { startFakeRoms, emptyRefs, po } = require('./helpers/roms');
const { groupChains, receivables } = require('../src/books/book');

// The Reports end to end: a company's Tally books pushed by a Connector, one
// PO matched from a fake ROMS, then the figures RAMS works out from them.
// Numbers carry RP so other suites' vouchers never mix in, and every request
// filters on this suite's company.
const get = (token, path) => bearer(request(app).get(`/api/reports${path}`), token);

let admin; let accountant; let viewer; let agent; let roms; let company; let q; let oldDefault;

const party = 'RP BLINK COMMERCE (PUNE)';
const lines = (amount, extra = []) => [
  { ledger: party, amount: -amount, isParty: true, debit: true, bills: [] },
  ...extra,
];
const sale = (key, number, amount, { orders = [], date = '2026-07-01', partyName = party } = {}) => voucher(`rp-${key}`, 10, {
  number,
  date,
  party: partyName,
  total: amount,
  orders: orders.map((no) => ({ no, date })),
  ledgerLines: [
    { ledger: partyName, amount: -amount, isParty: true, debit: true, bills: [{ name: number, type: 'New Ref', amount: -amount }] },
    { ledger: 'RP SALE 18%', amount: amount * 0.8, isParty: false, debit: false, bills: [] },
    { ledger: 'RP IGST OUTPUT', amount: amount * 0.2, isParty: false, debit: false, bills: [] },
  ],
});
const settle = (key, type, number, against, amount, extra = []) => voucher(`rp-${key}`, 10, {
  number,
  type,
  baseType: type,
  date: '2026-07-20',
  party,
  total: amount,
  orders: [],
  inventoryLines: [],
  ledgerLines: [
    { ledger: party, amount, isParty: true, debit: false, bills: against ? [{ name: against, type: 'Agst Ref', amount }] : [{ name: '', type: 'On Account', amount }] },
    ...extra,
  ],
});

beforeAll(async () => {
  [admin, accountant, viewer] = await Promise.all([signIn('admin'), signIn('accountant'), signIn('viewer')]);
  agent = await newAgent('Reports suite PC');
  [company] = await enabledCompanies(agent, admin, [tallyCompany({ state: 'Karnataka' })]);
  q = `company_id=${company.id}`;
  const run = await startRun(agent, company.id, 'backfill');
  await agentPost(agent.token, `/runs/${run}/masters`, {
    groups: [
      { guid: 'RPG1', name: 'Sundry Debtors', parent: '', reserved: 'Sundry Debtors', alterId: 1 },
      { guid: 'RPG2', name: 'RP Blinkit Debtors', parent: 'Sundry Debtors', reserved: '', alterId: 1 },
      { guid: 'RPG3', name: 'Duties & Taxes', parent: 'Current Liabilities', reserved: 'Duties & Taxes', alterId: 1 },
      { guid: 'RPG4', name: 'Output Igst', parent: 'Duties & Taxes', reserved: '', alterId: 1 },
      { guid: 'RPG5', name: 'Sales Accounts', parent: '', reserved: 'Sales Accounts', alterId: 1 },
    ],
    ledgers: [
      { guid: 'RPL1', name: party, parent: 'RP Blinkit Debtors', gstins: ['27AAICB1234C1Z5'], billWise: true, alterId: 1 },
      { guid: 'RPL2', name: 'RP SALE 18%', parent: 'Sales Accounts', gstins: [], alterId: 1 },
      { guid: 'RPL3', name: 'RP IGST OUTPUT', parent: 'Output Igst', gstins: [], alterId: 1 },
      { guid: 'RPL4', name: 'RP ROYMAX (HARYANA)', parent: 'Sundry Debtors', gstins: [], alterId: 1 },
    ],
    stockItems: [],
    voucherTypes: [],
  });
  const vouchers = [
    sale('901', '901/RP/26-27', 10000, { orders: ['RPPO-1'] }), // matched to PO RP1
    sale('902', '902/RP/26-27', 5000, { date: '2026-06-10' }), // no PO, old
    sale('903', '903/RP/26-27', 2000), // settled in full
    sale('904', '904/RP/26-27', 3000, { partyName: 'RP ROYMAX (HARYANA)' }), // a stock transfer
    settle('r1', 'Receipt', 'R1', '901/RP/26-27', 4000),
    settle('cn1', 'Credit Note', '1501', '901/RP/26-27', 1000),
    settle('j1', 'Journal', 'J1', '901/RP/26-27', 100, [{ ledger: 'TDS Receivable (FY 2026-27)', amount: -100, isParty: false, debit: true, bills: [] }]),
    settle('r2', 'Receipt', 'R2', '903/RP/26-27', 2000),
    settle('r3', 'Receipt', 'R3', null, 700), // on account
  ];
  await agentPost(agent.token, `/runs/${run}/vouchers`, { vouchers });
  await agentPost(agent.token, `/runs/${run}/reconcile`, { from: '2026-06-01', to: '2026-07-31', vouchers: vouchers.map((v) => ({ guid: v.guid, alterId: v.alterId })) });
  await agentPost(agent.token, `/runs/${run}/finish`, { ok: true, backfillDone: true });

  // RP ROYMAX is our own registration; the Blinkit ledger maps to Blinkit.
  await db.execute({ sql: "INSERT OR REPLACE INTO party_ledgers (company_id, ledger_guid, kind, source) VALUES (?, 'RPL4', 'internal', 'person')", args: [company.id] });

  const data = emptyRefs();
  data.vendors = [{ name: 'Blinkit', is_active: 1 }];
  data.products = [{ id: 1, sku_code: 'WB003', description: 'Bottle', category: 'Home' }];
  data['vendor-codes'] = [{ id: 1, vendor: 'Blinkit', vendor_item_code: '10192283', product_id: 1, sku_code: 'WB003' }];
  data.pos = [po('RP1', { vendor_po_id: 'RPPO-1' })];
  data.lines = [{ po_id: 'RP1', line_no: 1, item_code: '10192283', qty: 10, sku_code: 'WB003' }];
  roms = await startFakeRoms(data);
  process.env.ROMS_API_URL = roms.url;
  process.env.ROMS_INTEGRATION_TOKEN = roms.token;
  await db.execute("UPDATE match_runs SET status = 'failed' WHERE status = 'running'");
  const res = await bearer(request(app).post('/api/matching/run'), accountant.token);
  if (res.status !== 200) throw new Error(`match ${res.status} ${res.body.message}`);
});

afterAll(async () => {
  if (oldDefault !== undefined) { // the Bills Receivable default-company test moved it
    await db.execute('UPDATE tally_companies SET is_default = 0');
    if (oldDefault) await db.execute({ sql: 'UPDATE tally_companies SET is_default = 1 WHERE id = ?', args: [oldDefault] });
  }
  delete process.env.ROMS_API_URL;
  delete process.env.ROMS_INTEGRATION_TOKEN;
  await roms.close();
  await db.execute('DELETE FROM sync_requests WHERE done_at IS NULL');
  await db.execute("UPDATE report_settings SET default_credit_days = 30, exception_days = 15 WHERE id = 1");
});

describe('Bills Receivable', () => {
  test('each invoice with its internal and vendor PO numbers, total, credit notes and what is still owed', async () => {
    const res = await get(viewer.token, `/bills-receivable?${q}&page_size=100`);
    expect(res.status).toBe(200);
    const by = Object.fromEntries(res.body.rows.map((r) => [r.number, r]));
    expect(by['901/RP/26-27']).toMatchObject({
      vendor: 'Blinkit', pos: ['RP1'], vendor_pos: ['RPPO-1'], total_paise: 1000000, credit_notes_paise: 100000, outstanding_paise: 490000,
      credit_notes: [expect.objectContaining({ number: '1501', voucher_type: 'Credit Note', date: '2026-07-20', amount_paise: 100000, rtv_no: null })],
    });
    expect(by['902/RP/26-27']).toMatchObject({ pos: [], vendor_pos: [], credit_notes: [], outstanding_paise: 500000 });
    expect(by['904/RP/26-27']).toBeUndefined(); // a stock transfer
    expect(res.body.totals).toMatchObject({ invoices: 3, total_paise: 1700000, credit_notes_paise: 100000, outstanding_paise: 990000 });
  });

  test('a PO linked to two invoices shows on both, and no figure moves', async () => {
    const before = (await get(viewer.token, `/bills-receivable?${q}&page_size=100`)).body;
    const guidOf = (number) => before.rows.find((r) => r.number === number).guid;
    const vouchers = ['901/RP/26-27', '902/RP/26-27'].map((number) => ({ company_id: company.id, voucher_guid: guidOf(number) }));
    const act = (action, body = {}) => bearer(request(app).post(`/api/matching/results/po/RP1/${action}`), accountant.token).send(body);
    expect((await act('pick', { vouchers })).status).toBe(200);
    try {
      const after = (await get(viewer.token, `/bills-receivable?${q}&page_size=100`)).body;
      for (const number of ['901/RP/26-27', '902/RP/26-27']) {
        expect(after.rows.find((r) => r.number === number)).toMatchObject({ vendor: 'Blinkit', pos: ['RP1'], vendor_pos: ['RPPO-1'] });
      }
      expect(after.totals).toEqual(before.totals);
    } finally {
      expect((await act('undo')).status).toBe(200);
    }
  });

  test('a tab per marketplace, counted before the marketplace filter', async () => {
    const res = await get(viewer.token, `/bills-receivable?${q}&vendor=Blinkit&status=no_po`);
    expect(res.body.tabs).toContainEqual({ vendor: 'Blinkit', count: 2 });
    expect(res.body).toMatchObject({ all: 2, unknown: 0 });
    expect(res.body.rows.map((r) => r.number).sort()).toEqual(['902/RP/26-27', '903/RP/26-27']);
    expect((await get(viewer.token, `/bills-receivable?${q}&vendor=-`)).body.rows).toEqual([]);
  });

  test('search by internal or vendor PO number; an unknown status is refused', async () => {
    expect((await get(viewer.token, `/bills-receivable?${q}&q=RPPO-1`)).body.rows.map((r) => r.number)).toEqual(['901/RP/26-27']);
    expect((await get(viewer.token, `/bills-receivable?${q}&q=RP1`)).body.rows.map((r) => r.number)).toEqual(['901/RP/26-27']);
    expect((await get(viewer.token, `/bills-receivable?${q}&status=paid`)).status).toBe(400);
  });

  test('an invoice of a party on Party Statements counts its credit notes without a file; others never do', async () => {
    const at = (body, number) => body.rows.find((r) => r.number === number);
    // The Blinkit ledger is not on Party Statements (not bill to bill): nothing counted.
    let { body } = await get(viewer.token, `/bills-receivable?${q}&page_size=100`);
    expect(at(body, '901/RP/26-27')).toMatchObject({ ledger: null, notes_without_file: 0, credit_notes: [expect.objectContaining({ number: '1501', files: [] })] });
    expect(body.sync_from).toBeTruthy();

    // Mapped to Zepto (bill to bill), its CN 1501 has no file: counted.
    const { rows: [was] } = await db.execute({ sql: "SELECT * FROM party_ledgers WHERE company_id = ? AND ledger_guid = 'RPL1'", args: [company.id] });
    await db.execute({ sql: "INSERT OR REPLACE INTO party_ledgers (company_id, ledger_guid, kind, vendor, source) VALUES (?, 'RPL1', 'vendor', 'Zepto', 'person')", args: [company.id] });
    let fileId;
    try {
      ({ body } = await get(viewer.token, `/bills-receivable?${q}&page_size=100`));
      expect(at(body, '901/RP/26-27')).toMatchObject({ ledger: { guid: 'RPL1', vendor: 'Zepto' }, notes_without_file: 1 });
      expect(at(body, '902/RP/26-27')).toMatchObject({ ledger: { guid: 'RPL1', vendor: 'Zepto' }, notes_without_file: 0, credit_notes: [] });

      // A file on the CN clears it; the invoice's own files are separate.
      const up = await bearer(request(app).post(`/api/files?${new URLSearchParams({ company_id: company.id, voucher_guid: 'rp-cn1', name: 'CN 1501.pdf' })}`), admin.token)
        .set('Content-Type', 'application/octet-stream').send(Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n'));
      expect(up.status).toBe(201);
      fileId = up.body.id;
      ({ body } = await get(viewer.token, `/bills-receivable?${q}&page_size=100`));
      const inv = at(body, '901/RP/26-27');
      expect(inv.notes_without_file).toBe(0);
      expect(inv.credit_notes[0].files).toEqual([expect.objectContaining({ name: 'CN 1501.pdf' })]);
      expect(inv.files).toEqual([]);
    } finally {
      if (fileId) await bearer(request(app).delete(`/api/files/${fileId}`), admin.token);
      await db.execute({ sql: "DELETE FROM party_ledgers WHERE company_id = ? AND ledger_guid = 'RPL1'", args: [company.id] });
      if (was) {
        await db.execute({
          sql: 'INSERT INTO party_ledgers (company_id, ledger_guid, kind, vendor, source, suggested_vendor, suggested_votes) VALUES (?, ?, ?, ?, ?, ?, ?)',
          args: [company.id, 'RPL1', was.kind ?? null, was.vendor ?? null, was.source ?? null, was.suggested_vendor ?? null, was.suggested_votes ?? 0],
        });
      }
    }
  });

  test('company_id=default opens on the company set as the default on Tally companies', async () => {
    const { rows: [was] } = await db.execute('SELECT id FROM tally_companies WHERE is_default = 1');
    oldDefault = was ? Number(was.id) : null;
    expect((await bearer(request(app).patch(`/api/companies/${company.id}`), admin.token).send({ is_default: true })).status).toBe(200);
    const res = await get(viewer.token, '/bills-receivable?company_id=default');
    expect(res.body.company_id).toBe(company.id);
    expect(res.body.companies.find((c) => c.id === company.id).is_default).toBe(true);
    expect(res.body.rows.every((r) => r.company_id === company.id)).toBe(true);
    expect((await get(viewer.token, '/bills-receivable?company_id=')).body.company_id).toBeNull();
  });
});

describe('Invoices', () => {
  test('each invoice with what settled it: receipts, credit notes, TDS, and what is still owed', async () => {
    const res = await get(viewer.token, `/invoices?${q}&page_size=100`);
    expect(res.status).toBe(200);
    const by = Object.fromEntries(res.body.rows.map((r) => [r.number, r]));
    expect(by['901/RP/26-27']).toMatchObject({
      vendor: 'Blinkit', vendor_from: 'po', pos: ['RP1'], total_paise: 1000000, taxable_paise: 800000, gst_paise: 200000,
      received_paise: 400000, credit_notes_paise: 100000, tds_paise: 10000, adjustments_paise: 0, outstanding_paise: 490000,
    });
    expect(by['901/RP/26-27'].settled_by.map((s) => s.as).sort()).toEqual(['credit_notes', 'received', 'tds']);
    expect(by['903/RP/26-27']).toMatchObject({ outstanding_paise: 0, status: 'settled' });
    expect(by['902/RP/26-27']).toMatchObject({ pos: [], vendor: 'Blinkit', vendor_from: 'suggested', outstanding_paise: 500000 });
    expect(by['904/RP/26-27']).toBeUndefined(); // a stock transfer
    expect(res.body.totals).toMatchObject({ invoices: 3, outstanding_paise: 990000 });
  });

  test('filters: no PO, settled, search', async () => {
    expect((await get(viewer.token, `/invoices?${q}&status=no_po`)).body.rows.map((r) => r.number).sort()).toEqual(['902/RP/26-27', '903/RP/26-27']);
    expect((await get(viewer.token, `/invoices?${q}&status=settled`)).body.rows.map((r) => r.number)).toEqual(['903/RP/26-27']);
    expect((await get(viewer.token, `/invoices?${q}&q=RP1`)).body.rows.map((r) => r.number)).toEqual(['901/RP/26-27']);
    expect((await get(viewer.token, `/invoices?${q}&status=paid`)).status).toBe(400);
  });

  test('an invoice is overdue after its marketplace\'s credit days', async () => {
    await bearer(request(app).put('/api/reports/terms/Blinkit'), accountant.token).send({ credit_days: 10 });
    const inv = (await get(viewer.token, `/invoices?${q}&q=901`)).body.rows[0];
    expect(inv).toMatchObject({ credit_days: 10, due_date: '2026-07-11', status: 'overdue' });
    expect(inv.overdue_days).toBeGreaterThan(0);
    const reset = await bearer(request(app).put('/api/reports/terms/Blinkit'), accountant.token).send({ credit_days: null });
    expect((await get(viewer.token, `/invoices?${q}&q=901`)).body.rows[0].credit_days).toBe(30);
    // Going back to the default deletes the row, but who did it still shows.
    expect(reset.body.terms.find((t) => t.vendor === 'Blinkit')).toMatchObject({
      credit_days: null, updated_at: null,
      last_change: { user_name: 'Test Accountant', action_type: 'VENDOR_TERMS_UPDATE', description: 'Blinkit: credit days 10 → default' },
    });
  });
});

describe('Receivables, notes, transfers and exceptions', () => {
  test('receivables add up per marketplace, without stock transfers, with money received on account apart', async () => {
    const res = await get(viewer.token, `/receivables?${q}`);
    // 902 and 903 have no PO, but their party ledger is suggested as Blinkit
    // from 901's link, so all three count as Blinkit's.
    expect(res.body.rows).toEqual([expect.objectContaining({
      vendor: 'Blinkit', invoices: 3, open_invoices: 2, invoiced_paise: 1700000, received_paise: 600000, credit_notes_paise: 100000,
      tds_paise: 10000, outstanding_paise: 990000, unallocated_paise: 70000, net_outstanding_paise: 920000,
    })]);
    expect(res.body.totals).toMatchObject({ invoices: 3, invoiced_paise: 1700000, outstanding_paise: 990000 });
    expect(res.body.buckets.map((b) => b.key)).toEqual(['d0_30', 'd31_60', 'd61_90', 'd90_plus']);
  });

  test('a credit note shows the invoice it settles and that invoice\'s PO', async () => {
    const res = await get(viewer.token, `/notes?${q}&type=cn`);
    expect(res.body.rows).toEqual([expect.objectContaining({
      number: '1501', type: 'cn', against: ['901/RP/26-27'], invoices: ['901/RP/26-27'], pos: ['RP1'], vendor: 'Blinkit', amount_paise: 100000,
    })]);
  });

  test('sales to our own registrations are stock transfers', async () => {
    const res = await get(viewer.token, `/transfers?${q}`);
    expect(res.body.rows.map((r) => r.number)).toEqual(['904/RP/26-27']);
  });

  test('exceptions: a Tally invoice with no PO after the exception days', async () => {
    const res = await get(viewer.token, `/exceptions?${q}`);
    const noPo = res.body.categories.find((c) => c.code === 'invoice_no_po');
    expect(noPo.rows.map((r) => r.number)).toEqual(expect.arrayContaining(['902/RP/26-27']));
    expect(res.body.categories.map((c) => c.code)).toEqual(['bill_not_in_tally', 'invoice_no_po', 'conflict', 'ambiguous', 'rtv_no_cn', 'autofill_refused']);
  });
});

describe('settings, permissions and Sync now', () => {
  test('Accountants change credit terms; Viewers only read; changes are audited', async () => {
    expect((await bearer(request(app).put('/api/reports/settings'), viewer.token).send({ exception_days: 5 })).status).toBe(403);
    const res = await bearer(request(app).put('/api/reports/settings'), accountant.token).send({ exception_days: 5 });
    expect(res.status).toBe(200);
    expect(res.body.settings).toMatchObject({ exception_days: 5, default_credit_days: 30 });
    expect(res.body.terms).toEqual(expect.arrayContaining([{
      vendor: 'Scootsy', credit_days: 5, transfer: false, updated_at: null, updated_by_name: null, last_change: null,
    }]));
    const { rows: [audit] } = await db.execute("SELECT * FROM audit_logs WHERE action_type = 'REPORT_SETTINGS_UPDATE' ORDER BY id DESC LIMIT 1");
    expect(JSON.parse(audit.changes)).toEqual([{ field: 'exception_days', old: 15, new: 5 }]);
    expect((await bearer(request(app).put('/api/reports/settings'), accountant.token).send({ exception_days: 0 })).status).toBe(400);
    expect((await bearer(request(app).put('/api/reports/terms/Nobody'), accountant.token).send({ credit_days: 3 })).status).toBe(404);
  });

  test('Sync now reaches the Connector at its next heartbeat, and the next run of that company answers it', async () => {
    expect((await bearer(request(app).post('/api/sync/now'), viewer.token).send({ company_id: company.id })).status).toBe(403);
    const res = await bearer(request(app).post('/api/sync/now'), accountant.token).send({ company_id: company.id });
    expect(res.status).toBe(202);
    const hb = await agentPost(agent.token, '/heartbeat', { version: 'test', companies: [] });
    expect(hb.body.commands).toContainEqual({ type: 'sync', company_id: company.id, kind: 'light', why: 'Sync now, asked in RAMS' });
    expect((await bearer(request(app).get('/api/sync/runs'), viewer.token)).body.waiting).toContainEqual(expect.objectContaining({ company_id: company.id, requested_by: 'Test Accountant' }));

    const run = await startRun(agent, company.id, 'light', 120, 50);
    const after = await agentPost(agent.token, '/heartbeat', { version: 'test', companies: [] });
    expect(after.body.commands.filter((c) => c.type === 'sync' && c.company_id === company.id)).toEqual([]);
    await agentPost(agent.token, `/runs/${run}/finish`, { ok: true });
    const runs = await bearer(request(app).get(`/api/sync/runs?company_id=${company.id}`), viewer.token);
    expect(runs.body.rows[0]).toMatchObject({ id: run, kind: 'light', status: 'ok' });
  });
});

describe('narrations and the credit terms preview', () => {
  test('each invoice and its credit notes carry their narration, and a missing one is flagged', async () => {
    await db.execute({ sql: "UPDATE tally_vouchers SET narration = NULL WHERE company_id = ? AND guid = 'rp-902'", args: [company.id] });
    const { body } = await get(viewer.token, `/bills-receivable?${q}&page_size=100`);
    const byNumber = Object.fromEntries(body.rows.map((r) => [r.number, r]));
    expect(byNumber['901/RP/26-27']).toMatchObject({ narration: 'PO P4588464', narration_missing: false });
    expect(byNumber['901/RP/26-27'].credit_notes[0]).toMatchObject({ narration: 'PO P4588464', narration_missing: false });
    expect(byNumber['902/RP/26-27']).toMatchObject({ narration: null, narration_missing: true });
    const invoices = await get(viewer.token, `/invoices?${q}&page_size=100`);
    const inv = invoices.body.rows.find((r) => r.number === '901/RP/26-27');
    expect(inv.settled_by.every((s) => 'narration_missing' in s)).toBe(true);
    const notes = await get(viewer.token, `/notes?${q}`);
    expect(notes.body.rows[0]).toHaveProperty('narration_missing', false);
  });

  test('a change to credit days is previewed before it is saved; nothing is written', async () => {
    const preview = (token, query) => get(token, `/terms/preview?${query}`);
    const res = await preview(accountant.token, 'vendor=Blinkit&credit_days=365');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ vendor: 'Blinkit', credit_days: 365, effective_days: 365 });
    expect(res.body.open_invoices).toBeGreaterThan(0);
    expect(res.body.overdue_after).toBe(0); // nothing here is a year old
    expect(res.body.stop_overdue).toBe(res.body.overdue_now);
    const back = await preview(accountant.token, 'vendor=Blinkit&credit_days=');
    expect(back.body).toMatchObject({ credit_days: null, effective_days: 30, become_overdue: 0, stop_overdue: 0 });
    expect((await preview(accountant.token, 'credit_days=10')).body).toMatchObject({ vendor: null, effective_days: 10 });
    expect((await preview(accountant.token, 'credit_days=')).status).toBe(400);
    expect((await preview(accountant.token, 'vendor=Blinkit&credit_days=400')).status).toBe(400);
    expect((await preview(viewer.token, 'vendor=Blinkit&credit_days=5')).status).toBe(403);
    const { rows } = await db.execute("SELECT credit_days FROM vendor_terms WHERE vendor = 'Blinkit'");
    expect(rows).toHaveLength(0);
  });
});

describe('the book, as plain functions', () => {
  test('a ledger\'s group chain reaches the reserved group', () => {
    const chainOf = groupChains([
      { company_id: 1, name: 'Sundry Debtors', parent: 'Current Assets', reserved_name: 'Sundry Debtors' },
      { company_id: 1, name: 'BLINKIT -UP', parent: 'Sundry Debtors', reserved_name: '' },
    ]);
    expect(chainOf(1, 'BLINKIT -UP')).toEqual(['BLINKIT -UP', 'Sundry Debtors']);
    expect(chainOf(2, 'Sales Accounts')).toEqual(['Sales Accounts']);
  });

  test('receivables buckets by age, and overdue only past the credit days', () => {
    const inv = (over) => ({
      internal: false, company_id: 1, company: 'MH', vendor: 'Zepto', total_paise: 100, received_paise: 0, credit_notes_paise: 0, tds_paise: 0, adjustments_paise: 0, ...over,
    });
    const out = receivables({
      invoices: [
        inv({ outstanding_paise: 100, bucket: 'd0_30', status: 'open' }),
        inv({ outstanding_paise: 50, bucket: 'd90_plus', status: 'overdue' }),
        inv({ outstanding_paise: 0, bucket: 'd31_60', status: 'settled', received_paise: 100 }),
        inv({ internal: true, outstanding_paise: 999, bucket: 'd0_30', status: 'open' }),
      ],
      unallocated: [],
    });
    expect(out.rows).toEqual([expect.objectContaining({
      vendor: 'Zepto', invoices: 3, open_invoices: 2, outstanding_paise: 150, overdue_paise: 50, d0_30_paise: 100, d90_plus_paise: 50, received_paise: 100,
    })]);
  });
});
