const crypto = require('crypto');
const zlib = require('zlib');
const request = require('supertest');
const app = require('../app');
const { db } = require('./helpers/db');
const { signIn, bearer } = require('./helpers/auth');
const {
  newAgent, agentPost, tallyCompany, voucher, enabledCompanies, startRun,
} = require('./helpers/agent');
const { sniff, CHUNK_BYTES } = require('../src/services/files');
const { cleanName, disposition } = require('../src/controllers/files.controller');

// Files on Party Statements rows end to end: a Zepto party with a sales invoice and
// credit notes pushed by a Connector, and PDFs, photos and emails attached to
// those Tally rows -- stored once, compressed where it helps, and downloaded
// byte for byte. Every row is a Tally voucher: nothing is typed in RAMS.

let admin; let accountant; let viewer; let company;
const Z = 'FL ZEPTO PRIVATE LIMITED ( PUNE ) - Dark Store';
const PARTY = 'FLZ1';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const binary = (res, cb) => {
  const parts = [];
  res.on('data', (c) => parts.push(Buffer.from(c)));
  res.on('end', () => cb(null, Buffer.concat(parts)));
};
const upload = (token, params, bytes) => bearer(request(app).post(`/api/files?${new URLSearchParams(params)}`), token)
  .set('Content-Type', 'application/octet-stream').send(bytes);
const download = (token, id) => bearer(request(app).get(`/api/files/${id}`), token).buffer(true).parse(binary);
const remove = (token, id) => bearer(request(app).delete(`/api/files/${id}`), token);
const statements = (method, token, path) => bearer(request(app)[method](`/api/statements${path}`), token);
const partyOf = (token) => statements('get', token, `/party?company_id=${company.id}&ledger_guid=${PARTY}&from=2026-08-01&to=2026-08-31`);
const onVoucher = (guid) => ({ company_id: company.id, voucher_guid: guid });
const blobsOf = async (hash) => (await db.execute({ sql: 'SELECT * FROM file_blobs WHERE sha256 = ?', args: [hash] })).rows;

// Test files, each starting the way the real kind does.
const PDF = Buffer.from(`%PDF-1.4\n${'1 0 obj << /Type /Page >> endobj\n'.repeat(300)}%%EOF\n`);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(3000)]);
const EML = Buffer.from(`Received: from mx.zepto.com\r\nFrom: "Zepto Accounts" <accounts@zepto.example>\r\nTo: ar@royalmart.example\r\nSubject: Debit note FKIDN50000002\r\nMIME-Version: 1.0\r\n\r\n${'Please find the debit note attached.\r\n'.repeat(200)}`);
const MSG = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(4000, 7)]);

beforeAll(async () => {
  [admin, accountant, viewer] = await Promise.all([signIn('admin'), signIn('accountant'), signIn('viewer')]);
  const agent = await newAgent('Files suite PC');
  [company] = await enabledCompanies(agent, admin, [tallyCompany({ state: 'Maharashtra' })]);
  const run = await startRun(agent, company.id, 'backfill');
  await agentPost(agent.token, `/runs/${run}/masters`, {
    groups: [{ guid: 'FLG1', name: 'Sundry Debtors', parent: '', reserved: 'Sundry Debtors', alterId: 1 }],
    ledgers: [
      { guid: PARTY, name: Z, parent: 'Sundry Debtors', gstins: ['27AAICK4821A1ZV'], state: 'Maharashtra', billWise: true, alterId: 1 },
      { guid: 'FLX1', name: 'FL SALES', parent: '', gstins: [], state: '', billWise: false, alterId: 1 },
    ],
    stockItems: [],
    voucherTypes: [],
  });
  const line = (ledger, amount, bills = []) => ({
    ledger, amount, isParty: ledger === Z, debit: amount < 0, bills,
  });
  // A credit note for the DN FKIDN5000000<n>, on 20 + n Aug: fl-cn1 ... fl-cn9.
  const note = (n) => voucher(`fl-cn${n}`, 10 + n, {
    type: 'Credit Note', baseType: 'Credit Note', invoice: false, number: String(950 + n), date: `2026-08-${20 + n - 1}`, party: Z, total: 100, narration: `FKIDN5000000${n}`, orders: [], inventoryLines: [],
    ledgerLines: [line(Z, 100), line('FL SALES', -100)],
  });
  const vouchers = [
    voucher('fl-s1', 10, {
      number: '501/FL/26-27', date: '2026-08-03', party: Z, total: 1180.5, narration: 'PO FL1', orders: [], inventoryLines: [],
      ledgerLines: [line(Z, -1180.5, [{ name: '501/FL/26-27', type: 'New Ref', amount: -1180.5 }]), line('FL SALES', 1180.5)],
    }),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(note),
  ];
  await agentPost(agent.token, `/runs/${run}/vouchers`, { vouchers });
  await agentPost(agent.token, `/runs/${run}/reconcile`, { from: '2026-08-01', to: '2026-08-31', vouchers: vouchers.map((v) => ({ guid: v.guid, alterId: v.alterId })) });
  await agentPost(agent.token, `/runs/${run}/finish`, { ok: true, backfillDone: true });
  await db.execute({
    sql: "INSERT OR REPLACE INTO party_ledgers (company_id, ledger_guid, kind, vendor, source) VALUES (?, ?, 'vendor', 'Zepto', 'person')",
    args: [company.id, PARTY],
  });
});

describe('What a file is', () => {
  test('known by its first bytes, never by its name alone', () => {
    expect(sniff(PDF, 'dn.pdf')).toMatchObject({ kind: 'pdf' });
    expect(sniff(JPEG, 'photo.jpg')).toMatchObject({ kind: 'image', mime: 'image/jpeg' });
    expect(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), 'x.png')).toMatchObject({ kind: 'image', mime: 'image/png' });
    expect(sniff(Buffer.from('RIFF1234WEBPVP8 '), 'x.webp')).toMatchObject({ kind: 'image', mime: 'image/webp' });
    expect(sniff(EML, 'mail.eml')).toMatchObject({ kind: 'email', mime: 'message/rfc822' });
    expect(sniff(MSG, 'mail.msg')).toMatchObject({ kind: 'email' });
    // An Office file shares the .msg signature: it has to be named .msg.
    expect(sniff(MSG, 'sheet.xls')).toBeNull();
    // Mail headers in a file not named .eml, or plain text, aren't an email.
    expect(sniff(EML, 'mail.txt')).toBeNull();
    expect(sniff(Buffer.from('hello there'), 'note.eml')).toBeNull();
    // A program renamed to .pdf is still a program.
    expect(sniff(Buffer.from('MZ\x90\x00\x03'), 'dn.pdf')).toBeNull();
  });

  test('names lose folders, quotes and control characters; downloads carry the real name', () => {
    expect(cleanName('C:\\Users\\me\\Desktop\\DN "123".pdf')).toBe('DN 123.pdf');
    expect(cleanName('a/b/c.eml')).toBe('c.eml');
    expect(() => cleanName('  ')).toThrow('Give the file a name');
    expect(disposition('डेबिट नोट.pdf')).toMatch(/^attachment; filename="[^"]+"; filename\*=UTF-8''%E0/);
  });
});

describe('Adding and downloading', () => {
  test('a PDF, a photo, a gzipped .eml and a .msg come back byte for byte', async () => {
    const sent = [
      ['dn.pdf', PDF, false],
      ['photo.jpg', JPEG, false],
      ['mail.eml', EML, true],
      ['mail.msg', MSG, false],
    ];
    for (const [name, bytes, gz] of sent) {
      const res = await upload(accountant.token, {
        ...onVoucher('fl-cn2'), name, ...(gz ? { gzip: 1 } : {}), original_size: bytes.length,
      }, gz ? zlib.gzipSync(bytes) : bytes);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ name, size: bytes.length, uploaded_by_name: expect.any(String) });
      const back = await download(viewer.token, res.body.id);
      expect(back.status).toBe(200);
      expect(sha(back.body)).toBe(sha(bytes));
      expect(back.headers['content-disposition']).toContain(`filename*=UTF-8''${encodeURIComponent(name)}`);
      expect(back.headers['cache-control']).toBe('private, no-store');
    }
    // The PDF and the email are kept as gzip, the photo as it is.
    const [pdf] = await blobsOf(sha(PDF));
    expect(pdf).toMatchObject({ encoding: 'gzip', mime: 'application/pdf' });
    expect(Number(pdf.stored_size)).toBeLessThan(PDF.length / 2);
    expect((await blobsOf(sha(EML)))[0].encoding).toBe('gzip');
    expect((await blobsOf(sha(JPEG)))[0]).toMatchObject({ encoding: 'none', mime: 'image/jpeg' });
  });

  test('a file over 512 KB is stored in pieces and still comes back whole', async () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb]), crypto.randomBytes(CHUNK_BYTES * 2 + 1234)]);
    const res = await upload(accountant.token, { ...onVoucher('fl-cn3'), name: 'big.jpg' }, big);
    expect(res.status).toBe(201);
    const [blob] = await blobsOf(sha(big));
    const { rows: [{ n }] } = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM file_chunks WHERE blob_id = ?', args: [blob.id] });
    expect(Number(n)).toBe(3);
    expect(sha((await download(viewer.token, res.body.id)).body)).toBe(sha(big));
  });

  test('refused: a file that isn’t a PDF, photo or email, one too big, and a gzip bomb', async () => {
    const row = onVoucher('fl-cn4');
    const exe = await upload(accountant.token, { ...row, name: 'dn.pdf' }, Buffer.from('MZ\x90\x00 not a pdf'));
    expect(exe.status).toBe(415);
    expect(exe.body.message).toMatch(/PDFs, photos .* and emails/);
    const huge = await upload(accountant.token, { ...row, name: 'big.pdf' }, Buffer.alloc(4 * 1024 * 1024 + 10, 0x25));
    expect(huge.status).toBe(413);
    expect(huge.body.message).toMatch(/at most 4\.0 MB/);
    const bomb = zlib.gzipSync(Buffer.alloc(26 * 1024 * 1024));
    const res = await upload(accountant.token, { ...row, name: 'bomb.pdf', gzip: 1 }, bomb);
    expect(res.status).toBe(413);
    const broken = await upload(accountant.token, { ...row, name: 'dn.pdf', gzip: 1 }, Buffer.from('not gzip at all'));
    expect(broken.status).toBe(400);
  });

  test('the row must be a Tally voucher in RAMS, and the same file goes once per row', async () => {
    expect((await upload(accountant.token, { ...onVoucher('no-such-guid'), name: 'dn.pdf' }, PDF)).status).toBe(404);
    const noRow = await upload(accountant.token, { company_id: company.id, name: 'dn.pdf' }, PDF);
    expect(noRow.status).toBe(400);
    expect(noRow.body.message).toMatch(/Files go on a Tally row/);
    // Notes typed in RAMS are gone, and a file can't go on one.
    expect((await upload(accountant.token, { company_id: company.id, entry_id: 1, name: 'dn.pdf' }, PDF)).status).toBe(400);
    expect((await upload(accountant.token, { ...onVoucher('fl-cn5'), name: 'a.pdf' }, PDF)).status).toBe(201);
    const again = await upload(accountant.token, { ...onVoucher('fl-cn5'), name: 'b.pdf' }, PDF);
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/already on Credit Note 955, as “a.pdf”/);
  });
});

describe('Who may', () => {
  test('a Viewer downloads but can’t add or remove', async () => {
    expect((await upload(viewer.token, { ...onVoucher('fl-cn6'), name: 'dn.pdf' }, PDF)).status).toBe(403);
    const added = await upload(accountant.token, { ...onVoucher('fl-cn6'), name: 'dn.pdf' }, PDF);
    expect((await download(viewer.token, added.body.id)).status).toBe(200);
    expect((await remove(viewer.token, added.body.id)).status).toBe(403);
  });

  test('seeing Bills Receivable or Attachments alone is enough to download', async () => {
    const added = await upload(accountant.token, { ...onVoucher('fl-s1'), name: 'invoice.pdf' }, Buffer.concat([PDF, Buffer.from('% viewer')]));
    const drop = (key) => db.execute({ sql: "DELETE FROM role_permissions WHERE role = 'Viewer' AND permission = ?", args: [key] });
    await drop('statements.view');
    await drop('attachments.view');
    try {
      expect((await download(viewer.token, added.body.id)).status).toBe(200); // reports.view
      await drop('reports.view');
      expect((await download(viewer.token, added.body.id)).status).toBe(403);
      await db.execute("INSERT INTO role_permissions (role, permission) VALUES ('Viewer', 'attachments.view')");
      expect((await download(viewer.token, added.body.id)).status).toBe(200); // attachments.view
      expect((await upload(viewer.token, { ...onVoucher('fl-s1'), name: 'other.pdf' }, PDF)).status).toBe(403);
    } finally {
      await db.execute("INSERT OR IGNORE INTO role_permissions (role, permission) VALUES ('Viewer', 'statements.view'), ('Viewer', 'reports.view'), ('Viewer', 'attachments.view')");
    }
  });

  test('the storage figures are Admin and Owner only', async () => {
    expect((await bearer(request(app).get('/api/files/usage'), accountant.token)).status).toBe(403);
    expect((await bearer(request(app).get('/api/files/usage'), admin.token)).status).toBe(200);
  });
});

describe('Stored once, freed when unused', () => {
  test('the same email on two Tally rows is one blob, deleted with its last row', async () => {
    const mail = Buffer.concat([EML, Buffer.from('\r\nOnce only.\r\n')]);
    const a = await upload(accountant.token, { ...onVoucher('fl-cn7'), name: 'dn.eml' }, mail);
    const b = await upload(accountant.token, { ...onVoucher('fl-cn1'), name: 'same dn.eml' }, mail);
    expect(b.body.stored_once).toBe(true);
    const [blob] = await blobsOf(sha(mail));
    expect((await db.execute({ sql: 'SELECT COUNT(*) AS n FROM voucher_files WHERE blob_id = ?', args: [blob.id] })).rows[0].n).toBe(2);

    expect((await remove(accountant.token, a.body.id)).body).toEqual({ id: a.body.id, removed: true });
    expect(await blobsOf(sha(mail))).toHaveLength(1);
    expect((await remove(accountant.token, b.body.id)).status).toBe(200);
    expect(await blobsOf(sha(mail))).toHaveLength(0);
    expect((await db.execute({ sql: 'SELECT COUNT(*) AS n FROM file_chunks WHERE blob_id = ?', args: [blob.id] })).rows[0].n).toBe(0);
    expect((await download(viewer.token, b.body.id)).status).toBe(404);
  });

  test('each add and remove is in the audit log, on the Tally voucher', async () => {
    const pdf = Buffer.concat([PDF, Buffer.from('% audited')]);
    const added = await upload(accountant.token, { ...onVoucher('fl-cn8'), name: 'audited.pdf' }, pdf);
    await remove(accountant.token, added.body.id);
    const { rows: [v] } = await db.execute({ sql: "SELECT id FROM tally_vouchers WHERE company_id = ? AND guid = 'fl-cn8'", args: [company.id] });
    const { rows } = await db.execute({
      sql: "SELECT action_type, description, entity_ref FROM audit_logs WHERE entity_type = 'tally_vouchers' AND entity_id = ? AND action_type LIKE 'FILE_%' ORDER BY id",
      args: [v.id],
    });
    expect(rows.map((r) => r.action_type)).toEqual(['FILE_ADD', 'FILE_REMOVE']);
    expect(rows[0].description).toBe(`File added — audited.pdf on Credit Note 958 (${Z})`);
    expect(rows[1].description).toBe(`File removed — audited.pdf from Credit Note 958 (${Z})`);
    expect(rows[0].entity_ref).toBe(Z);
  });
});

describe('On the screens', () => {
  beforeAll(async () => {
    await upload(accountant.token, { ...onVoucher('fl-cn9'), name: 'filed.pdf' }, Buffer.concat([PDF, Buffer.from('% filed')]));
    await upload(accountant.token, { ...onVoucher('fl-s1'), name: 'party invoice.pdf' }, Buffer.concat([PDF, Buffer.from('% party')]));
  });
  const bare = (detail) => detail.vouchers.filter((v) => !v.files.length);

  test('the party: files on each Tally row, and how many rows have none', async () => {
    const { status, body } = await partyOf(viewer.token);
    expect(status).toBe(200);
    const byGuid = Object.fromEntries(body.vouchers.map((v) => [v.guid, v]));
    expect(byGuid['fl-cn9'].files).toEqual([{
      id: expect.any(Number), name: 'filed.pdf', kind: 'pdf', size: expect.any(Number), uploaded_by_name: expect.any(String), uploaded_at: expect.any(String),
    }]);
    expect(byGuid['fl-s1'].files.map((f) => f.name)).toEqual(['invoice.pdf', 'party invoice.pdf']);
    expect(byGuid['fl-cn4'].files).toEqual([]); // every upload there was refused
    expect(body.rows_without_file).toBe(bare(body).length);
    expect(body.rows_without_file).toBeGreaterThan(0);
    // Each row's Last updated by: the last file a person added or removed.
    expect(byGuid['fl-cn9']).toMatchObject({
      id: expect.any(Number), last_change: { user_name: 'Test Accountant', action_type: 'FILE_ADD', description: expect.stringContaining('filed.pdf') },
    });
    expect(byGuid['fl-cn4'].last_change).toBeNull();
  });

  test('the statement counts every Tally row without a file', async () => {
    const { body } = await statements('get', viewer.token, `?company_id=${company.id}&vendor=Zepto&states=all&parties=${company.id}:${PARTY}&from=2026-08-01&to=2026-08-31`);
    const detail = (await partyOf(viewer.token)).body;
    expect(body.rows[0].rows_without_file).toBe(bare(detail).length);
    expect(body.totals.rows_without_file).toBe(body.rows[0].rows_without_file);
  });

  test('Needs attention counts them too, since the oldest', async () => {
    const detail = (await partyOf(viewer.token)).body;
    const { body } = await statements('get', viewer.token, '/parties');
    const mine = body.attention.find((a) => a.party.company_id === company.id && a.party.guid === PARTY);
    expect(mine.counts).toEqual({ booked_twice: 0, no_file: bare(detail).length });
    expect(mine.since).toBe(bare(detail).map((v) => v.date).sort()[0]);
  });

  test('Bills Receivable shows an invoice’s files', async () => {
    const { body } = await bearer(request(app).get(`/api/reports/bills-receivable?company_id=${company.id}&page_size=100`), viewer.token);
    const row = body.rows.find((r) => r.guid === 'fl-s1');
    expect(row.files.map((f) => f.name)).toContain('party invoice.pdf');
    expect(row.files[0]).toEqual({
      id: expect.any(Number), name: expect.any(String), kind: 'pdf', size: expect.any(Number), uploaded_by_name: expect.any(String), uploaded_at: expect.any(String),
    });
  });
});

describe('File storage', () => {
  test('space used, space saved, per kind, and the biggest files with where they are', async () => {
    const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), crypto.randomBytes(9000)]);
    // The browser shrank a 3 MB photo to this one.
    await upload(accountant.token, { ...onVoucher('fl-cn9'), name: 'shrunk.jpg', original_size: 3000000 }, photo);
    const { status, body } = await bearer(request(app).get('/api/files/usage'), admin.token);
    expect(status).toBe(200);
    const { rows: [t] } = await db.execute('SELECT COUNT(*) AS files FROM voucher_files');
    const { rows: [b] } = await db.execute('SELECT COUNT(*) AS blobs, SUM(stored_size) AS stored FROM file_blobs');
    expect(body).toMatchObject({
      files: Number(t.files), stored_files: Number(b.blobs), stored_bytes: Number(b.stored), max_upload_bytes: 4 * 1024 * 1024, sync_from: '2026-04-01',
    });
    expect(body.saved_bytes).toBe(body.picked_bytes - body.stored_bytes);
    expect(body.saved_bytes).toBeGreaterThan(3000000 - photo.length - 1);
    expect(body.kinds.map((k) => k.kind)).toEqual(['pdf', 'image', 'email']);
    // Each file knows its Tally row, party and marketplace.
    const top = body.biggest.find((f) => f.name === 'shrunk.jpg');
    expect(top).toMatchObject({
      kind: 'image', size: photo.length, company_id: company.id, on: {
        type: 'voucher', voucher_type: 'Credit Note', number: '959', date: '2026-08-28', party: Z, party_guid: PARTY, vendor: 'Zepto',
      },
    });
    const onInvoice = body.biggest.find((f) => f.name === 'party invoice.pdf');
    expect(onInvoice.on).toMatchObject({
      type: 'voucher', voucher_type: 'Sales', number: '501/FL/26-27', party: Z, party_guid: PARTY, vendor: 'Zepto',
    });
    expect(body.biggest.length).toBeLessThanOrEqual(20);
  });
});

// One bill for several vouchers (client, 2026-12-16): ticked on Attachments
// and added once, it goes on each voucher and is stored once.
describe('One file for several vouchers', () => {
  const together = (guids, name, bytes, extra = {}) => upload(accountant.token, {
    ...onVoucher(guids[0]), also: guids.slice(1).join(','), name, ...extra,
  }, bytes);
  const voucherId = async (guid) => (await db.execute({ sql: 'SELECT id FROM tally_vouchers WHERE company_id = ? AND guid = ?', args: [company.id, guid] })).rows[0].id;

  test('goes on every voucher, stored once, each with its own audit row', async () => {
    const bill = Buffer.concat([PDF, Buffer.from('% one bill for three')]);
    const res = await together(['fl-cn1', 'fl-cn7', 'fl-cn8'], 'common bill.pdf', bill);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      voucher_guid: 'fl-cn1', name: 'common bill.pdf', kind: 'pdf', stored_once: false,
      also: { added: [{ voucher_guid: 'fl-cn7', id: expect.any(Number) }, { voucher_guid: 'fl-cn8', id: expect.any(Number) }], skipped: [] },
    });
    const [blob] = await blobsOf(sha(bill));
    const { rows } = await db.execute({ sql: 'SELECT voucher_guid FROM voucher_files WHERE blob_id = ? ORDER BY id', args: [blob.id] });
    expect(rows.map((r) => r.voucher_guid)).toEqual(['fl-cn1', 'fl-cn7', 'fl-cn8']);
    const { rows: audit } = await db.execute({
      sql: "SELECT description FROM audit_logs WHERE entity_type = 'tally_vouchers' AND entity_id = ? AND action_type = 'FILE_ADD' ORDER BY id DESC LIMIT 1",
      args: [await voucherId('fl-cn7')],
    });
    expect(audit[0].description).toBe(`File added — common bill.pdf on Credit Note 957 (${Z}) (one file for 3 vouchers)`);
  });

  test('each voucher lists it with the others it is on; removing it from one leaves the rest', async () => {
    const byGuid = Object.fromEntries((await partyOf(viewer.token)).body.vouchers.map((v) => [v.guid, v]));
    const on7 = byGuid['fl-cn7'].files.find((f) => f.name === 'common bill.pdf');
    expect(on7.also_on).toEqual([
      { voucher_type: 'Credit Note', number: '951', date: '2026-08-20' },
      { voucher_type: 'Credit Note', number: '958', date: '2026-08-27' },
    ]);
    // A file on one voucher only has no also_on.
    expect(byGuid['fl-cn9'].files[0]).not.toHaveProperty('also_on');

    expect((await remove(accountant.token, on7.id)).status).toBe(200);
    const after = Object.fromEntries((await partyOf(viewer.token)).body.vouchers.map((v) => [v.guid, v]));
    expect(after['fl-cn7'].files.map((f) => f.name)).not.toContain('common bill.pdf');
    expect(after['fl-cn1'].files.find((f) => f.name === 'common bill.pdf').also_on).toEqual([{ voucher_type: 'Credit Note', number: '958', date: '2026-08-27' }]);
    expect(await blobsOf(sha(Buffer.concat([PDF, Buffer.from('% one bill for three')])))).toHaveLength(1);
  });

  test('a voucher it can’t go on is skipped with the reason; none at all is refused', async () => {
    // fl-cn5 has PDF already; no-such-guid isn't in RAMS.
    const res = await together(['fl-cn5', 'fl-cn7', 'no-such-guid'], 'shared.pdf', PDF);
    expect(res.status).toBe(201);
    expect(res.body.voucher_guid).toBe('fl-cn7');
    expect(res.body.also.added).toEqual([]);
    expect(res.body.also.skipped).toEqual([
      { voucher_guid: 'fl-cn5', reason: 'This file is already on Credit Note 955, as “a.pdf”' },
      { voucher_guid: 'no-such-guid', reason: 'That Tally voucher isn’t in RAMS’s copy of Tally' },
    ]);
    const none = await together(['fl-cn5', 'fl-cn7'], 'shared again.pdf', PDF);
    expect(none.status).toBe(409);
    expect(none.body.message).toBe('This file is already on Credit Note 955, as “a.pdf”');
  });

  test('a full voucher is skipped, and at most 50 vouchers go in one upload', async () => {
    for (let i = 0; i < 10; i += 1) {
      const res = await upload(accountant.token, { ...onVoucher('fl-cn8'), name: `fill ${i}.pdf` }, Buffer.concat([PDF, Buffer.from(`% fill ${i}`)]));
      if (res.status !== 201) break; // fl-cn8 holds the common bill already
    }
    const res = await together(['fl-cn8', 'fl-cn1'], 'one more.pdf', Buffer.concat([PDF, Buffer.from('% one more')]));
    expect(res.status).toBe(201);
    expect(res.body.voucher_guid).toBe('fl-cn1');
    expect(res.body.also.skipped).toEqual([{ voucher_guid: 'fl-cn8', reason: 'Credit Note 958 already has 10 files, the most a row can have. Remove one first.' }]);

    const many = Array.from({ length: 50 }, (_, i) => `g${i}`);
    const tooMany = await together(['fl-cn1', ...many], 'many.pdf', PDF);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.message).toBe('Choose at most 50 vouchers at a time');
  });

  test('a Viewer can’t add one for several either', async () => {
    const res = await upload(viewer.token, { ...onVoucher('fl-cn1'), also: 'fl-cn7', name: 'x.pdf' }, PDF);
    expect(res.status).toBe(403);
  });
});
