# Connector 0.8.1: office checklist

**Why:** every morning the Connector on the office PC shows an error. There are three reasons:
- TallyPrime isn't open yet when the Connector starts, which is harmless but is logged as an ERROR.
- Its "hidden" black window shows, and staff can close it, which stops it.
- HR and WB do a needless full re-sync each morning, because some masters look "renamed".

The fix is built. This is what's left.

---

## 1. Before you leave (on the MSI)

- [ ] Commit the changes on `feature/Rahul`, open the PR to `main`, and merge. **No migration this time.**
- [ ] Check prod after the deploy: https://accounting.theroyalmart.co.in/api/health should answer OK, and the Dashboard should load.

Merge **before TallyPrime is opened at the office**. Then the morning sync records which masters changed (step 2.3).

---

## 2. At the office, in this order

### 2.1 Hide the black Connector window (no download needed)
- [ ] On the office PC, open **Windows Terminal → Settings (Ctrl + ,) → Startup → Default terminal application → Windows Console Host → Save**.
  (Or: Settings → System → For developers, called *Advanced* on newer Windows 11 → Terminal → Windows Console Host.)
- [ ] Sign out of Windows and sign back in.
- [ ] Check that no black window shows, and the RAMS Dashboard says **Connector online** within a minute.
- Until this is done: **don't close the black window**, because closing it stops the Connector.

### 2.2 Open Tally
- [ ] Open TallyPrime and the three companies (MH, HR, WB).
- Before Tally is open, the Dashboard shows a **purple** line, "TallyPrime isn't open yet". That's normal now, not an error.
- Within about 5 minutes it changes to **Tally is answering**. The morning catch-up check then runs for a few minutes, longest for MH.

### 2.3 Collect the rename evidence (this is what I need)
- [ ] In RAMS, go to **Admin → Audit Log**, and set **Action** to **Tally masters changed**.
- [ ] Look for this morning's rows for **HR** and **WB**, and maybe MH. Each row:
  - lists every field that changed, as old → new
  - says whether **"A full re-sync is due"** or **"No re-sync needed"**
- [ ] Screenshot or copy those rows and send them to me. That's how I'll find what keeps flipping.
- No rows for HR/WB today? Then nothing flipped today (28 Dec was like that too). Check again the next morning.

### 2.4 Optional: ask the staff
- [ ] What time do they usually close TallyPrime? If it's before 19:00, set the end-of-day check earlier in **Admin → Tally companies → Sync schedule**, so it runs while Tally is still open.

---

## 3. When I send the 0.8.1 zip (after the rename fix)

On the office PC:
1. [ ] Copy `RAMS-Connector-0.8.1.zip` there, then right-click it → **Extract All**.
2. [ ] In the extracted folder, double-click **Setup RAMS Connector**.
3. [ ] The saved Connector code is kept, so just click **Connect**. Leave "Load all of Tally into RAMS now" **unticked**.
4. [ ] Wait for "The Connector is running", then click **Close**.
5. [ ] Check:
   - No window anywhere, including after signing out and back in.
   - The Dashboard says **Connector online · v0.8.1**.
   - Close TallyPrime: the purple line says "TallyPrime isn't open yet (since hh:mm)". Reopen it: **Tally is answering** within a minute.

The Windows Console Host setting from 2.1 can stay as it is. It's harmless.

---

## If something looks wrong

| You see | Do |
|---|---|
| Dashboard: **Connector offline** | The PC is off, asleep or signed out. Sign in. With 0.8.1 it also restarts itself within 5 minutes if it stops. |
| Dashboard, purple: **TallyPrime isn't open yet** | Open TallyPrime and the companies. Nothing else to do. |
| Dashboard, red: **Tally is not answering** | Restart TallyPrime. If it stays red, send me the message it shows. |
| A black Connector window (old 0.8.0) | Don't close it. Do step 2.1. |
| The Setup window shows a failed step | Take a screenshot of the Setup window and send it to me. |

**The Connector's log on the office PC:** `C:\ProgramData\RAMS\logs\rams-connector-YYYY-MM-DD.log`. Copy today's file if I need to look.
