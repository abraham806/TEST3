// Génère les fichiers de test : un PDF A5 (dont une page avec /Rotate 90), un PNG et un SVG.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const PDFLib = require('../vendor/pdf-lib.min.js');

const out = path.join(__dirname, 'fixtures');
fs.mkdirSync(out, { recursive: true });

function png(w, h, rgbFn, dpi) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = rgbFn(x, y);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const chunks = [chunk('IHDR', ihdr)];
  if (dpi) { const ppm = Math.round(dpi / 0.0254); const d = Buffer.alloc(9); d.writeUInt32BE(ppm, 0); d.writeUInt32BE(ppm, 4); d[8] = 1; chunks.push(chunk('pHYs', d)); }
  chunks.push(chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
}

(async () => {
  const { PDFDocument, rgb, StandardFonts } = PDFLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const mm = 72 / 25.4;
  // Page 1 : A5 portrait (148 x 210 mm)
  const p1 = doc.addPage([148 * mm, 210 * mm]);
  p1.drawRectangle({ x: 0, y: 0, width: 148 * mm, height: 210 * mm, color: rgb(0.1, 0.4, 0.9) });
  p1.drawText('HAUT', { x: 20 * mm, y: 190 * mm, size: 40, font, color: rgb(1, 1, 1) });
  // Page 2 : 100 x 50 mm stockée en portrait (50 x 100) avec /Rotate 90 => affichée en 100 x 50
  const p2 = doc.addPage([50 * mm, 100 * mm]);
  p2.drawRectangle({ x: 0, y: 0, width: 50 * mm, height: 100 * mm, color: rgb(0.9, 0.3, 0.1) });
  p2.setRotation(PDFLib.degrees(90));
  fs.writeFileSync(path.join(out, 'affiche.pdf'), await doc.save());

  // PNG 600 x 300 px à 150 dpi => 101,6 x 50,8 mm
  fs.writeFileSync(path.join(out, 'logo.png'), png(600, 300, (x, y) => (y < 150 ? [16, 185, 129] : [15, 23, 42]), 150));

  // SVG 80 x 40 mm
  fs.writeFileSync(path.join(out, 'sticker.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="40mm" viewBox="0 0 80 40"><rect width="80" height="40" rx="4" fill="#f59e0b"/><circle cx="20" cy="20" r="12" fill="#0f172a"/></svg>');
  console.log('fixtures ok');
})();
