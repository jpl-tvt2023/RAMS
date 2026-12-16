import Modal from '../ui/Modal';
import FileAdder from './FileAdder';
import { formatDay, formatRupees } from '../../utils/formatters';

/**
 * One file for several vouchers (the user, 2026-12-16): the vouchers ticked
 * on Attachments share one bill, so it is added once -- chosen, dropped,
 * pasted or photographed -- and goes on each of them, stored once
 * (POST /api/files?also=). `rows` are the ticked vouchers, `what(row)` names
 * one. onAdded runs once files went on (the page reloads and clears the
 * ticks); the window closes then unless one failed, so its reason stays.
 */
export default function CommonFilesDialog({
  rows, what, companyId, company, startCamera = false, onClose, onAdded,
}) {
  const count = `${rows.length} ${rows.length === 1 ? 'voucher' : 'vouchers'}`;
  const target = { companyId, voucherGuid: rows[0].guid, also: rows.slice(1).map((r) => r.guid) };
  return (
    <Modal isOpen onClose={onClose} title={`One file for ${count}`} size="lg">
      <p className="text-sm text-gray-600 mb-2">
        The file goes on each of these {company ? `${company} ` : ''}vouchers. RAMS keeps it once, and each voucher shows it.
      </p>
      <ul aria-label="Vouchers it goes on" className="divide-y divide-gray-100 border border-gray-200 rounded-lg max-h-48 overflow-y-auto">
        {rows.map((r) => (
          <li key={r.guid} className="flex items-baseline justify-between gap-3 px-3 py-1.5 text-sm">
            <span className="min-w-0">
              <span className="font-medium">{what(r)}</span>
              <span className="text-gray-500"> · {formatDay(r.date)} · {r.ledger || '—'}</span>
            </span>
            <span className="tabular-nums whitespace-nowrap text-gray-700">{formatRupees(r.amount_paise)}</span>
          </li>
        ))}
      </ul>
      <FileAdder
        target={target}
        what={count}
        noun="vouchers"
        startCamera={startCamera}
        dropHint="Drop the bill here (a PDF, photo or email), or"
        onAdded={(added, failed) => {
          onAdded();
          if (!failed) onClose();
        }}
      />
    </Modal>
  );
}
