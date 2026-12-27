import {
  CircleAlert, Eye, MessageSquare, Paperclip, Undo2,
} from 'lucide-react';
import { ReportTable, td, num } from '../reports/ReportFrame';
import Button from '../ui/Button';
import ApprovalCell from './ApprovalCell';
import { LastUpdatedCell } from '../shared/LastUpdated';
import { HistoryButton } from '../shared/HistoryDrawer';
import { formatDate, formatDateTime } from '../../utils/formatters';
import {
  rowFill, numText, receivedText, deliveryRuns, notesOf, mayAttach, mayApprove, mayRecall, maySendBack,
  mayComment, billNo, challanNo, showsReceived,
} from '../../utils/purchaseText';

const COMMENTS_SHOWN = 2;
const TONE = { muted: 'text-gray-500', plain: 'text-gray-700', red: 'text-red-700 font-medium' };

// The latest comments, oldest of them first like the Note, and the button that
// opens them all. Someone who may not comment gets it only when there are some.
function CommentsCell({ record, canAdd, onOpen }) {
  const all = record.comments || [];
  if (!all.length && !canAdd) return <span className="text-gray-400">—</span>;
  const what = !all.length ? 'Add comment' : `${canAdd ? 'View/Add' : 'View'} comments (${all.length})`;
  return (
    <>
      {all.length > 0 && (
        <ul className="space-y-1 mb-1" aria-label="Comments">
          {all.slice(-COMMENTS_SHOWN).map((c) => (
            <li key={c.id} className="text-xs text-gray-700">
              <span className="line-clamp-3 whitespace-pre-line break-words">{c.text}</span>
              <span className="block text-gray-500">{c.name || 'Someone'}, {formatDateTime(c.at)}</span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onOpen} aria-label={`${what}: ${record.label}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline whitespace-nowrap">
        <MessageSquare size={12} aria-hidden="true" /> {what}
      </button>
    </>
  );
}

/**
 * Purchase Reports' table: one row per ROMS line -- its bill, check, two
 * approvals and its Note (one short note per stage) -- with the lines of one
 * delivery together under one Incoming cell. Only an approved line (green)
 * and one sent back (red) are highlighted. The bill is reached through the
 * row's button (the user, 2026-11-29: no Files column): "View/Attach bill"
 * where this person may attach and send it, else "View bill", read-only.
 * Received is what the checker entered from the bill: pieces on socks,
 * metres on taga, with ROMS's own metres under it (the user, 2026-12-19). It
 * is there only when a line on the page is socks or taga (2026-12-27).
 * Bill No and Challan No are a column each, Challan No only on Stitching: no
 * challan is ever listed on Warehouse. Comments, after the Note, is what people
 * wrote on the line: the latest two, and a button for the rest and to add one
 * (both the user, 2026-12-26).
 *
 * The tick column is there only when this person can act on a line on the
 * page -- send it for approval, approve it, or recall it; a delivery with
 * several such lines gets one tick for all. The checker may tick a line with
 * no bill yet, but it isn't sent until it has one.
 *
 * page: 'warehouse' | 'stitching'.
 * can: { check, purchase, accounts } -- what this person may do.
 * selected / onSelect(id, on) / onSelectMany(ids, on): the ticked lines.
 * onCheck(r): the bill popup. onApprove(r). onSendBack(r, step). onRecall(r).
 * onComments(r): the comments popup.
 */
export default function RecordsTable({
  page, rows, loading, can, selected, onSelect, onSelectMany, onCheck, onApprove, onSendBack, onRecall, onComments, empty,
}) {
  const challans = page === 'stitching';
  const tickable = (r) => mayAttach(r, can) || mayApprove(r, can) || mayRecall(r, can);
  const selectable = rows.some(tickable);
  const received = rows.some((r) => showsReceived(r.lines?.[0], r.received));
  const head = [
    ...(selectable ? [{ label: '', className: 'w-10' }] : []),
    'Incoming', 'Date', 'Bill No', ...(challans ? ['Challan No'] : []), 'PO', 'Article', { label: 'Rate', right: true }, { label: 'Qty', right: true }, 'UOM',
    ...(received ? [{ label: 'Received', right: true }] : []),
    'Bill check by', 'Purchase Head', 'Accountant Head', 'Note', 'Comments', 'Actions',
  ];
  return (
    <ReportTable head={head} loading={loading} empty={!loading && !rows.length ? empty : null}>
      {deliveryRuns(rows).map((run) => {
        const first = run.rows[0];
        const ticks = run.rows.filter(tickable).map((r) => r.id);
        const allTicked = ticks.length > 0 && ticks.every((id) => selected.has(id));
        return run.rows.map((r, i) => {
          const l = r.lines[0] || { key: 'none', removed: true };
          const lineFill = rowFill(r);
          const gone = l.removed ? 'line-through text-gray-400' : '';
          const last = i === run.rows.length - 1;
          const attach = mayAttach(r, can);
          const sendBackAs = (step) => (maySendBack(r, step, can) ? () => onSendBack(r, step) : undefined);
          return (
            <tr key={r.id} className={`${last ? 'border-b border-gray-200' : 'border-b border-gray-100'} ${lineFill} align-middle`}>
              {selectable && (
                <td className={td}>
                  {tickable(r) && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${r.label}`}
                      checked={selected.has(r.id)}
                      onChange={(e) => onSelect(r.id, e.target.checked)}
                      className="w-4 h-4 accent-brand align-middle"
                    />
                  )}
                </td>
              )}
              {i === 0 && (
                <td rowSpan={run.rows.length} className={`${td} whitespace-nowrap align-top bg-white`}>
                  {first.incoming
                    ? first.bad_incoming
                      ? <span className="inline-flex items-center gap-1 font-mono font-medium text-amber-700" title="This Incoming No isn't a number. ROMS now takes digits only: correct it there and RAMS lists the line with the rest of its delivery."><CircleAlert size={12} aria-hidden="true" />{first.incoming}</span>
                      : <span className="font-mono font-medium text-gray-900">{first.incoming}</span>
                    : first.no_incoming
                      ? <span className="inline-flex items-center gap-1 text-gray-600" title="ROMS has no Incoming No on this receipt. Add it in ROMS and RAMS lists it with its delivery."><CircleAlert size={12} aria-hidden="true" />No Incoming No in ROMS</span>
                      : <span className="text-gray-400">—</span>}
                  <span className="block text-xs text-gray-500">{first.kind === 'challan' ? first.party : first.vendor}</span>
                  {run.rows.length > 1 && <span className="block text-xs text-gray-400">{run.rows.length} lines</span>}
                  {ticks.length > 1 && (
                    <label className="mt-1 inline-flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label={`Select all ${ticks.length} lines of ${first.delivery?.label || first.label}`}
                        checked={allTicked}
                        onChange={(e) => onSelectMany(ticks, e.target.checked)}
                        className="w-3.5 h-3.5 accent-brand"
                      />
                      All {ticks.length}
                    </label>
                  )}
                </td>
              )}
              <td className={`${td} whitespace-nowrap ${gone}`}>{l.date ? formatDate(l.date) : '—'}</td>
              <td className={`${td} min-w-36 font-mono ${gone}`}>{billNo(r) || '—'}</td>
              {challans && (
                <td className={`${td} ${gone}`}>
                  <span className="font-mono">{challanNo(r) || '—'}</span>
                  {l.from_stage && <span className="block text-xs text-gray-500 whitespace-nowrap">{l.from_stage} → {l.to_stage}</span>}
                </td>
              )}
              <td className={`${td} ${gone}`}>{l.po || '—'}</td>
              <td className={`${td} min-w-48 ${gone}`}>{l.article || '—'}</td>
              <td className={`${num} ${gone}`}>{numText(l.rate)}</td>
              <td className={`${num} ${gone}`}>{numText(l.qty)}</td>
              <td className={`${td} ${gone}`}>{l.uom || '—'}</td>
              {received && (
                <td className={`${num} whitespace-nowrap ${gone}`}>
                  {receivedText(r.received)}
                  {l.roms_metres != null && <span className="block text-xs text-gray-500">ROMS: {numText(l.roms_metres)} m</span>}
                </td>
              )}
              <td className={td}>
                <LastUpdatedCell
                  name={r.check?.name}
                  at={r.check?.at}
                  entityType="purchase_records"
                  entityId={r.id}
                  what={r.label}
                  title={`History — ${r.label}`}
                  description={r.check?.note ? `Note: ${r.check.note}` : 'Bill check — see every change'}
                />
              </td>
              <td className={td}><ApprovalCell record={r} step="purchase" onSendBack={sendBackAs('purchase')} /></td>
              <td className={td}><ApprovalCell record={r} step="accounts" onSendBack={sendBackAs('accounts')} /></td>
              <td className={`${td} min-w-56 max-w-xs`}>
                <ul className="space-y-0.5" aria-label="Note">
                  {notesOf(r).map((n) => {
                    const Icon = n.icon;
                    return (
                      <li key={n.key} className={`flex items-start gap-1 text-xs ${TONE[n.tone]}`}>
                        <Icon size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>
                          {n.text}
                          {n.at && <span className="block text-gray-500">{formatDateTime(n.at)}</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </td>
              <td className={`${td} min-w-48 max-w-xs`}><CommentsCell record={r} canAdd={mayComment(can)} onOpen={() => onComments(r)} /></td>
              <td className={`${td} whitespace-nowrap`}>
                <div className="flex items-center gap-1">
                  {attach ? (
                    <Button size="sm" onClick={() => onCheck(r)} aria-label={`View/Attach bill: ${r.label}`}>
                      <Paperclip size={14} aria-hidden="true" /> View/Attach bill
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => onCheck(r)} aria-label={`View bill: ${r.label}`}>
                      <Eye size={14} aria-hidden="true" /> View bill
                    </Button>
                  )}
                  {mayApprove(r, can) && (
                    <>
                      <Button size="sm" onClick={() => onApprove(r)}>Approve</Button>
                      <Button size="sm" variant="outline" onClick={() => onSendBack(r)}>Send back</Button>
                    </>
                  )}
                  {mayRecall(r, can) && (
                    <Button size="sm" variant="outline" onClick={() => onRecall(r)} aria-label={`Recall: ${r.label}`}>
                      <Undo2 size={14} aria-hidden="true" /> Recall
                    </Button>
                  )}
                  <HistoryButton entityType="purchase_records" entityId={r.id} title={`History — ${r.label}`} />
                </div>
              </td>
            </tr>
          );
        });
      })}
    </ReportTable>
  );
}
