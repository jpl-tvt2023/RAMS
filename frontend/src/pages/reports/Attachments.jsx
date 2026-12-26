import { useState } from 'react';
import toast from 'react-hot-toast';
import ReportFrame, { selectCls } from '../../components/reports/ReportFrame';
import MonthTable from '../../components/attachments/MonthTable';
import MonthVouchers from '../../components/attachments/MonthVouchers';
import FilesDialog from '../../components/files/FilesDialog';
import CommonFilesDialog from '../../components/files/CommonFilesDialog';
import { loadPersistedPageSize, persistPageSize } from '../../components/ui/Pagination';
import { getAttachmentMonths, getAttachmentVouchers } from '../../api/attachments.api';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { useSessionState } from '../../hooks/useSessionState';
import { useAuth } from '../../context/AuthContext';
import { PERM } from '../../utils/roles';
import { formatDay } from '../../utils/formatters';
import { downloadTable } from '../../utils/download';
import { narrationForFile } from '../../utils/highlights';
import { ATTACHMENTS_KEY as KEY, ATTACHMENTS_DEFAULTS as DEFAULTS } from '../../utils/attachmentLinks';

// Tally Reports -> Attachments (/reports/attachments): a company's invoices,
// payments, receipts, debit and credit notes and journals in a financial year, a tab each, the way
// Tally's voucher registers show them -- month by month with the Debit or
// Credit, and how many need attention (no file, or no narration where the
// narration check wants one). A month opens its vouchers:
// number, ledger, city, amount, e-invoice, the invoice PDF and other files,
// narration and the last change made in RAMS. Journals show the ledgers debited
// and credited, and take no files here (the user, 2026-12-26). It opens on the starred company
// and this financial year. A month is loaded whole (a few hundred vouchers at
// most), so "Needs attention only" and the search work without asking again.
// Whoever may attach files ticks the vouchers of a month that share one bill
// and adds it once for all of them (CommonFilesDialog), or photographs a
// row's bill with the camera beside its Upload (the user, 2026-12-16). The
// ticks belong to the month and tab on screen: changing either clears them.
const STATIC_TABS = [
  { key: 'invoice', label: 'Invoice' }, { key: 'payment', label: 'Payments' }, { key: 'receipt', label: 'Receipts' }, { key: 'dn', label: 'Debit Note' }, { key: 'cn', label: 'Credit Note' }, { key: 'journal', label: 'Journal' },
];
const ALL = 10000;
const matches = (q, r) => {
  const s = String(q || '').trim().toLowerCase();
  return !s || [r.number, ...r.ledgers, r.party, r.city, r.einvoice.ack_no, r.einvoice.irn]
    .some((v) => v != null && String(v).toLowerCase().includes(s));
};

export default function Attachments() {
  const { can } = useAuth();
  const [pick, setPick] = useSessionState(KEY, DEFAULTS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => loadPersistedPageSize('attachments', 50));
  const [filesOf, setFilesOf] = useState(null); // { guid, camera }
  const [selected, setSelected] = useState(() => new Set()); // ticked guids
  const [common, setCommon] = useState(null); // { rows, camera }: one file for the ticked vouchers
  const set = (patch) => {
    setPick((p) => ({ ...p, ...patch }));
    setPage(1);
    if (['tab', 'month', 'company_id', 'fy'].some((k) => k in patch)) setSelected(new Set());
  };
  const tick = (guids, on) => setSelected((had) => {
    const next = new Set(had);
    guids.forEach((g) => (on ? next.add(g) : next.delete(g)));
    return next;
  });

  const months = useKeyedLoad(getAttachmentMonths, { company_id: pick.company_id, fy: pick.fy });
  const m = months.last;
  const tabs = m?.tabs || STATIC_TABS;
  const tab = tabs.find((t) => t.key === pick.tab) || tabs[0];
  // A month opens only once the page knows the company and year it is in.
  const open = Boolean(pick.month && m);
  const vouchers = useKeyedLoad(
    open ? getAttachmentVouchers : noVouchers,
    open ? {
      company_id: m.company_id, fy: m.fy, tab: tab.key, month: pick.month, page_size: ALL,
    } : {},
  );
  const v = vouchers.data;
  const list = (v?.rows || []).filter((r) => (!pick.only || r.needs_attention) && matches(pick.q, r));
  const rows = list.slice((page - 1) * pageSize, page * pageSize);
  const fileRow = filesOf && (v?.rows || vouchers.last?.rows || []).find((r) => r.guid === filesOf.guid);
  const canFiles = can(PERM.STATEMENTS_FILES);
  const selectedRows = (v?.rows || []).filter((r) => selected.has(r.guid));
  const what = (r) => `${tab.key === 'invoice' ? 'Invoice' : r.voucher_type} ${r.number || ''}`.trim();

  const reload = () => { months.reload(); vouchers.reload(); };
  const download = () => {
    downloadTable(`rams-attachments-${tab.key}-${pick.month}`, [
      [tab.number_label || 'No', (r) => r.number], ['Date', (r) => r.date], ['Type', (r) => r.voucher_type],
      ...(tab.side === 'both'
        ? [['Debit ledger', (r) => r.debit_ledgers.join('; ')], ['Credit ledger', (r) => r.credit_ledgers.join('; ')]]
        : [['Ledger', (r) => r.ledgers.join('; ')]]),
      ['City', (r) => r.city || ''], ['PIN', (r) => r.pincode || ''], ['Amount', (r) => r.amount_paise, 'money'],
      ...(tab.einvoice ? [['Ack No', (r) => r.einvoice.ack_no || ''], ['Ack date', (r) => r.einvoice.ack_date || ''], ['IRN', (r) => r.einvoice.irn || '']] : []),
      ...(tab.files === false ? [] : [['Files', (r) => r.files.map((f) => f.name).join('; ')]]), ['Narration', narrationForFile],
      ['Last updated by', (r) => r.last_change?.user_name || ''], ['Last updated at', (r) => r.last_change?.at || ''],
    ], list);
  };

  return (
    <ReportFrame
      title="Attachments"
      help="attachments"
      intro="Each month’s invoices, payments, receipts, debit and credit notes and journals, as Tally’s registers show them, with what each still needs: its document (journals need none) and its narration. Everything is read from Tally; nothing here changes Tally."
      companies={m?.companies || []}
      companyId={String(m?.company_id ?? '')}
      onCompany={(id) => set({ company_id: id, month: '' })}
      allCompanies={false}
      filtersFirst
      search={open ? pick.q : undefined}
      onSearch={open ? (q) => set({ q }) : undefined}
      searchHint="Number, ledger, city or Ack No"
      onDownload={open && v ? () => { try { download(); } catch { toast.error('The download failed'); } } : undefined}
      filters={(
        <select aria-label="Financial year" value={String(m?.fy ?? '')} onChange={(e) => set({ fy: e.target.value, month: '' })} className={selectCls}>
          {(m?.years || []).map((y) => <option key={y.fy} value={y.fy}>FY {y.label}</option>)}
        </select>
      )}
    >
      <div role="tablist" aria-label="Voucher type" className="flex flex-wrap gap-1 mb-3 border-b border-gray-200">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab.key === t.key} onClick={() => set({ tab: t.key })}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${tab.key === t.key ? 'border-brand text-brand' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {t.label} <span className="ml-1 text-gray-400">({t.totals?.vouchers?.toLocaleString('en-IN') ?? 0})</span>
          </button>
        ))}
      </div>
      {m && !open && (
        <p className="text-sm text-gray-600 mb-3">
          FY {m.fy_label} · {tab.label === 'Invoice' ? 'Sales' : tab.label} register{m.as_of ? ` · Tally as of ${formatDay(String(m.as_of).slice(0, 10))}` : ''}.
          {' '}Click a month to see its vouchers, or its “Needs attention” to see only those.
        </p>
      )}
      {open ? (
        <MonthVouchers
          tab={tab}
          data={v}
          loading={vouchers.loading}
          rows={rows}
          total={list.length}
          only={pick.only}
          onOnly={(only) => set({ only })}
          onBack={() => set({ month: '', only: false, q: '' })}
          canFiles={canFiles}
          onFiles={(r) => setFilesOf({ guid: r.guid, camera: false })}
          onCamera={(r) => setFilesOf({ guid: r.guid, camera: true })}
          selected={selected}
          selectedRows={selectedRows}
          onSelect={tick}
          onCommon={({ camera }) => setCommon({ rows: selectedRows, camera })}
          page={page}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={(s) => { setPageSize(s); persistPageSize('attachments', s); setPage(1); }}
        />
      ) : (
        <MonthTable
          tab={months.data ? months.data.tabs.find((t) => t.key === tab.key) : null}
          loading={months.loading}
          syncFrom={m?.sync_from}
          onOpen={(month, o = {}) => set({ month, only: Boolean(o.only), q: '' })}
        />
      )}
      {fileRow && (
        <FilesDialog
          key={`${fileRow.guid}-${filesOf.camera}`}
          title={what(fileRow)}
          subtitle={`${fileRow.ledger || ''} · ${v?.company || ''} · ${formatDay(fileRow.date)}`}
          files={fileRow.files}
          target={canFiles ? { companyId: m.company_id, voucherGuid: fileRow.guid } : undefined}
          canEdit={canFiles}
          startCamera={filesOf.camera}
          onClose={() => setFilesOf(null)}
          onChanged={reload}
        />
      )}
      {common && canFiles && m && (
        <CommonFilesDialog
          rows={common.rows}
          what={what}
          companyId={m.company_id}
          company={v?.company}
          startCamera={common.camera}
          onClose={() => setCommon(null)}
          onAdded={() => { setSelected(new Set()); reload(); }}
        />
      )}
    </ReportFrame>
  );
}

function noVouchers() {
  return Promise.resolve(null);
}
