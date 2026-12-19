-- Purchase Reports, the quantity received (the user, 2026-12-19). Two products
-- arrive in a different unit from the one they are ordered in, and the
-- checker enters what came, from the bill, when attaching it:
--   - socks, ordered in dozens and received in pieces (pcs)
--   - fabric in taga, ordered in taga and received in metres (m)
-- Which lines these are is decided from ROMS's article (purchases/lines.js,
-- receivedUnitOf), not stored. On those lines Send for approval needs it.
--   received_qty    the figure the checker entered, kept through a recall or
--                   a send back so the next send has it
--   received_unit   the unit it was entered in, pcs or m, so the figure reads
--                   the same later whatever ROMS's article says by then
-- ROMS also counts a taga receipt in metres when it is booked in. RAMS's copy
-- keeps that figure (qty_in_metres) to show beside the checker's. It is null
-- until ROMS sends it.

ALTER TABLE purchase_records ADD COLUMN received_qty REAL;

ALTER TABLE purchase_records ADD COLUMN received_unit TEXT;

ALTER TABLE roms_purchase_receipts ADD COLUMN qty_in_metres REAL
