-- What the marketplace PO says each line costs (the user, 2026-12-26), read
-- from ROMS with the lines. Match review shows a PO beside the Tally invoices
-- that billed it, line by line, and marks what differs.
--   rate     per unit, before tax
--   gst_pct  the GST rate in percent, null where the PO prints none (Amazon Now)
-- Tax and total are worked out from these and qty. Both are null until ROMS
-- sends them (ROMS migration 116), and stay null on a PO imported into ROMS
-- before that, or typed in by hand.

ALTER TABLE roms_po_lines ADD COLUMN rate REAL;

ALTER TABLE roms_po_lines ADD COLUMN gst_pct REAL
