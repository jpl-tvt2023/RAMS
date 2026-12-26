// Attachments (Tally Reports -> Attachments): a company's vouchers in a
// financial year, the way Tally's voucher registers show them, with what each
// one still needs -- its document (a file) and its narration. Worked out at
// read time from the Tally copy. Nothing is stored here and nothing is
// written to Tally.
//
//   tabs       Invoice (Sales), Payments (Payment), Receipts (Receipt), Debit
//              Note, Credit Note and Journal -- Tally's own types. A
//              marketplace DN that Tally books as a Credit Note is on the
//              Credit Note tab here. Journals take no file here (the user,
//              2026-12-26): only a missing narration needs attention.
//   months     April to March. Each month: how many vouchers, how many need
//              attention (no narration where the narration check asks for
//              one, or no file), and the register's Debit or Credit: Sales,
//              Receipts and Debit Notes credit, Payments and Credit Notes
//              debit, and a Journal, which always balances, both.
//   vouchers   one month of one tab: number, ledger, city, amount, e-invoice,
//              files, narration and the last change made in RAMS.
//
// A Payment's party in Tally is usually the bank or cash it was paid from, so
// its Ledger is who was paid: the ledgers it debits. A Receipt's Ledger is who
// paid: the ledgers it credits (its Tally party is sometimes the bank). Both
// are read off each ledger's net amount -- negative debit, positive credit --
// not Tally's is_debit flag, which a loan recovered on a salary payment gets
// wrong.
//
// A Receipt's amount is what it received: each ledger's net credit, summed.
// Its stored total is one party line, which is only part of it when the
// receipt settles bills over several lines.
//
// A Journal has no payer or payee, so it shows the ledgers it debits and the
// ledgers it credits. They are read line by line, not netted: a journal moving
// an amount between two bills of one ledger has that ledger on both sides. Its
// amount is its total debits (its stored total, too, is only one line's).
const { SYNC_FROM } = require('../config/env');
const {
  fyLabel, monthsOf, monthLabel, yearsOf, pickYear,
} = require('../services/financialYear');
const { loadNarrationRule, narrationOf } = require('../services/narration');
const { filesFor } = require('../services/files');
const { lastChanges } = require('../services/lastChange');

const TABS = [
  { key: 'invoice', label: 'Invoice', base_type: 'Sales', side: 'credit', number_label: 'Invoice no', einvoice: true, files: true },
  { key: 'payment', label: 'Payments', base_type: 'Payment', side: 'debit', number_label: 'Voucher no', einvoice: false, files: true },
  { key: 'receipt', label: 'Receipts', base_type: 'Receipt', side: 'credit', number_label: 'Voucher no', einvoice: false, files: true },
  { key: 'dn', label: 'Debit Note', base_type: 'Debit Note', side: 'credit', number_label: 'Debit Note no', einvoice: true, files: true },
  { key: 'cn', label: 'Credit Note', base_type: 'Credit Note', side: 'debit', number_label: 'Credit Note no', einvoice: true, files: true },
  { key: 'journal', label: 'Journal', base_type: 'Journal', side: 'both', number_label: 'Journal no', einvoice: false, files: false },
];
const TAB_BY_KEY = new Map(TABS.map((t) => [t.key, t]));
const LIVE = 'v.deleted_at IS NULL AND v.is_cancelled = 0 AND v.is_optional = 0';
const NO_NARRATION = "COALESCE(TRIM(v.narration), '') = ''";
// "This voucher has no file, on a tab whose vouchers take one" (f: its files).
const NO_FILE = `(f.voucher_guid IS NULL AND v.base_type IN (${TABS.filter((t) => t.files).map((t) => `'${t.base_type}'`).join(',')}))`;
// The amount of each Receipt and Journal of `vouchers` (a filter on
// tally_vouchers v), whose stored total may be one line's: voucher_id ->
// line_paise. A Receipt's is each ledger's net credit summed, a Journal's its
// debit lines summed; null when there is none.
const amountSql = (vouchers) => `
  SELECT voucher_id, NULLIF(SUM(CASE WHEN base_type = 'Journal' THEN debits WHEN net > 0 THEN net ELSE 0 END), 0) AS line_paise FROM (
    SELECT l.voucher_id, v.base_type, SUM(l.amount_paise) AS net,
           SUM(CASE WHEN l.amount_paise < 0 THEN -l.amount_paise ELSE 0 END) AS debits
      FROM tally_vch_ledger_lines l JOIN tally_vouchers v ON v.id = l.voucher_id
     WHERE v.base_type IN ('Receipt','Journal') AND ${vouchers}
     GROUP BY l.voucher_id, lower(l.ledger))
   GROUP BY voucher_id`;
const CHUNK = 400;
const PAGE_SIZE = 50;
const PAGE_SIZE_MAX = 10000; // a CSV download asks for the whole month

const rowsOf = async (client, sql, args = []) => (await client.execute({ sql, args })).rows;
const n = (v) => (v == null ? 0 : Number(v));
const marks = (k) => Array(k).fill('?').join(',');
const chunks = (list, size = CHUNK) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};
const lower = (s) => String(s ?? '').trim().toLowerCase();
const fail = (status, message) => Object.assign(new Error(message), { status });

// ------------------------------------------------------------ the year
// (services/financialYear.js, shared with Purchase Reports)

// ------------------------------------------------------------ the company

// The companies whose sync is on, and the one asked for: an id, or 'default'
// (the starred company, else the first by code). One company at a time, as
// Tally's registers are.
async function pickCompany(client, value) {
  const companies = (await rowsOf(client, 'SELECT id, code, name, is_default FROM tally_companies WHERE sync_enabled = 1 ORDER BY code, id'))
    .map((c) => ({ id: Number(c.id), code: c.code, name: c.name, is_default: Boolean(c.is_default) }));
  if (!companies.length) throw fail(404, 'No Tally company is synced yet. Turn one on under Admin -> Tally companies.');
  let company;
  if (value == null || value === '' || value === 'default') company = companies.find((c) => c.is_default) || companies[0];
  else company = companies.find((c) => c.id === Number(value));
  if (!company) throw fail(404, 'That company isn’t synced');
  return { company, companies };
}

// ------------------------------------------------------------ the narration rule

// SQL for "this voucher needs a narration and has none", from the rule set on
// Admin -> Tally companies (narration_settings), as narrationOf decides it.
function noNarrationSql(rule) {
  const parts = [NO_NARRATION];
  const args = [];
  if (rule.types) {
    parts.push(`v.base_type IN (${marks(rule.types.length)})`);
    args.push(...rule.types);
  }
  if (rule.required_from) {
    parts.push('v.date >= ?');
    args.push(rule.required_from);
  }
  return { sql: `(${parts.join(' AND ')})`, args };
}

// ------------------------------------------------------------ months

/**
 * Every tab's months of one company's financial year, in one query:
 * { tabs: [{ key, label, base_type, side, einvoice, files, months, totals }] }.
 * A month's amounts go in its Debit or its Credit: the tab's side ('both' for
 * Journals). no_file stays 0 on a tab whose vouchers take no file.
 */
async function loadMonths(client, { companyId, fy, rule = null }) {
  const narr = noNarrationSql(rule || await loadNarrationRule(client));
  const months = monthsOf(fy);
  const rows = await rowsOf(client, `
    SELECT v.base_type, substr(v.date, 1, 7) AS month, COUNT(*) AS vouchers,
           COALESCE(SUM(COALESCE(a.line_paise, ABS(v.total_paise))), 0) AS amount_paise,
           SUM(CASE WHEN ${narr.sql} THEN 1 ELSE 0 END) AS no_narration,
           SUM(CASE WHEN ${NO_FILE} THEN 1 ELSE 0 END) AS no_file,
           SUM(CASE WHEN ${narr.sql} OR ${NO_FILE} THEN 1 ELSE 0 END) AS needs_attention
      FROM tally_vouchers v
      LEFT JOIN (SELECT DISTINCT voucher_guid FROM voucher_files WHERE company_id = ?) f ON f.voucher_guid = v.guid
      LEFT JOIN (${amountSql(`v.company_id = ? AND v.date >= ? AND v.date <= ? AND ${LIVE}`)}) a ON a.voucher_id = v.id
     WHERE v.company_id = ? AND v.base_type IN (${marks(TABS.length)}) AND v.date >= ? AND v.date <= ? AND ${LIVE}
     GROUP BY v.base_type, month`, [
    ...narr.args, ...narr.args, companyId, companyId, months[0].from, months[11].to,
    companyId, ...TABS.map((t) => t.base_type), months[0].from, months[11].to,
  ]);
  const found = new Map(rows.map((r) => [`${r.base_type}|${r.month}`, r]));

  const tabs = TABS.map((t) => {
    const totals = {
      vouchers: 0, needs_attention: 0, no_narration: 0, no_file: 0, debit_paise: 0, credit_paise: 0,
    };
    const list = months.map((m) => {
      const r = found.get(`${t.base_type}|${m.month}`);
      const inCopy = m.to >= SYNC_FROM;
      const amount = n(r?.amount_paise);
      const out = {
        month: m.month,
        label: monthLabel(m.month),
        in_copy: inCopy,
        from: inCopy && SYNC_FROM > m.from ? SYNC_FROM : null, // the copy starts part-way through it
        vouchers: n(r?.vouchers),
        needs_attention: n(r?.needs_attention),
        no_narration: n(r?.no_narration),
        no_file: n(r?.no_file),
        debit_paise: t.side === 'credit' ? 0 : amount,
        credit_paise: t.side === 'debit' ? 0 : amount,
      };
      for (const k of Object.keys(totals)) totals[k] += out[k];
      return out;
    });
    return {
      key: t.key, label: t.label, base_type: t.base_type, side: t.side, einvoice: t.einvoice, files: t.files, number_label: t.number_label, months: list, totals,
    };
  });
  return { tabs };
}

// ------------------------------------------------------------ one month

// The ledgers each voucher debits (side 'debit': who a Payment paid) or
// credits ('credit': who paid a Receipt) -- negative is debit, positive credit
// -- in Tally's line order: voucher id -> [names]. Each ledger's lines are
// netted first, unless net is false (Journals): then a ledger with a line on
// each side is on both.
async function ledgersBySide(client, ids, side, { net = true } = {}) {
  const out = new Map();
  const keep = {
    debit: net ? 'net < 0' : 'lowest < 0',
    credit: net ? 'net > 0' : 'highest > 0',
  }[side];
  for (const part of chunks(ids)) {
    const rows = await rowsOf(client, `
      SELECT voucher_id, ledger FROM (
        SELECT voucher_id, MIN(ledger) AS ledger, MIN(line_no) AS first_line, SUM(amount_paise) AS net,
               MIN(amount_paise) AS lowest, MAX(amount_paise) AS highest
          FROM tally_vch_ledger_lines WHERE voucher_id IN (${marks(part.length)})
         GROUP BY voucher_id, lower(ledger))
       WHERE ${keep} ORDER BY voucher_id, first_line`, part);
    for (const r of rows) {
      const k = Number(r.voucher_id);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(r.ledger);
    }
  }
  return out;
}

// Which side a tab's Ledger is read from: Payments who was paid, Receipts
// who paid. Journals show both sides; other tabs show Tally's party.
const LEDGER_SIDE = { Payment: 'debit', Receipt: 'credit' };

// The ledgers of a tab's vouchers: (voucher) => { ledger, ledgers }, and for
// Journals { debit_ledgers, credit_ledgers } too. A Journal's `ledger` (whose
// city it shows) is Tally's party, else the first it debits.
async function ledgersFor(client, tab, vouchers) {
  const ids = vouchers.map((v) => v.id);
  if (tab.side === 'both') {
    const [debits, credits] = await Promise.all(['debit', 'credit'].map((side) => ledgersBySide(client, ids, side, { net: false })));
    return (v) => {
      const debit = debits.get(v.id) || [];
      const credit = credits.get(v.id) || [];
      const ledgers = [...new Set([...debit, ...credit])];
      return {
        ledger: v.party || ledgers[0] || null, ledgers: ledgers.length ? ledgers : [v.party].filter(Boolean), debit_ledgers: debit, credit_ledgers: credit,
      };
    };
  }
  const side = LEDGER_SIDE[tab.base_type];
  const sided = side ? await ledgersBySide(client, ids, side) : new Map();
  return (v) => {
    const ledgers = sided.get(v.id) || [];
    const ledger = ledgers[0] || v.party || null;
    return { ledger, ledgers: ledgers.length ? ledgers : [ledger].filter(Boolean) };
  };
}

/**
 * Each row's city, first found: the ledger's City in Tally, else the city on
 * the ROMS PO the voucher is linked to (an invoice's PO, a credit note's RTV
 * row's PO), else on the latest PO linked to an invoice of the same party.
 * rows: [{ guid, ledger }] -> (row) => { city, city_from, pincode }.
 */
async function citiesFor(client, companyId, rows) {
  const names = [...new Set(rows.map((r) => lower(r.ledger)).filter(Boolean))];
  const guids = [...new Set(rows.map((r) => r.guid))];
  const tally = new Map();
  for (const part of chunks(names)) {
    const found = await rowsOf(client, `SELECT name, city, pincode FROM tally_ledgers
                                          WHERE company_id = ? AND deleted_at IS NULL AND lower(name) IN (${marks(part.length)})`, [companyId, ...part]);
    for (const r of found) tally.set(lower(r.name), { city: r.city || null, pincode: r.pincode || null });
  }
  const onPo = new Map();
  for (const part of chunks(guids)) {
    const found = await rowsOf(client, `
      SELECT d.voucher_guid, p.city FROM doc_links d
        JOIN match_results m ON m.target_kind = d.target_kind AND m.target_id = d.target_id AND m.outcome = 'linked'
        JOIN roms_pos p ON p.po_id = m.po_id
       WHERE d.company_id = ? AND d.status IN ('auto','confirmed') AND d.target_kind IN ('po','rtv')
         AND COALESCE(TRIM(p.city), '') <> '' AND d.voucher_guid IN (${marks(part.length)})`, [companyId, ...part]);
    for (const r of found) if (!onPo.has(r.voucher_guid)) onPo.set(r.voucher_guid, r.city);
  }
  const ofParty = new Map();
  const wanted = names.filter((nm) => !tally.get(nm)?.city);
  for (const part of chunks(wanted)) {
    // SQLite gives the city of the row holding MAX(v.date): the latest PO.
    const found = await rowsOf(client, `
      SELECT lower(v.party) AS party, p.city, MAX(v.date) AS at FROM tally_vouchers v
        JOIN doc_links d ON d.company_id = v.company_id AND d.voucher_guid = v.guid AND d.target_kind = 'po' AND d.status IN ('auto','confirmed')
        JOIN match_results m ON m.target_kind = 'po' AND m.target_id = d.target_id AND m.outcome = 'linked'
        JOIN roms_pos p ON p.po_id = m.po_id
       WHERE v.company_id = ? AND v.deleted_at IS NULL AND COALESCE(TRIM(p.city), '') <> '' AND lower(v.party) IN (${marks(part.length)})
       GROUP BY lower(v.party)`, [companyId, ...part]);
    for (const r of found) ofParty.set(r.party, r.city);
  }
  return (row) => {
    const t = tally.get(lower(row.ledger)) || {};
    if (t.city) return { city: t.city, city_from: 'tally', pincode: t.pincode || null };
    if (onPo.has(row.guid)) return { city: onPo.get(row.guid), city_from: 'po', pincode: t.pincode || null };
    if (ofParty.has(lower(row.ledger))) return { city: ofParty.get(lower(row.ledger)), city_from: 'party_po', pincode: t.pincode || null };
    return { city: null, city_from: null, pincode: t.pincode || null };
  };
}

const matches = (q, ...values) => {
  const s = lower(q);
  return !s || values.some((v) => v != null && String(v).toLowerCase().includes(s));
};

/**
 * One tab's vouchers in one month, ordered as Tally's register lists them
 * (date, then entry). only='attention' keeps those that need something; q
 * finds a number, ledger, Ack No or IRN. Pages as the other reports do.
 */
async function loadVouchers(client, {
  companyId, fy, tab: tabKey, month, only = null, q = '', page = 1, pageSize = PAGE_SIZE, rule = null,
}) {
  const tab = TAB_BY_KEY.get(tabKey);
  if (!tab) throw fail(400, `Unknown tab: choose ${TABS.map((t) => t.key).join(', ')}`);
  const m = monthsOf(fy).find((x) => x.month === month);
  if (!m) throw fail(400, `Choose a month of ${fyLabel(fy)} (YYYY-MM)`);
  if (m.to < SYNC_FROM) throw fail(400, `${monthLabel(month)} is before RAMS’s copy of Tally, which starts on ${SYNC_FROM}`);
  const r = rule || await loadNarrationRule(client);

  const vouchers = (await rowsOf(client, `
    SELECT v.id, v.guid, v.number, v.date, v.voucher_type, v.base_type, v.party, v.narration, v.total_paise,
           v.einvoice_read, v.irn, v.irn_ack_no, v.irn_ack_date, v.irn_cancelled,
           EXISTS (SELECT 1 FROM voucher_files f WHERE f.company_id = v.company_id AND f.voucher_guid = v.guid) AS has_file,
           a.line_paise
      FROM tally_vouchers v
      LEFT JOIN (${amountSql(`v.company_id = ? AND v.date >= ? AND v.date <= ? AND ${LIVE}`)}) a ON a.voucher_id = v.id
     WHERE v.company_id = ? AND v.base_type = ? AND v.date >= ? AND v.date <= ? AND ${LIVE}
     ORDER BY v.date, v.id`, [companyId, m.from, m.to, companyId, tab.base_type, m.from, m.to])).map((v) => ({ ...v, id: Number(v.id) }));

  const ledgersOf = await ledgersFor(client, tab, vouchers);
  const all = vouchers.map((v) => {
    const narration = narrationOf(r, v);
    const hasFile = Boolean(Number(v.has_file));
    return {
      id: v.id,
      guid: v.guid,
      number: v.number,
      date: v.date,
      voucher_type: v.voucher_type,
      amount_paise: v.line_paise != null ? n(v.line_paise) : Math.abs(n(v.total_paise)),
      party: v.party,
      ...ledgersOf(v),
      einvoice: {
        read: Boolean(Number(v.einvoice_read)),
        irn: v.irn || null,
        ack_no: v.irn_ack_no || null,
        ack_date: v.irn_ack_date || null,
        cancelled: Boolean(Number(v.irn_cancelled)),
      },
      ...narration,
      has_file: hasFile,
      needs_attention: narration.narration_missing || (tab.files && !hasFile),
    };
  });

  const list = all.filter((v) => (only !== 'attention' || v.needs_attention)
    && matches(q, v.number, ...v.ledgers, v.party, v.einvoice.ack_no, v.einvoice.irn));
  const size = Math.min(PAGE_SIZE_MAX, Math.max(1, Number.parseInt(pageSize, 10) || PAGE_SIZE));
  const pageNo = Math.max(1, Number.parseInt(page, 10) || 1);
  const rows = list.slice((pageNo - 1) * size, pageNo * size);

  const [found, changes, cityOf] = await Promise.all([
    filesFor(client, { vouchers: rows.map((v) => [companyId, v.guid]) }),
    lastChanges(client, 'tally_vouchers', rows.map((v) => v.id)),
    citiesFor(client, companyId, rows),
  ]);
  return {
    tab: tab.key,
    month,
    label: monthLabel(month),
    from: SYNC_FROM > m.from ? SYNC_FROM : null,
    counts: { all: all.length, needs_attention: all.filter((v) => v.needs_attention).length },
    totals: { vouchers: list.length, amount_paise: list.reduce((a, v) => a + v.amount_paise, 0) },
    einvoice_unread: tab.einvoice ? all.filter((v) => !v.einvoice.read).length : 0,
    total: list.length,
    page: pageNo,
    page_size: size,
    rows: rows.map((v) => ({
      ...v, ...cityOf(v), files: found.voucher(companyId, v.guid), last_change: changes.get(String(v.id)) || null,
    })),
  };
}

module.exports = {
  TABS, monthsOf, fyLabel, yearsOf, pickYear, pickCompany, loadMonths, loadVouchers, citiesFor,
};
