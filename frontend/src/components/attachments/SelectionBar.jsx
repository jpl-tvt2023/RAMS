import { Camera, Upload, X } from 'lucide-react';
import Button from '../ui/Button';

/**
 * The vouchers ticked in a month on Attachments, and what to do with them:
 * one file for all of them -- chosen or photographed -- or clear the ticks
 * (the user, 2026-12-16: a bill shared by several vouchers is added once).
 * It takes two vouchers or more; with one, it says to tick another.
 */
export default function SelectionBar({
  rows, what, onUpload, onCamera, onClear,
}) {
  if (!rows.length) return null;
  const shown = rows.slice(0, 2).map(what).join(', ');
  const more = rows.length > 2 ? `, +${rows.length - 2} more` : '';
  const one = rows.length < 2;
  return (
    <div role="region" aria-label="Ticked vouchers" className="flex flex-wrap items-center gap-2 mb-3 rounded-lg border border-brand/30 bg-brand-surface px-3 py-2">
      <p className="text-sm text-gray-800 min-w-0">
        <strong>{rows.length} selected:</strong> {shown}{more}
        {one && <span className="text-gray-500"> · tick the other vouchers that share this bill</span>}
      </p>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onUpload} disabled={one}><Upload size={14} /> Upload one file for all</Button>
        <Button size="sm" variant="outline" className="bg-white" onClick={onCamera} disabled={one}><Camera size={14} /> Take photo</Button>
        <Button size="sm" variant="ghost" onClick={onClear}><X size={14} /> Clear</Button>
      </div>
    </div>
  );
}
