// Moteur d'emboîtement (nesting) rectangulaire sur rouleau.
// Toutes les dimensions sont en millimètres.
// Algorithme : MaxRects (placement « le plus haut possible puis le plus à gauche »)
// exécuté avec plusieurs ordres de tri ; on garde le résultat qui consomme le moins de longueur.

const SORTS = {
  aire: (a, b) => b.w * b.h - a.w * a.h,
  hauteur: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
  largeur: (a, b) => b.w - a.w || b.h - a.h,
  perimetre: (a, b) => b.w + b.h - (a.w + a.h),
  cote_court: (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || b.w * b.h - a.w * a.h,
};

const EPS = 1e-6;

class MaxRectsBin {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.free = [{ x: 0, y: 0, w: width, h: height }];
    this.used = [];
  }

  findPosition(w, h, allowRotate) {
    let best = null;
    const tryFit = (fw, fh, rotated) => {
      for (const r of this.free) {
        if (fw <= r.w + EPS && fh <= r.h + EPS) {
          const top = r.y + fh;
          if (!best || top < best.top - EPS || (Math.abs(top - best.top) <= EPS && r.x < best.x)) {
            best = { x: r.x, y: r.y, w: fw, h: fh, rotated, top };
          }
        }
      }
    };
    tryFit(w, h, false);
    if (allowRotate && Math.abs(w - h) > EPS) tryFit(h, w, true);
    return best;
  }

  place(node) {
    const next = [];
    for (const r of this.free) {
      if (!intersects(r, node)) {
        next.push(r);
        continue;
      }
      if (node.x > r.x) next.push({ x: r.x, y: r.y, w: node.x - r.x, h: r.h });
      if (node.x + node.w < r.x + r.w) next.push({ x: node.x + node.w, y: r.y, w: r.x + r.w - (node.x + node.w), h: r.h });
      if (node.y > r.y) next.push({ x: r.x, y: r.y, w: r.w, h: node.y - r.y });
      if (node.y + node.h < r.y + r.h) next.push({ x: r.x, y: node.y + node.h, w: r.w, h: r.y + r.h - (node.y + node.h) });
    }
    this.free = prune(next.filter((r) => r.w > EPS && r.h > EPS));
    this.used.push(node);
  }
}

function intersects(a, b) {
  return a.x < b.x + b.w - EPS && a.x + a.w > b.x + EPS && a.y < b.y + b.h - EPS && a.y + a.h > b.y + EPS;
}

function contains(a, b) {
  return b.x >= a.x - EPS && b.y >= a.y - EPS && b.x + b.w <= a.x + a.w + EPS && b.y + b.h <= a.y + a.h + EPS;
}

function prune(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let keep = true;
    for (let j = 0; j < list.length; j++) {
      if (i === j) continue;
      if (contains(list[j], list[i]) && (!contains(list[i], list[j]) || j < i)) {
        keep = false;
        break;
      }
    }
    if (keep) out.push(list[i]);
  }
  return out;
}

/**
 * Place des pièces rectangulaires sur un rouleau de largeur utile donnée.
 * @param {Array<{id:any,w:number,h:number}>} pieces  une entrée par exemplaire
 * @param {object} o
 * @param {number} o.width       largeur utile (laize - marges latérales)
 * @param {number} [o.maxLength] longueur max d'une plaque (Infinity = rouleau continu)
 * @param {number} [o.gap]       espacement entre pièces
 * @param {boolean} [o.allowRotate]
 * @returns {{bins:Array<{length:number,placements:Array}>, unplaced:Array, totalLength:number, strategy:string}}
 */
export function packStrip(pieces, o) {
  const gap = o.gap || 0;
  const allowRotate = o.allowRotate !== false;
  const maxLength = o.maxLength && isFinite(o.maxLength) ? o.maxLength : Infinity;
  let best = null;
  for (const [name, cmp] of Object.entries(SORTS)) {
    const res = packOnce([...pieces].sort(cmp), o.width, maxLength, gap, allowRotate);
    res.strategy = name;
    if (!best || better(res, best)) best = res;
  }
  return best;
}

function better(a, b) {
  if (a.unplaced.length !== b.unplaced.length) return a.unplaced.length < b.unplaced.length;
  return a.totalLength < b.totalLength - EPS;
}

function packOnce(pieces, width, maxLength, gap, allowRotate) {
  // On gonfle chaque pièce de l'espacement ; la bande l'est aussi pour que la dernière colonne n'en ait pas besoin.
  const W = width + gap;
  const H = isFinite(maxLength) ? maxLength + gap : 1e9;
  const bins = [];
  const unplaced = [];
  for (const p of pieces) {
    const w = p.w + gap;
    const h = p.h + gap;
    let placed = false;
    for (const bin of bins) {
      const pos = bin.findPosition(w, h, allowRotate);
      if (pos) {
        bin.place({ ...pos, piece: p });
        placed = true;
        break;
      }
    }
    if (!placed) {
      const bin = new MaxRectsBin(W, H);
      const pos = bin.findPosition(w, h, allowRotate);
      if (pos) {
        bin.place({ ...pos, piece: p });
        bins.push(bin);
      } else {
        unplaced.push(p);
      }
    }
  }
  const outBins = bins.map((bin) => {
    const placements = bin.used.map((n) => ({
      id: n.piece.id,
      piece: n.piece,
      x: n.x,
      y: n.y,
      w: n.w - gap,
      h: n.h - gap,
      rotated: n.rotated,
    }));
    const length = placements.reduce((m, p) => Math.max(m, p.y + p.h), 0);
    return { length, placements };
  });
  const totalLength = outBins.reduce((s, b) => s + b.length, 0);
  return { bins: outBins, unplaced, totalLength };
}

/**
 * Développe la liste des fichiers en exemplaires individuels.
 * @param {Array<{id:any,w:number,h:number,qty:number}>} items
 */
export function expand(items) {
  const out = [];
  for (const it of items) {
    for (let i = 0; i < (it.qty || 0); i++) out.push({ id: it.id, w: it.w, h: it.h, copy: i + 1 });
  }
  return out;
}

/**
 * Simule l'imposition sur chaque laize du stock et renvoie la comparaison.
 * @param {Array<{id:any,w:number,h:number,qty:number}>} items
 * @param {Array<{id:any,laize:number,prixMl?:number,stockMl?:number,nom?:string}>} stock
 * @param {object} opts  {margeLaterale, amorce, gap, allowRotate, maxLength}
 */
export function compareLaizes(items, stock, opts = {}) {
  const pieces = expand(items);
  const piecesArea = pieces.reduce((s, p) => s + p.w * p.h, 0);
  const marge = opts.margeLaterale || 0;
  const amorce = opts.amorce || 0;
  const results = stock.map((roll) => {
    const width = roll.laize - 2 * marge;
    if (width <= 0) return { roll, width, impossible: true, raison: 'Marges plus larges que la laize' };
    const pack = packStrip(pieces, { width, gap: opts.gap, allowRotate: opts.allowRotate, maxLength: opts.maxLength });
    const nbPlaques = pack.bins.length;
    const longueur = pack.totalLength + amorce * Math.max(1, nbPlaques); // amorce/chute par plaque
    const surface = (roll.laize * longueur) / 1e6; // m²
    const placedArea = pack.bins.reduce((s, b) => s + b.placements.reduce((t, p) => t + p.w * p.h, 0), 0);
    const utilisation = longueur > 0 ? placedArea / (roll.laize * longueur) : 0;
    const cout = roll.prixMl != null && roll.prixMl !== '' ? (longueur / 1000) * Number(roll.prixMl) : null;
    const stockOk = roll.stockMl == null || roll.stockMl === '' ? null : longueur / 1000 <= Number(roll.stockMl) + EPS;
    return {
      roll,
      width,
      pack,
      nbPlaques,
      longueur,
      surface,
      utilisation,
      chute: surface - placedArea / 1e6,
      cout,
      stockOk,
      nonPlaces: pack.unplaced.length,
    };
  });
  const candidates = results.filter((r) => !r.impossible && r.nonPlaces === 0 && r.stockOk !== false && r.longueur > 0);
  // Critère principal : la plus petite surface de chute (vinyle perdu).
  // À chute égale (écart < 0,01 m²), on départage par le coût puis par la longueur.
  const TOL = 0.01;
  let best = null;
  for (const r of candidates) {
    if (!best) {
      best = r;
      continue;
    }
    const d = r.chute - best.chute;
    if (d < -TOL) best = r;
    else if (Math.abs(d) <= TOL) {
      const c = (r.cout ?? Infinity) - (best.cout ?? Infinity);
      if (c < -EPS || (!(Math.abs(c) > EPS) && r.longueur < best.longueur)) best = r;
    }
  }
  return { results, best, critere: 'chute', piecesArea, nbPieces: pieces.length };
}
