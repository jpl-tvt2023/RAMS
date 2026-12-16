import { describe, test, expect } from 'vitest';
import { photosToPdf, photoPdfName, pageSize } from '../photoPdf';
import { laplacianVariance, BLURRY_BELOW } from '../sharpness';

// Photos of a paper bill become one PDF, a page each (the user, 2026-12-16).
const text = (bytes) => new TextDecoder('latin1').decode(bytes);
const jpeg = (fill, n = 500) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(n).fill(fill), 0xff, 0xd9]);
const indexOf = (hay, needle) => {
  outer: for (let i = 0; i <= hay.length - needle.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
};

describe('photosToPdf', () => {
  const pages = [{ jpeg: jpeg(1), width: 1500, height: 2000 }, { jpeg: jpeg(2, 800), width: 2000, height: 1500 }];
  const pdf = photosToPdf(pages);
  const s = text(pdf);

  test('is a PDF with one page per photo', () => {
    expect(s.startsWith('%PDF-1.4\n')).toBe(true);
    expect(s).toContain('/Type /Pages /Kids [3 0 R 6 0 R] /Count 2');
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  test('each page is the photo’s shape, its long side as long as A4’s', () => {
    expect(pageSize(1500, 2000)).toEqual({ w: 631.5, h: 842 });
    expect(s).toContain('/MediaBox [0 0 631.5 842]');
    expect(s).toContain('/MediaBox [0 0 842 631.5]');
    expect(s).toContain('/Width 1500 /Height 2000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length 506');
  });

  test('the JPEG bytes go in exactly as they are', () => {
    for (const p of pages) expect(indexOf(pdf, p.jpeg)).toBeGreaterThan(0);
  });

  test('the cross-reference table points at each object', () => {
    const xrefAt = Number(s.match(/startxref\n(\d+)\n/)[1]);
    expect(s.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const entries = s.slice(xrefAt).match(/^(\d{10}) 00000 n $/gm).map((e) => Number(e.slice(0, 10)));
    expect(entries).toHaveLength(8); // catalog, pages, and 3 for each page
    entries.forEach((offset, i) => expect(s.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    expect(s).toContain('trailer\n<< /Size 9 /Root 1 0 R >>');
  });

  test('needs a page', () => {
    expect(() => photosToPdf([])).toThrow('No page to save');
  });

  test('is named like a screenshot', () => {
    expect(photoPdfName(new Date(2026, 11, 16, 14, 32))).toBe('Bill photo 2026-12-16 14.32.pdf');
  });
});

describe('looks blurry?', () => {
  const image = (w, h, at) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const v = at(x, y);
        d.set([v, v, v, 255], (y * w + x) * 4);
      }
    }
    return d;
  };

  test('sharp text-like stripes score high; a smooth smear scores low', () => {
    const sharp = laplacianVariance(image(64, 64, (x) => (x % 4 < 2 ? 0 : 255)), 64, 64);
    const smooth = laplacianVariance(image(64, 64, (x) => 128 + 20 * Math.sin(x / 10)), 64, 64);
    expect(sharp).toBeGreaterThan(BLURRY_BELOW);
    expect(smooth).toBeLessThan(BLURRY_BELOW);
    expect(laplacianVariance(new Uint8ClampedArray(8), 2, 1)).toBe(0);
  });
});
