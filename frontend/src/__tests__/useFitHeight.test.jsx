import { describe, test, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import TableScroll from '../components/ui/TableScroll';
import { fitHeight, MIN_FIT, AFTER_ROOM } from '../hooks/useFitHeight';

// A page table's box fits the room left below its top inside <main>, so its
// sideways scrollbar is on screen without scrolling the page (2026-12-16).
// jsdom has no layout, so the sizes are set by hand.
function layout({
  main, box, mainTop = 64, mainHeight = 700, boxTop, boxHeight = 400, scrollTop = 0, contentHeight,
}) {
  main.style.paddingBottom = '24px';
  main.scrollTop = scrollTop;
  Object.defineProperty(main, 'clientHeight', { configurable: true, value: mainHeight });
  Object.defineProperty(main, 'scrollHeight', { configurable: true, value: contentHeight });
  Object.defineProperty(box, 'offsetHeight', { configurable: true, value: boxHeight });
  main.getBoundingClientRect = () => ({ top: mainTop });
  // boxTop is where the box sits in the page's content; on screen it moves up as the page scrolls.
  box.getBoundingClientRect = () => ({ top: mainTop + boxTop - scrollTop });
}

function setup() {
  const main = document.createElement('main');
  const box = document.createElement('div');
  main.appendChild(box);
  document.body.appendChild(main);
  return { main, box };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('fitHeight', () => {
  test('fills the room from the box top to the bottom of the screen', () => {
    const { main, box } = setup();
    // box at 250px, nothing after it: 700 - 250 - 24 padding
    layout({ main, box, boxTop: 250, contentHeight: 250 + 400 + 24 });
    expect(fitHeight(box)).toBe(426);
  });

  test('leaves room for a pager under the box, at most AFTER_ROOM', () => {
    const { main, box } = setup();
    layout({ main, box, boxTop: 200, contentHeight: 200 + 400 + 50 + 24 });
    expect(fitHeight(box)).toBe(700 - 200 - 24 - 50);
    layout({ main, box, boxTop: 200, contentHeight: 200 + 400 + 900 + 24 });
    expect(fitHeight(box)).toBe(700 - 200 - 24 - AFTER_ROOM);
  });

  test('scrolling the page does not change it', () => {
    const { main, box } = setup();
    layout({ main, box, boxTop: 250, contentHeight: 674 });
    const before = fitHeight(box);
    layout({ main, box, boxTop: 250, contentHeight: 674, scrollTop: 180 });
    expect(fitHeight(box)).toBe(before);
  });

  test('never under MIN_FIT, so a low table stays usable', () => {
    const { main, box } = setup();
    layout({ main, box, boxTop: 600, contentHeight: 1100 });
    expect(fitHeight(box)).toBe(MIN_FIT);
  });

  test('outside <main> there is nothing to fit to', () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    expect(fitHeight(box)).toBeNull();
  });
});

describe('<TableScroll>', () => {
  test('sets --fit-h inside <main>', () => {
    const main = document.createElement('main');
    document.body.appendChild(main);
    const proto = HTMLElement.prototype;
    const saved = Object.getOwnPropertyDescriptor(proto, 'clientHeight');
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return this.tagName === 'MAIN' ? 800 : 0; } });
    try {
      const { container } = render(<TableScroll><table><tbody /></table></TableScroll>, { container: main });
      const box = container.querySelector('.table-box');
      // jsdom puts everything at top 0: 800 - 0 - 0 padding
      expect(box.style.getPropertyValue('--fit-h')).toBe('800px');
      expect(box.className).toContain('overflow-auto');
    } finally {
      if (saved) Object.defineProperty(proto, 'clientHeight', saved);
      else delete proto.clientHeight;
    }
  });

  test('outside <main> it keeps the CSS fallback height', () => {
    const { container } = render(<TableScroll><table><tbody /></table></TableScroll>);
    const box = container.querySelector('.table-box');
    expect(box.style.getPropertyValue('--fit-h')).toBe('');
    expect(box.className).toContain('max-h-[var(--fit-h,calc(100dvh-9rem))]');
  });
});
