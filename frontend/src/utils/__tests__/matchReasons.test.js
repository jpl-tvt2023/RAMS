import { describe, test, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import {
  WORDED, reasonText, howText, fillText, CHECK_TEXT, OUTCOMES,
} from '../matchReasons';
import { changeText } from '../autofillText';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// The backend lists every code the engine can put in a result
// (backend/src/matching/reasons.js); each needs its words here. Skipped where
// the backend isn't checked out beside the frontend.
const backendFile = path.resolve(HERE, '../../../../backend/src/matching/reasons.js');
const haveBackend = fs.existsSync(backendFile);

describe('every matching code has its words', () => {
  test.runIf(haveBackend)("every reason, method, step and check the engine uses", () => {
    const { REASONS, METHODS, HOW, CHECKS } = createRequire(import.meta.url)(backendFile);
    for (const kind of ['po', 'rtv']) {
      for (const r of REASONS[kind]) {
        expect(WORDED.reasons[kind]).toContain(r);
        expect(WORDED.labels).toContain(r);
      }
    }
    for (const m of METHODS) expect(WORDED.methods).toContain(m);
    for (const h of HOW) expect(WORDED.how).toContain(h);
    for (const c of CHECKS) expect(WORDED.checks).toContain(c);
  });

  test('the sentences read as the office would say them', () => {
    expect(reasonText('po', 'bill_differs', { typed: '1819', number: '1219/RM/26-27', company: 'MH' }))
      .toBe("The Bill No typed in ROMS (“1819”) isn't a way of writing invoice 1219/RM/26-27 (MH), which the Buyer's Order No found.");
    expect(reasonText('po', 'check_party', { ledger: 'ZEPTO (CHENNAI)', kind: 'vendor', vendor: 'Zepto', po_vendor: 'Blinkit' }))
      .toBe("The invoice's party ledger “ZEPTO (CHENNAI)” belongs to Zepto, not Blinkit.");
    expect(reasonText('rtv', 'several_cns', { count: 2, rows: 1 })).toBe("2 credit notes settle this PO's invoice — pick the one for this row.");
    expect(howText({ code: 'bill_serial', params: { typed: '607', count: 1 } })).toBe('The Bill No “607” is the invoice\'s serial — the digits in its number.');
    expect(fillText({ field: 'bill_no', current: '607', value: '607/RM/26-27', kind: 'replace' })).toBe('Bill No: 607 → 607/RM/26-27');
    expect(fillText({ field: 'cn_number', current: null, value: '835', kind: 'fill' })).toBe('CN No: blank → 835');
    expect(CHECK_TEXT.split.failed({ count: 2, others: ['525/RM/26-27'] })).toBe('This PO number is also on another invoice: 525/RM/26-27.');
    expect(Object.keys(OUTCOMES)).toEqual(['linked', 'review', 'waiting', 'not_matched']);
  });

  test('a PO on several invoices is worded as several', () => {
    expect(reasonText('po', 'confirmed_gone', { count: 1 })).toBe('The invoice a person confirmed is no longer in Tally (deleted or cancelled).');
    expect(reasonText('po', 'confirmed_gone', { count: 1, of: 2 })).toBe('1 of the 2 invoices a person confirmed is no longer in Tally (deleted or cancelled). Pick the right ones again.');
    expect(reasonText('po', 'confirmed_gone', { count: 2, of: 2 })).toBe('The 2 invoices a person confirmed are no longer in Tally (deleted or cancelled).');
    expect(CHECK_TEXT.qty.failed({ invoice_qty: 14, po_qty: 10 })).toBe("The invoice's quantity (14) is more than the PO's (10).");
    expect(CHECK_TEXT.qty.failed({ invoice_qty: 14, po_qty: 10, invoices: 2 })).toBe("The 2 invoices' quantity together (14) is more than the PO's (10).");
    expect(reasonText('rtv', 'several_cns', { count: 2, rows: 1, invoices: 2 })).toBe("2 credit notes settle this PO's invoices — pick the one for this row.");
    expect(reasonText('rtv', 'no_cn_yet', { invoice: '1497/RM/26-27, 1576/RM/26-27' })).toBe('No credit note against invoices 1497/RM/26-27, 1576/RM/26-27 in Tally yet.');
  });

  test('several Bill Nos, stored one per line, read as a list in a sentence', () => {
    const value = '1497/RM/26-27\n1576/RM/26-27';
    expect(reasonText('po', 'bills_listed', { typed: value, count: 2 }))
      .toBe('ROMS has 2 Bill Nos on this PO (“1497/RM/26-27, 1576/RM/26-27”). Tick their invoices and use them together.');
    expect(fillText({ field: 'bill_no', current: null, value, kind: 'fill' })).toBe('Bill No: blank → 1497/RM/26-27, 1576/RM/26-27 (one per line)');
    expect(changeText({ expected: '1497', value, expected_date: '2026-10-12', date: '2026-10-12\n2026-10-19', write_kind: 'replace' }))
      .toBe('1497 → 1497/RM/26-27, 1576/RM/26-27 · date 12 Oct 2026 → 12 Oct 2026, 19 Oct 2026');
    expect(changeText({ expected: '607', value: '607/RM/26-27', expected_date: '2026-07-01', date: '2026-07-01' })).toBe('607 → 607/RM/26-27');
    expect(changeText({ old_value: null, new_value: '780/RM/26-27', old_date: null, new_date: '2026-07-02' })).toBe('blank → 780/RM/26-27 · date blank → 02 Jul 2026');
  });

  test('an unknown code is blank, never a crash', () => {
    expect(reasonText('po', 'something_new', {})).toBe('');
    expect(howText({ code: 'something_new' })).toBe('');
  });
});
