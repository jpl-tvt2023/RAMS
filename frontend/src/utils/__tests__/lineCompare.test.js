import { describe, test, expect } from 'vitest';
import { compareLines, invoicesToCompare, DIFFERENCES } from '../lineCompare';

// Rupees in, as ROMS has them; paise out, as Tally's are.
const po = (sku_code, qty, rate, gst_pct = 5, item_code = `code-${sku_code}`) => ({ line_no: 1, sku_code, item_code, qty, rate, gst_pct });
const billed = (sku_code, qty, rupees, extra = {}) => ({
  item: `Goods ${sku_code}`, sku_code, qty, unit: 'Pcs', rate: rupees, amount_paise: Math.round(qty * rupees * 100), ...extra,
});
// 5% GST on the whole invoice, as its ledger lines have it.
const invoice = (lines, extra = {}) => {
  const goods = lines.reduce((n, l) => n + l.amount_paise, 0);
  return { company_id: 1, guid: 'g', lines, gst_paise: goods * 0.05, total_paise: -goods * 1.05, ...extra };
};
const only = (lines, ...invoices) => compareLines(lines, invoices).rows[0];

describe('a PO beside its invoice', () => {
  test('the same on both sides: nothing differs', () => {
    const out = compareLines([po('A', 210, 73.5), po('B', 20, 100, 18)], [invoice([billed('B', 20, 100), billed('a', 210, 73.5)], { gst_paise: 113175, total_paise: -1856675 })]);
    expect(out.rows.map((r) => [r.po.sku, r.only, r.diff])).toEqual([['A', null, {}], ['B', null, {}]]);
    expect(out.rows[0].po).toMatchObject({ qty: 210, rates: [7350], gst_pcts: [5], amount: 1543500, gst: 77175 });
    expect(out.rows[0].tally).toMatchObject({ quantities: [{ unit: 'Pcs', qty: 210 }], rates: [7350], amount: 1543500, per: 'Pcs' });
    expect(out).toMatchObject({ reasons: [], blanks: [], hasCharges: false, otherPrice: false });
    // The invoice's own GST and total.
    expect(out.totals).toEqual({ po: { qty: 230, amount: 1743500, gst: 113175, total: 1856675 }, tally: { quantities: [{ unit: 'Pcs', qty: 230 }], amount: 1743500, gst: 113175, total: 1856675 } });
  });

  test('nothing is worked out per item on the Tally side: no GST and no total', () => {
    const { tally } = only([po('A', 10, 100)], invoice([billed('A', 10, 100)]));
    for (const k of ['tax', 'gst', 'total', 'gst_pct']) expect(tally).not.toHaveProperty(k);
  });

  test('the PO’s amount and GST are worked out, and its totals add up the figures shown', () => {
    // GST of 33.714 and 11.619: 33.71 and 11.62 on screen, 45.33 together.
    const lines = [po('A', 6, 112.38), po('B', 2, 116.19)];
    const out = compareLines(lines, []);
    expect(out.rows.map((r) => [r.po.amount, r.po.gst])).toEqual([[67428, 3371], [23238, 1162]]);
    expect(out.totals.po).toEqual({ qty: 8, amount: 90666, gst: 4533, total: 95199 });
    // One line without a rate: no sum is a partial one.
    const partly = compareLines([...lines, po('C', 1, null, null)], []);
    expect(partly.rows[0].po).toMatchObject({ amount: 67428, gst: 3371 });
    expect(partly.totals.po).toEqual({ qty: 9, amount: null, gst: null, total: null });
  });

  test('qty: any difference, short or over', () => {
    expect(only([po('A', 210, 73.5)], invoice([billed('A', 209, 73.5)])).diff).toEqual({ qty: 'qty_short' });
    expect(only([po('A', 10, 73.5)], invoice([billed('A', 12, 73.5)])).diff).toEqual({ qty: 'qty_over' });
  });

  test('rate: up to 5 paise a piece is rounding', () => {
    expect(only([po('A', 1000, 73.5)], invoice([billed('A', 1000, 73.54)])).diff).toEqual({});
    expect(only([po('A', 1000, 73.5)], invoice([billed('A', 1000, 73.56)])).diff).toEqual({ rate: 'rate_high' });
    expect(only([po('A', 1000, 73.5)], invoice([billed('A', 1000, 70)])).diff).toEqual({ rate: 'rate_low' });
  });

  test('Tally’s rate is the one typed there, though a discount makes the amount less', () => {
    const out = compareLines([po('A', 10, 100)], [invoice([billed('A', 10, 100, { amount_paise: 90000 })])]);
    expect(out.rows[0]).toMatchObject({ tally: { rates: [10000], amount: 90000 }, diff: { rate: 'rate_low' } });
    expect(out.otherPrice).toBe(true);
  });

  test('two rates on one SKU are both listed', () => {
    const out = only([po('A', 10, 100), po('A', 10, 95, 18)], invoice([billed('A', 10, 100), billed('A', 10, 95)]));
    expect(out).toMatchObject({ po: { qty: 20, rates: [10000, 9500], gst_pcts: [5, 18], amount: 195000, gst: 5000 + 17100 }, tally: { rates: [10000, 9500], amount: 195000 }, diff: {} });
  });

  test('an item on one side only has a row of its own', () => {
    const out = compareLines([po('A', 1, 10), po('B', 2, 10)], [invoice([billed('A', 1, 10), billed('C', 3, 10)])]);
    expect(out.rows.map((r) => [r.key, r.only])).toEqual([['sku:A', null], ['sku:B', 'only_po'], ['sku:C', 'only_tally']]);
    expect(out.reasons).toEqual([{ code: 'only_po', count: 1 }, { code: 'only_tally', count: 1 }]);
  });

  test('billed in dozens: shown as Tally has it, compared as pieces', () => {
    const same = compareLines([po('A', 120, 10)], [invoice([billed('A', 10, 120, { unit: 'Doz' })])]);
    expect(same.rows[0]).toMatchObject({ tally: { quantities: [{ unit: 'Doz', qty: 10 }], rates: [12000], per: 'Doz' }, diff: {} });
    expect(same).toMatchObject({ hasDozens: true, otherPrice: false });
    expect(only([po('A', 120, 10)], invoice([billed('A', 9, 120, { unit: 'Doz' })])).diff).toEqual({ qty: 'qty_short' });
    // A rate per dozen on a line in pieces: 120 pieces at 120 a dozen is 10 each.
    const perDozen = compareLines([po('A', 120, 10)], [invoice([{ ...billed('A', 120, 10), rate: 120 }])]);
    expect(perDozen).toMatchObject({ rows: [{ tally: { rates: [12000] }, diff: {} }], otherPrice: true });
    // Some of it in each: each unit as it is.
    const both = compareLines([po('A', 132, 10)], [invoice([billed('A', 10, 120, { unit: 'Doz' }), billed('A', 12, 10)])]);
    const quantities = [{ unit: 'Doz', qty: 10 }, { unit: 'Pcs', qty: 12 }];
    expect(both.rows[0]).toMatchObject({ tally: { quantities, per: 'Doz, Pcs', rates: [12000, 1000] }, diff: {} });
    expect(both.totals.tally.quantities).toEqual(quantities);
  });

  test('what isn’t known is blank, never different', () => {
    const old = compareLines([po('A', 10, null, null)], [invoice([billed('A', 10, 100)])]);
    expect(old.rows[0].po).toMatchObject({ rates: [null], gst_pcts: [null], amount: null, gst: null });
    expect(old.totals.po).toEqual({ qty: 10, amount: null, gst: null, total: null });
    expect(old).toMatchObject({ reasons: [], blanks: ['po_rate'] });
    // Amazon Now prints no GST rate: the rate is still compared.
    const now = compareLines([po('A', 10, 90, null)], [invoice([billed('A', 10, 100)])]);
    expect(now.rows[0].diff).toEqual({ rate: 'rate_high' });
    expect(now.blanks).toEqual(['po_gst']);
    expect(now.totals.po).toEqual({ qty: 10, amount: 90000, gst: null, total: null });
    // No rate in Tally: blank, not the amount over the quantity.
    const noRate = compareLines([po('A', 10, 100)], [invoice([billed('A', 10, 100, { rate: null })])]);
    expect(noRate).toMatchObject({ rows: [{ tally: { rates: [null], amount: 100000 }, diff: {} }], blanks: ['tally_rate'] });
    // GST ledgers RAMS can't tell: the invoice's total still shows.
    const noGst = compareLines([po('A', 10, 100)], [invoice([billed('A', 10, 100)], { gst_paise: null })]);
    expect(noGst).toMatchObject({ blanks: ['tally_gst'], hasCharges: false, totals: { tally: { gst: null, total: 105000 } } });
  });

  test('several invoices, and several PO lines of one SKU, are added together', () => {
    const lines = [po('A', 60, 100, 5, '111111'), po('A', 90, 100, 5, '222222')];
    const out = compareLines(lines, [invoice([billed('A', 60, 100)]), invoice([billed('A', 90, 100)])]);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ po: { qty: 150, codes: ['111111', '222222'] }, tally: { quantities: [{ unit: 'Pcs', qty: 150 }], amount: 1500000, items: ['Goods A'] }, diff: {} });
  });

  test('an item RAMS has no SKU for pairs by the PO’s item code in its name', () => {
    const bySku = only([po('A', 10, 100, 5, '10192283')], invoice([billed(null, 10, 100, { item: 'Bottle ITEM CODE-10192283' })]));
    expect(bySku).toMatchObject({ only: null, diff: {} });
    const unmapped = only([po(null, 10, 100, 5, '10192283')], invoice([billed(null, 10, 100, { item: 'Bottle ITEM CODE-10192283' })]));
    expect(unmapped).toMatchObject({ key: 'code:10192283', only: null });
    // Two PO lines carry the code: RAMS doesn't choose.
    const twice = compareLines([po('A', 10, 100, 5, '10192283'), po('B', 10, 100, 5, '10192283')], [invoice([billed(null, 10, 100, { item: 'Bottle ITEM CODE-10192283' })])]);
    expect(twice.rows.map((r) => r.only)).toEqual(['only_po', 'only_po', 'only_tally']);
  });

  test('freight on the invoice is said, not shown as a difference', () => {
    const inv = invoice([billed('A', 10, 100)]);
    expect(compareLines([po('A', 10, 100)], [{ ...inv, total_paise: -(105000 + 50000) }])).toMatchObject({ hasCharges: true, reasons: [] });
  });

  test('with nothing to compare, no line is marked', () => {
    expect(compareLines([po('A', 10, 100)], [])).toMatchObject({ reasons: [], blanks: [], rows: [{ only: null, tally: null }] });
    expect(compareLines([po('A', 10, 100)], [invoice([], { total_paise: -100 })])).toMatchObject({ reasons: [], blanks: ['no_items'] });
  });

  test('every reason has its words, for one invoice and for several', () => {
    for (const d of Object.values(DIFFERENCES)) {
      for (const several of [false, true]) {
        expect(d.legend(several)).toMatch(/^[A-Z]/);
        expect(d.cell(several)).toMatch(/^[A-Z]/);
      }
    }
    expect(DIFFERENCES.qty_short.legend(true)).toBe('Qty: the invoices together bill less than the PO');
  });
});

describe('which invoices are compared', () => {
  const [a, b] = ['a', 'b'].map((guid) => ({ company_id: 1, guid }));
  test('the ticked ones, else the linked ones, else the only candidate', () => {
    expect(invoicesToCompare({ ticks: [b], linked: [a], candidates: [a, b] })).toEqual({ invoices: [b], how: 'ticked' });
    expect(invoicesToCompare({ ticks: [a], linked: [a], candidates: [a, b] })).toEqual({ invoices: [a], how: 'linked' });
    expect(invoicesToCompare({ ticks: null, linked: [a, b], candidates: [] })).toEqual({ invoices: [a, b], how: 'linked' });
    expect(invoicesToCompare({ ticks: [], linked: [], candidates: [a] })).toEqual({ invoices: [a], how: 'candidate' });
    expect(invoicesToCompare({ ticks: null, linked: [], candidates: [a, b] })).toEqual({ invoices: [], how: 'several' });
    expect(invoicesToCompare({ ticks: null })).toEqual({ invoices: [], how: 'none' });
  });
});
