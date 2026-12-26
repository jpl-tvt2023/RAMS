// ROMS's Bill No when a PO is billed on several invoices: one number per line,
// and the date of each on the same line of Bill Date (ROMS services/billNo.js).
// Nearly always there is one. Not in docno.js, which stays the Connector's copy.
const { exactKey } = require('./docno');

const linesOf = (value) => String(value ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
// For a sentence: '1497/RM/26-27, 1576/RM/26-27'.
const inLine = (value) => linesOf(value).join(', ');

// The way staff put several invoices into the one Bill No before ROMS took
// several: '1497/RM/26-27A-1576/RM/26-27B'. True when every number is there
// whole, and all that is left are separators and single letters (A, B).
function joinedForm(typed, numbers) {
  if (numbers.length < 2) return false;
  let rest = exactKey(typed);
  for (const n of numbers.map(exactKey).sort((a, b) => b.length - a.length)) {
    if (!n || !rest.includes(n)) return false;
    rest = rest.replace(n, ' ');
  }
  return rest.split(/[^A-Z0-9]+/).filter(Boolean).every((left) => /^[A-Z]$/.test(left));
}

module.exports = { linesOf, inLine, joinedForm };
