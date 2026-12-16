import { useLayoutEffect } from 'react';

// Fits a table's scroll box to the room left below its top, so its bottom
// edge -- and the sideways scrollbar on it -- is on screen as soon as the
// table is (client feedback, 2026-12-16: they had to scroll the page down
// before they could scroll a table sideways). It sets --fit-h on the box; the
// box's max-height class reads it (ui/tableBox.js FIT_SCREEN), falling back to
// a fixed height where this can't measure (no <main>, as in tests).
//
// The room is measured inside <main>, the page's only scroller, from the top
// of the page's content -- so scrolling the page doesn't change it -- less
// <main>'s bottom padding and a little of whatever follows the box (a pager or
// a count line). Never under MIN_FIT: on a phone or a busy page the table
// stays usable, still no taller than the screen.
export const MIN_FIT = 256; // 16rem
export const AFTER_ROOM = 96; // 6rem: a pager below the table

export function fitHeight(box) {
  const main = box.closest('main');
  if (!main) return null;
  const mainRect = main.getBoundingClientRect();
  const top = box.getBoundingClientRect().top - mainRect.top + main.scrollTop;
  const padBottom = parseFloat(getComputedStyle(main).paddingBottom) || 0;
  const after = Math.max(0, main.scrollHeight - padBottom - (top + box.offsetHeight));
  const fit = main.clientHeight - top - padBottom - Math.min(after, AFTER_ROOM);
  return Math.max(MIN_FIT, Math.floor(fit));
}

export default function useFitHeight(ref) {
  useLayoutEffect(() => {
    const box = ref.current;
    const main = box?.closest('main');
    if (!box || !main) return undefined;

    let frame = 0;
    const apply = () => {
      frame = 0;
      const h = fitHeight(box);
      if (h == null) return;
      const value = `${h}px`;
      if (box.style.getPropertyValue('--fit-h') !== value) box.style.setProperty('--fit-h', value);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    apply();

    // Refit when the window changes size, or anything on the page above or
    // below the box does (filters wrapping, a panel opening, rows loading).
    window.addEventListener('resize', schedule);
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    const watchChildren = () => {
      if (!sizes) return;
      sizes.disconnect();
      sizes.observe(main);
      Array.from(main.children).forEach((c) => sizes.observe(c));
    };
    watchChildren();
    const kids = typeof MutationObserver === 'undefined' ? null
      : new MutationObserver(() => { watchChildren(); schedule(); });
    kids?.observe(main, { childList: true });

    return () => {
      window.removeEventListener('resize', schedule);
      sizes?.disconnect();
      kids?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref]);
}
