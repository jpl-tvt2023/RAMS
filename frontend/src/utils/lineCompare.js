// A PO beside the Tally invoices that billed it, line by line (Match review's
// table, components/matching/LineCompare.jsx). Pure: it takes what the API
// gives and says what to show, what differs and why. Nothing here decides a
// match -- the checks do that (backend matching/engine.js).
//
// The Tally side is what Tally holds, with nothing worked out per item: no tax
// or total of an item, and the rate as typed there. The PO side's amount and GST
// are worked out from its qty, rate and GST %, which is all ROMS has (the user,
// 2027-01-02). Both sides are per SKU: a PO's lines of one SKU are added
// together, and so are several invoices'. Rates and amounts are before tax.
// Money is in paise; a value nobody knows is null, which never counts as
// different.
const PER_DOZEN = 12;
const isDozen = (unit) => /^(doz|dz)/i.test(unit || '');
const piecesIn = (unit) => (isDozen(unit) ? PER_DOZEN : 1);

// Two prices a piece are the same within this: marketplaces and Tally round at
// different places.
const RATE_PAISE = 5;
// An invoice's total is its goods and GST within this: round-off.
const MONEY_PAISE = 100;
const EPS = 1e-6;

const compact = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s) => String(s ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
const unique = (list) => [...new Set(list.filter(Boolean))];
// A sum, or null when any part of it isn't known.
const sum = (list) => (list.length && list.every((v) => v != null) ? list.reduce((a, b) => a + Number(b), 0) : null);

// Each different value once, in order. null stays in: it shows as "—".
const distinct = (list) => [...new Set(list)];
const ratesOf = (lines) => distinct(lines.map((l) => (l.rate == null ? null : Math.round(Number(l.rate) * 100))));

// The quantity in each unit Tally has it in: dozens are never turned into pieces.
function quantitiesOf(lines) {
  const units = new Map();
  for (const l of lines) {
    const key = String(l.unit || '').toUpperCase();
    if (!units.has(key)) units.set(key, { unit: l.unit || null, qtys: [] });
    units.get(key).qtys.push(l.qty ?? null);
  }
  return [...units.values()].map(({ unit, qtys }) => ({ unit, qty: sum(qtys) }));
}

// What a PO line comes to before tax, and the GST on it: each in whole paise, so
// that the sums are of the figures shown.
function poCost(l) {
  const base = l.rate == null ? null : Number(l.qty || 0) * Number(l.rate) * 100;
  return {
    amount: base == null ? null : Math.round(base),
    gst: base == null || l.gst_pct == null ? null : Math.round((base * Number(l.gst_pct)) / 100),
  };
}
const poSums = (lines) => {
  const costs = lines.map(poCost);
  return { qty: sum(lines.map((l) => Number(l.qty || 0))), amount: sum(costs.map((c) => c.amount)), gst: sum(costs.map((c) => c.gst)) };
};

// `price` on both sides is what a piece costs, for comparing only: it is never
// shown. Null when a part of it isn't known.
function poSide(lines) {
  const { qty, amount, gst } = poSums(lines);
  const cost = sum(lines.map((l) => (l.rate == null ? null : Number(l.qty || 0) * Number(l.rate) * 100)));
  return {
    sku: lines[0].sku_code || null,
    codes: unique(lines.map((l) => l.item_code)),
    qty,
    rates: ratesOf(lines),
    amount,
    gst,
    gst_pcts: distinct(lines.map((l) => (l.gst_pct == null ? null : Number(l.gst_pct)))),
    price: cost != null && qty ? cost / qty : null,
  };
}

// Whether a line's amount is something else than its quantity at its rate: a
// discount, or a rate per another unit (per dozen on a line in pieces).
const otherPrice = (l) => l.rate != null && l.amount_paise != null && Number(l.qty) > 0
  && Math.abs(Number(l.amount_paise) / Number(l.qty) - Number(l.rate) * 100) > RATE_PAISE * piecesIn(l.unit) + EPS;

function tallySide(lines) {
  const quantities = quantitiesOf(lines);
  const pieces = sum(lines.map((l) => (l.qty == null ? null : Number(l.qty) * piecesIn(l.unit))));
  const amount = sum(lines.map((l) => l.amount_paise));
  // From the amount, so a discount or a rate per dozen is already in it.
  const typed = lines.length === 1 && lines[0].rate != null ? (Number(lines[0].rate) * 100) / piecesIn(lines[0].unit) : null;
  return {
    items: unique(lines.map((l) => l.item)),
    quantities,
    per: unique(quantities.map((q) => q.unit)).join(', ') || null,
    rates: ratesOf(lines),
    amount,
    pieces,
    price: amount != null && pieces ? amount / pieces : typed,
    otherPrice: lines.some(otherPrice),
  };
}

// The codes of what differs between the two sides of a row, per column.
function differences(po, tally) {
  const out = {};
  if (tally.pieces != null && Math.abs(po.qty - tally.pieces) > EPS) out.qty = tally.pieces < po.qty ? 'qty_short' : 'qty_over';
  const gap = po.price == null || tally.price == null ? 0 : tally.price - po.price;
  if (Math.abs(gap) > RATE_PAISE + EPS) out.rate = gap > 0 ? 'rate_high' : 'rate_low';
  return out;
}

// Why a cell is red, in the order the legend lists them. `cell` is what a red
// cell itself carries. Both take whether several invoices are compared.
const bill = (several) => (several ? 'the invoices together bill' : 'the invoice bills');
const upper = (s) => s[0].toUpperCase() + s.slice(1);
const difference = (column, text) => ({
  legend: (several) => (column ? `${column}: ${text(several)}` : upper(text(several))),
  cell: (several) => upper(text(several)),
});
export const DIFFERENCES = {
  only_po: difference(null, (s) => `on the PO, not on the ${s ? 'invoices' : 'invoice'}`),
  only_tally: difference(null, (s) => `on the ${s ? 'invoices' : 'invoice'}, not on the PO`),
  qty_short: difference('Qty', (s) => `${bill(s)} less than the PO`),
  qty_over: difference('Qty', (s) => `${bill(s)} more than the PO`),
  rate_high: difference('Rate', () => 'Tally’s is higher than the PO’s'),
  rate_low: difference('Rate', () => 'Tally’s is lower than the PO’s'),
};

/**
 * poLines: the PO's lines ({ item_code, sku_code, qty, rate, gst_pct }).
 * invoices: the vouchers to compare them with ({ lines, gst_paise, total_paise }).
 * => { rows, totals, reasons, blanks, hasDozens, otherPrice, hasCharges }
 *   rows     [{ key, po, tally, only, diff }] -- po or tally null when the item
 *            is on one side; diff { qty, rate } holds the codes
 *   totals   { po: { qty, amount, gst, total }, tally: { quantities, amount,
 *            gst, total } } -- Tally's gst and total are the vouchers' own
 *   reasons  [{ code, count }] in DIFFERENCES' order
 *   blanks   what "—" stands for: 'po_rate', 'po_gst', 'tally_rate',
 *            'tally_gst', and 'no_items' when the invoices have no item lines
 *   otherPrice  an item's amount isn't its quantity at its rate
 *   hasCharges  the invoices' total has more in it than goods and GST (freight,
 *               round-off)
 */
export function compareLines(poLines = [], invoices = []) {
  const rows = new Map();
  for (const l of poLines) {
    const key = l.sku_code ? `sku:${String(l.sku_code).toUpperCase()}` : `code:${compact(l.item_code) || l.line_no}`;
    if (!rows.has(key)) rows.set(key, { key, poLines: [], tallyLines: [] });
    rows.get(key).poLines.push(l);
  }
  const onPo = [...rows.values()];

  // A Tally item goes with its SKU's row. One ROMS has no SKU for goes with the
  // PO line whose item code is in its name, when only one is.
  const rowFor = (l) => {
    const bySku = l.sku_code && rows.get(`sku:${String(l.sku_code).toUpperCase()}`);
    if (bySku) return bySku;
    if (!l.sku_code) {
      const inName = new Set(words(l.item));
      const byCode = onPo.filter((r) => r.poLines.some((p) => compact(p.item_code).length >= 4 && inName.has(compact(p.item_code))));
      if (byCode.length === 1) return byCode[0];
    }
    const key = l.sku_code ? `sku:${String(l.sku_code).toUpperCase()}` : `item:${String(l.item).toUpperCase()}`;
    if (!rows.has(key)) rows.set(key, { key, poLines: [], tallyLines: [] });
    return rows.get(key);
  };
  const billed = invoices.flatMap((v) => v.lines || []);
  for (const l of billed) rowFor(l).tallyLines.push(l);

  const comparing = billed.length > 0;
  const out = [...rows.values()].map(({ key, poLines: mine, tallyLines: theirs }) => {
    const po = mine.length ? poSide(mine) : null;
    const tally = theirs.length ? tallySide(theirs) : null;
    return {
      key,
      po,
      tally,
      only: !comparing || (po && tally) ? null : po ? 'only_po' : 'only_tally',
      diff: po && tally ? differences(po, tally) : {},
    };
  });

  const codesOf = (r) => unique([r.only, ...Object.values(r.diff)]);
  const reasons = Object.keys(DIFFERENCES)
    .map((code) => ({ code, count: out.filter((r) => codesOf(r).includes(code)).length }))
    .filter((r) => r.count > 0);

  const ordered = poSums(poLines);
  const tallies = out.map((r) => r.tally).filter(Boolean);
  const amount = sum(billed.map((l) => l.amount_paise));
  const gst = sum(invoices.map((v) => v.gst_paise ?? null));
  const total = sum(invoices.map((v) => (v.total_paise == null ? null : Math.abs(v.total_paise))));
  const blanks = [];
  if (poLines.some((l) => l.rate == null)) blanks.push('po_rate');
  if (poLines.some((l) => l.rate != null && l.gst_pct == null)) blanks.push('po_gst');
  if (billed.some((l) => l.rate == null)) blanks.push('tally_rate');
  if (comparing && gst == null) blanks.push('tally_gst');
  if (invoices.length && !comparing) blanks.push('no_items');

  return {
    rows: out,
    reasons,
    blanks,
    hasDozens: billed.some((l) => isDozen(l.unit)),
    otherPrice: tallies.some((t) => t.otherPrice),
    hasCharges: [amount, gst, total].every((v) => v != null) && Math.abs(total - amount - gst) > MONEY_PAISE + EPS,
    totals: {
      po: { ...ordered, total: sum([ordered.amount, ordered.gst]) },
      tally: { quantities: quantitiesOf(billed), amount, gst, total },
    },
  };
}

/**
 * Which invoices the table sets beside the PO: the ones a person ticked, else
 * the linked ones, else the only candidate. how: 'ticked' | 'linked' |
 * 'candidate', or 'none' / 'several' when there is nothing to choose for them.
 */
export function invoicesToCompare({ ticks, linked = [], candidates = [] }) {
  if (ticks?.length) {
    const same = ticks.length === linked.length && ticks.every((t) => linked.some((x) => x.company_id === t.company_id && x.guid === t.guid));
    return { invoices: ticks, how: same ? 'linked' : 'ticked' };
  }
  if (linked.length) return { invoices: linked, how: 'linked' };
  if (candidates.length === 1) return { invoices: candidates, how: 'candidate' };
  return { invoices: [], how: candidates.length ? 'several' : 'none' };
}
