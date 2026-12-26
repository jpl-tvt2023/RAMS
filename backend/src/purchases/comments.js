// Purchase Reports: comments on a line (migration 028; the user, 2026-12-26).
// Whoever does the bill check, and both heads, may write one at any stage --
// even once the line is approved, or removed in ROMS. A comment only adds a
// row and its history entry in one transaction: it never touches the line's
// status, approvals or files. There is no edit or delete: a comment is part of
// the line's record, so a correction is another comment.
//
// A commented line is kept when ROMS deletes it, and the page then shows it
// from the bill check's snapshot. A line not sent for approval yet has none, so
// its first comment saves one; the bill check replaces it.
const { logAction } = require('../services/auditLog.service');
const { snapshotOf } = require('./lines');
const { readRecord } = require('./records');
const { inTx } = require('./approval');

const COMMENT_MAX = 500;

const fail = (status, message) => Object.assign(new Error(message), { status });

/** Adds a comment to a record. { id: the record's id } */
async function addComment(db, id, user, { text } = {}) {
  const words = String(text ?? '').trim();
  if (!words) throw fail(400, 'Write the comment first');
  if (words.length > COMMENT_MAX) throw fail(400, `Keep the comment to ${COMMENT_MAX} characters`);
  return inTx(db, async (tx) => {
    // Shaped as the page shows it, so a removed line is still named in its history.
    const rec = await readRecord(tx, id);
    if (!rec) throw fail(404, 'That purchase record isn’t in RAMS');
    await tx.execute({
      sql: 'INSERT INTO purchase_comments (record_id, text, created_by) VALUES (?, ?, ?)',
      args: [rec.id, words, user.id],
    });
    if (rec.lines.length && !rec.lines[0].removed) {
      await tx.execute({
        sql: 'UPDATE purchase_records SET snapshot = ? WHERE id = ? AND snapshot IS NULL',
        args: [JSON.stringify(snapshotOf(rec.lines)), rec.id],
      });
    }
    await logAction({
      client: tx,
      userId: user.id,
      actionType: 'PURCHASE_COMMENT',
      description: `Comment on ${rec.label}: ${words}`,
      entityType: 'purchase_records',
      entityId: rec.id,
    });
    return { id: rec.id };
  });
}

module.exports = { addComment, COMMENT_MAX };
