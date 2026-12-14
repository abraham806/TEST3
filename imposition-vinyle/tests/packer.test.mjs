import test from 'node:test';
import assert from 'node:assert/strict';
import { packStrip, compareLaizes, expand } from '../js/packer.js';

function noOverlap(placements) {
  for (let i = 0; i < placements.length; i++)
    for (let j = i + 1; j < placements.length; j++) {
      const a = placements[i], b = placements[j];
      const sep = a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6;
      if (!sep) return false;
    }
  return true;
}

test('4 carrés de 50 sur une laize de 100 : 2 rangées', () => {
  const r = packStrip(expand([{ id: 0, w: 50, h: 50, qty: 4 }]), { width: 100 });
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.totalLength, 100);
  assert.ok(noOverlap(r.bins[0].placements));
});

test('espacement respecté et dans la laize', () => {
  const r = packStrip(expand([{ id: 0, w: 30, h: 20, qty: 20 }, { id: 1, w: 70, h: 15, qty: 5 }]), { width: 200, gap: 5 });
  const ps = r.bins[0].placements;
  for (const p of ps) assert.ok(p.x + p.w <= 200 + 1e-6);
  const inflated = ps.map((p) => ({ ...p, w: p.w + 5, h: p.h + 5 }));
  assert.ok(noOverlap(inflated));
});

test('rotation utilisée quand nécessaire', () => {
  const r = packStrip([{ id: 0, w: 120, h: 40 }], { width: 50, allowRotate: true });
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.bins[0].placements[0].rotated, true);
  const r2 = packStrip([{ id: 0, w: 120, h: 40 }], { width: 50, allowRotate: false });
  assert.equal(r2.unplaced.length, 1);
});

test('plaques de longueur max', () => {
  const r = packStrip(expand([{ id: 0, w: 100, h: 100, qty: 5 }]), { width: 100, maxLength: 250 });
  assert.equal(r.bins.length, 3);
  assert.equal(r.totalLength, 200 + 200 + 100);
  for (const b of r.bins) assert.ok(b.length <= 250);
});

test('recommandation : la plus petite chute, même si une autre laize coûte moins cher', () => {
  const items = [{ id: 0, w: 500, h: 300, qty: 4 }];
  const stock = [
    { id: 'a', laize: 610, prixMl: 3000 }, // 1 pièce par rangée : 1,2 m, chute 0,13 m², 3 600 FCFA
    { id: 'b', laize: 1060, prixMl: 8000 }, // 2 pièces par rangée : 0,6 m, chute 0,04 m², 4 800 FCFA
  ];
  const c = compareLaizes(items, stock, { margeLaterale: 10 });
  assert.equal(c.critere, 'chute');
  const [a, b] = c.results;
  assert.ok(a.cout < b.cout && b.chute < a.chute);
  assert.equal(c.best, b);
  for (const r of c.results) assert.ok(c.best.chute <= r.chute + 1e-9);
});

test('recommandation : à chute égale, la moins chère l’emporte', () => {
  const items = [{ id: 0, w: 100, h: 100, qty: 1 }];
  const stock = [
    { id: 'a', laize: 100, prixMl: 9000 },
    { id: 'b', laize: 100, prixMl: 4000 },
  ];
  const c = compareLaizes(items, stock, {});
  assert.equal(c.best.roll.id, 'b');
});

test('recommandation : ignore les laizes trop étroites ou en stock insuffisant', () => {
  const items = [{ id: 0, w: 500, h: 300, qty: 4 }];
  const stock = [
    { id: 'etroite', laize: 200 },
    { id: 'vide', laize: 1060, stockMl: 0.1 },
    { id: 'ok', laize: 610 },
  ];
  const c = compareLaizes(items, stock, {});
  assert.equal(c.best.roll.id, 'ok');
});
