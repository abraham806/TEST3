// Lecture des fichiers importés (PDF, PNG, JPG, SVG) : dimensions réelles, vignettes,
// conservation dans IndexedDB et préparation pour l'export PDF.

import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.svg,application/pdf,image/png,image/jpeg,image/svg+xml';
export const DEFAULT_DPI = 150;
const PT_TO_MM = 25.4 / 72;
const THUMB_MAX = 320;
const MAX_PDF_PAGES = 50;

export class FileError extends Error {}

export function kindOf(file) {
  const n = (file.name || '').toLowerCase();
  const t = file.type || '';
  if (t === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (t === 'image/png' || n.endsWith('.png')) return 'png';
  if (t === 'image/jpeg' || n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'jpg';
  if (t === 'image/svg+xml' || n.endsWith('.svg')) return 'svg';
  return null;
}

/**
 * Analyse un fichier et renvoie une ou plusieurs « sources » (une par page pour un PDF).
 * @returns {Promise<Array<{kind,name,pageIndex,pageCount,rotation,wMm,hMm,thumb,dpi?}>>}
 */
export async function analyzeFile(file, bytes) {
  const kind = kindOf(file);
  if (!kind) throw new FileError(`Format non pris en charge : ${file.name}. Formats acceptés : PDF, PNG, JPG, SVG.`);
  const base = file.name.replace(/\.[^.]+$/, '');
  if (kind === 'pdf') return analyzePdf(bytes, base);
  if (kind === 'svg') return [await analyzeSvg(bytes, base)];
  return [await analyzeBitmap(bytes, kind, base)];
}

async function analyzePdf(bytes, base) {
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false }).promise;
  } catch (e) {
    throw new FileError(`PDF illisible (${base}) : ${e.message}`);
  }
  const n = Math.min(pdf.numPages, MAX_PDF_PAGES);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const scale = THUMB_MAX / Math.max(vp.width, vp.height);
    const tvp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(tvp.width));
    canvas.height = Math.max(1, Math.round(tvp.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: tvp }).promise;
    out.push({
      kind: 'pdf',
      name: pdf.numPages > 1 ? `${base} p${i}` : base,
      pageIndex: i - 1,
      pageCount: pdf.numPages,
      rotation: page.rotate || 0,
      wMm: vp.width * PT_TO_MM,
      hMm: vp.height * PT_TO_MM,
      thumb: canvas.toDataURL('image/png'),
    });
  }
  await pdf.destroy();
  return out;
}

async function loadImage(url) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

function thumbFrom(img, w, h) {
  const s = Math.min(1, THUMB_MAX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

async function analyzeBitmap(bytes, kind, base) {
  const blob = new Blob([bytes], { type: kind === 'png' ? 'image/png' : 'image/jpeg' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url).catch(() => {
      throw new FileError(`Image illisible : ${base}`);
    });
    const dpi = readDpi(new Uint8Array(bytes), kind) || DEFAULT_DPI;
    return {
      kind,
      name: base,
      pageIndex: 0,
      pageCount: 1,
      rotation: 0,
      dpi,
      pxW: img.naturalWidth,
      pxH: img.naturalHeight,
      wMm: (img.naturalWidth / dpi) * 25.4,
      hMm: (img.naturalHeight / dpi) * 25.4,
      thumb: thumbFrom(img, img.naturalWidth, img.naturalHeight),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Lit la résolution enregistrée dans un PNG (pHYs) ou un JPEG (JFIF). */
export function readDpi(u8, kind) {
  try {
    if (kind === 'png') {
      let o = 8;
      while (o + 8 < u8.length) {
        const len = (u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3];
        const type = String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]);
        if (type === 'pHYs') {
          const d = o + 8;
          const ppu = ((u8[d] << 24) | (u8[d + 1] << 16) | (u8[d + 2] << 8) | u8[d + 3]) >>> 0;
          if (u8[d + 8] === 1 && ppu > 0) return Math.round(ppu * 0.0254);
          return null;
        }
        if (type === 'IDAT' || type === 'IEND') return null;
        o += 12 + len;
      }
    } else if (kind === 'jpg') {
      // APP0 JFIF : FF E0 ... 'JFIF\0' version(2) unité(1) Xdensité(2) Ydensité(2)
      for (let o = 2; o + 16 < u8.length && u8[o] === 0xff; ) {
        const marker = u8[o + 1];
        const len = (u8[o + 2] << 8) | u8[o + 3];
        if (marker === 0xe0 && String.fromCharCode(...u8.slice(o + 4, o + 8)) === 'JFIF') {
          const unit = u8[o + 11];
          const x = (u8[o + 12] << 8) | u8[o + 13];
          if (x > 1 && unit === 1) return x;
          if (x > 1 && unit === 2) return Math.round(x * 2.54);
          return null;
        }
        o += 2 + len;
      }
    }
  } catch {
    /* fichier inhabituel : on garde la résolution par défaut */
  }
  return null;
}

const SVG_UNITS = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };

/** Taille d'un SVG en mm d'après width/height (unités) ou, à défaut, le viewBox à 96 dpi. */
export function svgSizeMm(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new FileError('SVG invalide');
  const parse = (v) => {
    const m = /^\s*([\d.]+)\s*(mm|cm|in|pt|pc|px)?\s*$/i.exec(v || '');
    return m ? Number(m[1]) * SVG_UNITS[(m[2] || '').toLowerCase()] : null;
  };
  let w = parse(svg.getAttribute('width'));
  let h = parse(svg.getAttribute('height'));
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const hasVb = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
  if (w == null && h == null && hasVb) {
    w = vb[2] * SVG_UNITS.px;
    h = vb[3] * SVG_UNITS.px;
  } else if (w == null && hasVb) w = (h * vb[2]) / vb[3];
  else if (h == null && hasVb) h = (w * vb[3]) / vb[2];
  if (!(w > 0 && h > 0)) throw new FileError('SVG sans dimensions (width/height ou viewBox)');
  return { w, h };
}

async function analyzeSvg(bytes, base) {
  const text = new TextDecoder().decode(bytes);
  let size;
  try {
    size = svgSizeMm(text);
  } catch (e) {
    throw new FileError(`${e.message} : ${base}`);
  }
  const img = await svgImage(text, size);
  return {
    kind: 'svg',
    name: base,
    pageIndex: 0,
    pageCount: 1,
    rotation: 0,
    wMm: size.w,
    hMm: size.h,
    thumb: thumbFrom(img, size.w, size.h),
  };
}

async function svgImage(text, size) {
  // On fixe width/height en px pour que le navigateur dessine le SVG à la bonne proportion.
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg.getAttribute('viewBox')) {
    const w0 = parseFloat(svg.getAttribute('width')) || size.w;
    const h0 = parseFloat(svg.getAttribute('height')) || size.h;
    svg.setAttribute('viewBox', `0 0 ${w0} ${h0}`);
  }
  svg.setAttribute('width', String(size.w * 4));
  svg.setAttribute('height', String(size.h * 4));
  svg.setAttribute('preserveAspectRatio', 'none');
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  try {
    return await loadImage(url);
  } catch {
    throw new FileError('SVG impossible à afficher');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Convertit un SVG en PNG pour l'impression, à la résolution demandée (limitée à 8000 px de côté). */
export async function rasterizeSvg(bytes, wMm, hMm, dpi = 300) {
  const text = new TextDecoder().decode(bytes);
  const img = await svgImage(text, svgSizeMm(text));
  let pw = Math.round((wMm / 25.4) * dpi);
  let ph = Math.round((hMm / 25.4) * dpi);
  const s = Math.min(1, 8000 / Math.max(pw, ph));
  pw = Math.max(1, Math.round(pw * s));
  ph = Math.max(1, Math.round(ph * s));
  const c = document.createElement('canvas');
  c.width = pw;
  c.height = ph;
  c.getContext('2d').drawImage(img, 0, 0, pw, ph);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

// ---------- IndexedDB : conserve les fichiers importés entre deux visites ----------
const DB_NAME = 'imposition-vinyle';
const STORE = 'fichiers';
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in globalThis)) return reject(new Error('IndexedDB indisponible'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(req && req.result);
        t.onerror = () => reject(t.error);
      }),
  );
}

// Copie en mémoire : l'application reste utilisable si IndexedDB est indisponible (navigation privée, iframe…).
const memory = new Map();
export const fileStore = {
  put: (id, rec) => {
    memory.set(id, rec);
    return tx('readwrite', (s) => s.put(rec, id)).catch(() => null);
  },
  get: async (id) => memory.get(id) || (await tx('readonly', (s) => s.get(id)).catch(() => null)) || null,
  del: (id) => {
    memory.delete(id);
    return tx('readwrite', (s) => s.delete(id)).catch(() => null);
  },
  keys: async () => [...new Set([...memory.keys(), ...((await tx('readonly', (s) => s.getAllKeys()).catch(() => [])) || [])])],
};

export function newId() {
  return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function bytesToBase64(u8) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) s += String.fromCharCode(...u8.subarray(i, i + chunk));
  return btoa(s);
}

export function base64ToBytes(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}
