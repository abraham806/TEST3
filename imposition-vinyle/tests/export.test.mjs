import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { compareLaizes } from '../js/packer.js';
import { buildPrintPdf, MM_TO_PT, ExportError } from '../js/export.js';

const require = createRequire(import.meta.url);
const PDFLib = require('../vendor/pdf-lib.min.js');
const fx = (f) => new URL(`./fixtures/${f}`, import.meta.url);
if (!fs.existsSync(fx('affiche.pdf'))) require('./make-fixtures.cjs');

const pieces = [
  { nom: 'Affiche', w: 14.8, h: 21, qty: 2, color: '#2563eb' },
  { nom: 'Bandeau', w: 10, h: 5, qty: 3, color: '#f97316' },
  { nom: 'Logo', w: 10.16, h: 5.08, qty: 2, color: '#16a34a' },
  { nom: 'Étiquette é', w: 8, h: 4, qty: 4, color: '#db2777' },
];
const items = pieces.map((p, i) => ({ id: i, w: p.w * 10, h: p.h * 10, qty: p.qty }));

async function assets(id) {
  if (id === 0) return { type: 'pdf', bytes: fs.readFileSync(fx('affiche.pdf')), pageIndex: 0, rotation: 0 };
  if (id === 1) return { type: 'pdf', bytes: fs.readFileSync(fx('affiche.pdf')), pageIndex: 1, rotation: 90 };
  if (id === 2) return { type: 'png', bytes: fs.readFileSync(fx('logo.png')) };
  return null; // pièce sans fichier : rectangle de simulation
}

test('PDF exporté : une page par plaque, aux dimensions laize × longueur', async () => {
  const c = compareLaizes(items, [{ id: 0, laize: 400 }], { margeLaterale: 10, amorce: 20, gap: 5, allowRotate: true, maxLength: 300 });
  const r = c.results[0];
  assert.equal(r.nonPlaces, 0);
  const bytes = await buildPrintPdf(PDFLib, r, pieces, { marge: 10, amorce: 20, cutContour: true, getAsset: assets });
  fs.mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
  fs.writeFileSync(new URL('./out/export.pdf', import.meta.url), bytes);
  const doc = await PDFLib.PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), r.pack.bins.length);
  doc.getPages().forEach((pg, i) => {
    const { width, height } = pg.getSize();
    assert.ok(Math.abs(width - 400 * MM_TO_PT) < 0.01);
    assert.ok(Math.abs(height - (r.pack.bins[i].length + 20) * MM_TO_PT) < 0.01);
  });
  const text = Buffer.from(bytes).toString('latin1');
  assert.match(text, /\/Separation \/CutContour \/DeviceCMYK/);
});

test('refuse une plaque de plus de 5,08 m', async () => {
  const c = compareLaizes([{ id: 0, w: 1000, h: 1000, qty: 6 }], [{ id: 0, laize: 1000 }], {});
  await assert.rejects(buildPrintPdf(PDFLib, c.results[0], [{ nom: 'X', w: 100, h: 100 }], { getAsset: async () => null }), ExportError);
});
