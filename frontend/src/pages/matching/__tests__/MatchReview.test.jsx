import { describe, test, expect, vi, beforeEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MatchReview from '../MatchReview';
import { renderWithProviders, ACCOUNTANT, ADMIN, VIEWER } from '../../../test/renderWithProviders';
import toast from 'react-hot-toast';
import * as api from '../../../api/matching.api';
import * as audit from '../../../api/audit.api';
import * as autofill from '../../../api/autofill.api';

vi.mock('../../../api/matching.api', () => ({
  getMatchingSummary: vi.fn(), listResults: vi.fn(), getResult: vi.fn(), decide: vi.fn(), searchVouchers: vi.fn(), runMatching: vi.fn(),
}));
vi.mock('../../../api/audit.api', () => ({ getEntityHistory: vi.fn().mockResolvedValue([]) }));
vi.mock('../../../api/autofill.api', () => ({
  getAutofillSummary: vi.fn().mockResolvedValue({ fields: { po: { mode: 'approve' }, rtv: { mode: 'off' } } }),
  overwriteAutofill: vi.fn(),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const SUMMARY = {
  counts: { po: { linked: 687, review: 3, waiting: 118, not_matched: 42 }, rtv: { linked: 96, review: 18, waiting: 100, not_matched: 14 } },
  reasons: { po: { bill_differs: 2, several_invoices: 1, not_invoiced: 115 }, rtv: { several_cns: 18 } },
  methods: { po: { order_no: 600 }, rtv: { agst_ref: 96 } },
  fills: { po: {}, rtv: {} },
  notes: {},
  last_run: { id: 9, trigger: 'connector', status: 'ok', started_at: '2026-10-05 10:00:00', finished_at: '2026-10-05 10:00:03' },
  roms: { connected: true, last_ok_at: '2026-10-05 10:00:01', last_error: null },
  vendors: ['Blinkit', 'Scootsy', 'Zepto'],
  companies: [{ id: 1, code: 'MH', name: 'Roymax MH' }],
};

const S292 = {
  kind: 'po', id: 'S292', po_id: 'S292', outcome: 'review', reason: 'bill_differs', method: 'order_no', vendor: 'Scootsy',
  company_id: null, company: null, voucher_guid: null, voucher_number: null, voucher_date: null, fill: null,
  params: { typed: '1819', number: '1219/RM/26-27', company: 'MH' }, notes: [], person: null, candidate_count: 2,
  po: { vendor_po_id: 'ETPPO99340', bill_no: '1819', bill_date: null, po_date: '2026-07-20' }, rtv: null,
};
const B002 = {
  ...S292, id: 'B002', po_id: 'B002', outcome: 'linked', reason: null, vendor: 'Blinkit', company_id: 1, company: 'MH',
  voucher_guid: 'g-607', voucher_number: '607/RM/26-27', voucher_date: '2026-07-01', params: {}, notes: ['date'],
  fill: { field: 'bill_no', current: '607', value: '607/RM/26-27', kind: 'replace' },
  autofill: { state: 'checked', write_kind: 'replace', reason: null, dry: true, written_at: null },
  po: { vendor_po_id: 'P4588464', bill_no: '607', po_date: '2026-06-28' },
};
const DETAIL = {
  ...S292,
  how: [{ code: 'order_no', params: { value: 'ETPPO99340', count: 1 } }],
  checks: [],
  candidates: [
    { company_id: 1, company: 'MH', guid: 'g-1219', number: '1219/RM/26-27', date: '2026-07-22', party: 'PJTJ', total_paise: 1234500, via: ['order_no'] },
    { company_id: 1, company: 'MH', guid: 'g-1819', number: '1819/RM/26-27', date: '2026-09-02', party: 'PJTJ', total_paise: 99900, via: ['bill_serial'] },
  ],
  lines: [{ line_no: 1, item_code: '10192283', sku_code: 'WB003', qty: 10 }],
  rtv_rows: [],
  decisions: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getMatchingSummary.mockResolvedValue(SUMMARY);
  api.listResults.mockImplementation(async (params) => (params.outcome === 'linked'
    ? { rows: [B002], total: 1, page: 1, page_size: 25 }
    : { rows: [S292], total: 1, page: 1, page_size: 25 }));
  api.getResult.mockResolvedValue(DETAIL);
});

describe('Match review', () => {
  test('opens on Needs review, explains each row, and a tile switches the list', async () => {
    renderWithProviders(<MatchReview />, { user: ACCOUNTANT });
    expect(await screen.findByText(/isn't a way of writing invoice 1219\/RM\/26-27 \(MH\)/)).toBeInTheDocument();
    expect(api.listResults).toHaveBeenCalledWith(expect.objectContaining({ kind: 'po', outcome: 'review' }));
    expect(screen.getByText('687')).toBeInTheDocument();
    expect(screen.getByText(/ROMS read/)).toBeInTheDocument();
    // The legend: one meaning per colour, from the badges' own map.
    const legend = screen.getByRole('note', { name: 'What the colours mean' });
    for (const label of ['Linked', 'Needs review', 'Waiting for Tally', 'Not matched', 'No narration']) expect(within(legend).getByText(label)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /687 Linked/ }));
    expect(await screen.findByText('Bill No: 607 → 607/RM/26-27')).toBeInTheDocument();
    expect(screen.getByText('Waiting for approval')).toBeInTheDocument();
    expect(screen.getByText('Note: Date')).toBeInTheDocument();
    expect(api.listResults).toHaveBeenLastCalledWith(expect.objectContaining({ outcome: 'linked' }));
  });

  test('a row opens the explanation; "Use this invoice" asks first, then links it', async () => {
    api.decide.mockResolvedValue({ ...S292, outcome: 'linked', method: 'person', voucher_guid: 'g-1819', voucher_number: '1819/RM/26-27', person: { by: 'Asha' } });
    renderWithProviders(<MatchReview />, { user: ACCOUNTANT });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'S292' }));
    const panel = await screen.findByRole('dialog', { name: 'PO S292' });
    expect(within(panel).getByText(/The Tally invoice's Buyer's Order No matches this PO's number “ETPPO99340”/)).toBeInTheDocument();

    const rows = within(panel).getAllByRole('row');
    const second = rows.find((r) => within(r).queryByText('1819/RM/26-27'));
    await user.click(within(second).getByRole('button', { name: 'Use this invoice' }));
    const confirm = screen.getByRole('dialog', { name: 'Use this invoice' });
    expect(within(confirm).getByText(/RAMS keeps this link, whatever the rules say later/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Use this invoice' }));
    expect(api.decide).toHaveBeenCalledWith('po', 'S292', 'pick', { company_id: 1, voucher_guid: 'g-1819' });
    await waitFor(() => expect(api.getMatchingSummary).toHaveBeenCalledTimes(2));
  });

  describe('a PO beside its Tally invoice, line by line', () => {
    const tallyLine = (item, sku_code, qty, rupees, unit = 'Pcs') => ({
      item, sku_code, qty, unit, rate: rupees, amount_paise: Math.round(qty * rupees * 100),
    });
    const LINES = [
      { line_no: 1, item_code: '54336', sku_code: 'FBLSK001', qty: 210, rate: 73.5, gst_pct: 5 },
      { line_no: 2, item_code: '48090', sku_code: 'FLGBLUBLSK003', qty: 20, rate: 100, gst_pct: 18 },
      { line_no: 3, item_code: '70001', sku_code: 'HNKWHT001', qty: 5, rate: 10, gst_pct: 5 },
    ];
    const INVOICE = {
      company_id: 1, company: 'MH', guid: 'g-1497', number: '1497/RM/26-27', date: '2026-12-20', party: 'SCOOTSY', via: ['order_no'],
      gst_paise: 109500, total_paise: 1889500,
      lines: [tallyLine('FBLSK SOCKS ITEM CODE-54336', 'FBLSK001', 200, 73.5), tallyLine('BANDANA ITEM CODE-48090', 'FLGBLUBLSK003', 20, 100), tallyLine('EXTRA ITEM', null, 10, 14)],
    };
    const LINKED = {
      ...DETAIL, id: 'S800', po_id: 'S800', outcome: 'linked', reason: null, params: {}, company_id: 1, company: 'MH',
      voucher_guid: INVOICE.guid, voucher_number: INVOICE.number, voucher_date: INVOICE.date, invoices: [INVOICE], candidates: [INVOICE], lines: LINES,
    };
    const open = async (detail, auth = { user: ACCOUNTANT }) => {
      api.listResults.mockResolvedValue({ rows: [detail], total: 1, page: 1, page_size: 25 });
      api.getResult.mockResolvedValue(detail);
      renderWithProviders(<MatchReview />, auth);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: detail.id }));
      return { user, table: await screen.findByRole('region', { name: 'PO and Tally, line by line' }) };
    };
    const rowOf = (table, text) => within(table).getByText(text).closest('tr');
    const red = (row) => [...row.querySelectorAll('td')].filter((td) => td.className.includes('bg-red-100')).map((td) => td.firstChild.textContent);
    const legend = (table) => within(table).getByRole('note', { name: 'Why cells are light red' });

    test('the two sides under their own headings, with what differs in light red and a legend that says why', async () => {
      const { table } = await open(LINKED);
      expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
        'As per PO', 'As per Tally', 'PO lines (3)', 'Qty', 'Rate', 'GST Amount', 'Amount', 'Description of goods', 'Qty', 'Rate', 'Per', 'Amount',
      ]);
      expect(within(table).getByText('Compared with 1497/RM/26-27.')).toBeInTheDocument();
      // 10 pieces short: both sides' qty is red, the equal rates are not.
      const short = rowOf(table, 'FBLSK001');
      expect(red(short)).toEqual(['210', '200']);
      expect(within(short).getAllByTitle('The invoice bills less than the PO')).toHaveLength(2);
      expect(short).toHaveTextContent('₹73.50₹771.755%₹15,435.00FBLSK SOCKS ITEM CODE-54336');
      expect(short).toHaveTextContent('₹73.50Pcs₹14,700.00');
      expect(red(rowOf(table, 'FLGBLUBLSK003'))).toEqual([]);
      // On one side only: the whole row.
      expect(rowOf(table, 'HNKWHT001')).toHaveClass('bg-red-100');
      expect(rowOf(table, 'HNKWHT001')).toHaveTextContent('Not on the invoice');
      expect(rowOf(table, 'EXTRA ITEM')).toHaveTextContent('Not on the PO');
      expect([...legend(table).querySelectorAll('li')].map((li) => li.textContent)).toEqual([
        'On the PO, not on the invoice (1 line)', 'On the invoice, not on the PO (1 line)', 'Qty: the invoice bills less than the PO (1 line)',
      ]);
      expect(within(table).getAllByText('Total').at(-1).closest('tr')).toHaveTextContent('Total235₹1,134.25₹17,485.00Total230₹16,840.00');
      // The invoice's own GST and total, with what else is in the total said.
      expect(rowOf(table, 'Invoice GST')).toHaveTextContent('PO GST₹1,134.25Invoice GST₹1,095.00');
      expect(rowOf(table, 'Invoice total')).toHaveTextContent('PO total₹18,619.25Invoice total₹18,895.00');
      expect(legend(table)).toHaveTextContent('The PO’s GST Amount, Amount and totals are worked out by RAMS');
      expect(legend(table)).toHaveTextContent('it also has freight, a discount, other charges or round-off in it');
    });

    test('a PO without rates shows them blank, never red, and says why', async () => {
      const { table } = await open({ ...LINKED, lines: LINES.slice(1, 2).map((l) => ({ ...l, rate: null, gst_pct: null })), invoices: [{ ...INVOICE, lines: INVOICE.lines.slice(1, 2), gst_paise: 36000, total_paise: 236000 }] });
      const row = rowOf(table, 'FLGBLUBLSK003');
      expect(within(row).getAllByText('—')).toHaveLength(3);
      expect(red(row)).toEqual([]);
      expect(legend(table)).toHaveTextContent('Nothing is light red: whatever can be compared is the same on both sides.');
      expect(legend(table)).toHaveTextContent('it was imported before ROMS kept rates, or typed in by hand');
      expect(legend(table)).not.toHaveTextContent('worked out by RAMS');
      expect(rowOf(table, 'PO total')).toHaveTextContent('PO total—Invoice total₹2,360.00');
    });

    test('with several invoices found, the Tally side waits for a tick, then follows it', async () => {
      const other = { ...INVOICE, guid: 'g-1500', number: '1500/RM/26-27', lines: [tallyLine('BANDANA ITEM CODE-48090', 'FLGBLUBLSK003', 20, 101)], gst_paise: 36360, total_paise: 238360 };
      const { user, table } = await open({ ...LINKED, outcome: 'review', reason: 'several_invoices', params: { count: 2 }, voucher_guid: null, voucher_number: null, invoices: [], candidates: [INVOICE, other] });
      expect(within(table).getByText('RAMS found more than one invoice. Tick one below to compare it with the PO.')).toBeInTheDocument();
      expect(table.querySelectorAll('.bg-red-100')).toHaveLength(0);
      // The PO's own totals don't wait for an invoice.
      expect(rowOf(table, 'PO total').textContent).toBe('PO total₹18,619.25');
      await user.click(screen.getByRole('checkbox', { name: 'Tick 1500/RM/26-27' }));
      expect(within(table).getByText('Compared with the ticked invoice, 1500/RM/26-27.')).toBeInTheDocument();
      expect(red(rowOf(table, 'FLGBLUBLSK003'))).toEqual(['₹100.00', '₹101.00']);
      await user.click(screen.getByRole('checkbox', { name: 'Tick 1497/RM/26-27' }));
      expect(within(table).getByText('Compared with the ticked invoices, added together: 1497/RM/26-27 and 1500/RM/26-27.')).toBeInTheDocument();
      expect(legend(table)).toHaveTextContent('Qty: the invoices together bill more than the PO (1 line)');
      expect(rowOf(table, 'Invoices’ total')).toHaveTextContent('₹21,278.60');
    });

    test('an RTV row has no such table', async () => {
      const row = { ...LINKED, kind: 'rtv', id: 9001, rtv: { rtv_no: 'RTV-9', cn_number: null }, lines: [] };
      api.listResults.mockResolvedValue({ rows: [row], total: 1, page: 1, page_size: 25 });
      api.getResult.mockResolvedValue(row);
      renderWithProviders(<MatchReview />, { user: ACCOUNTANT });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: /RTV-9|9001/ }));
      await screen.findByText(/Tally credit notes RAMS considered/);
      expect(screen.queryByRole('region', { name: 'PO and Tally, line by line' })).not.toBeInTheDocument();
    });
  });

  describe('a PO billed on two invoices', () => {
    const A = { company_id: 1, company: 'MH', guid: 'g-1497', number: '1497/RM/26-27', date: '2026-10-12', party: 'CLOUDSTORE', total_paise: 12866710, qty: 60, via: ['order_no'] };
    const B = { company_id: 1, company: 'MH', guid: 'g-1576', number: '1576/RM/26-27', date: '2026-10-19', party: 'CLOUDSTORE', total_paise: 19510163, qty: 90, via: ['order_no'] };
    const S417 = {
      ...DETAIL, id: 'S417', po_id: 'S417', reason: 'several_invoices', params: { count: 2, typed: '1497/RM/26-27A-1576/RM/26-27B' }, invoices: [], candidates: [A, B],
      po: { vendor_po_id: 'CPDPO310060', bill_no: '1497/RM/26-27A-1576/RM/26-27B', bill_date: '2026-10-12', po_date: '2026-09-25' },
      lines: [{ line_no: 1, item_code: '10192283', sku_code: 'WB003', qty: 150 }],
    };
    const BOTH = {
      ...S417, outcome: 'linked', reason: null, method: 'person', company_id: 1, company: 'MH', voucher_guid: A.guid, voucher_number: A.number, voucher_date: A.date,
      invoices: [A, B], person: { by: 'Asha' },
      fill: { field: 'bill_no', current: '1497/RM/26-27A-1576/RM/26-27B', current_date: '2026-10-12', value: '1497/RM/26-27\n1576/RM/26-27', date: '2026-10-12\n2026-10-19', kind: 'replace' },
      autofill: { state: 'checked', write_kind: 'replace' }, checks: [{ code: 'split', ok: true, level: 'note', params: {} }, { code: 'qty', ok: true, level: 'note', params: {} }], decisions: [{ company_id: 1, voucher_guid: A.guid }, { company_id: 1, voucher_guid: B.guid }],
    };
    const openPanel = async (detail, auth = { user: ACCOUNTANT }) => {
      api.listResults.mockResolvedValue({ rows: [detail], total: 1, page: 1, page_size: 25 });
      api.getResult.mockResolvedValue(detail);
      renderWithProviders(<MatchReview />, auth);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'S417' }));
      const panel = await screen.findByRole('dialog', { name: 'PO S417' });
      await within(panel).findByText(/Tally invoices RAMS considered/);
      return { user, panel };
    };

    test('ticking both uses them together, after showing the total and the quantity against the PO', async () => {
      api.decide.mockResolvedValue(BOTH);
      const { user, panel } = await openPanel(S417);
      await user.click(within(panel).getByRole('checkbox', { name: 'Tick 1576/RM/26-27' }));
      // One tick alone is what "Use this invoice" is for.
      expect(within(panel).queryByRole('region', { name: 'Ticked invoices' })).not.toBeInTheDocument();
      await user.click(within(panel).getByRole('checkbox', { name: 'Tick 1497/RM/26-27' }));
      const bar = within(panel).getByRole('region', { name: 'Ticked invoices' });
      expect(bar).toHaveTextContent('2 ticked: 1497/RM/26-27, 1576/RM/26-27');

      await user.click(within(bar).getByRole('button', { name: 'Use these 2 invoices' }));
      const confirm = screen.getByRole('dialog', { name: 'Use these 2 invoices' });
      expect(confirm).toHaveTextContent('Total₹3,23,768.73');
      expect(confirm).toHaveTextContent('Quantity: 150 on these invoices together, 150 on the PO.');
      expect(confirm).not.toHaveTextContent('That is more than the PO');
      expect(confirm).toHaveTextContent('In ROMS, auto-fill puts each Bill No on its own line, with its own date.');
      await user.click(within(confirm).getByRole('button', { name: 'Use these 2 invoices' }));
      expect(api.decide).toHaveBeenCalledWith('po', 'S417', 'pick', {
        vouchers: [{ company_id: 1, voucher_guid: 'g-1497' }, { company_id: 1, voucher_guid: 'g-1576' }],
      });
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Linked to 1497/RM/26-27 and 1576/RM/26-27'));
    });

    test('more than the PO warns that one may have replaced the other, and still allows it', async () => {
      const { user, panel } = await openPanel({ ...S417, lines: [{ line_no: 1, qty: 90 }] });
      for (const n of ['1497', '1576']) await user.click(within(panel).getByRole('checkbox', { name: `Tick ${n}/RM/26-27` }));
      await user.click(within(panel).getByRole('button', { name: 'Use these 2 invoices' }));
      const confirm = screen.getByRole('dialog', { name: 'Use these 2 invoices' });
      expect(confirm).toHaveTextContent('That is more than the PO. If one invoice replaced another');
      expect(within(confirm).getByRole('button', { name: 'Use these 2 invoices' })).toBeEnabled();
    });

    test('one found by search can be ticked with a candidate', async () => {
      api.searchVouchers.mockResolvedValue([{ ...B, guid: 'g-1600', number: '1600/RM/26-27', date: '2026-10-25', via: undefined }]);
      const { user, panel } = await openPanel(S417);
      await user.click(within(panel).getByRole('checkbox', { name: 'Tick 1497/RM/26-27' }));
      await user.type(within(panel).getByPlaceholderText(/Find another invoice/), '1600');
      await user.click(within(panel).getByRole('button', { name: 'Search' }));
      await user.click(await within(panel).findByRole('checkbox', { name: 'Tick 1600/RM/26-27, found by search' }));
      expect(within(panel).getByRole('region', { name: 'Ticked invoices' })).toHaveTextContent('2 ticked: 1497/RM/26-27, 1600/RM/26-27');
      await user.click(within(panel).getByRole('button', { name: 'Clear' }));
      expect(within(panel).queryByRole('region', { name: 'Ticked invoices' })).not.toBeInTheDocument();
    });

    test('once linked, the list and the panel show both; one can be rejected or used alone', async () => {
      const { user, panel } = await openPanel(BOTH);
      const cell = screen.getByRole('list', { name: '2 invoices', hidden: true });
      expect(cell).toHaveTextContent('1497/RM/26-27');
      expect(cell).toHaveTextContent('1576/RM/26-27');
      const fill = 'Bill No: 1497/RM/26-27A-1576/RM/26-27B → 1497/RM/26-27, 1576/RM/26-27 (one per line)';
      expect(screen.getAllByText(fill)).toHaveLength(2); // the list and the panel

      expect(within(panel).getByText('Tally invoices (2)')).toBeInTheDocument();
      expect(within(panel).getByText('Total ₹3,23,768.73')).toBeInTheDocument();
      expect(within(panel).getAllByText('Linked now')).toHaveLength(2);
      // "One invoice" would contradict the two above.
      expect(within(panel).getByText('Other invoices:')).toBeInTheDocument();
      expect(within(panel).getByText(/The invoices' quantity together is within the PO's/)).toBeInTheDocument();
      // No Reject that doesn't say which.
      expect(within(panel).queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();

      await user.click(within(panel).getByRole('button', { name: 'Reject 1576/RM/26-27' }));
      const reject = screen.getByRole('dialog', { name: 'Reject this invoice' });
      expect(reject).toHaveTextContent('1497/RM/26-27 stays linked');
      await user.click(within(reject).getByRole('button', { name: 'Cancel' }));

      await user.click(within(panel).getByRole('checkbox', { name: 'Tick 1576/RM/26-27' }));
      await user.click(within(panel).getByRole('button', { name: 'Use only this invoice' }));
      const only = screen.getByRole('dialog', { name: 'Use this invoice' });
      expect(only).toHaveTextContent('to invoice 1497/RM/26-27 (MH, 12 Oct 2026), in place of 1576/RM/26-27?');
      api.decide.mockResolvedValue({ ...BOTH, invoices: [A] });
      await user.click(within(only).getByRole('button', { name: 'Use this invoice' }));
      expect(api.decide).toHaveBeenCalledWith('po', 'S417', 'pick', { company_id: 1, voucher_guid: 'g-1497' });
    });

    test('once written, ROMS shows a line for each bill with its date', async () => {
      const { fill } = BOTH;
      const { panel } = await openPanel({ ...BOTH, po: { ...BOTH.po, bill_no: fill.value, bill_date: fill.date }, fill: { ...fill, current: fill.value, current_date: fill.date, kind: 'same' }, autofill: null });
      expect(within(panel).getByText('1497/RM/26-27 · 12 Oct 2026')).toBeInTheDocument();
      expect(within(panel).getByText('1576/RM/26-27 · 19 Oct 2026')).toBeInTheDocument();
      expect(within(panel).getByText('Bill No already 1497/RM/26-27, 1576/RM/26-27 (one per line)')).toBeInTheDocument();
    });

    test('a different value in ROMS is written over with both numbers, by whoever may', async () => {
      autofill.overwriteAutofill.mockResolvedValue({ result: 'written' });
      const { user, panel } = await openPanel({ ...BOTH, fill: { ...BOTH.fill, current: '1499', kind: 'differs' }, autofill: { state: 'differs' } }, { user: ADMIN });
      await user.click(within(panel).getByRole('button', { name: 'Write Tally’s numbers into ROMS' }));
      const confirm = screen.getByRole('dialog', { name: 'Write Tally’s number' });
      expect(confirm).toHaveTextContent('ROMS has "1499", which isn\'t a way of writing 1497/RM/26-27, 1576/RM/26-27. Write 1497/RM/26-27, 1576/RM/26-27 into ROMS over it, one per line?');
      await user.click(within(confirm).getByRole('button', { name: 'Write it' }));
      expect(autofill.overwriteAutofill).toHaveBeenCalledWith('po', 'S417');
    });

    test('a Viewer sees both, with nothing to tick or reject', async () => {
      const { panel } = await openPanel(BOTH, { user: VIEWER });
      expect(within(panel).getByText('Tally invoices (2)')).toBeInTheDocument();
      expect(within(panel).queryByRole('checkbox')).not.toBeInTheDocument();
      expect(within(panel).queryByRole('button', { name: /Reject|Use/ })).not.toBeInTheDocument();
    });
  });

  test('each row says who last changed it, and when; that opens its history, not the row', async () => {
    api.listResults.mockResolvedValue({
      rows: [{ ...S292, last_change: { user_name: 'Asha', at: '2026-11-20 05:00:00', action_type: 'MATCH_UNDO', description: 'Undid the decision on PO S292' } }],
      total: 1, page: 1, page_size: 25,
    });
    renderWithProviders(<MatchReview />, { user: VIEWER });
    expect(screen.getByRole('columnheader', { name: 'Last updated by' })).toBeInTheDocument();
    const cell = await screen.findByRole('button', { name: /^History of PO S292: last updated by Asha/ });
    expect(cell).toHaveTextContent('20 Nov 2026, 10:30');
    const user = userEvent.setup();
    await user.click(cell);
    expect(await screen.findByRole('dialog', { name: 'History — PO S292' })).toBeInTheDocument();
    expect(audit.getEntityHistory).toHaveBeenCalledWith('po', 'S292');
    expect(screen.queryByRole('dialog', { name: 'PO S292' })).not.toBeInTheDocument();
  });

  test('a Viewer reads, but sees no Match now and no decisions', async () => {
    renderWithProviders(<MatchReview />, { user: VIEWER });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'S292' }));
    const panel = await screen.findByRole('dialog', { name: 'PO S292' });
    await within(panel).findByText('1219/RM/26-27');
    expect(within(panel).queryByRole('button', { name: /Use this invoice|Confirm|Reject/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Match now/ })).not.toBeInTheDocument();
  });

  test('Match now reads ROMS again and says what it found', async () => {
    api.runMatching.mockResolvedValue({ counts: { po: { linked: 690, review: 2 } }, roms: { ok: true }, summary: SUMMARY });
    renderWithProviders(<MatchReview />, { user: ACCOUNTANT });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Match now/ }));
    expect(api.runMatching).toHaveBeenCalled();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Matched: 690 linked, 2 need review'));
  });

  test('without ROMS connected it says so, in words an Admin can act on', async () => {
    api.getMatchingSummary.mockResolvedValue({ ...SUMMARY, roms: { connected: false, last_ok_at: null } });
    renderWithProviders(<MatchReview />, { user: ACCOUNTANT });
    expect(await screen.findByText(/ROMS isn't connected yet/)).toBeInTheDocument();
  });
});
