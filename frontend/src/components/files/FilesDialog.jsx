import Modal from '../ui/Modal';
import FilesPanel from './FilesPanel';

/**
 * One row's files in a window: view, download and -- for whoever may attach
 * files -- add (choose, drop, paste with Ctrl+V, or Take photo) and remove
 * (FilesPanel). `target` is the row new files go on: a Tally voucher
 * { companyId, voucherGuid }, or a Purchase Reports record { purchaseRecordId }.
 * `files` comes from the page, which reloads it through onChanged (a purchase
 * record's files carry store: 'purchase'). `startCamera` opens the camera as
 * the window opens (the camera button beside a row's Upload).
 */
export default function FilesDialog({
  title, subtitle, files, target, canEdit = false, startCamera = false, onClose, onChanged,
}) {
  return (
    <Modal isOpen onClose={onClose} title={`Files — ${title}`} size="lg">
      {subtitle && <p className="text-sm text-gray-500 mb-3">{subtitle}</p>}
      <FilesPanel what={title} files={files} target={target} canEdit={canEdit} startCamera={startCamera && canEdit} onChanged={onChanged} />
    </Modal>
  );
}
