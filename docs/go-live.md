# RAMS go-live runbook (M8)

This takes RAMS from the test setup to production, step by step. It also covers installing the Connector on the office PC and the trial weeks before auto-fill writes to ROMS on its own.

For the day itself, `go-live-cheatsheet.md` has the same steps as commands and clicks, plus the reset of a production database that began as a copy of the test one. `demo-cheatsheet.md` is the running order for showing the client.

**Who does what:**
- **You** do every step that touches production, the office PC or a secret.
- **I** (or whoever maintains RAMS) do the steps marked *maintainer*. None of them changes production until you've done your part.

**What RAMS changes in production:**
- **Tally:** nothing. It is only read.
- **ROMS:** one new system user (migration 094), and, once a field's auto-fill is switched on, that field's values.

---

## 0. Open decisions to settle first

1. **S100: which Bill No should ROMS show?** It says `758` today.
   - Invoice 758 was fully returned by CN 841 (19 Aug 2026) and re-invoiced as `1193/RM/26-27` (12 Sep), against the re-issued PO.
   - A person decides. RAMS won't change it by itself, because 758 isn't a form of 1193.
   - The choice is made either in ROMS, or in RAMS: pick 1193 on Match review, then **Write Tally's number** on Auto-fill.
2. **S292: staff fix the Bill No "1819" in ROMS.** The client confirmed it is a typo for 1219.
   - In RAMS the link is already confirmed. The row is under *Needs a person* on Auto-fill, where an Admin can write `1219/RM/26-27` instead.
3. **Rotate the RAMS Turso token.** The test database's token was once pasted into a chat.
   - Make a new one in Turso.
   - Put it in Vercel (RAMS project → Environment Variables → `TURSO_AUTH_TOKEN`) and in `backend/.env`.
   - Redeploy.
4. **The Flipkart / Amazon stock-transfer linking key** is still open.
   - Until it's decided, those vendors stay *Stock transfer — not matched* (Matching rules → Vendors).
5. **Vercel region (done):** both projects are set to Mumbai (bom1).
   - RAMS production runs there since the M7 deploy (PR #9, 2026-10-06).
   - ROMS production moves there on its next production deploy.
6. **Party Statements openings (settled):** Connector 0.6.0 reads every ledger's balance from Tally at the end of each sync (migration 017 holds them), and Party Statements starts each party from it. The ₹10,000 placeholder is used only when a sync couldn't read the balances, for example while the office PC still runs Connector 0.5.0.
7. **Ledger states and narrations (Connector 0.7.0, migration 018):** 0.7.0 reads each ledger's latest dated address and GST registration (older Connectors took the oldest, and sometimes a GST rate block's "Any"), and keeps narrations up to 2,000 characters. RAMS stores the corrected state and GSTIN on the first end-of-day run after 0.7.0 starts; an older Connector can't undo them. Migration 018 adds the Party Statements marketplaces list (Minutes, Now, Zepto), the booking window, and the narration check.
8. **The rename (migration 020, 2026-11-18): run it together with the deploy.** Debtors became *Bills Receivable* and Ledgers became *Party Statements*.
   - **What 020 does:** it renames the page's tables (`statement_settings`, `statement_marketplaces`, `statement_openings`, `voucher_files`) and the permission keys (`statements.view/files/settings`), keeping every role's ticks. It drops the empty typed-notes table.
   - **The timing:** the site in use breaks the moment 020 runs, and the new code breaks until it runs. So for each pair (the test database with the test site, then production with the PR merge), run `npm run migrate` and deploy back to back, and check the pages straight after.
   - **The guard:** 020 refuses, changing nothing, if a typed DN/CN or a file on one is still in the database.
   - **Old addresses:** the old page addresses (`/reports/debtors`, `/ledgers`) forward to `/reports/bills-receivable` and `/reports/party-statements`. The data addresses moved to `/api/reports/bills-receivable` and `/api/statements`.
9. **Attachments (migration 021 and Connector 0.8.0, 2026-11-25).** The new page *Tally Reports → Attachments* shows each month's invoices, payments, debit and credit notes, with their files, e-invoice and narration. RAMS's copy of Tally now starts on **1 April 2026** (the start of the financial year), so every month matches Tally's registers. Matching still starts on **8 June 2026** (ROMS go-live), because ROMS has no POs before then.
   - **Order, for each pair** (the test database with the test site first, then production with the PR merge), after hours:
     1. Run `npm run migrate` (021). It only adds columns and the `attachments.view` permission, so the site in use keeps working.
     2. In Vercel (the project's Environment Variables, **Production**), set `RAMS_SYNC_FROM=2026-04-01` and `RAMS_MATCH_FROM=2026-06-08`.
     3. Deploy: the test site by CLI, production by the PR merge.
     4. Install **Connector 0.8.0** on the PC that feeds that site (§3), with **Load all of Tally into RAMS now** ticked. That full load brings in April and May, and every voucher's e-invoice (IRN, Ack No, Ack date) and every ledger's City and PIN code. On a PC that already has the Connector, `C:\RAMS\Connector\rams-connector.cmd sync --kind resync` after the upgrade does the same.
   - **Between the deploy and that load,** Bills Receivable and Party Statements have only part of April and May, and Attachments says "Not read yet" for e-invoices. So run the load straight after the deploy.
   - **Check before:** `SELECT COUNT(*) FROM statement_openings` on the database. Rows there are openings loaded as at 8 June. They would now be applied at 1 April, so clear or reload them if there are any. Tally's own balances, read on every sync, don't need this.
   - **Check after:**
     - Attachments → Invoice: each month's Credit equals Tally's Sales Register (July 2026: ₹2,41,89,073.30).
     - The Payments, Debit Note and Credit Note tabs against Tally's Payment, Debit Note and Credit Note Registers.
     - Matching → Match review shows the same counts as before (no April or May invoice in it).
     - Bills Receivable's *No PO* doesn't list April or May invoices (they say "Before ROMS").
     - A Zepto party's Party Statements closing is unchanged.
   - **A day later:** count the Sales vouchers with an e-invoice in Tally and on Attachments. If RAMS has fewer, Tally didn't mark the voucher as changed when its e-invoice was generated later, and the hourly sync missed it. Tell the maintainer, and run a resync until it is fixed.
   - **Decisions for the client:**
     - Files are expected on every voucher from 1 April, here and on Party Statements, so both show April and May as orange until they have files.
     - The narration check still starts on 8 June. An Admin can move it to 1 April on Admin → Tally companies. Tally's sales invoices carry no narration today, so every invoice counts as needing attention until the check leaves Sales out or narrations are added.
10. **Purchase Reports (migration 022, 2026-11-28).** The new *Purchase Reports → Warehouse / Stitching* pages list every ROMS receipt and challan, for a bill check and the Purchase Head → Accountant Head approval.
   - **What 022 does:**
     - It rebuilds `user_roles` and `role_permissions` so they accept the two new roles, *Purchase Head* and *Accountant Head*, keeping every row.
     - It adds the purchase tables and seeds the `purchases.*` permissions.
     - It puts back the one `roms_refresh` row, which the go-live `reset-data` deleted instead of emptying.
     - It changes nothing the current code uses, so the site in use keeps working.
   - **ROMS comes first.** RAMS reads two new ROMS references, `purchase-receipts` and `purchase-challans` (ROMS branch `feature/RAMS`, read only).
     - That ROMS build must be deployed to the ROMS the site reads: the test ROMS for the test site, ROMS production for production.
     - Its database needs ROMS migration **107** (the receipt's warehouse). The ROMS **test** database was at 103 on 28 Nov.
     - Until then the pages say "ROMS doesn't send purchases yet", or show ROMS's error. Nothing else breaks.
   - **Order, for each pair** (the test database with the test site first, then production with the PR merge):
     1. Deploy ROMS with the new references.
     2. Run `npm run migrate` (022) on the RAMS database.
     3. Deploy RAMS.
     4. Production also needs the ROMS integration switched on (§2).
   - **Check after:**
     - *Purchase Reports → Warehouse* says "Read from ROMS" with a time, and lists records.
     - On the ROMS test data (to 25 Nov): 302 records on Warehouse, and 162 on Stitching (104 deliveries and 58 challans).
     - *Admin → Roles & permissions* has columns for both heads.
   - **Then, on Users:** tick *Purchase Head* or *Accountant Head* beside each approver's usual role (for example Accountant + Accountant Head). A person can now hold several roles.
   - **Status (28 Nov):** 022 is applied on both databases; production RAMS and ROMS serve the pages (906 receipt lines + 58 challans read).
11. **Purchase Reports per line (migration 023, 2026-11-28, after the client's first look).**
   - **What changes on the pages:**
     - Every ROMS line is its own record, with its own files, bill check and two approvals. The lines of one delivery (an Incoming No from one vendor, or a challan) are listed together.
     - One window does the bill check and the upload, and it can cover the delivery's other lines.
     - The Purchase Head and Accountant Head each have a column: Not approved / Pending approval / Approved by (green).
     - The pages open on this financial year and month.
     - Every report with Download CSV also has Download Excel.
     - Every table keeps its header in view while it scrolls.
   - **What 023 does:** it adds two columns to `purchase_records` (`delivery_key`, `delivery_at`) and an index. It changes no rows, and the code in use never reads them, so it can run before the deploy.
   - **On the first read of ROMS after the deploy:** each old record (one per delivery) is split into one per line.
     - The old record stays with its first line, and the other lines get records of their own.
     - Any work done on an old record (files, bill check, approvals) is copied to each of its lines, with a "Split from …" line in each history.
     - Expect on production: 466 records → 964 (906 receipt lines + 58 challan lines).
   - **Order:**
     1. Run 023 on the test database, then on production, **before** the merge. `npm run migrate` in `backend/` reads `backend/.env`, which is the **test** database; production needs the root `.env` (a wrapper that loads it and refuses any other database).
     2. Deploy the test site and check it.
     3. Merge the PR (production deploys).
   - **Check after:**
     - *Purchase Reports → Warehouse* opens on this year and month.
     - Incoming PNL349 (Stitching) shows four rows, each with its own bill button.
     - *Download Excel* opens in Excel with a bold, frozen header.
   - **Status (29 Nov):** 023 is applied on both databases. The code reached production a few minutes before 023 did (production was at 022 because 023 had only been run with `backend/.env`), so the pages answered 500 until 023 was applied at 18:39 UTC on 28 Nov. The next read of ROMS made the 964 records (708 Warehouse, 256 Stitching), all To check.
12. **Purchase Reports: View/Attach bill, Send for approval, Recall, Note (2026-11-29, the client's second look). No migration.**
   - **What changes on the pages:**
     - *Upload bill & check* becomes **View/Attach bill**, or **View bill** (read-only) for whoever can only look. The Files column goes, since the bill is in that window.
     - Attaching sends nothing. **Send for approval** (in the window, or *Send N for approval* for ticked lines) sends lines to the Purchase Head.
     - **Recall** takes a line back until the next person acts: the checker from the Purchase Head, the Purchase Head their approval from the Accountant Head. An approved line is not recalled.
     - A head can **send back** a line they approved, even after the final approval (a *Send back* link under their green approval).
     - The Status column becomes **Note**: one short note per stage, starting with *No bill attached*.
     - **Download Excel only**: *Download CSV* is gone from every report.
     - Every popup is drawn above the page, so a long title wraps instead of running over the close button.
   - **Backend:** `POST /api/purchases/recall`; send-back accepts a line at or after that head's step; a recalled line deleted in ROMS is marked Removed (it has a history), not dropped.
   - **Order:** test deploy, check, then merge the PR. No database change.
   - **Check after:**
     - A line with a bill attached but not sent stays on *To check*; its Note says *Bill attached*.
     - Send it, recall it, and it is back on *To check* with its bill.
     - As the Accountant Head, *Send back* under an approved line turns it red with the reason.
     - Only *Download Excel* on every report.

13. **Attachments: one file for several vouchers, and Take photo (2026-12-16, client feedback). No migration.**
   - **What changes:**
     - Ticks on a month's vouchers on *Attachments*, with *Upload one file for all*. `POST /api/files` takes `also=guid,guid` (same company, 50 vouchers at most). The file is stored once, and each voucher gets its own row and audit entry.
     - Files lists say *Also on …* for a shared file.
     - A camera button next to each row's Upload, and *Take photo* in every files window. The pages go up as one PDF.
   - **`vercel.json`:** `Permissions-Policy` goes from `camera=()` to `camera=(self)`. Without it, the browser refuses the camera on the live sites. It ships with the deploy: a test CLI deploy carries it too (it is in the archive). Microphone and location stay off.
   - **The camera needs HTTPS.** The live sites have it. On a dev PC, `localhost` works too.
   - **Order:** test deploy, check, then merge the PR. No database change.
   - **Check after (on a phone and on a laptop):**
     - *Take photo* asks for the camera once, then opens it (the back camera on a phone).
     - Two pages uploaded give one 2-page PDF on the voucher.
     - Tick two payments in a month and *Upload one file for all*: both rows show *1 file*, and each says *Also on* the other.

14. **Purchase Reports: every send-back goes To check (2026-12-20). Migration 026, data only.**
   - **What changes:** the Accountant Head's send-back now goes straight to *To check* (it used to go to *With Purchase Head*), the same as the Purchase Head's. Both approvals are cleared, and the line is red with the reason until the checker sends it again.
   - **Migration 026** moves the lines still on *With Purchase Head* from an Accountant Head send-back to *To check*. Their red reason stays, and each gets a history row "Moved to the checker by RAMS". It needs none of the new code, and it can run again.
   - **Order:** run 026 on both databases, deploy test and check, then merge the PR.
   - **Status (20 Dec):** 026 is APPLIED on both databases. On production it moved 0 lines, because none were with the Purchase Head from an Accountant Head send-back. Until the merge, the old code still sends an Accountant Head send-back to *With Purchase Head*. `npm run migrate` skips a file it has already run, so if that happens before the merge, run 026's two statements again by hand after the deploy.
   - **Check after:**
     - As the Accountant Head, send back an approved line. It is on *To check*, red with the reason, and both head columns say *Not approved*.
     - *With Purchase Head* has no red lines.

15. **Match review: the PO beside its Tally invoice, line by line (2026-12-26, client request). ROMS migration 116, then RAMS migration 027.**
   - **What changes:**
     - *RAMS:* clicking a PO shows a table, *As per PO* and *As per Tally*, in place of the plain "PO lines" list. What differs is light red, with a legend. Linking, checks and auto-fill don't change.
     - *ROMS:* importing a PO also keeps each line's rate and GST %, only to pass them to RAMS. **No ROMS screen, download or history shows them.**
   - **Both migrations** only add two empty columns (`rate`, `gst_pct`), so the code in use keeps working.
   - **Order, for each pair** (the test sites first, then production): ROMS 116, deploy ROMS, RAMS 027, deploy RAMS. RAMS before ROMS also works: the PO side just stays blank.
   - **Only POs imported after the ROMS deploy have rates.** Older ones show "—", with the reason under the table. Importing an old PO's file again fills them, but it also replaces that PO's lines, dates and city.
   - **Check after:**
     - Import a Scootsy PO in ROMS: the import and PO pages look as before, with no rate, tax or amount.
     - In RAMS, *Match now*, then click that PO: its Qty, Rate and GST % equal the PO file's, its *PO total* equals the file's grand total (RAMS rounds each line to the paisa, so a few paise may differ), and once its invoice is in Tally, each item's Qty, Rate and Amount, and the invoice's GST and total, equal Tally's.
     - **Amazon Now, before relying on it:** compare one linked PO. Its file doesn't say whether *Unit Cost* includes GST; if it does, every Now rate shows light red.
     - An item Tally bills in *Doz*: its Qty is compared as 12 pieces a dozen. If a dozen in Tally is one pack on the PO, its Qty shows light red.

16. **Attachments: a Journal tab (2026-12-26, client request). No migration, no Connector change, no resync.**
   - **What changes:** *Attachments* has a sixth tab, *Journal*, after *Credit Note*. It lists Tally's journal vouchers by month, with the ledgers each one debits and credits. The Connector has always sent every voucher type, so journals should already be in RAMS: the first check below confirms it.
   - **No files on this tab** (the client's choice): no Files column, Upload, camera or ticks, and no orange rows. Only a missing narration counts as *Needs attention*. Files on a party's journals stay on *Party Statements*, as before.
   - **Order:** it goes out in the same PR as item 17, so follow the order there (its migration comes first).
   - **Check after:**
     - On MH, one month's vouchers on *Journal* equal Tally's Journal Register for that month, leaving out cancelled and optional ones.
     - Three or four journals, one of them TDS: the debit ledgers, credit ledgers and amount equal Tally's.
     - The other five tabs still have their files, and their counts and amounts haven't changed.
     - If many journals have no narration and that isn't wanted, an Admin takes *Journal* out of the *Narration check* (Admin → Tally companies).
17. **Purchase Reports: Bill No and Challan No in their own columns, and Comments (2026-12-26, client request). Migration 028, no ROMS change.** In the same PR as the Journal tab (item 16).
   - **Columns:** *Warehouse* shows *Bill No*, and *Stitching* shows *Bill No* and *Challan No*. The download and the bill window follow. Only the display changed, so no line is marked as changed in ROMS because of it.
   - **Comments:** a new column on both pages. Anyone with *Bill check*, *Approve as Purchase Head* or *Approve as Accountant Head* can add one at any stage; everyone who sees the page can read them. There is no new permission to set.
   - **Migration 028** adds one empty table, `purchase_comments`, and changes nothing that is there.
   - **Order:** run 028 on both databases, deploy test and check, then merge the PR. **Don't deploy first:** without the table, both Purchase Reports pages fail to load. The code in use now doesn't need it, so running it early is safe.
   - **Check after:**
     - On *Stitching*, two or three receipts and challans show the same Bill No or Challan No as ROMS.
     - Add a comment on a line, click *Refresh from ROMS*, and it is still there.
     - An approved line takes a comment and stays *Approved*. A Viewer sees it and has no *Add comment*.

## 1. The production database for RAMS (you, then maintainer)

1. **You:** create the Turso database `royalmart-rams` in the `royalmart` org, region `aws-ap-south-1` (Mumbai), and make a token for it.
2. **Maintainer:**
   1. In `backend/.env`, set `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` to it. **Check the URL twice:** `npm run migrate` writes to whatever it points at.
   2. `npm run migrate`, which applies 001–020.
   3. `RAMS_ADMIN_USERNAME=… RAMS_ADMIN_PASSWORD='…' npm run bootstrap-admin`. It creates the first Admin, who changes the password at first sign-in.
   4. `npm run agent-token -- --name "Office PC" --rotate`. It prints the Connector token **once**; hand it to you privately. `--rotate` retires every other token first, such as one copied over with a test database.
3. **You:** in Vercel (RAMS project → Environment Variables, **Production**):
   - Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to the production database.
   - Set new `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`. This signs everyone out of the test setup.
   - Redeploy.

## 2. ROMS production: switch the integration on (you, maintainer helps)

1. **Maintainer**, with your OK: apply ROMS migration **094** to the ROMS production database. It only adds the `tally-sync` system user, and nobody can sign in as it. First check that `Royal Mart Portal/backend/.env` points at production.
2. **You:** generate a long random token. In Vercel (ROMS project `royalmartportal` → Environment Variables, **Production**), set `INTEGRATION_TOKEN` to it, then redeploy ROMS production.
3. **You:** in the RAMS project (Production), set:
   - `ROMS_API_URL` = `https://api.theroyalmart.co.in/api`
   - `ROMS_INTEGRATION_TOKEN` = the same token

   Then redeploy RAMS.
4. **Check:** RAMS → Matching → Match review → **Match now**. It should say "ROMS read", with counts similar to the test setup.

Until step 2 is done, ROMS production answers RAMS with "The integration is not configured", and nothing can be read or written.

## 3. The Connector on the office PC (you, at the PC)

1. **Maintainer:** `npm run package` in `agent/`, zip the folder `agent/dist/rams-connector` and copy it to the office PC (USB stick, shared drive or remote session). It carries its own Node.js, so nothing else needs installing.
2. **In RAMS:** Admin → Tally companies. Turn sync **on** for MH, HR and WB, so the first load includes them. A fresh database lists them only after the Connector has checked in once: in that case run Setup, turn them on, then run Setup again with the load box ticked.
3. **You:** on the office PC, signed in as the Windows user who runs Tally:
   1. Open TallyPrime and the three companies (MH, HR, WB).
   2. Unzip the folder (right-click → *Extract All*) and double-click **Setup RAMS Connector**.
   3. Paste the Connector token (from step 1) into *Connector code*, leave **Load all of Tally into RAMS now** ticked, and click **Connect**.
      - It checks that Tally answers and lists the open companies. If Tally doesn't answer, it says what to set in TallyPrime (F1 → Settings → Connectivity → Client/Server configuration: *TallyPrime acts as* Both, port **9000**). Then click *Try again*.
      - It checks the code with RAMS before saving it. A wrong code is refused and nothing is saved.
      - It installs the Connector in `C:\RAMS\Connector` with the task **RAMS Connector** (it starts when you sign in, in a hidden window, and restarts if it stops), loads Tally into RAMS (a few minutes for MH; Tally stays usable), and starts it.
   4. When every line is ticked, RAMS's Dashboard **Tally sync** card says *Connector online* within a minute.
4. **In RAMS:**
   - Click the **star** on MH, so Tally Reports → Bills Receivable and Party Statements open on it. A fresh database has no default company until this is done, and the report opens on all companies instead.
   - Open **Party Statements** on a Zepto party: its opening should say *From Tally*, not *Placeholder*.
   - Matching → Party ledgers should show no "State differs" on *Flipkart India Private Limited - Bengalore* (it reads Karnataka now).
   - Open **Attachments** on the July invoices: the E-Invoice column shows Ack Nos, not "Not read yet".
   - `C:\RAMS\Connector\rams-connector.cmd status` on the office PC shows the version: it must be **0.8.0**.
5. **Stop the dev PC's Connector** if it points at the production site, so two Connectors don't sync the same books. One that feeds the test site can keep running.

Running Setup again later checks the connection, or takes a new code. Logs are in `C:\ProgramData\RAMS\logs`. To remove the Connector, run `uninstall-service.ps1`. To install by hand instead, `install-service.ps1` still works (it needs `connector.json` filled in first).

## 4. The trial weeks (auto-fill)

Each step is a setting on **Matching → Auto-fill**, not a deploy. It can be put back to **Off** at any moment.

| Week | Bill No + Bill Date | CN No + CN Date | What to watch |
|---|---|---|---|
| 1 | **Preview** | **Preview** | *To write*: does each change look right? *Refused by ROMS*: anything unexpected? |
| 2 | **Ask first**: approve a few rows, check them in ROMS (Builty page, history says "Tally Sync"), then **Approve all** | Preview | ROMS's Builty and RTV pages show the new numbers; nothing else changed |
| 3 | **Automatic** | **Ask first**, then **Approve all** | Written to ROMS each hour; *Needs a person* on Auto-fill stays short |
| 4 | Automatic | **Automatic** | — |

**Before week 1:** on Roles & permissions, decide who may approve (default: Accountants) and who may switch modes (default: Admin and Owner).

## 5. After go-live

- **Daily:** Matching → Match review → *Needs review*, and Matching → Auto-fill → *Needs a person* and *Refused by ROMS*.
- **Daily:** **Tally Reports → Party Statements** → *Needs attention*: parties with a DN booked twice, rows without a file, or a state that differs.
- **Daily:** **Tally Reports → Attachments**, this month on each tab: click *Needs attention* and add the missing files; ask the accountant for missing narrations.
- **Weekly:** Matching → Party ledgers → *Not set*. Map any new ledger, including head-office ledgers that marketplaces pay into.
- **Weekly:** Tally Reports → **Bills Receivable**, status *Overdue*: chase what is past its credit days. Status *No PO*: invoices to link to a ROMS PO.
- **If something looks old:** the Dashboard's **Tally sync** card says whether the Connector is online, Tally is answering, and when each company last synced.
- These checks gain the other report screens (Exceptions, Receivables, Sync health) as each one is delivered.
- **To stop all writing into ROMS at once:** set both auto-fill fields to Off. Or remove `INTEGRATION_TOKEN` from ROMS and redeploy.
