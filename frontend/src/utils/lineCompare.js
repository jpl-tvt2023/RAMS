// A PO beside the Tally invoices that billed it, line by line (Match review's
// table, components/matching/LineCompare.jsx). Pure: it takes what the API
// gives and says what to show, what differs and why. Nothing here decides a
// match -- the checks do that (backend matching/engine.js).
//
// Both sides are per SKU: a PO's lines of one SKU are added together, and so
// are several invoices'. Rates are before tax and totals include it. Money is
// in paise; a value nobody knows is null, which never counts as different.
const PER_DOZEN = 12;
const isDozen = (unit) => /^(doz|dz)/i.test(unit || '');

// Two prices are the same within these: marketplaces and Tally round at
// different places.
const RATE_PAISE = 5; // per piece
const MONEY_PAISE = 100; // tax and total, on top of what the rates' own gap adds up to
const EPS = 1e-6;

const compact = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s) => String(s ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
const unique = (list) => [...new Set(list.filter(Boolean))];
// A sum, or null when any part of it isn't known.
const sum = (list) => (list.length && list.every((v) => v != null) ? list.reduce((a, b) => a + Number(b), 0) : null);

function poSide(lines) {
  const priced = lines.map((l) => {
    const qty = Number(l.qty || 0);
    const base = l.rate == null ? null : qty * Number(l.rate) * 100;
    const tax = base == null || l.gst_pct == null ? null : (base * Number(l.gst_pct)) / 100;
    return { qty, base, tax };
  });
  const qty = sum(priced.map((p) => p.qty));
  const base = sum(priced.map((p) => p.base));
  const tax = sum(priced.map((p) => p.tax));
  const gst = unique(lines.map((l) => (l.gst_pct == null ? null : String(l.gst_pct))));
  return {
    sku: lines[0].sku_code || null,
    codes: unique(lines.map((l) => l.item_code)),
    qty,
    rate: base != null && qty ? base / qty : lines.length === 1 && lines[0].rate != null ? Number(lines[0].rate) * 100 : null,
    gst_pct: gst.length === 1 && lines.every((l) => l.gst_pct != null) ? Number(gst[0]) : null,
    tax,
    total: base == null || tax == null ? null : base + tax,
  };
}

function tallySide(lines) {
  const units = unique(lines.map((l) => l.unit));
  // Lines in different units are shown in pieces; otherwise as Tally has them.
  const mixed = units.some(isDozen) && !units.every(isDozen);
  const pieces = sum(lines.map((l) => (l.qty == null ? null : Number(l.qty) * (isDozen(l.unit) ? PER_DOZEN : 1))));
  const dozens = !mixed && isDozen(units[0]);
  const qty = pieces == null ? null : dozens ? pieces / PER_DOZEN : pieces;
  const base = sum(lines.map((l) => l.amount_paise));
  const tax = sum(lines.map((l) => l.tax_paise));
  const gst = unique(lines.map((l) => (l.gst_pct == null ? null : String(l.gst_pct))));
  return {
    items: unique(lines.map((l) => l.item)),
    qty,
    pieces,
    dozens,
    per: (mixed ? units.filter((u) => !isDozen(u)) : units).join(', ') || null,
    // What a unit was billed at: the amount over the quantity, so a rate Tally
    // gives per dozen on a line in pieces, or a discount, is already in it.
    rate: base != null && qty ? base / qty : lines.length === 1 && lines[0].rate != null ? Number(lines[0].rate) * 100 : null,
    gst_pct: gst.length === 1 && lines.every((l) => l.gst_pct != null) ? Number(gst[0]) : null,
    tax,
    total: base == null || tax == null ? null : base + tax,
  };
}

// The codes of what differs between the two sides of a row, per column.
function differences(po, tally) {
  const out = {};
  if (tally.pieces != null && Math.abs(po.qty - tally.pieces) > EPS) out.qty = tally.pieces < po.qty ? 'qty_short' : 'qty_over';

  const perPiece = tally.rate == null ? null : tally.rate / (tally.dozens ? PER_DOZEN : 1);
  const gap = po.rate == null || perPiece == null ? null : perPiece - po.rate;
  if (gap != null && Math.abs(gap) > RATE_PAISE + EPS) out.rate = gap > 0 ? 'rate_high' : 'rate_low';

  const rounding = Math.min(RATE_PAISE, Math.abs(gap || 0)) * Math.max(po.qty, tally.pieces || 0);
  const pct = Math.max(po.gst_pct || 0, tally.gst_pct || 0) / 100;
  const differs = (a, b, allowed) => a != null && b != null && Math.abs(a - b) > allowed + EPS;
  const otherGst = po.gst_pct != null && tally.gst_pct != null && po.gst_pct !== tally.gst_pct;
  if (differs(po.tax, tally.tax, MONEY_PAISE + rounding * pct)) out.tax = otherGst ? 'gst' : 'amount';
  if (differs(po.total, tally.total, MONEY_PAISE + rounding * (1 + pct))) out.total = 'amount';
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
  gst: difference('Tax Amount', () => 'Tally’s GST rate isn’t the PO’s'),
  amount: difference('Tax Amount or Total', () => 'differs because the qty, rate or GST does'),
};

/**
 * poLines: the PO's lines ({ item_code, sku_code, qty, rate, gst_pct }).
 * invoices: the vouchers to compare them with ({ lines, gst_paise, total_paise }).
 * => { rows, totals, reasons, blanks, hasDozens, charges }
 *   rows     [{ key, po, tally, only, diff }] -- po or tally null when the item
 *            is on one side; diff { qty, rate, tax, total } holds the codes
 *   totals   { po, tally } -- tally's tax and total are the vouchers' own
 *   reasons  [{ code, count }] in DIFFERENCES' order
 *   blanks   what "—" stands for: 'po_rate', 'po_gst', 'tally_tax', and
 *            'no_items' when the invoices have no item lines at all
 *   charges  what the invoices' total has beyond their items (freight, round-off),
 *            null when it is under a rupee or not known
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

  const pos = out.map((r) => r.po).filter(Boolean);
  const tallies = out.map((r) => r.tally).filter(Boolean);
  const dozens = tallies.length > 0 && tallies.every((t) => t.dozens);
  const blanks = [];
  if (poLines.some((l) => l.rate == null)) blanks.push('po_rate');
  if (poLines.some((l) => l.rate != null && l.gst_pct == null)) blanks.push('po_gst');
  if (billed.some((l) => l.tax_paise == null)) blanks.push('tally_tax');
  if (invoices.length && !comparing) blanks.push('no_items');

  const billedTotal = sum(invoices.map((v) => (v.total_paise == null ? null : Math.abs(v.total_paise))));
  const itemsTotal = sum(tallies.map((t) => t.total));
  const charges = billedTotal == null || itemsTotal == null ? null : billedTotal - itemsTotal;

  return {
    rows: out,
    reasons,
    blanks,
    hasDozens: tallies.some((t) => t.dozens),
    charges: charges != null && Math.abs(charges) > MONEY_PAISE + EPS ? charges : null,
    totals: {
      po: { qty: sum(pos.map((p) => p.qty)), tax: sum(pos.map((p) => p.tax)), total: sum(pos.map((p) => p.total)) },
      tally: {
        // Dozens and pieces together are added up as pieces.
        qty: dozens ? sum(tallies.map((t) => t.qty)) : sum(tallies.map((t) => t.pieces)),
        tax: sum(invoices.map((v) => v.gst_paise ?? null)),
        total: billedTotal,
      },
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
