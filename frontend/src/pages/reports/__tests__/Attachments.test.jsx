import { describe, test, expect, vi, beforeEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import Attachments from '../Attachments';
import { renderWithProviders, ACCOUNTANT, VIEWER } from '../../../test/renderWithProviders';
import * as attachments from '../../../api/attachments.api';
import * as audit from '../../../api/audit.api';
import * as filesApi from '../../../api/files.api';
import { NO_FILE } from '../../../utils/highlights';
import { downloadTable } from '../../../utils/download';

vi.mock('../../../api/attachments.api', () => ({ getAttachmentMonths: vi.fn(), getAttachmentVouchers: vi.fn() }));
vi.mock('../../../api/files.api', () => ({ uploadFile: vi.fn(), fetchFile: vi.fn(), deleteFile: vi.fn() }));
vi.mock('../../../utils/download', () => ({ downloadTable: vi.fn() }));
vi.mock('../../../api/audit.api', () => ({ getEntityHistory: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const IRN = '9f2c4e7a1b3d5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8';
const MONTHS_OF_FY = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
const NAMES = { '04': 'April', '05': 'May', '06': 'June', '07': 'July', '08': 'August', '09': 'September', 10: 'October', 11: 'November', 12: 'December', '01': 'January', '02': 'February', '03': 'March' };
const empty = (month) => ({
  month, label: `${NAMES[month.slice(5)]} ${month.slice(0, 4)}`, in_copy: true, from: null, vouchers: 0, needs_attention: 0, no_narration: 0, no_file: 0, debit_paise: 0, credit_paise: 0,
});
// One tab: `filled` gives the months that have vouchers.
const tabOf = (key, label, base_type, side, filled) => {
  const months = MONTHS_OF_FY.map((m) => {
    const f = filled[m] || {};
    return {
      ...empty(m), ...f, debit_paise: side === 'credit' ? 0 : (f.amount || 0), credit_paise: side === 'debit' ? 0 : (f.amount || 0),
    };
  });
  const sum = (k) => months.reduce((a, m) => a + (m[k] || 0), 0);
  return {
    key, label, base_type, side, einvoice: !['payment', 'receipt', 'journal'].includes(key), files: key !== 'journal', number_label: { invoice: 'Invoice no', payment: 'Voucher no', receipt: 'Voucher no', dn: 'Debit Note no', cn: 'Credit Note no', journal: 'Journal no' }[key], months,
    totals: {
      vouchers: sum('vouchers'), needs_attention: sum('needs_attention'), no_narration: sum('no_narration'), no_file: sum('no_file'), debit_paise: sum('debit_paise'), credit_paise: sum('credit_paise'),
    },
  };
};
const MONTHS = {
  company_id: 2,
  companies: [{ id: 1, code: 'HR', name: 'Roymax HR', is_default: false }, { id: 2, code: 'MH', name: 'Roymax MH', is_default: true }],
  fy: 2026,
  fy_label: '2026-27',
  years: [{ fy: 2026, label: '2026-27' }],
  today: '2026-11-25',
  sync_from: '2026-04-01',
  as_of: '2026-11-25 09:00:00',
  narration: { types: null, required_from: '2026-06-08' },
  tabs: [
    tabOf('invoice', 'Invoice', 'Sales', 'credit', {
      '2026-04': { vouchers: 1, amount: 100000, needs_attention: 1, no_file: 1 },
      '2026-07': {
        vouchers: 2, amount: 2418907330, needs_attention: 1, no_file: 1, no_narration: 1,
      },
    }),
    tabOf('payment', 'Payments', 'Payment', 'debit', { '2026-07': { vouchers: 1, amount: 35000, needs_attention: 1, no_file: 1 } }),
    tabOf('receipt', 'Receipts', 'Receipt', 'credit', { '2026-07': { vouchers: 1, amount: 4148439, needs_attention: 1, no_file: 1 } }),
    tabOf('dn', 'Debit Note', 'Debit Note', 'credit', {}),
    tabOf('cn', 'Credit Note', 'Credit Note', 'debit', {}),
    tabOf('journal', 'Journal', 'Journal', 'both', { '2026-07': { vouchers: 2, amount: 8625000, needs_attention: 1, no_narration: 1 } }),
  ],
};
const row = (over) => ({
  voucher_type: 'Sales', ledgers: [over.ledger], city: null, city_from: null, pincode: null,
  einvoice: {
    read: true, irn: null, ack_no: null, ack_date: null, cancelled: false,
  },
  narration: null, narration_missing: false, has_file: false, files: [], needs_attention: false, last_change: null, ...over,
});
const JULY = {
  company_id: 2, company: 'MH', fy: 2026, tab: 'invoice', month: '2026-07', label: 'July 2026', from: null,
  counts: { all: 2, needs_attention: 1 }, totals: { vouchers: 2, amount_paise: 2418907330 }, einvoice_unread: 1, total: 2, page: 1, page_size: 10000,
  rows: [
    row({
      id: 11, guid: 'g1', number: '607/RM/26-27', date: '2026-07-05', amount_paise: 118050, party: 'ZEPTO (PUNE)', ledger: 'ZEPTO (PUNE)', city: 'Pune', city_from: 'po', pincode: '411001',
      einvoice: {
        read: true, irn: IRN, ack_no: '122633138683008', ack_date: '2026-07-05', cancelled: false,
      },
      narration_missing: true, needs_attention: true,
    }),
    row({
      id: 12, guid: 'g2', number: '608/RM/26-27', date: '2026-07-20', amount_paise: 2418789280, party: 'BLINK (MUMBAI)', ledger: 'BLINK (MUMBAI)',
      einvoice: {
        read: false, irn: null, ack_no: null, ack_date: null, cancelled: false,
      },
      narration: 'PO P1', has_file: true,
      files: [{
        id: 5, name: '608.pdf', kind: 'pdf', size: 1000, uploaded_by_name: 'Asha', uploaded_at: '2026-11-20 10:00:00',
      }],
      last_change: {
        user_name: 'Asha', at: '2026-11-20 10:00:00', action_type: 'FILE_ADD', description: 'File added — 608.pdf on Sales 608/RM/26-27',
      },
    }),
  ],
};
const PAYMENTS = {
  ...JULY, tab: 'payment', counts: { all: 1, needs_attention: 1 }, totals: { vouchers: 1, amount_paise: 35000 }, einvoice_unread: 0, total: 1,
  rows: [row({
    id: 21, guid: 'p1', number: '1543', date: '2026-07-10', voucher_type: 'Payment', amount_paise: 35000, party: 'HDFC BANK - 8412', ledger: 'Tirupati Textiles', ledgers: ['Tirupati Textiles', 'Freight Outward'], city: 'Surat', city_from: 'tally', narration_missing: true, needs_attention: true,
  })],
};

const RECEIPTS = {
  ...JULY, tab: 'receipt', counts: { all: 1, needs_attention: 1 }, totals: { vouchers: 1, amount_paise: 4148439 }, einvoice_unread: 0, total: 1,
  rows: [row({
    id: 31, guid: 'r1', number: '651', date: '2026-07-16', voucher_type: 'Receipt', amount_paise: 4148439, party: 'HDFC BANK - 8412', ledger: 'Cloud Kart CHCPO', ledgers: ['Cloud Kart CHCPO', 'Cloudkart CHMPO'], needs_attention: true,
  })],
};

const JOURNALS = {
  ...JULY, tab: 'journal', counts: { all: 2, needs_attention: 1 }, totals: { vouchers: 2, amount_paise: 8625000 }, einvoice_unread: 0, total: 2,
  rows: [
    row({
      id: 41, guid: 'j1', number: '1423', date: '2026-07-10', voucher_type: 'Journal', amount_paise: 125000, party: 'ZEPTO (PUNE)', ledger: 'ZEPTO (PUNE)', ledgers: ['TDS Receivable', 'ZEPTO (PUNE)'], debit_ledgers: ['TDS Receivable'], credit_ledgers: ['ZEPTO (PUNE)'], city: 'Pune', city_from: 'party_po', narration: 'TDS 194Q',
    }),
    row({
      id: 42, guid: 'j2', number: '1424', date: '2026-07-11', voucher_type: 'Journal', amount_paise: 8500000, party: null, ledger: 'Salary', ledgers: ['Salary', 'Salary Payable', 'PF Payable'], debit_ledgers: ['Salary'], credit_ledgers: ['Salary Payable', 'PF Payable'], narration_missing: true, needs_attention: true,
    }),
  ],
};

const monthRow = (name) => screen.getByRole('button', { name }).closest('tr');
async function openJuly(user) {
  await user.click(await screen.findByRole('button', { name: 'July 2026' }));
  return screen.findByRole('region', { name: /July 2026/ });
}

describe('Attachments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    attachments.getAttachmentMonths.mockResolvedValue(MONTHS);
    attachments.getAttachmentVouchers.mockImplementation(async (p) => ({ payment: PAYMENTS, receipt: RECEIPTS, journal: JOURNALS }[p.tab] || JULY));
    audit.getEntityHistory.mockResolvedValue([]);
  });

  test('it opens on the starred company and this year, a month per row as Tally’s Sales Register', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    await waitFor(() => expect(attachments.getAttachmentMonths).toHaveBeenCalledWith({ company_id: 'default' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Attachments');
    await screen.findByRole('button', { name: 'July 2026' });
    expect(screen.getByLabelText('Company')).toHaveValue('2');
    expect(within(screen.getByLabelText('Company')).queryByRole('option', { name: /All companies/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Financial year')).toHaveValue('2026');
    expect(screen.getByRole('tab', { name: /Invoice/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Invoice/ })).toHaveTextContent('(3)');

    const july = monthRow('July 2026');
    expect(within(july).getByText('₹2,41,89,073.30')).toBeInTheDocument(); // the Credit column
    expect(screen.queryByText(/Closing/)).not.toBeInTheDocument(); // no Closing balance column
    expect(screen.getByRole('tab', { name: /Debit Note/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Credit Note/ })).toBeInTheDocument();
    expect(within(july).getByRole('button', { name: '1 in July 2026 need attention' })).toHaveTextContent('1 no file · 1 no narration');
    expect(screen.getByText('Grand Total')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'June 2026' })).not.toBeInTheDocument(); // nothing to open
  });

  test('a tab shows its own register without asking again; payments are on the Debit side', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'July 2026' });
    await user.click(screen.getByRole('tab', { name: /Payments/ }));
    expect(within(monthRow('July 2026')).getByText('₹350.00')).toBeInTheDocument(); // the Debit column
    expect(attachments.getAttachmentMonths).toHaveBeenCalledTimes(1);
  });

  test('a month lists its vouchers: number, ledger, city, amount, e-invoice, files, narration and the last change', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    const list = await openJuly(user);
    expect(attachments.getAttachmentVouchers).toHaveBeenCalledWith({
      company_id: 2, fy: 2026, tab: 'invoice', month: '2026-07', page_size: 10000,
    });
    expect(within(list).getByRole('heading', { name: 'Invoice · July 2026' })).toBeInTheDocument();
    const heads = within(list).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['Invoice no', 'Ledger', 'City', 'Amount', 'E-Invoice (Ack No)', 'Invoice PDF', 'Narration', 'Last updated by']);

    const [r1, r2] = within(list).getAllByRole('row').slice(1);
    expect(r1).toHaveClass(NO_FILE.row); // no file: orange
    expect(r2).not.toHaveClass(NO_FILE.row);
    expect(within(r1).getByText('122633138683008')).toHaveAttribute('title', `IRN ${IRN}`);
    expect(within(r1).getByText('from ROMS')).toBeInTheDocument();
    expect(within(r1).getByText('No narration')).toBeInTheDocument(); // the yellow highlight
    expect(within(r1).getByText('No file')).toBeInTheDocument();
    expect(within(r1).queryByRole('button', { name: /Add a file/ })).not.toBeInTheDocument(); // a Viewer can't add
    expect(within(r2).getByText('Not read yet')).toBeInTheDocument();
    expect(within(r2).getByText('Yes')).toHaveAttribute('title', 'PO P1');
    expect(within(list).getByText(/e-invoice of 1 voucher here hasn’t been read yet/)).toBeInTheDocument();

    // The last change opens the voucher's history.
    await user.click(within(r2).getByRole('button', { name: /^History of Invoice 608\/RM\/26-27: last updated by Asha/ }));
    await waitFor(() => expect(audit.getEntityHistory).toHaveBeenCalledWith('tally_vouchers', 12));
  });

  test('the IRN copies with one click', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    const list = await openJuly(user);
    await user.click(within(list).getByRole('button', { name: 'Copy the IRN of Invoice 607/RM/26-27' }));
    expect(await navigator.clipboard.readText()).toBe(IRN);
    expect(toast.success).toHaveBeenCalledWith('IRN copied');
  });

  test('Payments show who was paid, with no e-invoice column', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'July 2026' });
    await user.click(screen.getByRole('tab', { name: /Payments/ }));
    const list = await openJuly(user);
    expect(within(list).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Voucher no', 'Ledger', 'City', 'Amount', 'Files', 'Narration', 'Last updated by']);
    expect(within(list).getByText('Tirupati Textiles')).toBeInTheDocument();
    expect(within(list).getByText('+1 more')).toHaveAttribute('title', 'Tirupati Textiles\nFreight Outward');
    expect(within(list).queryByText('HDFC BANK - 8412')).not.toBeInTheDocument();
  });

  test('Receipts show who paid and what was received, on the Credit side, with no e-invoice column', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'July 2026' });
    await user.click(screen.getByRole('tab', { name: /Receipts/ }));
    expect(screen.getByRole('tab', { name: /Receipts/ })).toHaveTextContent('(1)');
    expect(within(monthRow('July 2026')).getByText('₹41,484.39')).toBeInTheDocument();
    const list = await openJuly(user);
    expect(attachments.getAttachmentVouchers).toHaveBeenCalledWith(expect.objectContaining({ tab: 'receipt', month: '2026-07' }));
    expect(within(list).getByRole('heading', { name: 'Receipts · July 2026' })).toBeInTheDocument();
    expect(within(list).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Voucher no', 'Ledger', 'City', 'Amount', 'Files', 'Narration', 'Last updated by']);
    expect(within(list).getByText('Cloud Kart CHCPO')).toBeInTheDocument();
    expect(within(list).getByText('+1 more')).toHaveAttribute('title', 'Cloud Kart CHCPO\nCloudkart CHMPO');
    expect(within(list).queryByText('HDFC BANK - 8412')).not.toBeInTheDocument();
  });

  // Journals (the user, 2026-12-26): both sides' ledgers, and no attachments.
  test('Journal is the last tab: debit and credit ledgers, the amount on both sides, and nothing about files', async () => {
    renderWithProviders(<Attachments />, { user: ACCOUNTANT }); // may attach files elsewhere
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'July 2026' });
    expect(screen.getAllByRole('tab').map((t) => t.textContent.replace(/\s*\(.*/, ''))).toEqual(['Invoice', 'Payments', 'Receipts', 'Debit Note', 'Credit Note', 'Journal']);
    await user.click(screen.getByRole('tab', { name: /Journal/ }));
    expect(within(monthRow('July 2026')).getAllByText('₹86,250.00')).toHaveLength(2); // Debit and Credit
    expect(within(monthRow('July 2026')).getByRole('button', { name: '1 in July 2026 need attention' })).toHaveTextContent(/^11 no narration$/);

    const list = await openJuly(user);
    expect(attachments.getAttachmentVouchers).toHaveBeenCalledWith(expect.objectContaining({ tab: 'journal', month: '2026-07' }));
    expect(within(list).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Journal no', 'Debit ledger', 'Credit ledger', 'City', 'Amount', 'Narration', 'Last updated by']);
    const [j1, j2] = within(list).getAllByRole('row').slice(1);
    expect(within(j1).getAllByRole('cell').slice(1, 3).map((c) => c.textContent)).toEqual(['TDS Receivable', 'ZEPTO (PUNE)']);
    expect(within(j2).getAllByRole('cell').slice(1, 3).map((c) => c.textContent)).toEqual(['Salary', 'Salary Payable+1 more']);
    expect(within(j2).getByText('+1 more')).toHaveAttribute('title', 'Salary Payable\nPF Payable');
    expect(within(j2).getByText('No narration')).toBeInTheDocument();
    [j1, j2].forEach((r) => expect(r).not.toHaveClass(NO_FILE.row));
    expect(within(list).queryByText('No file')).not.toBeInTheDocument(); // nor in the legend
    expect(within(list).queryByRole('button', { name: /Add a file|Take a photo/ })).not.toBeInTheDocument();
    expect(within(list).getAllByRole('checkbox')).toHaveLength(1); // "Needs attention only", no ticks

    // Search finds a ledger on either side.
    await user.type(screen.getByLabelText('Search'), 'pf payable{Enter}');
    await waitFor(() => expect(within(list).getAllByRole('row')).toHaveLength(2));
    expect(within(list).getByText('1424')).toBeInTheDocument();
  });

  test('the Journal download has both ledger columns and no Files', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'July 2026' });
    await user.click(screen.getByRole('tab', { name: /Journal/ }));
    await openJuly(user);
    await user.click(await screen.findByRole('button', { name: /Download Excel/ }));
    const [name, columns, rows] = downloadTable.mock.calls[0];
    expect(name).toBe('rams-attachments-journal-2026-07');
    expect(columns.map(([label]) => label)).toEqual(['Journal no', 'Date', 'Type', 'Debit ledger', 'Credit ledger', 'City', 'PIN', 'Amount', 'Narration', 'Last updated by', 'Last updated at']);
    expect(columns.slice(3, 5).map(([, get]) => get(rows[1]))).toEqual(['Salary', 'Salary Payable; PF Payable']);
  });

  test('an Accountant adds the file on an orange row', async () => {
    renderWithProviders(<Attachments />, { user: ACCOUNTANT });
    const user = userEvent.setup();
    const list = await openJuly(user);
    await user.click(within(list).getByRole('button', { name: 'Add a file to Invoice 607/RM/26-27' }));
    const dialog = await screen.findByRole('dialog', { name: 'Files — Invoice 607/RM/26-27' });
    expect(within(dialog).getByText(/ZEPTO \(PUNE\) · MH/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Choose files/ })).toBeInTheDocument();
  });

  test('“Needs attention only” narrows the month; All months goes back', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    const list = await openJuly(user);
    expect(within(list).getAllByRole('row')).toHaveLength(3);
    await user.click(within(list).getByRole('checkbox', { name: 'Needs attention only' }));
    expect(within(list).getAllByRole('row')).toHaveLength(2);
    expect(within(list).getByText('607/RM/26-27')).toBeInTheDocument();
    expect(attachments.getAttachmentVouchers).toHaveBeenCalledTimes(1); // filtered here, not asked again
    await user.click(within(list).getByRole('button', { name: /All months/ }));
    expect(await screen.findByText('Grand Total')).toBeInTheDocument();
  });

  // One bill for several vouchers (the user, 2026-12-16): tick them, add it once.
  test('an Accountant ticks vouchers sharing a bill and adds it once for all of them', async () => {
    filesApi.uploadFile.mockResolvedValue({
      id: 70, voucher_guid: 'g1', name: 'common bill.pdf', kind: 'pdf', size: 9, also: { added: [{ voucher_guid: 'g2', id: 71 }], skipped: [] },
    });
    renderWithProviders(<Attachments />, { user: ACCOUNTANT });
    const user = userEvent.setup();
    const list = await openJuly(user);
    expect(within(list).queryByRole('region', { name: 'Ticked vouchers' })).not.toBeInTheDocument();

    await user.click(within(list).getByRole('checkbox', { name: 'Tick Invoice 607/RM/26-27' }));
    const bar = within(list).getByRole('region', { name: 'Ticked vouchers' });
    expect(bar).toHaveTextContent('1 selected: Invoice 607/RM/26-27 · tick the other vouchers that share this bill');
    expect(within(bar).getByRole('button', { name: /Upload one file for all/ })).toBeDisabled(); // it takes two

    await user.click(within(list).getByRole('checkbox', { name: 'Tick Invoice 608/RM/26-27' }));
    expect(bar).toHaveTextContent('2 selected: Invoice 607/RM/26-27, Invoice 608/RM/26-27');
    expect(within(list).getByRole('checkbox', { name: 'Tick every voucher on this page' })).toBeChecked();
    await user.click(within(bar).getByRole('button', { name: /Upload one file for all/ }));

    const dialog = await screen.findByRole('dialog', { name: 'One file for 2 vouchers' });
    expect(within(within(dialog).getByRole('list', { name: 'Vouchers it goes on' })).getAllByRole('listitem').map((li) => li.textContent))
      .toEqual([expect.stringContaining('Invoice 607/RM/26-27'), expect.stringContaining('Invoice 608/RM/26-27')]);
    await user.upload(within(dialog).getByLabelText('Choose files to add'), new File(['%PDF-1.4 bill'], 'common bill.pdf', { type: 'application/pdf' }));

    await waitFor(() => expect(filesApi.uploadFile).toHaveBeenCalledWith(expect.objectContaining({
      companyId: 2, voucherGuid: 'g1', also: ['g2'], name: 'common bill.pdf',
    }), expect.any(Function)));
    expect(toast.success).toHaveBeenCalledWith('Added common bill.pdf — on 2 vouchers');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'One file for 2 vouchers' })).not.toBeInTheDocument());
    expect(attachments.getAttachmentVouchers).toHaveBeenCalledTimes(2); // the month reloads
    expect(within(list).queryByRole('region', { name: 'Ticked vouchers' })).not.toBeInTheDocument(); // ticks cleared
  });

  test('ticks belong to the month on screen: Clear, or leaving the month, clears them', async () => {
    renderWithProviders(<Attachments />, { user: ACCOUNTANT });
    const user = userEvent.setup();
    let list = await openJuly(user);
    await user.click(within(list).getByRole('checkbox', { name: 'Tick every voucher on this page' }));
    expect(within(list).getByRole('region', { name: 'Ticked vouchers' })).toHaveTextContent('2 selected');
    await user.click(within(list).getByRole('button', { name: /Clear/ }));
    expect(within(list).queryByRole('region', { name: 'Ticked vouchers' })).not.toBeInTheDocument();
    await user.click(within(list).getByRole('checkbox', { name: 'Tick Invoice 607/RM/26-27' }));
    await user.click(within(list).getByRole('button', { name: /All months/ }));
    list = await openJuly(user);
    expect(within(list).getByRole('checkbox', { name: 'Tick Invoice 607/RM/26-27' })).not.toBeChecked();
  });

  test('the camera beside Upload opens the row’s files with the camera on', async () => {
    navigator.mediaDevices = { getUserMedia: vi.fn(() => new Promise(() => {})) };
    try {
      renderWithProviders(<Attachments />, { user: ACCOUNTANT });
      const user = userEvent.setup();
      const list = await openJuly(user);
      await user.click(within(list).getByRole('button', { name: 'Take a photo of the bill for Invoice 607/RM/26-27' }));
      expect(await screen.findByRole('dialog', { name: 'Files — Invoice 607/RM/26-27' })).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Take a photo — Invoice 607/RM/26-27' })).toBeInTheDocument();
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled();
    } finally { delete navigator.mediaDevices; }
  });

  test('a month’s “needs attention” opens just those', async () => {
    renderWithProviders(<Attachments />, { user: VIEWER });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '1 in July 2026 need attention' }));
    const list = await screen.findByRole('region', { name: /July 2026/ });
    expect(within(list).getByRole('checkbox', { name: 'Needs attention only' })).toBeChecked();
    await waitFor(() => expect(within(list).getAllByRole('row')).toHaveLength(2));
  });
});
