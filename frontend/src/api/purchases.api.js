import api from './axios';

// Purchase Reports -> Warehouse and Stitching (backend controllers/purchases.controller.js):
// ROMS's receipts and challans, one record per ROMS line -- listed by delivery
// (an Incoming No from one vendor, or a challan) -- each with its files, bill
// check and the Purchase Head -> Accountant Head approval. Seeing it is
// purchases.view; the bill check and files are purchases.check; each head's
// step is its own permission. Files on a record go through api/files.api.js
// with { purchaseRecordId, also }.

// page: 'warehouse' | 'stitching'. params: { company_id, fy, month, status, q, page, page_size }
// -> { rows: [record], total, page, page_size, counts: { <status>: n, all },
//      companies: [{ id, name }], fy, fy_label, years: [{ fy, label }],
//      months: ['YYYY-MM', the year's begun months, newest first], today,
//      roms: { connected, read_at, error } }
// record: { id, kind, status, label, date, delivery: { key, at, label }, incoming, no_incoming, bad_incoming,
//           billing: [], vendor, party,
//           lines: [{ key, incoming, date, billing, po, article, rate, qty, uom, received_unit, roms_metres,
//                     from_stage, to_stage, removed? }] (one),
//           files, comments: [{ id, text, name, at }] (oldest first), check: { by, name, at, note }, draft_note (kept by a recall), received: { qty, unit },
//           purchase_approval, accounts_approval,
//           sent_back: { name, at, step, reason }, changed: { at, changes }, last_change }
//   status is the line's queue: to_check, with_purchase_head, with_accounts_head,
//   approved (or removed, listed only under All). sent_back and changed are notes.
//   received_unit: pcs on socks, m on taga, else null -- the line wants the figure
//   received before it is sent. roms_metres: ROMS's own count of a taga receipt.
export async function getPurchaseRecords(page, params) {
  const { data } = await api.get(`/purchases/${page}/records`, { params });
  return data;
}

// One record, with its delivery's lines for the bill check's ticks:
// record + { delivery_lines: [{ id, status, article, billing, po, qty, uom, rate, files, received_unit, roms_metres, received }] }
export async function getPurchaseRecord(id) {
  const { data } = await api.get(`/purchases/records/${id}`);
  return data;
}

// Read ROMS now. -> { ok, error?, roms }
export async function refreshPurchases() {
  const { data } = await api.post('/purchases/refresh');
  return data;
}

// Send these lines for approval (the bill check; the ticked lines of a delivery,
// or those ticked on the page): each
// goes to the Purchase Head, its files locked. received: { [id]: qty }, the figure
// received on socks and taga lines. -> { checked, skipped: [{ id, reason }] }
export async function saveBillChecks(ids, note, received) {
  const { data } = await api.post('/purchases/check', { ids, note, ...(received ? { received } : {}) });
  return data;
}

// step: 'purchase' | 'accounts'. -> { approved, skipped: [{ id, reason }] }
export async function approvePurchaseRecords(step, ids) {
  const { data } = await api.post(`/purchases/${step === 'purchase' ? 'purchase' : 'accounts'}-head/approve`, { ids });
  return data;
}

// A head sends a line back with a reason: at their step, or after approving it
// (even once it is approved). -> record
export async function sendBackPurchaseRecord(step, id, reason) {
  const { data } = await api.post(`/purchases/records/${id}/${step === 'purchase' ? 'purchase' : 'accounts'}-head/send-back`, { reason });
  return data;
}

// Comment on a line, at any stage: it changes nothing else on it. -> record
export async function addPurchaseComment(id, text) {
  const { data } = await api.post(`/purchases/records/${id}/comments`, { text });
  return data;
}

// Take lines back one step before the next person acts: from the Purchase
// Head (back to the bill check), or the Purchase Head's approval from the
// Accountant Head. items: [{ id, from: the status seen }], so a line that moved
// on meanwhile is refused, not recalled. -> { recalled, skipped: [{ id, reason }] }
export async function recallPurchaseRecords(items) {
  const { data } = await api.post('/purchases/recall', { items });
  return data;
}
