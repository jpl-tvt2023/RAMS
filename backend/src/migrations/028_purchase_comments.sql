-- Purchase Reports, comments on a line (the user, 2026-12-26). The checker, the
-- Purchase Head and the Accountant Head can write one at any stage, even once
-- the line is approved. The Note column stays RAMS's own story of the line.
-- A comment changes nothing else on the line, and is never edited or deleted
-- from the page. Each one is also in the line's history (audit_logs), which is
-- what keeps a commented line as Removed in ROMS when ROMS deletes it.

CREATE TABLE IF NOT EXISTS purchase_comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id  INTEGER NOT NULL REFERENCES purchase_records(id),
  text       TEXT    NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_purchase_comments_record ON purchase_comments (record_id)
