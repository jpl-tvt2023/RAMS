import { describe, test, expect } from 'vitest';
import { compareLines, invoicesToCompare, DIFFERENCES } from '../lineCompare';

// Rupees in, as ROMS has them; paise out, as Tally's are.
const po = (sku_code, qty, rate, gst_pct = 5, item_code = `code-${sku_code}`) => ({ line_no: 1, sku_code, item_code, qty, rate, gst_pct });
const billed = (sku_code, qty, rupees, gst_pct = 5, extra = {}) => {
  const amount_paise = Math.round(qty * rupees * 100);
  return { item: `Goods ${sku_code}`, sku_code, qty, unit: 'Pcs', rate: rupees, amount_paise, gst_pct, tax_paise: gst_pct == null ? null : Math.round((amount_paise * gst_pct) / 100), ...extra };
};
const invoice = (lines, extra = {}) => {
  const tax = lines.every((l) => l.tax_paise != null) ? lines.reduce((n, l) => n + l.tax_paise, 0) : null;
  return { company_id: 1, guid: 'g', lines, gst_paise: tax, total_paise: tax == null ? null : -(tax + lines.reduce((n, l) => n + l.amount_paise, 0)), ...extra };
};
const only = (lines, ...invoices) => compareLines(lines, invoices).rows[0];

describe('a PO beside its invoice', () => {
  test('the same on both sides: nothing differs', () => {
    const out = compareLines([po('A', 210, 73.5), po('B', 20, 100, 18)], [invoice([billed('B', 20, 100, 18), billed('a', 210, 73.5)])]);
    expect(out.rows.map((r) => [r.po.sku, r.only, r.diff])).toEqual([['A', null, {}], ['B', null, {}]]);
    expect(out.rows[0].po).toMatchObject({ qty: 210, rate: 7350, tax: 77175, total: 1620675 });
    expect(out.rows[0].tally).toMatchObject({ qty: 210, rate: 7350, tax: 77175, total: 1620675, per: 'Pcs' });
    expect(out).toMatchObject({ reasons: [], blanks: [], charges: null });
    expect(out.totals.po).toEqual({ qty: 230, tax: 113175, total: 1856675 });
    expect(out.totals.tally).toMatchObject({ qty: 230, tax: 113175, total: 1856675 });
  });

  test('qty: any difference, short or over; the tax and total follow', () => {
    expect(only([po('A', 210, 73.5)], invoice([billed('A', 209, 73.5)])).diff).toEqual({ qty: 'qty_short', tax: 'amount', total: 'amount' });
    expect(only([po('A', 10, 73.5)], invoice([billed('A', 12, 73.5)])).diff).toEqual({ qty: 'qty_over', tax: 'amount', total: 'amount' });
  });

  test('rate: up to 5 paise a piece is rounding, and so is what it adds up to', () => {
    expect(only([po('A', 1000, 73.5)], invoice([billed('A', 1000, 73.54)])).diff).toEqual({});
    expect(only([po('A', 1000, 73.5)], invoice([billed('A', 1000, 73.56)])).diff).toMatchObject({ rate: 'rate_high', total: 'amount' });
    expect(only([po('A', 1000, 73.5)], invoice([billed('A', 1000, 70)])).diff).toEqual({ rate: 'rate_low', tax: 'amount', total: 'amount' });
  });

  test('another GST rate is its own reason', () => {
    expect(only([po('A', 10, 100, 5)], invoice([billed('A', 10, 100, 18)])).diff).toEqual({ tax: 'gst', total: 'amount' });
  });

  test('an item on one side only has a row of its own', () => {
    const out = compareLines([po('A', 1, 10), po('B', 2, 10)], [invoice([billed('A', 1, 10), billed('C', 3, 10)])]);
    expect(out.rows.map((r) => [r.key, r.only])).toEqual([['sku:A', null], ['sku:B', 'only_po'], ['sku:C', 'only_tally']]);
    expect(out.reasons).toEqual([{ code: 'only_po', count: 1 }, { code: 'only_tally', count: 1 }]);
  });

  test('billed in dozens: Tally’s own figures, compared as pieces', () => {
    const same = only([po('A', 120, 10)], invoice([billed('A', 10, 120, 5, { unit: 'Doz' })]));
    expect(same.tally).toMatchObject({ qty: 10, pieces: 120, dozens: true, rate: 12000, per: 'Doz' });
    expect(same.diff).toEqual({});
    expect(only([po('A', 120, 10)], invoice([billed('A', 9, 120, 5, { unit: 'Doz' })])).diff.qty).toBe('qty_short');
    // A rate per dozen on a line in pieces: 120 pieces at 120 a dozen is 10 each.
    const perDozen = { ...billed('A', 120, 10), rate: 120 };
    expect(only([po('A', 120, 10)], invoice([perDozen]))).toMatchObject({ tally: { rate: 1000 }, diff: {} });
    // Some of it in each: all in pieces.
    const both = compareLines([po('A', 132, 10)], [invoice([billed('A', 10, 120, 5, { unit: 'Doz' }), billed('A', 12, 10)])]);
    expect(both.rows[0]).toMatchObject({ tally: { qty: 132, dozens: false, per: 'Pcs', rate: 1000 }, diff: {} });
  });

  test('what isn’t known is blank, never different', () => {
    const old = compareLines([po('A', 10, null, null)], [invoice([billed('A', 10, 100)])]);
    expect(old.rows[0].po).toMatchObject({ rate: null, tax: null, total: null });
    expect(old).toMatchObject({ reasons: [], blanks: ['po_rate'], totals: { po: { qty: 10, tax: null, total: null } } });
    // Amazon Now prints no GST rate: the rate is still compared.
    const now = compareLines([po('A', 10, 90, null)], [invoice([billed('A', 10, 100)])]);
    expect(now.rows[0].diff).toEqual({ rate: 'rate_high' });
    expect(now.blanks).toEqual(['po_gst']);
    // Tally's GST that can't be split: the invoice's own totals still show.
    const mixed = compareLines([po('A', 10, 100)], [invoice([billed('A', 10, 100, null)], { gst_paise: 5000, total_paise: -105000 })]);
    expect(mixed.rows[0]).toMatchObject({ tally: { rate: 10000, tax: null, total: null }, diff: {} });
    expect(mixed).toMatchObject({ blanks: ['tally_tax'], totals: { tally: { tax: 5000, total: 105000 } } });
  });

  test('several invoices, and several PO lines of one SKU, are added together', () => {
    const lines = [po('A', 60, 100, 5, '111111'), po('A', 90, 100, 5, '222222')];
    const out = compareLines(lines, [invoice([billed('A', 60, 100)]), invoice([billed('A', 90, 100)])]);
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ po: { qty: 150, codes: ['111111', '222222'] }, tally: { qty: 150, items: ['Goods A'] }, diff: {} });
  });

  test('an item RAMS has no SKU for pairs by the PO’s item code in its name', () => {
    const bySku = only([po('A', 10, 100, 5, '10192283')], invoice([billed(null, 10, 100, 5, { item: 'Bottle ITEM CODE-10192283' })]));
    expect(bySku).toMatchObject({ only: null, diff: {} });
    const unmapped = only([po(null, 10, 100, 5, '10192283')], invoice([billed(null, 10, 100, 5, { item: 'Bottle ITEM CODE-10192283' })]));
    expect(unmapped).toMatchObject({ key: 'code:10192283', only: null });
    // Two PO lines carry the code: RAMS doesn't choose.
    const twice = compareLines([po('A', 10, 100, 5, '10192283'), po('B', 10, 100, 5, '10192283')], [invoice([billed(null, 10, 100, 5, { item: 'Bottle ITEM CODE-10192283' })])]);
    expect(twice.rows.map((r) => r.only)).toEqual(['only_po', 'only_po', 'only_tally']);
  });

  test('freight on the invoice is said, not shown as a difference', () => {
    const inv = invoice([billed('A', 10, 100)]);
    expect(compareLines([po('A', 10, 100)], [{ ...inv, total_paise: -(105000 + 50000) }])).toMatchObject({ charges: 50000, reasons: [] });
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
