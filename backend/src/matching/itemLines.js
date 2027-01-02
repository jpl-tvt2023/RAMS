// The item lines of Tally vouchers as Match review shows them beside the PO:
// each with its SKU, and its quantity, unit, rate and amount before tax as Tally
// has them. Nothing is worked out per item (the user, 2027-01-02: source values
// only). Tally's copy in RAMS has GST per voucher (its ledger lines under Duties
// & Taxes), not per item, so GST is given for the voucher. Read at request time,
// nothing stored.
const { skuResolver } = require('./skus');
const { groupChains } = require('../books/book');

// Tally rounds GST per line or per rate: a rupee over a whole invoice.
const TOLERANCE_PAISE = 100;

const n = (v) => (v == null ? 0 : Number(v));
const real = (v) => (v == null ? null : Number(v));
const marks = (list) => list.map(() => '?').join(',');
const lower = (s) => String(s || '').toLowerCase();
const list = (v) => {
  try {
    const out = JSON.parse(v || '[]');
    return Array.isArray(out) ? out : [];
  } catch { return []; }
};

// The voucher's GST, or null when its ledgers show none although the total is
// above the goods: a tax ledger RAMS can't place, not an untaxed invoice.
function gstKnown(lines, { gst_paise: gst, total_paise: total }) {
  if (gst !== 0 || total == null) return gst;
  const goods = lines.reduce((sum, l) => sum + n(l.amount_paise), 0);
  return Math.abs(total) - goods > TOLERANCE_PAISE ? null : gst;
}

/**
 * (companyId, guid) => { lines, gst_paise } for the vouchers given, each with its
 * company_id and guid. Each line:
 * { item, sku_code, qty, unit, rate, amount_paise }.
 */
async function itemLines(client, vouchers) {
  const none = { lines: [], gst_paise: null };
  const guids = [...new Set(vouchers.map((v) => v.guid).filter(Boolean))];
  if (!guids.length) return () => none;
  const rowsOf = async (sql, args = []) => (await client.execute({ sql, args })).rows;
  // The company is named too: the index starts with it, and a GUID alone would
  // read every voucher and every line.
  const companyIds = [...new Set(vouchers.filter((v) => v.guid).map((v) => Number(v.company_id)))];
  const wanted = `v.company_id IN (${marks(companyIds)}) AND v.guid IN (${marks(guids)})`;
  const named = [...companyIds, ...guids];

  const [heads, inventory, taxLines, products, vendorCodes] = await Promise.all([
    rowsOf(`SELECT v.id, v.company_id, v.guid, v.total_paise FROM tally_vouchers v WHERE ${wanted}`, named),
    rowsOf(`SELECT i.voucher_id, v.company_id, i.item, i.qty, i.unit, i.rate, i.amount_paise FROM tally_vch_inventory_lines i
              JOIN tally_vouchers v ON v.id = i.voucher_id WHERE ${wanted} ORDER BY i.voucher_id, i.line_no`, named),
    rowsOf(`SELECT x.voucher_id, x.ledger, x.amount_paise FROM tally_vch_ledger_lines x
              JOIN tally_vouchers v ON v.id = x.voucher_id WHERE ${wanted} AND x.is_party = 0`, named),
    rowsOf('SELECT sku_code FROM roms_products'),
    rowsOf('SELECT vendor_item_code, sku_code FROM roms_vendor_codes'),
  ]);
  const companies = [...new Set(heads.map((h) => Number(h.company_id)))];
  // Names in Tally are the same whatever their case.
  const masters = (cols, table, names) => (names.length && companies.length
    ? rowsOf(`SELECT ${cols} FROM ${table} WHERE deleted_at IS NULL AND company_id IN (${marks(companies)}) AND name COLLATE NOCASE IN (${marks(names)})`, [...companies, ...names])
    : []);
  const [groups, ledgers, stockItems] = await Promise.all([
    companies.length ? rowsOf(`SELECT company_id, name, parent, reserved_name FROM tally_groups WHERE deleted_at IS NULL AND company_id IN (${marks(companies)})`, companies) : [],
    masters('company_id, name, parent', 'tally_ledgers', [...new Set(taxLines.map((l) => l.ledger).filter(Boolean))]),
    masters('company_id, name, aliases', 'tally_stock_items', [...new Set(inventory.map((i) => i.item).filter(Boolean))]),
  ]);

  const chainOf = groupChains(groups);
  const parentOf = new Map(ledgers.map((l) => [`${Number(l.company_id)}|${lower(l.name)}`, l.parent]));
  const isTax = (companyId, ledger) => {
    const parent = parentOf.get(`${companyId}|${lower(ledger)}`);
    return Boolean(parent) && chainOf(companyId, parent).includes('Duties & Taxes');
  };
  const skuOf = skuResolver({
    products, vendorCodes, stockItems: stockItems.map((s) => ({ company_id: Number(s.company_id), name: s.name, aliases: list(s.aliases) })),
  });

  const found = new Map();
  for (const h of heads) {
    const id = Number(h.id);
    const companyId = Number(h.company_id);
    const total = real(h.total_paise);
    const lines = inventory.filter((i) => Number(i.voucher_id) === id).map((i) => ({
      item: i.item,
      sku_code: skuOf(companyId, i.item),
      qty: i.qty == null ? null : Math.abs(Number(i.qty)),
      unit: i.unit || null,
      rate: real(i.rate),
      amount_paise: i.amount_paise == null ? null : Math.abs(Number(i.amount_paise)),
    }));
    const booked = Math.abs(taxLines
      .filter((l) => Number(l.voucher_id) === id && isTax(companyId, l.ledger))
      .reduce((sum, l) => sum + n(l.amount_paise), 0));
    found.set(`${companyId}|${h.guid}`, { lines, gst_paise: gstKnown(lines, { gst_paise: booked, total_paise: total }) });
  }
  return (companyId, guid) => found.get(`${Number(companyId)}|${guid}`) || none;
}

module.exports = { itemLines };
