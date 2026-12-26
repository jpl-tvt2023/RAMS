import { useState } from 'react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { formatDateTime } from '../../utils/formatters';

const COMMENT_MAX = 500;

/**
 * A line's comments, oldest first, and a box to add one for whoever works on
 * lines (the user, 2026-12-26) -- at any stage, even once it is approved. A
 * comment is never edited or deleted, so the box says so.
 */
export default function CommentsDialog({
  record, canAdd, onAdd, onClose, saving,
}) {
  const [text, setText] = useState('');
  const comments = record.comments || [];
  return (
    <Modal isOpen onClose={onClose} title={`Comments — ${record.label}`} size="md">
      {comments.length > 0 ? (
        <ol className="space-y-3 mb-4 max-h-[45vh] overflow-y-auto" aria-label="Comments">
          {comments.map((c) => (
            <li key={c.id} className="border border-gray-200 rounded-lg px-3 py-2 text-sm">
              <p className="text-xs text-gray-500 mb-0.5"><span className="font-semibold text-gray-800">{c.name || 'Someone'}</span> · {formatDateTime(c.at)}</p>
              <p className="text-gray-800 whitespace-pre-line break-words">{c.text}</p>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-gray-500 mb-4">No comments on this line yet.</p>}
      {canAdd && (
        <>
          <label htmlFor="purchase-comment" className="block text-sm font-medium text-gray-700 mb-1">Add a comment</label>
          <textarea
            id="purchase-comment"
            rows={3}
            maxLength={COMMENT_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="For example: the vendor will send a corrected bill on Monday"
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
          <p className="text-xs text-gray-500 mt-1">Everyone who sees this page can read it. It can’t be edited or deleted, and it doesn’t change the line’s approvals.</p>
        </>
      )}
      <div className="flex gap-3 justify-end mt-4">
        <Button variant="ghost" onClick={onClose} disabled={saving}>Close</Button>
        {canAdd && <Button onClick={() => onAdd(text.trim())} loading={saving} disabled={!text.trim()}>Add comment</Button>}
      </div>
    </Modal>
  );
}
