import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { RefreshCw, CircleAlert } from 'lucide-react';
import ReportFrame, { selectCls } from '../../components/reports/ReportFrame';
import RecordsTable from '../../components/purchases/RecordsTable';
import CheckDialog from '../../components/purchases/CheckDialog';
import SendBackDialog from '../../components/purchases/SendBackDialog';
import CommentsDialog from '../../components/purchases/CommentsDialog';
import Button from '../../components/ui/Button';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Pagination, { loadPersistedPageSize, persistPageSize } from '../../components/ui/Pagination';
import {
  getPurchaseRecords, refreshPurchases, saveBillChecks, approvePurchaseRecords, sendBackPurchaseRecord, recallPurchaseRecords, addPurchaseComment,
} from '../../api/purchases.api';
import { useKeyedLoad } from '../../hooks/useKeyedLoad';
import { useSessionState } from '../../hooks/useSessionState';
import { useAuth } from '../../context/AuthContext';
import { PERM } from '../../utils/roles';
import { formatDate, formatDateTime, currentMonthIst } from '../../utils/formatters';
import { downloadTable } from '../../utils/download';
import {
  QUEUES, isTab, statusOf, defaultStatus, stepOf, HEAD_OF, approvalOf, purchasesKey, notesOf, mayAttach, maySend, mayApprove, mayRecall, hasBill, needsReceived,
  mayComment, billNo, challanNo,
} from '../../utils/purchaseText';

// Purchase Reports -> Warehouse (/purchases/warehouse) and Stitching
// (/purchases/stitching): what ROMS records when goods are booked in against
// an outbound PO (a receipt) or handed on between stitching stages (a
// challan). Every ROMS line is its own record (the user, 2026-11-28 evening),
// listed with the rest of its delivery -- the receipts under one Incoming No
// from one vendor, or one challan. On each line the checker attaches the bill
// ("View/Attach bill", which may cover the delivery's other lines too) and
// sends it for approval -- attaching alone sends nothing, and lines can be
// ticked and sent together (the user, 2026-11-29). The Purchase Head approves,
// then the Accountant Head, each in a column of their own. A head can send it
// back with a reason, even after approving it; whoever sent it on can recall
// it until the next person acts. Five tabs (the user, 2026-11-29): All first,
// then To check, With Purchase Head, With Accountant Head, Approved -- each
// person still opens on their own queue (the checker on To check). A line sent back
// goes to the queue before the head, a line changed in ROMS back To check, and
// a line never goes on without a bill. The checker and both heads can comment
// on a line at any stage (the user, 2026-12-26). The page opens on this financial year
// and month. RAMS reads ROMS when the page opens (if its copy is more than a
// few minutes old) and on Refresh.
const PAGES = {
  warehouse: {
    title: 'Warehouse',
    help: 'purchases-warehouse',
    intro: 'Each line ROMS books in for packaging, barcodes and other goods that don’t go through Stitching, listed under its Incoming No. Attach the bill and send the line for approval: it goes to the Purchase Head, then the Accountant Head.',
  },
  stitching: {
    title: 'Stitching',
    help: 'purchases-stitching',
    intro: 'Fabric and other goods that go through Stitching: each line ROMS books in (listed under its Incoming No) and each challan line between stages. Attach the bill or challan and send the line for approval: it goes to the Purchase Head, then the Accountant Head.',
  },
};
const ALL = 10000;
const monthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
// A head's column in a download: the same words as on the page.
const approvalText = (r, step) => {
  const a = approvalOf(r, step);
  return a.state === 'approved' && a.at ? `${a.text}, ${formatDateTime(a.at)}` : a.text;
};

export default function PurchaseReport({ page }) {
  const meta = PAGES[page];
  const { user, can } = useAuth();
  const canDo = {
    check: can(PERM.PURCHASES_CHECK),
    purchase: can(PERM.PURCHASES_APPROVE_PURCHASE),
    accounts: can(PERM.PURCHASES_APPROVE_ACCOUNTS),
  };
  // Per person: whoever signs in next on this tab opens on their own step.
  // The year '' is the current one; the month opens on this month.
  const [saved, setPick] = useSessionState(purchasesKey(page, user), () => ({
    company_id: '', fy: '', month: currentMonthIst(), status: defaultStatus(user, can, PERM), q: '',
  }));
  // A tab saved before the five queues (Sent back, Changed in ROMS) opens on the person's own.
  const pick = isTab(saved.status) ? saved : { ...saved, status: defaultStatus(user, can, PERM) };
  const [pageNo, setPageNo] = useState(1);
  const [pageSize, setPageSize] = useState(() => loadPersistedPageSize('purchases', 50));
  const [selected, setSelected] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { type: 'check'|'send'|'sendback'|'approve'|'recall'|'comments', id?, ids?, step? }
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const set = (patch) => { setPick((p) => ({ ...p, status: pick.status, ...patch })); setPageNo(1); setSelected(new Set()); };

  const fetcher = useCallback((params) => getPurchaseRecords(page, params), [page]);
  const params = {
    company_id: pick.company_id, fy: pick.fy ?? '', status: pick.status, month: pick.month, q: pick.q, page: pageNo, page_size: pageSize,
  };
  const list = useKeyedLoad(fetcher, params);
  const d = list.data || list.last;
  const rows = list.data?.rows || [];
  const recordOf = (id) => (d?.rows || []).find((r) => r.id === id);
  const reload = () => { setSelected(new Set()); list.reload(); };

  const refresh = async () => {
    setRefreshing(true);
    try {
      const res = await refreshPurchases();
      if (res.ok) toast.success('Read ROMS again');
      else if (!res.busy) toast.error(res.error || 'ROMS could not be read');
      reload();
    } catch (err) {
      toast.error(err.response?.data?.message || 'ROMS could not be read');
    } finally { setRefreshing(false); }
  };

  const run = async (work, done, after = reload) => {
    setBusy(true);
    try {
      await work();
      if (done) toast.success(done);
      setDialog(null);
      after();
    } catch (err) {
      toast.error(err.response?.data?.message || 'That didn’t work');
    } finally { setBusy(false); }
  };

  // A comment moves nothing, so the ticked lines stay ticked.
  const comment = (id, text) => run(() => addPurchaseComment(id, text), 'Comment added', list.reload);

  const check = (ids, note, received) => run(async () => {
    const res = await saveBillChecks(ids, note, received);
    if (res.checked) toast.success(res.checked === 1 ? 'Sent for approval — it is with the Purchase Head' : `${res.checked} lines sent for approval — they are with the Purchase Head`);
    if (res.skipped.length) toast.error(`${res.skipped.length} not sent: ${res.skipped[0].reason}`);
  });

  const recall = (ids) => run(async () => {
    const res = await recallPurchaseRecords(ids.map((id) => ({ id, from: recordOf(id)?.status })));
    if (res.recalled) toast.success(res.recalled === 1 ? 'Recalled' : `${res.recalled} lines recalled`);
    if (res.skipped.length) toast.error(`${res.skipped.length} not recalled: ${res.skipped[0].reason}`);
  });

  const approve = (ids) => run(async () => {
    // A person who holds both steps (Admin) may tick lines at either one.
    const byStep = { purchase: [], accounts: [] };
    for (const id of ids) {
      const s = stepOf(recordOf(id)?.status);
      if (s) byStep[s].push(id);
    }
    let approved = 0;
    const skipped = [];
    for (const s of ['purchase', 'accounts']) {
      if (!byStep[s].length) continue;
      const res = await approvePurchaseRecords(s, byStep[s]);
      approved += res.approved;
      skipped.push(...res.skipped);
    }
    if (approved) toast.success(approved === 1 ? 'Approved' : `${approved} lines approved`);
    if (skipped.length) toast.error(`${skipped.length} not approved: ${skipped[0].reason}`);
  });

  const download = async () => {
    try {
      const all = await getPurchaseRecords(page, { ...params, page: 1, page_size: ALL });
      const line = (r) => r.lines[0] || {};
      downloadTable(`rams-purchases-${page}-FY${all.fy_label}${pick.month ? `-${pick.month}` : ''}`, [
        ['Incoming', (r) => r.incoming || ''], [page === 'warehouse' ? 'Vendor' : 'Vendor / Party', (r) => (r.kind === 'challan' ? r.party : r.vendor) || ''],
        ['Date', (r) => (line(r).date ? formatDate(line(r).date) : '')], ['Bill No', (r) => billNo(r) || ''],
        ...(page === 'stitching' ? [['Challan No', (r) => challanNo(r) || '']] : []),
        ['From → to', (r) => (line(r).from_stage ? `${line(r).from_stage} → ${line(r).to_stage}` : '')], ['PO', (r) => line(r).po || ''],
        ['Article', (r) => line(r).article || ''], ['Rate', (r) => line(r).rate ?? ''], ['Qty', (r) => line(r).qty ?? ''], ['UOM', (r) => line(r).uom || ''],
        ['Received', (r) => r.received?.qty ?? ''], ['Received unit', (r) => r.received?.unit || ''], ['ROMS metres', (r) => line(r).roms_metres ?? ''],
        ['Files', (r) => r.files.map((f) => f.name).join('; ')],
        ['Bill check by', (r) => r.check?.name || ''], ['Bill check at', (r) => (r.check ? formatDateTime(r.check.at) : '')],
        ['Purchase Head', (r) => approvalText(r, 'purchase')], ['Accountant Head', (r) => approvalText(r, 'accounts')],
        ['Status', (r) => statusOf(r.status).label],
        ['Note', (r) => notesOf(r).map((n) => n.text).join(' · ')],
        ['Comments', (r) => (r.comments || []).map((c) => `${c.name || 'Someone'}, ${formatDateTime(c.at)}: ${c.text}`).join(' · ')],
      ], all.rows, { sheet: meta.title });
    } catch {
      toast.error('The download failed');
    }
  };

  const open = dialog?.id != null ? recordOf(dialog.id) : null;
  const counts = d?.counts || {};
  const roms = d?.roms;
  // What the ticked lines allow: each button counts only the lines it fits.
  const ticked = [...selected].map(recordOf).filter(Boolean);
  const sendable = ticked.filter((r) => maySend(r, canDo)).map((r) => r.id);
  // Ticked by the checker but with no bill: never sent (the user, 2026-11-29).
  const billless = ticked.filter((r) => mayAttach(r, canDo) && !hasBill(r)).length;
  // Socks or taga with a bill but no figure received yet: entered in the bill window.
  const unfilled = ticked.filter((r) => mayAttach(r, canDo) && hasBill(r) && needsReceived(r)).length;
  const approvable = ticked.filter((r) => mayApprove(r, canDo)).map((r) => r.id);
  const recallable = ticked.filter((r) => mayRecall(r, canDo)).map((r) => r.id);
  const fyValue = pick.fy || String(d?.fy ?? '');

  return (
    <ReportFrame
      title={`Purchase Reports — ${meta.title}`}
      help={meta.help}
      intro={meta.intro}
      companies={d?.companies || []}
      companyId={pick.company_id}
      onCompany={(id) => set({ company_id: id })}
      filtersFirst
      search={pick.q}
      onSearch={(q) => set({ q })}
      searchHint={page === 'warehouse' ? 'Incoming, bill no, PO, article, vendor' : 'Incoming, bill or challan no, PO, article, vendor'}
      onDownload={d ? download : undefined}
      filters={(
        <>
          <select aria-label="Financial year" value={fyValue} onChange={(e) => set({ fy: e.target.value, month: '' })} className={selectCls}>
            {!d && <option value="">This financial year</option>}
            {(d?.years || []).map((y) => <option key={y.fy} value={String(y.fy)}>FY {y.label}</option>)}
          </select>
          <select aria-label="Month" value={pick.month} onChange={(e) => set({ month: e.target.value })} className={selectCls}>
            <option value="">All months</option>
            {(d?.months?.includes(pick.month) || !pick.month ? [] : [pick.month]).concat(d?.months || []).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </>
      )}
    >
      <div role="tablist" aria-label="Status" className="flex flex-wrap gap-1 mb-3 border-b border-gray-200">
        {[{ key: 'all', label: 'All' }, ...QUEUES].map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={pick.status === s.key} onClick={() => set({ status: s.key })}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${pick.status === s.key ? 'border-brand text-brand' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
            {s.label} <span className="ml-1 text-gray-400">({(counts[s.key] ?? 0).toLocaleString('en-IN')})</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-3 text-sm text-gray-600">
        {roms && (
          <span className="inline-flex items-center gap-1">
            {roms.read_at ? `Read from ROMS ${formatDateTime(roms.read_at)}` : 'Not read from ROMS yet'}
          </span>
        )}
        <Button size="sm" variant="ghost" onClick={refresh} loading={refreshing}><RefreshCw size={14} /> Refresh from ROMS</Button>
        {roms?.error && (
          <span className="inline-flex items-center gap-1 text-gray-700"><CircleAlert size={14} aria-hidden="true" />{roms.error}</span>
        )}
        {(sendable.length > 0 || billless > 0 || unfilled > 0 || approvable.length > 0 || recallable.length > 0) && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {billless > 0 && (
              <span className="text-gray-700" role="status">
                {billless} ticked {billless === 1 ? 'line has' : 'lines have'} no bill, so {billless === 1 ? 'it' : 'they'} can’t be sent. Attach it first.
              </span>
            )}
            {unfilled > 0 && (
              <span className="text-gray-700" role="status">
                {unfilled} ticked {unfilled === 1 ? 'line needs' : 'lines need'} what was received (pieces on socks, metres on taga). Enter it in View/Attach bill.
              </span>
            )}
            {sendable.length > 0 && (
              <Button size="sm" onClick={() => setDialog({ type: 'send', ids: sendable })}>Send {sendable.length} for approval</Button>
            )}
            {approvable.length > 0 && (
              <Button size="sm" onClick={() => setDialog({ type: 'approve', ids: approvable })}>Approve selected ({approvable.length})</Button>
            )}
            {recallable.length > 0 && (
              <Button size="sm" variant="outline" onClick={() => setDialog({ type: 'recall', ids: recallable })}>Recall {recallable.length}</Button>
            )}
          </div>
        )}
      </div>

      <RecordsTable
        page={page}
        rows={rows}
        loading={list.loading}
        can={canDo}
        selected={selected}
        onSelect={(id, on) => setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; })}
        onSelectMany={(ids, on) => setSelected((s) => { const n = new Set(s); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; })}
        onCheck={(r) => setDialog({ type: 'check', id: r.id })}
        onApprove={(r) => setDialog({ type: 'approve', ids: [r.id] })}
        onSendBack={(r, step) => setDialog({ type: 'sendback', id: r.id, step: step || stepOf(r.status) })}
        onRecall={(r) => setDialog({ type: 'recall', ids: [r.id] })}
        onComments={(r) => setDialog({ type: 'comments', id: r.id })}
        empty={(
          <p className="text-center text-gray-500 py-8 px-4 text-sm">
            {pick.status === 'all' && !pick.q && !pick.company_id
              ? `Nothing ${pick.month ? `in ${monthLabel(pick.month)}` : `in FY ${d?.fy_label || 'this year'}`} yet. Lines appear when ROMS books in a ${page === 'warehouse' ? 'delivery of goods that don’t go through Stitching' : 'delivery of stitching goods or a challan'}.`
              : `No line matches. Try another status${pick.month ? ', All months' : ''} or search.`}
          </p>
        )}
      />
      <Pagination page={pageNo} pageSize={pageSize} total={list.data?.total ?? 0} onPageChange={setPageNo}
        onPageSizeChange={(s) => { setPageSize(s); persistPageSize('purchases', s); setPageNo(1); }} />

      {dialog?.type === 'check' && open && (
        <CheckDialog
          record={open}
          canEdit={canDo.check}
          saving={busy}
          onClose={() => setDialog(null)}
          onChanged={list.reload}
          onSave={check}
        />
      )}
      {dialog?.type === 'sendback' && open && (
        <SendBackDialog
          record={open}
          step={dialog.step}
          saving={busy}
          onClose={() => setDialog(null)}
          onSend={(reason) => run(() => sendBackPurchaseRecord(dialog.step, open.id, reason), 'Sent back to the checker')}
        />
      )}
      {dialog?.type === 'comments' && open && (
        <CommentsDialog
          record={open}
          canAdd={mayComment(canDo)}
          saving={busy}
          onClose={() => setDialog(null)}
          onAdd={(text) => comment(open.id, text)}
        />
      )}
      <ConfirmDialog
        isOpen={dialog?.type === 'approve'}
        onClose={() => setDialog(null)}
        onConfirm={() => approve(dialog.ids)}
        loading={busy}
        variant="primary"
        title={dialog?.ids?.length > 1 ? `Approve ${dialog.ids.length} lines?` : 'Approve this line?'}
        message={dialog?.type === 'approve'
          ? (dialog.ids.length === 1
            ? `${recordOf(dialog.ids[0])?.label || 'This line'}: ${stepOf(recordOf(dialog.ids[0])?.status) === 'purchase' ? 'it goes on to the Accountant Head.' : 'this is the final approval.'}`
            : `Each is approved at the step it is waiting for${canDo.purchase && canDo.accounts ? '' : ` as ${canDo.purchase ? HEAD_OF.purchase : HEAD_OF.accounts}`}. Each approval is kept in the line’s history.`)
          : ''}
        confirmLabel="Approve"
      />
      <ConfirmDialog
        isOpen={dialog?.type === 'send'}
        onClose={() => setDialog(null)}
        onConfirm={() => check(dialog.ids, '')}
        loading={busy}
        variant="primary"
        title={dialog?.ids?.length > 1 ? `Send ${dialog.ids.length} lines for approval?` : 'Send this line for approval?'}
        message={dialog?.type === 'send'
          ? `${dialog.ids.length > 1 ? 'They go' : 'It goes'} to the Purchase Head, and ${dialog.ids.length > 1 ? 'their' : 'its'} files are locked once sent. You can recall ${dialog.ids.length > 1 ? 'them' : 'it'} until the Purchase Head acts. To add a note, use View/Attach bill instead.`
          : ''}
        confirmLabel="Send for approval"
      />
      <ConfirmDialog
        isOpen={dialog?.type === 'recall'}
        onClose={() => setDialog(null)}
        onConfirm={() => recall(dialog.ids)}
        loading={busy}
        variant="primary"
        title={dialog?.ids?.length > 1 ? `Recall ${dialog.ids.length} lines?` : 'Recall this line?'}
        message={dialog?.type === 'recall'
          ? (dialog.ids.length === 1
            ? `${recordOf(dialog.ids[0])?.label || 'This line'}: ${recordOf(dialog.ids[0])?.status === 'with_accounts_head'
              ? 'your approval is taken back, and it waits for the Purchase Head again.'
              : 'it comes back from the Purchase Head to the bill check, its files unlocked and your note kept.'}`
            : 'Each comes back one step: from the Purchase Head to the bill check, or from the Accountant Head to the Purchase Head. Each recall is kept in the line’s history.')
          : ''}
        confirmLabel="Recall"
      />
    </ReportFrame>
  );
}
