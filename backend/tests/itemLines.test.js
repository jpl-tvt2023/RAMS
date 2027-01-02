const { db } = require('./helpers/db');
const { signIn } = require('./helpers/auth');
const {
  newAgent, agentPost, tallyCompany, voucher, enabledCompanies, startRun,
} = require('./helpers/agent');
const { itemLines } = require('../src/matching/itemLines');

// The item lines Match review sets beside a PO: what Tally's copy has, and
// nothing worked out per item. GST is the whole voucher's.
describe('read from Tally’s copy', () => {
  let company;
  const sale = (guid, inventoryLines, taxes, total) => voucher(guid, 10, {
    number: `${guid}/RM/26-27`, party: 'IL BLINK', orders: [], inventoryLines, total,
    ledgerLines: [
      { ledger: 'IL BLINK', amount: -total, isParty: true, debit: true, bills: [] },
      ...taxes.map(([ledger, amount]) => ({ ledger, amount, isParty: false, debit: false, bills: [] })),
    ],
  });
  const item = (name, qty, unit, rate, amount) => ({ item: name, qty, unit, rate, amount, direction: '', godowns: [], orderNos: [] });

  beforeAll(async () => {
    const admin = await signIn('admin');
    const agent = await newAgent('Item lines suite PC');
    [company] = await enabledCompanies(agent, admin, [tallyCompany({ state: 'Kerala' })]);
    await db.execute("INSERT INTO roms_products (id, sku_code) VALUES (990001, 'ILHANKY001'), (990002, 'ILCAP001')");
    await db.execute("INSERT INTO roms_vendor_codes (id, vendor, vendor_item_code, sku_code) VALUES (990001, 'Blinkit', '99054336', 'ILHANKY001')");
    const run = await startRun(agent, company.id, 'backfill');
    await agentPost(agent.token, `/runs/${run}/masters`, {
      groups: [
        { guid: 'ILG1', name: 'Duties & Taxes', parent: 'Current Liabilities', reserved: 'Duties & Taxes', alterId: 1 },
        { guid: 'ILG2', name: 'Output GST', parent: 'Duties & Taxes', reserved: '', alterId: 1 },
        { guid: 'ILG3', name: 'Sales Accounts', parent: '', reserved: 'Sales Accounts', alterId: 1 },
      ],
      ledgers: [
        { guid: 'ILL1', name: 'IL BLINK', parent: 'Sundry Debtors', gstins: [], alterId: 1 },
        { guid: 'ILL2', name: 'IL IGST', parent: 'Output GST', gstins: [], alterId: 1 },
        { guid: 'ILL3', name: 'IL SALES', parent: 'Sales Accounts', gstins: [], alterId: 1 },
      ],
      stockItems: [
        { guid: 'ILS1', name: 'IL Hanky ITEM CODE-99054336', baseUnits: 'Pcs', hsn: '62132000', alterId: 1 },
        { guid: 'ILS2', name: 'ILCAP001', baseUnits: 'Pcs', hsn: '65050090', alterId: 1 },
      ],
      voucherTypes: [],
    });
    const vouchers = [
      sale('IL1', [item('IL Hanky ITEM CODE-99054336', 200, 'Pcs', 73.5, 15435 * (200 / 210)), item('ILCAP001', 10, 'Doz', 1200, 12000)], [['IL SALES', 26700], ['il igst', 735 + 2160]], 29595),
      sale('IL2', [item('IL Hanky ITEM CODE-99054336', 10, 'Pcs', 100, 1000)], [['IL SALES', 1000], ['IL Some new tax', 50]], 1050),
    ];
    const res = await agentPost(agent.token, `/runs/${run}/vouchers`, { vouchers });
    if (res.status !== 200) throw new Error(`vouchers ${res.status} ${res.body.message}`);
    await agentPost(agent.token, `/runs/${run}/finish`, { ok: true });
  });
  afterAll(async () => {
    await db.execute('DELETE FROM roms_products WHERE id IN (990001, 990002)');
    await db.execute('DELETE FROM roms_vendor_codes WHERE id = 990001');
  });

  test('each line is as Tally has it, with its SKU; GST is the voucher’s, and its tax ledger is found by its Tally group', async () => {
    const linesOf = await itemLines(db, [{ company_id: company.id, guid: 'IL1' }, { company_id: company.id, guid: 'IL2' }]);
    expect(linesOf(company.id, 'IL1')).toEqual({
      gst_paise: 289500,
      lines: [
        { item: 'IL Hanky ITEM CODE-99054336', sku_code: 'ILHANKY001', qty: 200, unit: 'Pcs', rate: 73.5, amount_paise: 1470000 },
        { item: 'ILCAP001', sku_code: 'ILCAP001', qty: 10, unit: 'Doz', rate: 1200, amount_paise: 1200000 },
      ],
    });
    // A tax ledger RAMS doesn't know: the GST is unknown, not zero.
    expect(linesOf(company.id, 'IL2')).toMatchObject({ gst_paise: null, lines: [{ amount_paise: 100000 }] });
  });

  test('a voucher that isn’t in the copy has no lines', async () => {
    const linesOf = await itemLines(db, [{ company_id: company.id, guid: 'IL-none' }]);
    expect(linesOf(company.id, 'IL-none')).toEqual({ lines: [], gst_paise: null });
    expect((await itemLines(db, []))(company.id, 'IL1')).toEqual({ lines: [], gst_paise: null });
  });
});
