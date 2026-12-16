import { useState } from 'react';
import toast from 'react-hot-toast';
import {
  Download, Eye, Paperclip, Trash2,
} from 'lucide-react';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import FileViewer from './FileViewer';
import FileAdder from './FileAdder';
import { KIND_ICON } from './icons';
import { reasonOf } from './useFileUploads';
import { fetchFile, deleteFile } from '../../api/files.api';
import { saveBlob } from '../../utils/saveBlob';
import { KINDS, sizeText, othersText } from '../../utils/files';
import { formatDateTime } from '../../utils/formatters';

/**
 * One row's files, without a window around them: view, download and -- for
 * whoever may attach files -- add (choose, drop, paste with Ctrl+V, or Take
 * photo of a paper bill: FileAdder) and remove. FilesDialog puts it in a
 * window; Purchase Reports' bill check puts it inside its own. `target` is
 * the row new files go on: a Tally voucher { companyId, voucherGuid }, or a
 * Purchase Reports record { purchaseRecordId, also } -- `also` lists other
 * records (ticked lines of its delivery) the file goes on and comes off too.
 * `files` comes from the page, which reloads it through onChanged (a purchase
 * record's files carry store: 'purchase'). `what` names the row in the remove
 * question and the camera's title; `startCamera` opens the camera at once. A
 * voucher's file that is also on other vouchers (one bill for several, added
 * on Attachments) says so, and removing it here leaves it on them.
 */
export default function FilesPanel({
  what, files, target, canEdit = false, onChanged, startCamera = false, dropHint,
}) {
  const [viewing, setViewing] = useState(null); // index into files
  const [removing, setRemoving] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const also = target?.also || [];

  const download = async (f) => {
    setDownloading(f.id);
    try {
      saveBlob(f.name, await fetchFile(f.id, f.store));
    } catch (err) {
      toast.error(reasonOf(err));
    } finally { setDownloading(null); }
  };

  const remove = async () => {
    setRemoveBusy(true);
    try {
      const res = also.length ? await deleteFile(removing.id, removing.store, { also }) : await deleteFile(removing.id, removing.store);
      const more = res?.also?.removed?.length || 0;
      toast.success(more ? `Removed ${removing.name} — from ${more + 1} lines` : `Removed ${removing.name}`);
      setRemoving(null);
      if (onChanged) onChanged();
    } catch (err) {
      toast.error(reasonOf(err));
    } finally { setRemoveBusy(false); }
  };

  const removeQuestion = (f) => {
    if (!f) return '';
    const shared = f.also_on?.length || 0;
    const rest = shared ? ` It stays on the other ${shared === 1 ? 'voucher' : `${shared} vouchers`} that ${shared === 1 ? 'has' : 'have'} it (${othersText(f.also_on)}).` : '';
    return `${f.name} comes off ${what}${also.length ? ' and the other ticked lines that have it' : ''}.${rest} The removal is kept in the audit log.`;
  };

  return (
    <>
      {files.length > 0 ? (
        <ul aria-label="Files" className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
          {files.map((f, i) => {
            const Icon = KIND_ICON[f.kind] || Paperclip;
            return (
              <li key={f.id} className="flex items-center gap-3 px-3 py-2">
                <Icon size={18} className="text-gray-500 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900 truncate" title={f.name}>{f.name}</p>
                  <p className="text-xs text-gray-500">
                    {KINDS[f.kind]?.label || 'File'} · {sizeText(f.size)} · {f.uploaded_by_name || 'someone'}, {formatDateTime(f.uploaded_at)}
                  </p>
                  {f.also_on?.length > 0 && (
                    <p className="text-xs text-gray-500">Also on {othersText(f.also_on)} (one file for {f.also_on.length + 1} vouchers)</p>
                  )}
                </div>
                {f.kind !== 'email' && (
                  <Button size="sm" variant="ghost" aria-label={`View ${f.name}`} onClick={() => setViewing(i)}><Eye size={14} /> View</Button>
                )}
                <Button size="sm" variant="ghost" aria-label={`Download ${f.name}`} loading={downloading === f.id} onClick={() => download(f)}>
                  <Download size={14} />{f.kind === 'email' ? ' Download' : ''}
                </Button>
                {canEdit && (
                  <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setRemoving(f)} className="p-1.5 rounded hover:bg-gray-100 text-gray-500"><Trash2 size={14} /></button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-gray-500 bg-gray-50 rounded-lg px-3 py-4 text-center">No file yet.</p>
      )}

      {canEdit && (
        <FileAdder target={target} what={what} startCamera={startCamera} dropHint={dropHint} onAdded={() => { if (onChanged) onChanged(); }} />
      )}

      {viewing != null && <FileViewer files={files} start={viewing} onClose={() => setViewing(null)} />}
      <ConfirmDialog
        isOpen={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        loading={removeBusy}
        title="Remove this file?"
        message={removeQuestion(removing)}
        confirmLabel="Remove"
      />
    </>
  );
}
