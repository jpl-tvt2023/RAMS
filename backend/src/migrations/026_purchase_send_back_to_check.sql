-- Purchase Reports, every send back goes To check (the user, 2026-12-20).
-- Until now the Accountant Head's send back went to the Purchase Head (With
-- Purchase Head), who approved it again or passed it on to the checker. Now
-- whichever head sends a line back, it goes straight to the checker. This
-- moves the lines still with the Purchase Head from an Accountant Head's send
-- back to To check:
--   - sent_back_* stays, so the red note (who sent it back, and why) is kept
--   - both approvals were already cleared by the send back
--   - a row in each line's history says RAMS moved it
-- Data only. Nothing here needs the new code, and every statement can run
-- again (for a send back made by the old code between this and the deploy).

INSERT INTO audit_logs (user_id, action_type, description, entity_type, entity_id, entity_ref, changes)
SELECT NULL, 'PURCHASE_SEND_BACK', 'Moved to the checker by RAMS — a line sent back now always goes To check',
       'purchase_records', r.id, NULL,
       json_array(json_object('field', 'Status', 'old', 'With Purchase Head', 'new', 'To check'))
  FROM purchase_records r
 WHERE r.status = 'with_purchase_head' AND r.sent_back_step = 'accounts';

UPDATE purchase_records SET status = 'to_check', updated_at = datetime('now')
 WHERE status = 'with_purchase_head' AND sent_back_step = 'accounts'
