import {
  useEffect, useEffectEvent, useRef, useState,
} from 'react';
import toast from 'react-hot-toast';
import {
  Camera, CircleAlert, LoaderCircle, Paperclip, Upload, X,
} from 'lucide-react';
import Button from '../ui/Button';
import CameraDialog from './CameraDialog';
import { useFileUploads } from './useFileUploads';
import { ACCEPT, MAX_UPLOAD_BYTES, pastedFiles, sizeText } from '../../utils/files';

/**
 * Adding files to a row: choose, drop, paste with Ctrl+V, or Take photo of a
 * paper bill (CameraDialog: the pages go up as one PDF), with each file's
 * progress or why it wasn't added. `target` is where they go: a Tally voucher
 * { companyId, voucherGuid, also? } or a Purchase Reports record
 * { purchaseRecordId, also? } -- `also` being other rows the same file goes
 * on, stored once. `noun` names those rows in the "on 3 vouchers" toast.
 * `what` names the row(s) in the camera's title; `startCamera` opens the
 * camera at once (the camera button beside a row's Upload).
 * onAdded(added, failed) runs once a batch has gone in.
 */
export default function FileAdder({
  target, what, onAdded, noun = 'lines', startCamera = false, dropHint = 'Drop PDFs, photos or emails here, or',
}) {
  const [dragging, setDragging] = useState(false);
  const [camera, setCamera] = useState(startCamera);
  const input = useRef(null);
  const { queue, add, dismiss } = useFileUploads(target, (added, failed) => {
    const onOthers = added.reduce((n, f) => n + (f.also?.added?.length || 0), 0);
    const skipped = added.flatMap((f) => f.also?.skipped || []);
    const name = added.length === 1 ? added[0].name : `${added.length} files`;
    toast.success(onOthers ? `Added ${name} — on ${onOthers / added.length + 1} ${noun}` : `Added ${name}`);
    if (skipped.length) toast.error(`Not on ${skipped.length} ${skipped.length === 1 ? noun.replace(/s$/, '') : noun}: ${skipped[0].reason}`);
    if (onAdded) onAdded(added, failed);
  });

  // Ctrl+V anywhere while this is open: a copied screenshot, a snip, or files
  // copied from a folder. Text pastes are left alone.
  const onPaste = useEffectEvent((e) => {
    const picked = pastedFiles(e.clipboardData);
    if (!picked.length) return;
    e.preventDefault();
    add(picked);
  });
  useEffect(() => {
    const handler = (e) => onPaste(e);
    document.addEventListener('paste', handler);
    return () => document.removeEventListener('paste', handler);
  }, []);

  const pick = (e) => {
    const list = [...(e.target.files || [])];
    e.target.value = '';
    add(list);
  };

  return (
    <>
      {queue.length > 0 && (
        <ul aria-label="Being added" className="mt-3 space-y-1">
          {queue.map((q) => (
            <li key={q.key} className={`flex items-start gap-2 text-sm rounded-lg px-3 py-2 ${q.state === 'failed' ? 'bg-red-50 text-red-800' : 'bg-gray-50 text-gray-700'}`}>
              {q.state === 'failed'
                ? <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                : <LoaderCircle size={16} className="mt-0.5 shrink-0 animate-spin" aria-hidden="true" />}
              <div className="min-w-0 flex-1">
                <p className="font-medium truncate">{q.name}</p>
                <p className="text-xs">
                  {q.state === 'failed' && <>Not added: {q.error}</>}
                  {q.state === 'waiting' && 'Waiting…'}
                  {q.state === 'sending' && (q.progress > 0 ? `Sending… ${Math.round(q.progress * 100)}%` : 'Getting it ready…')}
                </p>
              </div>
              {q.state === 'failed' && (
                <button type="button" aria-label={`Dismiss ${q.name}`} onClick={() => dismiss(q.key)} className="p-1 rounded hover:bg-red-100"><X size={14} /></button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); add([...(e.dataTransfer?.files || [])]); }}
        className={`mt-4 border-2 border-dashed rounded-lg px-4 py-5 text-center text-sm transition-colors ${dragging ? 'border-brand bg-brand-surface text-brand' : 'border-gray-300 text-gray-600'}`}
      >
        <Upload size={20} className="mx-auto text-gray-400" aria-hidden="true" />
        <p className="mt-1">{dropHint}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" onClick={() => input.current?.click()}><Paperclip size={14} /> Choose files</Button>
          <Button size="sm" variant="outline" onClick={() => setCamera(true)}><Camera size={14} /> Take photo</Button>
        </div>
        <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" aria-label="Choose files to add" onChange={pick} />
        <p className="text-xs text-gray-500 mt-3">
          Or press Ctrl+V to paste a screenshot. Take photo is for a paper bill: its pages go up as one PDF.
          Photos are made smaller; PDFs and emails are kept exactly as they are.
          Up to {sizeText(MAX_UPLOAD_BYTES)} each after RAMS compresses it.
        </p>
      </div>

      {camera && (
        <CameraDialog
          what={what}
          onClose={() => setCamera(false)}
          onDone={(file) => { setCamera(false); add([file]); }}
          onUploadInstead={() => { setCamera(false); input.current?.click(); }}
        />
      )}
    </>
  );
}
