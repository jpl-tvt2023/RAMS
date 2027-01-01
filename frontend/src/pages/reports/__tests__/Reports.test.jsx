import { describe, test, expect, vi, beforeEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Routes, Route } from 'react-router-dom';
import BillsReceivable from '../BillsReceivable';
import Invoices from '../Invoices';
import Receivables from '../Receivables';
import Exceptions from '../Exceptions';
import SyncHealth from '../SyncHealth';
import { renderWithProviders, ACCOUNTANT, VIEWER } from '../../../test/renderWithProviders';
import toast from 'react-hot-toast';
import * as reports from '../../../api/reports.api';
import * as sync from '../../../api/sync.api';
import { downloadXlsx } from '../../../utils/xlsx';
import { NO_FILE } from '../../../utils/highlights';

vi.mock('../../../api/reports.api', () => ({
  getBillsReceivable: vi.fn(), getInvoices: vi.fn(), getNotes: vi.fn(), getTransfers: vi.fn(), getReceivables: vi.fn(), getExceptions: vi.fn(),
  getReportSettings: vi.fn(), updateReportSettings: vi.fn(), updateTerms: vi.fn(),
}));
vi.mock('../../../api/sync.api', () => ({ getSyncStatus: vi.fn(), getSyncRuns: vi.fn(), syncNow: vi.fn() }));
vi.mock('../../../api/audit.api', () => ({ getEntityHistory: vi.fn().mockResolvedValue([]) }));
vi.mock('../../../api/files.api', () => ({ uploadFile: vi.fn(), fetchFile: vi.fn(), deleteFile: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../utils/xlsx', async (importOriginal) => ({ ...(await importOriginal()), downloadXlsx: vi.fn() }));

const COMPANIES = [{ id: 2, code: 'MH', name: 'Roymax MH' }];
const INVOICE = {
  guid: 'g607', company_id: 2, company: 'MH', number: '607/RM/26-27', date: '2026-07-01', party: 'BLINK COMMERCE PVT LTD(LUCKNOW L4)',
  vendor: 'Blinkit', vendor_from: 'po', pos: ['B002'], total_paise: 12988395, taxable_paise: 12369900, gst_paise: 618495, received_paise: 0,
  credit_notes_paise: 39800, tds_paise: 0, adjustments_paise: 0, outstanding_paise: 12948595, due_date: '2026-07-31', overdue_days: 67, status: 'overdue',
};
const row = (over) => ({
  vendor: 'Blinkit', company_id: 2, company: 'MH', invoices: 133, open_invoices: 120, invoiced_paise: 2769586900, received_paise: 0, credit_notes_paise: 231843300,
  tds_paise: 0, adjustments_paise: -26341600, outstanding_paise: 2537743600, overdue_paise: 2198604100, d0_30_paise: 0, d31_60_paise: 0, d61_90_paise: 0,
  d90_plus_paise: 2537743600, unallocated_paise: 0, net_outstanding_paise: 2537743600, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  reports.getInvoices.mockResolvedValue({
    rows: [INVOICE], total: 1, page: 1, page_size: 50, companies: COMPANIES, vendors: ['Blinkit', 'Zepto'],
    totals: { invoices: 1, total_paise: 12988395, outstanding_paise: 12948595, overdue_paise: 12948595 },
  });
  reports.getReceivables.mockResolvedValue({
    rows: [row(), row({ vendor: null, invoices: 55, unallocated_paise: 1707771600, net_outstanding_paise: 2537743600 - 1707771600 })],
    totals: row({ vendor: null }),
    buckets: [{ key: 'd0_30', label: '0–30 days' }, { key: 'd31_60', label: '31–60 days' }, { key: 'd61_90', label: '61–90 days' }, { key: 'd90_plus', label: '90+ days' }],
    as_of: '2026-10-06',
    companies: COMPANIES,
  });
  reports.getReportSettings.mockResolvedValue({
    settings: { default_credit_days: 30, exception_days: 15 },
    terms: [{ vendor: 'Blinkit', credit_days: null }, { vendor: 'Scootsy', credit_days: 5 }],
  });
});

const DEBTOR = {
  guid: 'g607', company_id: 2, company: 'MH', number: '607/RM/26-27', date: '2026-07-01', party: 'BLINK COMMERCE PVT LTD(LUCKNOW L4)',
  vendor: 'Blinkit', pos: ['B002'], vendor_pos: ['4500123456'], total_paise: 12988395, credit_notes_paise: 39800,
  credit_notes: [{ guid: 'cn1', number: 'CN/1501', date: '2026-07-20', voucher_type: 'Credit Note', amount_paise: 39800, rtv_no: 'RTV-77' }],
  outstanding_paise: 12948595, status: 'overdue', due_date: '2026-07-31', overdue_days: 67,
};

describe('Bills Receivable', () => {
  beforeEach(() => {
    sessionStorage.clear();
    reports.getBillsReceivable.mockResolvedValue({
      rows: [DEBTOR, { ...DEBTOR, guid: 'g6', number: '6/RM/26-27', pos: [], vendor_pos: [], credit_notes: [], credit_notes_paise: 0, vendor: null }],
      total: 2, page: 1, page_size: 50, companies: [...COMPANIES, { id: 3, code: 'HR', name: 'Roymax HR' }], company_id: 2,
      tabs: [{ vendor: 'Amazon', count: 0 }, { vendor: 'Blinkit', count: 1 }], all: 2, unknown: 1,
      totals: { invoices: 2, total_paise: 25976790, credit_notes_paise: 39800, outstanding_paise: 25897190, overdue_paise: 25897190 },
    });
  });

  test('each invoice shows its Tally narration; a missing one is highlighted', async () => {
    reports.getBillsReceivable.mockResolvedValue({
      rows: [
        { ...DEBTOR, narration: 'PO 4500123456' },
        {
          ...DEBTOR, guid: 'g6', number: '6/RM/26-27', narration: null, narration_missing: true, credit_notes: [], credit_notes_paise: 0,
        },
      ],
      total: 2, page: 1, page_size: 50, companies: COMPANIES, company_id: 2, tabs: [], all: 2, unknown: 0,
      totals: { invoices: 2, total_paise: 0, credit_notes_paise: 0, outstanding_paise: 0, overdue_paise: 0 },
    });
    renderWithProviders(<BillsReceivable />, { user: VIEWER });
    expect(await screen.findByText('PO 4500123456')).toBeInTheDocument();
    expect(within(screen.getByText('6/RM/26-27').closest('tr')).getByText('No narration')).toBeInTheDocument();
  });

  test('opens on the default company; each invoice with its internal and vendor PO numbers, amount, CN and outstanding', async () => {
    renderWithProviders(<BillsReceivable />, { user: VIEWER });
    expect(await screen.findAllByText('607/RM/26-27')).not.toHaveLength(0);
    expect(reports.getBillsReceivable).toHaveBeenCalledWith(expect.objectContaining({ company_id: 'default', page: 1 }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Bills Receivable');
    expect(screen.getByLabelText('Company')).toHaveValue('2');
    expect(screen.getByRole('columnheader', { name: 'Internal PO no' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Vendor PO no' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'B002' })).toHaveAttribute('href', '/matching');
    expect(screen.getByText('4500123456')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,29,883.95').length).toBeGreaterThan(0);
    expect(screen.getAllByText('67 days overdue').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'All (2)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Amazon (0)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Not known (1)' })).toBeInTheDocument();
  });

  test('an invoice from before ROMS went live says so in its PO column, instead of a dash', async () => {
    reports.getBillsReceivable.mockResolvedValue({
      rows: [
        { ...DEBTOR, guid: 'g7', number: '7/RM/26-27', date: '2026-04-10', pos: [], vendor_pos: [], before_matching: true },
        { ...DEBTOR, guid: 'g8', number: '8/RM/26-27', pos: [], vendor_pos: [], before_matching: false },
      ],
      total: 2, page: 1, page_size: 50, companies: COMPANIES, company_id: 2, tabs: [], all: 2, unknown: 0, match_from: '2026-06-08',
      totals: { invoices: 2, total_paise: 0, credit_notes_paise: 0, outstanding_paise: 0, overdue_paise: 0 },
    });
    renderWithProviders(<BillsReceivable />, { user: VIEWER });
    const before = within((await screen.findByText('7/RM/26-27')).closest('tr')).getByText('Before ROMS');
    expect(before).toHaveAttribute('title', expect.stringContaining('8 Jun 2026'));
    expect(within(screen.getByText('8/RM/26-27').closest('tr')).queryByText('Before ROMS')).not.toBeInTheDocument();
  });

  test('a marketplace tab and the status dropdown filter', async () => {
    renderWithProviders(<BillsReceivable />, { user: VIEWER });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Blinkit (1)' }));
    await waitFor(() => expect(reports.getBillsReceivable).toHaveBeenLastCalledWith(expect.objectContaining({ vendor: 'Blinkit', page: 1 })));
    await user.selectOptions(screen.getByLabelText('Status'), 'Overdue');
    await waitFor(() => expect(reports.getBillsReceivable).toHaveBeenLastCalledWith(expect.objectContaining({ vendor: 'Blinkit', status: 'overdue' })));
    await user.selectOptions(screen.getByLabelText('Company'), 'All companies (consolidated)');
    await waitFor(() => expect(reports.getBillsReceivable).toHaveBeenLastCalledWith(expect.not.objectContaining({ company_id: expect.anything() })));
  });

  test('an invoice’s files, added on Party Statements, can be viewed here but not changed', async () => {
    const scan = {
      id: 5, name: 'invoice 607.pdf', kind: 'pdf', size: 90000, uploaded_by_name: 'Asha', uploaded_at: '2026-11-02 09:00:00',
    };
    reports.getBillsReceivable.mockResolvedValue({
      rows: [{ ...DEBTOR, files: [scan] }, { ...DEBTOR, guid: 'g6', number: '6/RM/26-27', files: [] }],
      total: 2, page: 1, page_size: 50, companies: COMPANIES, company_id: 2, tabs: [], all: 2, unknown: 0,
      totals: { invoices: 2, total_paise: 0, credit_notes_paise: 0, outstanding_paise: 0, overdue_paise: 0 },
    });
    renderWithProviders(<BillsReceivable />, { user: ACCOUNTANT });
    const user = userEvent.setup();
    expect(await screen.findByRole('columnheader', { name: 'Files' })).toBeInTheDocument();
    expect(within(screen.getByText('6/RM/26-27').closest('tr')).queryByRole('button', { name: /^Files on/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Files on 607/RM/26-27' }));
    const dialog = screen.getByRole('dialog', { name: 'Files — Invoice 607/RM/26-27' });
    expect(within(dialog).getByText('invoice 607.pdf')).toBeInTheDocument();
    expect(within(dialog).getByText(/Files are added on Party Statements or Attachments/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'View invoice 607.pdf' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Choose files/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
  });

  describe('a DN or CN without a file', () => {
    const PDF = {
      id: 7, name: 'CN 1502.pdf', kind: 'pdf', size: 90000, uploaded_by_name: 'Asha', uploaded_at: '2026-11-02 09:00:00',
    };
    // A Zepto invoice (its party is on Party Statements) with one CN filed and one not,
    // and a Blinkit invoice (not on Party Statements) whose CN has no file either.
    const ZEPTO = {
      ...DEBTOR,
      guid: 'g700', number: '700/RM/26-27', party: 'ZEPTO PRIVATE LIMITED ( PUNE ) - Dark Store', vendor: 'Zepto', files: [],
      ledger: { guid: 'Z1', vendor: 'Zepto' },
      credit_notes: [
        { ...DEBTOR.credit_notes[0], files: [] },
        {
          guid: 'cn2', number: 'CN/1502', date: '2026-07-25', voucher_type: 'Credit Note', amount_paise: 10000, rtv_no: null, files: [PDF],
        },
      ],
      notes_without_file: 1,
    };
    const BLINKIT = {
      ...DEBTOR, files: [], ledger: null, credit_notes: [{ ...DEBTOR.credit_notes[0], files: [] }], notes_without_file: 0,
    };
    const page = (rows) => ({
      rows, total: rows.length, page: 1, page_size: 50, companies: COMPANIES, company_id: 2, tabs: [], all: rows.length, unknown: 0, sync_from: '2026-06-08',
      totals: { invoices: rows.length, total_paise: 0, credit_notes_paise: 0, outstanding_paise: 0, overdue_paise: 0 },
    });
    const rowOf = (number) => screen.getByText(number).closest('tr');

    beforeEach(() => { reports.getBillsReceivable.mockResolvedValue(page([ZEPTO, BLINKIT])); });

    test('the invoice is orange and says how many; one not on Party Statements never is', async () => {
      renderWithProviders(<BillsReceivable />, { user: VIEWER });
      await screen.findByText('700/RM/26-27');
      expect(rowOf('700/RM/26-27')).toHaveClass(NO_FILE.row);
      expect(within(rowOf('700/RM/26-27')).getByText('1 without a file')).toBeInTheDocument();
      expect(rowOf('607/RM/26-27')).not.toHaveClass(NO_FILE.row);
      expect(within(rowOf('607/RM/26-27')).queryByText(/without a file/)).not.toBeInTheDocument();
      expect(screen.getByRole('note', { name: 'What the colours mean' })).toHaveTextContent('No file');
    });

    test('no orange row, no legend', async () => {
      reports.getBillsReceivable.mockResolvedValue(page([BLINKIT]));
      renderWithProviders(<BillsReceivable />, { user: VIEWER });
      await screen.findByText('607/RM/26-27');
      expect(screen.queryByRole('note', { name: 'What the colours mean' })).not.toBeInTheDocument();
    });

    test('the CN popup says which note has no file, and opens the files of one that has', async () => {
      renderWithProviders(<BillsReceivable />, { user: VIEWER });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Credit notes on 700/RM/26-27' }));
      const dialog = screen.getByRole('dialog', { name: 'Credit notes — 700/RM/26-27' });
      const bare = within(dialog).getByText('CN/1501').closest('tr');
      expect(bare).toHaveClass(NO_FILE.row);
      expect(within(bare).getByText('No file')).toBeInTheDocument();
      expect(within(bare).getByRole('button', { name: 'Add it on Party Statements' })).toBeInTheDocument();
      const filed = within(dialog).getByText('CN/1502').closest('tr');
      expect(filed).not.toHaveClass(NO_FILE.row);
      await user.click(within(filed).getByRole('button', { name: 'Files on Credit Note CN/1502' }));
      const files = screen.getByRole('dialog', { name: 'Files — Credit Note CN/1502' });
      expect(within(files).getByText('CN 1502.pdf')).toBeInTheDocument();
      expect(within(files).queryByRole('button', { name: /Choose files/ })).not.toBeInTheDocument();
    });

    test('a Blinkit note without a file is not flagged in the popup', async () => {
      renderWithProviders(<BillsReceivable />, { user: VIEWER });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Credit notes on 607/RM/26-27' }));
      const dialog = screen.getByRole('dialog', { name: 'Credit notes — 607/RM/26-27' });
      expect(within(dialog).getByText('CN/1501').closest('tr')).not.toHaveClass(NO_FILE.row);
      expect(within(dialog).queryByText('No file')).not.toBeInTheDocument();
    });

    test('“Add it on Party Statements” opens that party there, from the note’s date, showing the rows without a file', async () => {
      renderWithProviders(
        <Routes>
          <Route path="/reports/bills-receivable" element={<BillsReceivable />} />
          <Route path="/reports/party-statements" element={<p>Party Statements page</p>} />
        </Routes>,
        { user: VIEWER, route: '/reports/bills-receivable' },
      );
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Credit notes on 700/RM/26-27' }));
      await user.click(screen.getByRole('button', { name: 'Add it on Party Statements' }));
      expect(screen.getByText('Party Statements page')).toBeInTheDocument();
      expect(JSON.parse(sessionStorage.getItem('rams:statements.filters:v1'))).toMatchObject({
        company: '2', vendor: 'Zepto', states: 'all', parties: ['2:Z1'], from: '2026-07-20', to: '', open: '2:Z1', nofile: true,
      });
    });

    test('without “See Party Statements” the note still says No file, with no link', async () => {
      renderWithProviders(<BillsReceivable />, { user: { ...VIEWER, permissions: VIEWER.permissions.filter((k) => k !== 'statements.view') } });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Credit notes on 700/RM/26-27' }));
      const dialog = screen.getByRole('dialog', { name: 'Credit notes — 700/RM/26-27' });
      expect(within(dialog).getByText('No file')).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'Add it on Party Statements' })).not.toBeInTheDocument();
    });

    test('the Excel download lists the notes without a file; there is no CSV', async () => {
      renderWithProviders(<BillsReceivable />, { user: VIEWER });
      const user = userEvent.setup();
      await screen.findByText('700/RM/26-27');
      expect(screen.queryByRole('button', { name: /Download CSV/ })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Download Excel/ }));
      await waitFor(() => expect(downloadXlsx).toHaveBeenCalled());
      const [name, columns, rows] = downloadXlsx.mock.calls[0];
      expect(name).toBe('rams-bills-receivable.xlsx');
      const col = columns.find(([h]) => h === 'CN without a file');
      expect(rows.map((r) => col[1](r))).toEqual(['CN/1501', '']);
    });
  });

  test('clicking a CN amount opens each credit note’s details', async () => {
    renderWithProviders(<BillsReceivable />, { user: VIEWER });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Credit notes on 607/RM/26-27' }));
    const dialog = screen.getByRole('dialog', { name: 'Credit notes — 607/RM/26-27' });
    expect(within(dialog).getByText('CN/1501')).toBeInTheDocument();
    expect(within(dialog).getByText('RTV-77')).toBeInTheDocument();
    expect(within(dialog).getByText('₹398.00')).toBeInTheDocument();
    expect(within(dialog).getByText('20 Jul 2026')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Credit notes on 6/RM/26-27' })).not.toBeInTheDocument();
  });
});

describe('Invoices', () => {
  test('each invoice with its PO, what settled it and what is owed; the tabs filter', async () => {
    renderWithProviders(<Invoices />, { user: VIEWER });
    expect(await screen.findByText('607/RM/26-27')).toBeInTheDocument();
    expect(screen.getByText('B002')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,29,485.95').length).toBeGreaterThan(0);
    expect(screen.getByText('67 days past 31 Jul 2026')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'No PO' }));
    await waitFor(() => expect(reports.getInvoices).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'no_po', page: 1 })));
  });
});

describe('Receivables', () => {
  test('per marketplace, with money received on account and net outstanding', async () => {
    renderWithProviders(<Receivables />, { user: VIEWER });
    expect(await screen.findByText('Not known')).toBeInTheDocument();
    expect(screen.getAllByText('₹1,70,77,716').length).toBeGreaterThan(0);
    expect(await screen.findByLabelText('Exception days')).toBeDisabled();
    expect(screen.queryByLabelText('Scootsy credit days')).not.toBeInTheDocument(); // on Admin → Credit terms now
  });

  test('an Accountant sets the exception days here; the credit days are on Admin → Credit terms', async () => {
    reports.updateReportSettings.mockResolvedValue({ settings: { default_credit_days: 30, exception_days: 20 }, terms: [] });
    renderWithProviders(<Receivables />, { user: ACCOUNTANT });
    const user = userEvent.setup();
    const days = await screen.findByLabelText('Exception days');
    await user.clear(days);
    await user.type(days, '20');
    await user.tab();
    expect(reports.updateReportSettings).toHaveBeenCalledWith({ exception_days: 20 });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Saved'));
    expect(screen.getByRole('link', { name: 'Admin → Credit terms' })).toHaveAttribute('href', '/admin/credit-terms');
  });
});

describe('Exceptions', () => {
  test('each kind with its count; opening one lists them and says where to fix it', async () => {
    reports.getExceptions.mockResolvedValue({
      exception_days: 15, as_of: '2026-10-06', companies: COMPANIES,
      categories: [
        { code: 'bill_not_in_tally', count: 0, rows: [] },
        { code: 'invoice_no_po', count: 1, rows: [{ company: 'MH', number: '6', date: '2026-07-02', party: 'ROYMAX', vendor: null, total_paise: 98983, age_days: 96 }] },
        { code: 'conflict', count: 1, rows: [{ kind: 'po', id: 'S292', po_id: 'S292', reason: 'autofill_differs', params: { typed: '1819', number: '1219/RM/26-27' } }] },
        { code: 'ambiguous', count: 0, rows: [] },
        { code: 'rtv_no_cn', count: 0, rows: [] },
        { code: 'autofill_refused', count: 0, rows: [] },
      ],
    });
    renderWithProviders(<Exceptions />, { user: VIEWER });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /ROMS and Tally disagree/ }));
    expect(screen.getByText(/ROMS has 1819, Tally says 1219\/RM\/26-27/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Match review' })).toHaveAttribute('href', '/matching');
    expect(screen.getByRole('button', { name: /Bill No or CN No in ROMS, not found in Tally/ })).toBeDisabled();
  });
});

describe('Sync health', () => {
  const STATUS = {
    sync_from: '2026-06-08',
    connector: {
      name: 'Office PC', version: '0.5.0', last_seen_at: '2026-10-06 15:00:00', online: true, tally: { reachable: true, educational: false }, activity: { state: 'idle' }, last_error: null,
    },
    companies: [{
      id: 2, name: 'Roymax MH', code: 'MH', vouchers: 3775, loaded_in_tally: true, pending: false, sync: { backfillDone: true },
      last_run: { kind: 'heavy', status: 'ok', started_at: '2026-10-06 13:45:28', finished_at: '2026-10-06 13:45:55', errors: [] },
    }],
  };

  beforeEach(() => {
    sync.getSyncStatus.mockResolvedValue(STATUS);
    sync.getSyncRuns.mockResolvedValue({
      rows: [{ id: 5, company: 'MH', kind: 'heavy', status: 'ok', started_at: '2026-10-06 13:45:28', vouchers_upserted: 0, vouchers_deleted: 0, errors: [] }], total: 1, waiting: [],
    });
  });

  test('Sync now asks the Connector, for whoever holds "Sync now"', async () => {
    sync.syncNow.mockResolvedValue({ requested: [2], message: 'The Connector syncs MH at its next check-in (within a minute or two)' });
    renderWithProviders(<SyncHealth />, { user: ACCOUNTANT });
    expect(await screen.findByText('Connector online')).toBeInTheDocument();
    const user = userEvent.setup();
    const mh = screen.getAllByRole('row').find((r) => within(r).queryByText('Roymax MH'));
    await user.click(within(mh).getByRole('button', { name: /Sync now/ }));
    expect(sync.syncNow).toHaveBeenCalledWith(2);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The Connector syncs MH at its next check-in (within a minute or two)'));
  });

  test('a Viewer sees it but cannot Sync now', async () => {
    renderWithProviders(<SyncHealth />, { user: VIEWER });
    expect(await screen.findByText('Up to date')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sync now/ })).not.toBeInTheDocument();
  });

  test('TallyPrime not open yet is a purple badge, and an older Connector’s "nothing is listening" is not shown as an error', async () => {
    sync.getSyncStatus.mockResolvedValue({
      ...STATUS,
      connector: {
        ...STATUS.connector,
        version: '0.8.0',
        tally: { reachable: false, message: 'Nothing is listening on 127.0.0.1:9000.' },
        last_error: 'Tally: Nothing is listening on 127.0.0.1:9000.',
      },
      companies: [{ ...STATUS.companies[0], loaded_in_tally: false }],
    });
    renderWithProviders(<SyncHealth />, { user: VIEWER });
    const badge = await screen.findByText('TallyPrime not open yet');
    expect(badge).toHaveClass('bg-purple-100');
    expect(screen.queryByText('Tally not answering')).not.toBeInTheDocument();
    expect(screen.queryByText(/Last error/)).not.toBeInTheDocument();
    expect(screen.getByText('Not open in Tally')).toHaveClass('text-gray-500');
  });
});
