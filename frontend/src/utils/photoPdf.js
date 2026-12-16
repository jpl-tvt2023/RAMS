// Photos of a paper bill, one per page, as one PDF -- the way a scanner app
// saves them (the user, 2026-12-16: a bill photographed in several pages is
// one file). No library: each page is the JPEG itself, drawn to fill a page
// the shape of the photo with its long side as long as A4's. The server knows
// it for a PDF by its first bytes (backend services/files.js sniff).

const A4_LONG = 842; // points
const ascii = new TextEncoder();
const pad = (n) => String(n).padStart(2, '0');

// "Bill photo 2026-12-16 14.32.pdf"
export const photoPdfName = (d = new Date()) => `Bill photo ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.pdf`;

// The page size in points for a photo of width x height pixels.
export function pageSize(width, height) {
  const scale = A4_LONG / Math.max(width, height);
  const round = (x) => Math.round(x * 100) / 100;
  return { w: round(width * scale), h: round(height * scale) };
}

/**
 * pages: [{ jpeg: Uint8Array, width, height }] -- JPEG bytes (RGB, as a
 * canvas saves them) and the photo's size in pixels. Returns the PDF's bytes.
 */
export function photosToPdf(pages) {
  if (!pages.length) throw new Error('No page to save');
  const parts = [];
  const offsets = []; // byte offset of object n at offsets[n - 1]
  let length = 0;
  const put = (chunk) => {
    const bytes = typeof chunk === 'string' ? ascii.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (n, body) => {
    offsets[n - 1] = length;
    put(`${n} 0 obj\n`);
    body();
    put('\nendobj\n');
  };

  // The second line marks the file as binary, as the PDF spec suggests.
  put('%PDF-1.4\n');
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // 1 catalog, 2 page tree, then per page: the page, its image, its drawing.
  const pageObj = (i) => 3 + i * 3;
  object(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () => put(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`));
  pages.forEach((p, i) => {
    const { w, h } = pageSize(p.width, p.height);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(pageObj(i), () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageObj(i) + 1} 0 R >> >> /Contents ${pageObj(i) + 2} 0 R >>`));
    object(pageObj(i) + 1, () => {
      put(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      put(p.jpeg);
      put('\nendstream');
    });
    object(pageObj(i) + 2, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });

  const xref = length;
  const count = offsets.length + 1;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
