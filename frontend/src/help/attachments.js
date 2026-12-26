// Help: Attachments (the page at /reports/attachments) -- each month's invoices,
// payments, receipts, debit and credit notes and journals as Tally's registers show
// them, with each voucher's document (PDF, photo or email; not on journals) and narration.
export const attachmentsHelp = {
  id: 'attachments',
  path: '/reports/attachments',
  area: 'Tally Reports',
  title: 'Attachments',
  who: 'Seeing it, and viewing and downloading files: "See Attachments". Adding and removing files: "Attach files" (the same as on Party Statements). Admin and Owner always can. Accountants can see and attach files by default, and Viewers can see.',
  summary: 'A company’s vouchers in a financial year, the way Tally’s registers show them: Invoice (Sales), Payments, Receipts, Debit Note, Credit Note and Journal, month by month. For each month: how many vouchers, how many need attention — no file, or no narration where one is needed — and the Debit or Credit. Click a month to see its vouchers, each with its ledger, city, amount, e-invoice number, files, narration, and who last changed it in RAMS. Journals take no files here. Every figure comes from Tally; RAMS never writes anything into Tally.',
  flows: [
    {
      title: 'Read a month like Tally’s register',
      steps: [
        'Tally Reports → Attachments. It opens on the default company (the star on Admin → Tally companies) and this financial year, on the Invoice tab.',
        'Pick a tab: Invoice (Tally’s Sales), Payments (money paid out), Receipts (money received), Debit Note (Tally’s debit notes), Credit Note (Tally’s credit notes) or Journal (Tally’s journal vouchers, such as TDS and marketplace deductions). The number next to each is its vouchers this year.',
        'Each row is a month, April to March, as in Tally’s register: the vouchers, how many need attention, and the Debit or Credit.',
        'Invoices, receipts and debit notes are on the Credit side, payments and credit notes on the Debit side, as Tally shows them. A journal always balances, so its amount is on both sides.',
        'Grand Total at the bottom adds up the year.',
      ],
    },
    {
      title: 'See a month’s vouchers',
      steps: [
        'Click a month’s name. Its vouchers are listed in Tally’s order, by date.',
        'Each row shows the number and date, the ledger, the city, the amount, the e-invoice’s Ack No, the files, whether there is a narration, and the last change made in RAMS.',
        'On Payments, Ledger is who was paid (the ledger the payment debits), not the bank or cash it was paid from. “+1 more” means it paid several; hover over it to see them all.',
        'On Receipts, Ledger is who paid (the ledger the receipt credits), even when Tally’s party is the bank it was paid into. A receipt that settles several bills, or several of one customer’s ledgers, shows “+1 more” the same way.',
        'On Journal there are two ledger columns: Debit ledger (what the journal debits) and Credit ledger (what it credits). “+1 more” means there are several on that side; hover over it to see them all. The amount is the journal’s total, the same on both sides.',
        'Type in the search box to find a number, ledger, city or Ack No. Download Excel saves what is listed, as a spreadsheet with real numbers.',
        'Click “All months” to go back.',
      ],
    },
    {
      title: 'Clear what needs attention',
      steps: [
        'In the month list, the Needs attention number says how many have no file or no narration, with the split under it. Click it to open the month showing only those.',
        'Or, in a month, tick “Needs attention only”.',
        'An orange row has no file: add its document (below). A yellow “No narration” means Tally has no narration on it: ask the accountant to add one in Tally, and it clears after the next sync.',
        'When both are done the voucher drops off “Needs attention only”, and the month’s count goes down.',
        'A journal needs no file here, so it is never orange: only a missing narration counts on the Journal tab.',
      ],
    },
    {
      title: 'Attach an invoice PDF or any voucher’s document',
      steps: [
        'Open the month. A row without a file is orange, and its Invoice PDF (or Files) column says “No file”.',
        'Click Upload on that row. A window opens for it.',
        'Drag the files onto the window, click Choose files, or copy a screenshot or file and press Ctrl+V. PDFs, photos (JPG, PNG or WebP) and emails (.eml or .msg) can be added, several at once.',
        'Each file shows “Sending…”, then appears in the list. The row stops being orange.',
        'Click a row’s file count to view a PDF or photo in RAMS, download a file, or remove one (the bin, then Remove).',
      ],
    },
    {
      title: 'Put one bill on several vouchers',
      steps: [
        'Open the month. When one bill belongs to several vouchers (two payments, or a few debit or credit notes), tick each of them in the first column. The top tick takes every voucher on the page.',
        'A bar above the list shows how many are ticked and which. It needs two or more.',
        'Click “Upload one file for all”. The window lists the ticked vouchers. Drop the bill on it, click Choose files, or press Ctrl+V. Or click “Take photo” on the bar to photograph a paper bill.',
        'The file goes on every ticked voucher and RAMS keeps it once. The ticks clear and the rows stop being orange.',
        'Each voucher’s files window says “Also on …” under the file. Removing it from one voucher leaves it on the others.',
        'Ticks are for the month and tab on screen: going to another month or tab clears them.',
      ],
    },
    {
      title: 'Photograph a paper bill',
      steps: [
        'Click the camera button next to a row’s Upload (or “Take photo” in its files window). The first time, the browser asks to use the camera: click Allow.',
        'Lay the bill flat in good light, fill the frame with it, and click Take photo. On a phone, the back camera is used; Switch camera changes it.',
        'Check the photo: tap it to zoom in and read the amounts. If RAMS thinks it may be blurry it says so. Click Retake for another one.',
        'A bill with more pages? Click “Add another page” and take the next one. The pages taken show underneath; the cross on one removes it.',
        'Click Upload. All the pages go up as one PDF (“Bill photo” with the date and time) and appear on the voucher.',
      ],
    },
    {
      title: 'Check an e-invoice and copy its IRN',
      steps: [
        'The E-Invoice column shows the Ack No Tally holds for the voucher, with the Ack date under it.',
        'Hover over the Ack No to see the full IRN. Click the copy button next to it to copy the IRN, for example to paste on the e-invoice portal.',
        '“IRN cancelled” means the e-invoice was cancelled on the portal. A dash means Tally has no e-invoice on it.',
        '“Not read yet” means RAMS hasn’t read that voucher’s e-invoice: it comes after the Connector (0.8.0 or later) has loaded all of Tally into RAMS again.',
      ],
    },
    {
      title: 'See who changed a voucher in RAMS',
      steps: [
        'The Last updated by column shows who last changed the voucher in RAMS — added or removed a file — and when.',
        'Click it to see the voucher’s whole history, newest first.',
        'A dash means nobody has changed it in RAMS yet. Changes made in Tally itself are in Tally’s own Edit Log.',
      ],
    },
    {
      title: 'Change the company or financial year',
      steps: [
        'Choose another company in the first box. Attachments shows one company at a time, as Tally does.',
        'Choose another year in the FY box. RAMS holds Tally from 1 April 2026.',
        'Either goes back to the list of months.',
      ],
    },
  ],
  faq: [
    { q: 'Where did the Audit Log column go?', a: 'It is now called Last updated by, the same as on every other screen. It still shows who last added or removed a file on the voucher, and when.' },
    { q: 'What does “needs attention” mean?', a: 'The voucher has no file attached, or it has no narration while the narration check asks for one. Journals need no file, so on the Journal tab it means only a missing narration. The narration check (which voucher types, and from which date) is set by an Admin on Admin → Tally companies.' },
    { q: 'Why aren’t April and May vouchers yellow when they have no narration?', a: 'The narration check starts on the date an Admin set on Admin → Tally companies (8 June 2026 to begin with). Vouchers before it are never flagged for a narration. Move the date to 1 April to check the whole year.' },
    { q: 'Why does Payments show a different ledger from Tally’s party?', a: 'In Tally a payment’s party is often the bank or cash it was paid from. Attachments shows who was paid — the ledger the payment debits — since that is whose bill or receipt belongs on it.' },
    { q: 'Why does a receipt’s amount differ from the amount on Tally’s party line?', a: 'A receipt that settles several bills is split over several lines in Tally. Attachments shows the whole amount received — what went into the bank or cash — not just one line of it.' },
    { q: 'Why can’t I attach a file on the Journal tab?', a: 'Journals need no document on Attachments, so the tab has no Files column, no Upload and no tick boxes. A file that belongs on a party’s journal, such as a TDS certificate, can be added on that party’s statement (Party Statements).' },
    { q: 'Where does the City come from?', a: 'From the ledger’s address in Tally when its City is filled in. Until then, from the ROMS PO the invoice is linked to, or the party’s latest ROMS PO (it then says “from ROMS”). Fill in City on the ledger’s address in Tally and it shows everywhere after the next sync. Hover over a city to see where it came from and the PIN code.' },
    { q: 'Why is a marketplace’s DN on the Credit Note tab here, but in the DN column on Party Statements?', a: 'Attachments follows Tally’s own voucher types: a marketplace’s DN is booked in Tally as a Credit Note, so it is on the Credit Note tab. The Debit Note tab lists Tally’s Debit Notes (our returns to suppliers). Party Statements reads the DN number in the narration to put it in its DN column.' },
    { q: 'Are these the same files as on Party Statements and Bills Receivable?', a: 'Yes. A file sits on the Tally voucher, so one added here shows on Party Statements and Bills Receivable too, and the other way round.' },
    { q: 'Why are some vouchers missing?', a: 'Cancelled and optional vouchers aren’t listed, nor ones deleted in Tally. Purchases and contras have no tab here, nor do stock journals.' },
    { q: 'Why does a month say “Not in RAMS”?', a: 'RAMS holds Tally from 1 April 2026. Months before that aren’t in its copy.' },
    { q: 'What does “Not read yet” mean in E-Invoice?', a: 'That voucher came into RAMS before the Connector read e-invoices. Once the Connector (0.8.0 or later) has loaded all of Tally into RAMS again, every voucher shows its Ack No, or a dash when it has none.' },
    { q: 'One bill covers several vouchers. Do I upload it on each?', a: 'No. Tick the vouchers in the month, then “Upload one file for all” on the bar. It goes on each of them and is stored once. A voucher it can’t go on (it already has that file, or it already has 10 files) is skipped and named in a message.' },
    { q: 'I removed a shared file from one voucher. Is it gone from the others?', a: 'No. Removing it takes it off that voucher only; the others keep it. Its files window says which other vouchers have it (“Also on …”).' },
    { q: 'Why does my photo of a bill become a PDF?', a: 'So a bill photographed in several pages stays one file, the way a scanner saves it. A single page is a one-page PDF. It opens in RAMS’s viewer like any PDF.' },
    { q: 'It says the photo may be blurry. Can I still upload it?', a: 'Yes. It is only a hint: RAMS looks at how sharp the edges in the photo are. Zoom in, and if the amounts and numbers can be read, go ahead. Otherwise hold the phone still, move closer or into better light, and retake it.' },
    { q: 'The camera doesn’t open. What do I do?', a: 'If the browser asked and the camera was refused, click the camera or lock icon in the address bar, allow the camera for RAMS, and click Try again. If another app (a video call) is using the camera, close it first. On a computer without a camera, scan the bill or photograph it with a phone and use Upload.' },
    { q: 'Does anything here change Tally?', a: 'No. RAMS only reads Tally. Files and their history are kept in RAMS.' },
  ],
};
