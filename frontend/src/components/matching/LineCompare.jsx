import { compareLines, invoicesToCompare, DIFFERENCES } from '../../utils/lineCompare';
import { DIFFERS } from '../../utils/highlights';
import { formatRupees } from '../../utils/formatters';
import { TABLE_BOX, STICKY_HEAD, HEAD_CELL } from '../ui/tableBox';

// A PO beside the Tally invoices that billed it, line by line, in the client's
// own layout (2026-12-26): what the PO says, then what Tally says. The PO's GST
// Amount, Amount and totals are worked out; Tally's figures are its own
// (2027-01-02). There is no flag column: a cell that differs is light red, and
// the legend under the table says why. It shows; it decides nothing
// (utils/lineCompare.js).
const PO_COLUMNS = ['Qty', 'Rate', 'GST Amount', 'Amount'];
const TALLY_COLUMNS = ['Qty', 'Rate', 'Per', 'Amount'];
const PO_SPAN = PO_COLUMNS.length + 1; // with the PO line itself
const TALLY_SPAN = TALLY_COLUMNS.length + 1; // with the description
// Taller than other tables in a popup (IN_POPUP): this one is what the popup
// is opened for.
const TALL = 'max-h-[55vh]';
const CELL = 'px-2 py-1.5 align-top';
const NUM = `${CELL} text-right tabular-nums whitespace-nowrap`;
const SIDE = 'border-l-2 border-gray-300'; // where the Tally side starts

const rupees = (paise) => formatRupees(paise);
const count = (n) => (n == null ? '—' : Number(Number(n).toFixed(2)).toLocaleString('en-IN'));
const list = (values, format) => values.map(format).join(', ') || '—';
const percent = (pct) => (pct == null ? '—' : `${pct}%`);
// One unit has it in the Per column; several are named with each quantity.
const quantities = (qs) => (qs.length > 1 ? list(qs, (q) => [count(q.qty), q.unit].filter(Boolean).join(' ')) : count(qs[0]?.qty));
const lineCount = (n) => `${n} ${n === 1 ? 'line' : 'lines'}`;
const numbersOf = (vs) => vs.map((v) => v.number).join(', ').replace(/, ([^,]*)$/, ' and $1');

function comparedWith({ invoices, how }, canTick) {
  const names = numbersOf(invoices);
  if (how === 'linked') return invoices.length > 1 ? `Compared with ${names}, added together.` : `Compared with ${names}.`;
  if (how === 'ticked') return invoices.length > 1 ? `Compared with the ticked invoices, added together: ${names}.` : `Compared with the ticked invoice, ${names}.`;
  if (how === 'candidate') return `Compared with ${names}, the only invoice RAMS found. It isn’t linked yet.`;
  if (how === 'several') return canTick ? 'RAMS found more than one invoice. Tick one below to compare it with the PO.' : 'RAMS found more than one invoice and none is linked yet, so there is nothing to compare with.';
  return 'There is no Tally invoice to compare with yet.';
}

// One figure. why: the reason it is light red, also read out by screen readers.
function Figure({ children, sub, why }) {
  return (
    <td title={why} className={`${NUM} ${why ? DIFFERS.className : ''}`}>
      {children}
      {why && <span className="sr-only"> ({why})</span>}
      {sub && <span className="block text-xs text-gray-500">{sub}</span>}
    </td>
  );
}

function Row({ row, several, comparing }) {
  const { po, tally, only, diff } = row;
  const why = (column) => diff[column] && DIFFERENCES[diff[column]].cell(several);
  return (
    <tr className={`border-t border-gray-100 ${only ? DIFFERS.className : ''}`}>
      {po ? (
        <>
          <td className={CELL}>
            <span className="font-medium">{po.sku || 'No SKU in ROMS'}</span>
            {po.codes.length > 0 && <span className="block text-xs text-gray-500 break-all">{po.codes.join(', ')}</span>}
          </td>
          <Figure why={why('qty')}>{count(po.qty)}</Figure>
          <Figure why={why('rate')}>{list(po.rates, rupees)}</Figure>
          <Figure sub={po.gst_pcts.some((pct) => pct != null) && list(po.gst_pcts, percent)}>{formatRupees(po.gst)}</Figure>
          <Figure>{formatRupees(po.amount)}</Figure>
        </>
      ) : <td colSpan={PO_SPAN} className={CELL}>Not on the PO</td>}
      {tally ? (
        <>
          <td className={`${CELL} ${SIDE} min-w-48`}>{tally.items.map((name) => <span key={name} className="block break-words">{name}</span>)}</td>
          <Figure why={why('qty')}>{quantities(tally.quantities)}</Figure>
          <Figure why={why('rate')}>{list(tally.rates, rupees)}</Figure>
          <td className={`${CELL} whitespace-nowrap`}>{tally.per || '—'}</td>
          <Figure>{formatRupees(tally.amount)}</Figure>
        </>
      ) : <td colSpan={TALLY_SPAN} className={`${CELL} ${SIDE} ${comparing ? '' : 'text-gray-400'}`}>{comparing ? `Not on the ${several ? 'invoices' : 'invoice'}` : '—'}</td>}
    </tr>
  );
}

// Why a "—" is there, and anything else the figures need said about them.
function notesOf({ blanks, hasDozens, otherPrice, hasCharges }, poLines, several) {
  const it = several ? 'These invoices have' : 'This invoice has';
  return [
    poLines.some((l) => l.rate != null) && 'The PO’s GST Amount, Amount and totals are worked out by RAMS from its Qty, Rate and GST %. Tally’s figures are its own.',
    blanks.includes('no_items') && `${it} no item lines in Tally, so there is nothing to compare.`,
    blanks.includes('po_rate') && (poLines.some((l) => l.rate != null)
      ? 'ROMS has no rate for some of this PO’s lines, so those and the PO’s totals stay blank (—).'
      : 'ROMS has no rate for this PO, so its Rate, GST Amount, Amount and totals stay blank (—): it was imported before ROMS kept rates, or typed in by hand.'),
    blanks.includes('po_gst') && 'ROMS has no GST rate for some of this PO’s lines, so their GST Amount and the PO’s GST and total stay blank (—).',
    blanks.includes('tally_rate') && 'Tally has no rate on some items, so those stay blank (—).',
    blanks.includes('tally_gst') && 'RAMS can’t tell which of the ledgers in Tally are the GST here, so it stays blank (—).',
    hasDozens && 'An item billed in dozens is compared with the PO as 12 pieces a dozen.',
    otherPrice && 'On some items Tally’s Amount isn’t its Qty × Rate: a discount, or a rate per another unit. The PO’s rate is compared with what the Amount comes to.',
    hasCharges && `The ${several ? 'invoices’' : 'invoice’s'} total isn’t just the items and GST: it also has freight, a discount, other charges or round-off in it.`,
  ].filter(Boolean);
}

export default function LineCompare({
  lines = [], ticks, linked, candidates, canTick,
}) {
  if (!lines.length) return null;
  const chosen = invoicesToCompare({ ticks, linked, candidates });
  const result = compareLines(lines, chosen.invoices);
  const { rows, totals, reasons, blanks } = result;
  const several = chosen.invoices.length > 1;
  const comparing = chosen.invoices.length > 0 && !blanks.includes('no_items');
  const notes = notesOf(result, lines, several);

  return (
    <section aria-label="PO and Tally, line by line">
      <h3 className="font-semibold text-gray-900">PO and Tally, line by line</h3>
      <p className="text-gray-500 mt-0.5">{comparedWith(chosen, canTick)}</p>
      <div className={`${TABLE_BOX} ${TALL} mt-1 border border-gray-200 rounded-lg`}>
        <table className="w-full text-sm">
          <thead className={STICKY_HEAD}>
            <tr className="text-left text-gray-900">
              <th colSpan={PO_SPAN} scope="colgroup" className={`px-2 py-1.5 font-semibold ${HEAD_CELL}`}>As per PO</th>
              <th colSpan={TALLY_SPAN} scope="colgroup" className={`px-2 py-1.5 font-semibold ${SIDE} ${HEAD_CELL}`}>As per Tally</th>
            </tr>
            <tr className="text-left text-gray-600">
              <th scope="col" className={`px-2 py-1.5 font-semibold whitespace-nowrap ${HEAD_CELL}`}>PO lines ({lines.length})</th>
              {PO_COLUMNS.map((h) => <th key={h} scope="col" className={`px-2 py-1.5 font-semibold whitespace-nowrap text-right ${HEAD_CELL}`}>{h}</th>)}
              <th scope="col" className={`px-2 py-1.5 font-semibold whitespace-nowrap ${SIDE} ${HEAD_CELL}`}>Description of goods</th>
              {TALLY_COLUMNS.map((h) => <th key={h} scope="col" className={`px-2 py-1.5 font-semibold whitespace-nowrap ${h === 'Per' ? '' : 'text-right'} ${HEAD_CELL}`}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => <Row key={r.key} row={r} several={several} comparing={comparing} />)}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gray-300 font-semibold text-gray-900">
              <td className={CELL}>Total</td>
              <Figure>{count(totals.po.qty)}</Figure>
              <td />
              <Figure>{formatRupees(totals.po.gst)}</Figure>
              <Figure>{formatRupees(totals.po.amount)}</Figure>
              <td className={`${CELL} ${SIDE}`}>Total</td>
              <Figure>{quantities(totals.tally.quantities)}</Figure>
              <td colSpan={2} />
              <Figure>{formatRupees(totals.tally.amount)}</Figure>
            </tr>
            {[['GST', 'gst'], ['total', 'total']].map(([what, key]) => (
              <tr key={key} className="text-gray-900">
                <td colSpan={PO_SPAN - 1} className={CELL}>PO {what}</td>
                <Figure>{formatRupees(totals.po[key])}</Figure>
                {chosen.invoices.length > 0 ? (
                  <>
                    <td colSpan={TALLY_SPAN - 1} className={`${CELL} ${SIDE}`}>{several ? 'Invoices’' : 'Invoice'} {what}</td>
                    <Figure>{formatRupees(totals.tally[key])}</Figure>
                  </>
                ) : <td colSpan={TALLY_SPAN} className={SIDE} />}
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
      {(comparing || notes.length > 0) && (
        <div role="note" aria-label="Why cells are light red" className="mt-1.5 space-y-1 text-xs text-gray-600">
          {comparing && reasons.length === 0 && (
            <p>{blanks.length ? 'Nothing is light red: whatever can be compared is the same on both sides.' : 'Nothing is light red: the PO and Tally are the same on every line.'}</p>
          )}
          {reasons.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium text-gray-700"><span className={`inline-block w-4 h-3 mr-1.5 align-baseline rounded-sm border border-red-200 ${DIFFERS.className}`} aria-hidden="true" />Light red:</span>
              <ul className="space-y-0.5">
                {reasons.map((r) => <li key={r.code}>{DIFFERENCES[r.code].legend(several)} ({lineCount(r.count)})</li>)}
              </ul>
            </div>
          )}
          {notes.map((n) => <p key={n}>{n}</p>)}
        </div>
      )}
    </section>
  );
}
