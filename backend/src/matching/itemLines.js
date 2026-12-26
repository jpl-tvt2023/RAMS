// The item lines of Tally vouchers as Match review shows them beside the PO:
// each with its SKU, quantity, unit, rate, amount before tax and GST.
//
// Tally's copy in RAMS has GST per voucher (its ledger lines under Duties &
// Taxes), not per item, so each line's rate is worked out from what the voucher
// adds up to: one GST rate for all of it, else one per HSN code. A rate is used
// only when it is the single answer that comes to Tally's own GST; otherwise
// the lines' GST is null, never a guess. Read at request time, nothing stored.
const { exactKey } = require('./docno');
const { skuResolver } = require('./skus');
const { groupChains } = require('../books/book');

// The GST rates in force (since 22 September 2025, before RAMS's first voucher).
const GST_RATES = [0, 5, 18, 40];
// What an invoice of several rates mixes: Royal Mart's goods are 5%
// (handkerchiefs, socks, bandanas) and 18% (headwear). More rates would let
// unrelated amounts add up by chance.
const MIXED_RATES = [5, 18];
const MAX_GROUPS = 8;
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

const goodsOf = (lines) => lines.reduce((sum, l) => sum + n(l.amount_paise), 0);
const chargesOf = (lines, { gst_paise: gst, total_paise: total }) => (total == null ? 0 : Math.max(0, Math.abs(total) - gst - goodsOf(lines)));

// The voucher's GST, or null when its ledgers show none although the total is
// above the goods: a tax ledger RAMS can't place, not an untaxed invoice.
const gstKnown = (lines, { gst_paise: gst, total_paise: total }) => (
  gst === 0 && chargesOf(lines, { gst_paise: gst, total_paise: total }) > TOLERANCE_PAISE ? null : gst);

/**
 * Each line's GST rate, in the order given, or all null when Tally's figures
 * don't settle it. lines: [{ amount_paise, hsn, item }].
 */
function gstRates(lines, { gst_paise: gst, total_paise: total }) {
  const unknown = lines.map(() => null);
  const goods = goodsOf(lines);
  if (!goods || gst == null) return unknown;
  // Freight or another charge on the voucher, taxed along with the goods.
  const charges = chargesOf(lines, { gst_paise: gst, total_paise: total });

  const near = (paise) => Math.abs(paise - gst) <= TOLERANCE_PAISE;
  const single = GST_RATES.filter((r) => near((goods * r) / 100) || near(((goods + charges) * r) / 100));
  if (single.length) return single.length === 1 ? lines.map(() => single[0]) : unknown;

  const keyOf = (l) => l.hsn || `item:${exactKey(l.item)}`;
  const amounts = new Map();
  for (const l of lines) amounts.set(keyOf(l), n(amounts.get(keyOf(l))) + n(l.amount_paise));
  const groups = [...amounts.entries()];
  if (groups.length < 2 || groups.length > MAX_GROUPS) return unknown;
  const answers = [];
  const pick = (i, sum, rates) => {
    if (i === groups.length) {
      if (near(sum)) answers.push(rates);
      return;
    }
    for (const r of MIXED_RATES) pick(i + 1, sum + (groups[i][1] * r) / 100, [...rates, r]);
  };
  pick(0, 0, []);
  if (answers.length !== 1) return unknown;
  const rateOf = new Map(groups.map(([k], i) => [k, answers[0][i]]));
  return lines.map((l) => rateOf.get(keyOf(l)));
}

/**
 * (companyId, guid) => { lines, gst_paise } for the vouchers given. Each line:
 * { item, sku_code, qty, unit, rate, amount_paise, gst_pct, tax_paise }.
 */
async function itemLines(client, vouchers) {
  const none = { lines: [], gst_paise: null };
  const guids = [...new Set(vouchers.map((v) => v.guid).filter(Boolean))];
  if (!guids.length) return () => none;
  const rowsOf = async (sql, args = []) => (await client.execute({ sql, args })).rows;
  const wanted = `v.guid IN (${marks(guids)})`;

  const [heads, inventory, taxLines, products, vendorCodes] = await Promise.all([
    rowsOf(`SELECT v.id, v.company_id, v.guid, v.total_paise FROM tally_vouchers v WHERE ${wanted}`, guids),
    rowsOf(`SELECT i.voucher_id, v.company_id, i.item, i.qty, i.unit, i.rate, i.amount_paise FROM tally_vch_inventory_lines i
              JOIN tally_vouchers v ON v.id = i.voucher_id WHERE ${wanted} ORDER BY i.voucher_id, i.line_no`, guids),
    rowsOf(`SELECT x.voucher_id, x.ledger, x.amount_paise FROM tally_vch_ledger_lines x
              JOIN tally_vouchers v ON v.id = x.voucher_id WHERE ${wanted} AND x.is_party = 0`, guids),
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
    masters('company_id, name, aliases, hsn', 'tally_stock_items', [...new Set(inventory.map((i) => i.item).filter(Boolean))]),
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
  const hsnOf = new Map(stockItems.map((s) => [`${Number(s.company_id)}|${exactKey(s.name)}`, s.hsn || null]));

  const found = new Map();
  for (const h of heads) {
    const id = Number(h.id);
    const companyId = Number(h.company_id);
    const total = real(h.total_paise);
    const lines = inventory.filter((i) => Number(i.voucher_id) === id).map((i) => ({
      item: i.item,
      sku_code: skuOf(companyId, i.item),
      hsn: hsnOf.get(`${companyId}|${exactKey(i.item)}`) || null,
      qty: i.qty == null ? null : Math.abs(Number(i.qty)),
      unit: i.unit || null,
      rate: real(i.rate),
      amount_paise: i.amount_paise == null ? null : Math.abs(Number(i.amount_paise)),
    }));
    const booked = Math.abs(taxLines
      .filter((l) => Number(l.voucher_id) === id && isTax(companyId, l.ledger))
      .reduce((sum, l) => sum + n(l.amount_paise), 0));
    const gst = gstKnown(lines, { gst_paise: booked, total_paise: total });
    const rates = gstRates(lines, { gst_paise: gst, total_paise: total });
    found.set(`${companyId}|${h.guid}`, {
      gst_paise: gst,
      lines: lines.map(({ hsn, ...l }, i) => ({
        ...l,
        gst_pct: rates[i],
        tax_paise: rates[i] == null || l.amount_paise == null ? null : Math.round((l.amount_paise * rates[i]) / 100),
      })),
    });
  }
  return (companyId, guid) => found.get(`${Number(companyId)}|${guid}`) || none;
}

module.exports = { itemLines, gstRates };
