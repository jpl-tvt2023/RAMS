// Every table in RAMS keeps its header row in view while it scrolls (the
// user, 2026-11-28), and both its scrollbars -- down and sideways -- are on
// screen whenever the table is (client feedback, 2026-12-16). The page's
// <main> is its only scroller, and a table wider than the page needs a
// sideways scroll of its own -- which would also catch a sticky header -- so a
// table scrolls inside a box with its <thead> sticky in that box. On a page
// the box is <TableScroll> (ui/TableScroll.jsx): no taller than the room left on
// screen below its top (hooks/useFitHeight.js sets --fit-h), so its bottom
// edge and sideways scrollbar show without scrolling the page first. A short
// table never reaches the limit and looks as before.
//
//   <TableScroll>
//     <table><thead className={STICKY_HEAD}><tr><th className={HEAD_CELL}>
//
// A shorter cap that still fits: className="max-h-[min(var(--fit-h,45vh),45vh)]".
// In a popup the box is a plain div, shorter (IN_POPUP), since the popup
// scrolls too. The line under the header is a shadow: a collapsed border
// would scroll away with the rows. A test (src/__tests__/tableHeaders.test.js)
// checks every <thead> and every page box. .table-box (index.css) draws the
// scrollbars, so they never hide as overlay bars.
export const TABLE_BOX = 'table-box overflow-auto';
export const FIT_SCREEN = 'max-h-[var(--fit-h,calc(100dvh-9rem))]';
export const IN_POPUP = 'max-h-[40vh]';
export const STICKY_HEAD = 'sticky top-0 z-10';
export const HEAD_CELL = 'bg-gray-50 shadow-[inset_0_-1px_0_var(--color-gray-200)]';
// A small table in a card whose header has no fill (Dashboard, settings).
export const HEAD_PLAIN = 'bg-white shadow-[inset_0_-1px_0_var(--color-gray-200)]';
