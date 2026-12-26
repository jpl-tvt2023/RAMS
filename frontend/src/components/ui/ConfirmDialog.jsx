import Modal from './Modal';
import Button from './Button';

// children: more to read before confirming, under the message.
export default function ConfirmDialog({ isOpen, onClose, onConfirm, title, message, confirmLabel = 'Confirm', variant = 'danger', loading, children }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} size="sm">
      <p className={`text-gray-600 text-sm ${children ? 'mb-3' : 'mb-6'}`}>{message}</p>
      {children && <div className="text-sm mb-6">{children}</div>}
      <div className="flex gap-3 justify-end">
        <Button variant="ghost" onClick={onClose} disabled={loading}>Cancel</Button>
        <Button variant={variant} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}
