-- How many live vouchers each company has, stored on its sync state.
--
-- The Dashboard's Tally sync card asks every minute, from every open tab, and
-- counted every voucher each time. Turso bills every row read, so the count is
-- now kept here: agent.controller.js finish() counts once as each run ends.
-- NULL means no run has ended yet, and the card counts live until one does.
--
-- Additive only, so apply it BEFORE the deploy: the new code reads the column,
-- old code never does. Runs that end in between are caught by the next one.
--
-- No semicolons may appear in these comments -- migrate.js splits on them.

ALTER TABLE tally_sync_state ADD COLUMN voucher_count INTEGER;

UPDATE tally_sync_state SET voucher_count =
  (SELECT COUNT(*) FROM tally_vouchers v WHERE v.company_id = tally_sync_state.company_id AND v.deleted_at IS NULL)
