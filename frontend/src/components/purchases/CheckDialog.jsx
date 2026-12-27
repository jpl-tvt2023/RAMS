import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import FilesPanel from '../files/FilesPanel';
import { getPurchaseRecord } from '../../api/purchases.api';
import {
  numText, statusOf, WITH_CHECKER, sentBackText, changedText, receivedText, receivedProblem, showsReceived,
} from '../../utils/purchaseText';
import { formatDateTime } from '../../utils/formatters';
import {
  TABLE_BOX, IN_POPUP, STICKY_HEAD, HEAD_CELL,
} from '../ui/tableBox';

const NOTE_MAX = 500;
const th = `px-3 py-2 text-left font-semibold whitespace-nowrap ${HEAD_CELL}`;

/**
 * The bill -- the one window for a line's bill (the user, 2026-11-28: the bill
 * check and "add files" were the same job), opened by "View/Attach bill" or,
 * for whoever can only look, "View bill" (read-only). It shows the line's
 * delivery: every line under the same Incoming No (or challan), the opened one
 * ticked. Most deliveries come on one bill, so the checker may tick the
 * delivery's other lines still with the checker: an upload goes on every
 * ticked line (stored once) and a removal takes the file off them. Attaching
 * sends nothing (the user, 2026-11-29): only "Send for approval" sends the
 * ticked lines to the Purchase Head and locks their files -- each line keeping
 * its own files, history and approvals. A note kept by a recall is filled in.
 * A line never goes on without a file (the user, 2026-11-29): Send stays off
 * until every ticked line has its bill. On socks (ordered in dozens) and taga
 * the checker also enters what was received, from the bill -- pieces on socks,
 * metres on taga, with ROMS's own metres beside it (2026-12-19) -- and Send
 * stays off until every ticked one has it. A figure sent before is filled in.
 * The Received column is there only when the delivery has such a line
 * (2026-12-27).
 *
 * record: the list row it opened from. canEdit: purchases.check.
 * onChanged: reload the page's list (files added or removed).
 * onSave(ids, note, received: { [id]: qty }).
 */
export default function CheckDialog({
  record, canEdit, onChanged, onSave, onClose, saving,
}) {
  const [note, setNote] = useState(() => record.draft_note || '');
  const [full, setFull] = useState(null); // the record with delivery_lines, once loaded
  const [ticked, setTicked] = useState(() => new Set([record.id]));
  const [received, setReceived] = useState({}); // id -> what was typed as received
  const r = full || record;
  const lines = full?.delivery_lines || [{
    id: record.id, status: record.status, files: record.files.length, ...(record.lines[0] || {}), received: record.received,
  }];
  const open = (l) => WITH_CHECKER.includes(l.status);
  const others = lines.filter((l) => l.id !== record.id && open(l));
  const also = [...ticked].filter((id) => id !== record.id);
  const editable = canEdit && WITH_CHECKER.includes(r.status);
  // The ticked lines still without a file: none of them can be sent yet.
  const filesOf = (id) => (id === record.id ? r.files.length : (lines.find((l) => l.id === id)?.files || 0));
  const bare = [...ticked].filter((id) => !filesOf(id));
  // What was received, on the ticked socks and taga lines: typed here, else
  // the figure sent before (kept by a recall or a send back).
  const valueOf = (l) => received[l.id] ?? (l.received?.qty != null ? String(l.received.qty) : '');
  const entering = (l) => editable && ticked.has(l.id) && open(l) && Boolean(l.received_unit);
  const missing = lines.filter(entering).map((l) => ({ l, problem: receivedProblem(valueOf(l), l.received_unit) })).filter((m) => m.problem);
  const anyToEnter = editable && lines.some((l) => open(l) && l.received_unit);
  const showReceived = lines.some((l) => showsReceived(l, l.received));
  const save = () => onSave([...ticked], note.trim(), Object.fromEntries(lines.filter(entering).map((l) => [l.id, Number(valueOf(l))])));

  const load = async () => {
    try {
      setFull(await getPurchaseRecord(record.id));
    } catch (err) {
      toast.error(err.response?.data?.message || 'This delivery’s other lines could not be loaded');
    }
  };
  useEffect(() => {
    let alive = true;
    getPurchaseRecord(record.id)
      .then((d) => { if (alive) setFull(d); })
      .catch((err) => { if (alive) toast.error(err.response?.data?.message || 'This delivery’s other lines could not be loaded'); });
    return () => { alive = false; };
  }, [record.id]);

  const tick = (id, on) => setTicked((s) => {
    const n = new Set(s);
    if (on) n.add(id); else if (id !== record.id) n.delete(id);
    return n;
  });
  const allTicked = others.length > 0 && others.every((l) => ticked.has(l.id));
  const changedFiles = () => { load(); if (onChanged) onChanged(); };

  return (
    <Modal isOpen onClose={onClose} title={`${editable ? 'Bill check' : 'Bill'} — ${r.delivery?.label || r.label}`} size="xl">
      {r.sent_back && r.status !== 'removed' && (
        <p className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mb-3">{sentBackText(r.sent_back)}</p>
      )}
      {r.changed && r.status === 'to_check' && (
        <p className="text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2 mb-3">
          {changedText(r.changed)}. Its approvals were cleared: check it against the bill and send it again.
        </p>
      )}

      <h3 className="text-sm font-semibold text-gray-800 mb-1">
        {lines.length > 1 ? `The delivery’s ${lines.length} lines` : 'The line'}
      </h3>
      {editable && others.length > 0 && (
        <p className="text-xs text-gray-500 mb-2">One bill for several lines? Tick them: the file goes on every ticked line, and so does Send for approval. Each line is still approved on its own.</p>
      )}
      {anyToEnter && (
        <p className="text-xs text-gray-500 mb-2">Under Received, enter what came, from the bill: pieces on socks, metres on taga.</p>
      )}
      <div className={`border border-gray-200 rounded-lg ${TABLE_BOX} ${IN_POPUP}`}>
        <table className="w-full text-sm">
          <thead className={STICKY_HEAD}>
            <tr className="text-gray-600">
              {editable && (
                <th className={`${th} w-10`}>
                  {others.length > 0 && (
                    <input
                      type="checkbox"
                      aria-label="Tick every line waiting for a check"
                      checked={allTicked}
                      onChange={(e) => others.forEach((l) => tick(l.id, e.target.checked))}
                      className="w-4 h-4 accent-brand"
                    />
                  )}
                </th>
              )}
              {[r.kind === 'challan' ? 'Challan No' : 'Bill No', 'PO', 'Article', 'Rate', 'Qty', 'UOM', ...(showReceived ? ['Received'] : []), 'Files', 'Status'].map((h) => (
                <th key={h} className={`${th} ${['Rate', 'Qty', 'Received'].includes(h) ? 'text-right' : ''}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const mine = l.id === record.id;
              return (
                <tr key={l.id} className={`border-t border-gray-100 ${mine ? 'bg-brand-surface/60 font-medium' : ''} ${open(l) ? '' : 'text-gray-400'}`}>
                  {editable && (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={mine ? 'This line (always included)' : `Include ${l.article || 'this line'}${l.qty != null ? ` (${numText(l.qty)} ${l.uom || ''})` : ''}`}
                        checked={ticked.has(l.id)}
                        disabled={mine || !open(l)}
                        onChange={(e) => tick(l.id, e.target.checked)}
                        className="w-4 h-4 accent-brand"
                      />
                    </td>
                  )}
                  <td className="px-3 py-2 font-mono">{l.billing || '—'}</td>
                  <td className="px-3 py-2">{l.po || '—'}</td>
                  <td className="px-3 py-2">{l.article || '—'}{mine && <span className="ml-1 text-xs text-brand">(this line)</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{numText(l.rate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{numText(l.qty)}</td>
                  <td className="px-3 py-2">{l.uom || '—'}</td>
                  {showReceived && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {entering(l) ? (
                        <span className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step={l.received_unit === 'pcs' ? 1 : 0.01}
                            aria-label={`${l.received_unit === 'pcs' ? 'Pieces' : 'Metres'} received: ${l.article || 'this line'}`}
                            value={valueOf(l)}
                            onChange={(e) => setReceived((m) => ({ ...m, [l.id]: e.target.value }))}
                            className="w-24 px-2 py-1 border border-gray-200 rounded text-right tabular-nums font-normal focus:outline-none focus:ring-2 focus:ring-brand/30"
                          />
                          <span className="text-xs text-gray-500">{l.received_unit}</span>
                        </span>
                      ) : <span className="tabular-nums">{receivedText(l.received)}</span>}
                      {l.roms_metres != null && <span className="block text-xs text-gray-500 font-normal">ROMS: {numText(l.roms_metres)} m</span>}
                    </td>
                  )}
                  <td className="px-3 py-2 whitespace-nowrap">{l.files ? `${l.files} ${l.files === 1 ? 'file' : 'files'}` : '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{statusOf(l.status).label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="text-sm font-semibold text-gray-800 mt-4 mb-1">Bill or challan</h3>
      <p className="text-xs text-gray-500 mb-2">
        {!editable
          ? 'Files on this line.'
          : also.length
            ? `Files on this line. An upload goes on all ${also.length + 1} ticked lines; removing a file takes it off them too. Nothing is sent until you press Send for approval.`
            : 'Files on this line. Attached files stay here with you; nothing is sent until you press Send for approval.'}
      </p>
      <FilesPanel
        what={r.label}
        files={r.files}
        target={editable ? { purchaseRecordId: record.id, also } : undefined}
        canEdit={editable}
        onChanged={changedFiles}
        dropHint="Drop the bill here (PDF, photo or email), or"
      />

      {!editable && r.check && (
        <p className="text-sm text-gray-700 mt-4">
          Sent for approval by {r.check.name || 'someone'}{r.check.at ? `, ${formatDateTime(r.check.at)}` : ''}{r.check.note ? `: “${r.check.note}”` : ''}
        </p>
      )}
      {editable && (
        <>
          <label htmlFor="check-note" className="block text-sm font-medium text-gray-700 mt-4 mb-1">Note (optional)</label>
          <textarea
            id="check-note"
            rows={2}
            maxLength={NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="For example: bill matches the PO, or what was corrected"
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
          <p className="text-xs text-gray-500 mt-2">
            Send for approval puts {ticked.size === 1 ? 'this line' : `the ${ticked.size} ticked lines`} with the Purchase Head and locks {ticked.size === 1 ? 'its' : 'their'} files, so the heads approve what you checked. Until the Purchase Head acts, you can recall it.
          </p>
          {bare.length > 0 && (
            <p className="text-sm text-gray-800 mt-2" role="status">
              {ticked.size === 1
                ? 'Attach the bill first: a line is never sent for approval without one.'
                : `${bare.length} of the ticked lines ${bare.length === 1 ? 'has' : 'have'} no bill yet. Attach it, or untick ${bare.length === 1 ? 'that line' : 'them'}: a line is never sent for approval without one.`}
            </p>
          )}
          {missing.length > 0 && (
            <p className="text-sm text-gray-800 mt-2" role="status">
              {missing.length === 1
                ? `${missing[0].problem}${lines.length > 1 ? ` on ${missing[0].l.article || 'the ticked line'}` : ''}, under Received.`
                : `Enter what was received on ${missing.length} ticked lines, under Received: pieces on socks, metres on taga.`}
            </p>
          )}
        </>
      )}
      <div className="flex gap-3 justify-end mt-4">
        <Button variant="ghost" onClick={onClose} disabled={saving}>Close</Button>
        {editable && (
          <Button onClick={save} loading={saving} disabled={bare.length > 0 || missing.length > 0}>
            {ticked.size === 1 ? 'Send for approval' : `Send ${ticked.size} lines for approval`}
          </Button>
        )}
      </div>
    </Modal>
  );
}
