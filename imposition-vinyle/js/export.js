// Génération du PDF d'impression à partir d'un résultat d'imposition.
// Fonctionne dans le navigateur (window.PDFLib) comme dans Node (PDFLib passé en paramètre).

export const MM_TO_PT = 72 / 25.4;
export const PDF_MAX_MM = 5080; // 200 pouces : taille de page maximale d'un PDF standard

/**
 * @param {object} PDFLib            module pdf-lib
 * @param {object} res               une entrée de compareLaizes().results
 * @param {Array}  pieces            pièces de l'état (nom, color, w, h en cm…)
 * @param {object} o
 * @param {number} o.marge           marge latérale (mm)
 * @param {number} o.amorce          amorce (mm)
 * @param {boolean} o.cutContour     ajoute un contour de découpe en ton direct « CutContour »
 * @param {boolean} [o.infos]        écrit une ligne d'information dans l'amorce
 * @param {(pieceIndex:number)=>Promise<null|{type:'pdf'|'png'|'jpg',bytes:Uint8Array|ArrayBuffer,pageIndex?:number,rotation?:number}>} o.getAsset
 * @returns {Promise<Uint8Array>}
 */
export async function buildPrintPdf(PDFLib, res, pieces, o) {
  const { PDFDocument, StandardFonts, rgb, degrees, PDFName, PDFNumber, PDFOperator, PDFOperatorNames: Ops } = PDFLib;
  const doc = await PDFDocument.create();
  doc.setTitle(`Imposition laize ${res.roll.laize / 10} cm`);
  doc.setCreator('Imposition vinyle');
  doc.setProducer('Imposition vinyle');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const marge = o.marge || 0;
  const amorce = o.amorce || 0;
  const laize = res.roll.laize;

  for (const b of res.pack.bins) {
    const len = b.length + amorce;
    if (len > PDF_MAX_MM || laize > PDF_MAX_MM) {
      throw new ExportError(
        `L'imposition mesure ${fmtNum(len / 1000, 2)} m : une page PDF ne peut pas dépasser 5,08 m. Indiquez une « Longueur du rouleau » de 5 m ou moins pour découper l'export en plusieurs pages.`,
      );
    }
  }

  // Cache des ressources intégrées, par pièce.
  const embedded = new Map();
  async function getEmbedded(id) {
    if (embedded.has(id)) return embedded.get(id);
    let out = null;
    const asset = await o.getAsset(id);
    if (asset) {
      try {
        if (asset.type === 'pdf') {
          const [page] = await doc.embedPdf(asset.bytes, [asset.pageIndex || 0]);
          out = { obj: page, kind: 'page', rotation: normRot(asset.rotation || 0) };
        } else if (asset.type === 'png') {
          out = { obj: await doc.embedPng(asset.bytes), kind: 'image', rotation: 0 };
        } else if (asset.type === 'jpg') {
          out = { obj: await doc.embedJpg(asset.bytes), kind: 'image', rotation: 0 };
        }
      } catch (e) {
        throw new ExportError(`Impossible d'intégrer le fichier « ${pieces[id]?.nom || id} » : ${e.message}`);
      }
    }
    embedded.set(id, out);
    return out;
  }

  let cutCs = null;
  if (o.cutContour) {
    const fn = doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 1, 0, 0], N: 1 });
    cutCs = doc.context.register(doc.context.obj([PDFName.of('Separation'), PDFName.of('CutContour'), PDFName.of('DeviceCMYK'), fn]));
  }

  const nb = res.pack.bins.length;
  for (let bi = 0; bi < nb; bi++) {
    const b = res.pack.bins[bi];
    const W = laize * MM_TO_PT;
    const Hmm = b.length + amorce;
    const H = Hmm * MM_TO_PT;
    const page = doc.addPage([W, H]);
    const toRect = (p) => ({
      x: (marge + p.x) * MM_TO_PT,
      y: (Hmm - amorce - p.y - p.h) * MM_TO_PT,
      w: p.w * MM_TO_PT,
      h: p.h * MM_TO_PT,
    });

    for (const p of b.placements) {
      const r = toRect(p);
      const e = await getEmbedded(p.id);
      if (e) {
        // Angle total anti-horaire : rotation d'affichage du PDF source (horaire) + rotation d'imposition.
        const A = (360 - e.rotation + (p.rotated ? 90 : 0)) % 360;
        drawRotated(page, e, r, A, degrees);
      } else {
        drawPlaceholder(page, r, pieces[p.id], font, rgb, p.rotated, degrees);
      }
    }

    if (cutCs) {
      const res2 = page.node.Resources();
      let csDict = res2.lookup(PDFName.of('ColorSpace'));
      if (!csDict) {
        csDict = doc.context.obj({});
        res2.set(PDFName.of('ColorSpace'), csDict);
      }
      csDict.set(PDFName.of('CutContour'), cutCs);
      const ops = [
        PDFLib.pushGraphicsState(),
        PDFOperator.of(Ops.StrokingColorspace, [PDFName.of('CutContour')]),
        PDFOperator.of(Ops.StrokingColorN, [PDFNumber.of(1)]),
        PDFLib.setLineWidth(0.25),
      ];
      for (const p of b.placements) {
        const r = toRect(p);
        ops.push(PDFLib.rectangle(r.x, r.y, r.w, r.h), PDFLib.stroke());
      }
      ops.push(PDFLib.popGraphicsState());
      page.pushOperators(...ops);
    }

    if (o.infos !== false && amorce >= 6) {
      const txt = safeText(
        font,
        `Rouleau ${bi + 1}/${nb}  ·  laize ${fmtNum(laize / 10)} cm  ·  longueur ${fmtNum(Hmm / 1000, 2)} m  ·  ${b.placements.length} pièces`,
      );
      const size = Math.min(8, amorce * MM_TO_PT * 0.4);
      page.drawText(txt, { x: (marge + 2) * MM_TO_PT, y: H - amorce * MM_TO_PT * 0.5 - size / 3, size, font, color: rgb(0.4, 0.45, 0.5) });
    }
  }
  return doc.save({ useObjectStreams: false }); // meilleure compatibilité avec les RIP
}

export class ExportError extends Error {}

function normRot(r) {
  return ((Math.round(r / 90) * 90) % 360 + 360) % 360;
}

// Dessine une page/une image intégrée pour qu'elle remplisse exactement le rectangle r après rotation A (anti-horaire).
function drawRotated(page, e, r, A, degrees) {
  const swap = A === 90 || A === 270;
  const width = swap ? r.h : r.w;
  const height = swap ? r.w : r.h;
  let x = r.x;
  let y = r.y;
  if (A === 90) x = r.x + r.w;
  else if (A === 180) {
    x = r.x + r.w;
    y = r.y + r.h;
  } else if (A === 270) y = r.y + r.h;
  const opts = { x, y, width, height, rotate: degrees(A) };
  if (e.kind === 'page') page.drawPage(e.obj, opts);
  else page.drawImage(e.obj, opts);
}

function drawPlaceholder(page, r, piece, font, rgb, rotated, degrees) {
  const c = hexToRgb(piece?.color || '#94a3b8');
  page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color: rgb(c[0], c[1], c[2]), opacity: 0.35, borderColor: rgb(c[0], c[1], c[2]), borderWidth: 0.5 });
  const label = safeText(font, `${piece?.nom || ''} ${fmtNum(piece?.w)}x${fmtNum(piece?.h)} cm`.trim());
  const along = rotated ? r.h : r.w;
  const across = rotated ? r.w : r.h;
  let size = Math.min(14, across * 0.3);
  const tw = font.widthOfTextAtSize(label, size);
  if (tw > along * 0.9) size = (size * along * 0.9) / tw;
  if (size < 3) return;
  const w = font.widthOfTextAtSize(label, size);
  if (!rotated) {
    page.drawText(label, { x: r.x + (r.w - w) / 2, y: r.y + r.h / 2 - size / 3, size, font, color: rgb(0.1, 0.1, 0.15) });
  } else {
    page.drawText(label, { x: r.x + r.w / 2 + size / 3, y: r.y + (r.h - w) / 2, size, font, color: rgb(0.1, 0.1, 0.15), rotate: degrees(90) });
  }
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x94a3b8;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Helvetica standard n'encode que le WinAnsi : on remplace les caractères non pris en charge.
function safeText(font, s) {
  let out = '';
  for (const ch of String(s)) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += '?';
    }
  }
  return out;
}

function fmtNum(n, d = 1) {
  if (n == null || isNaN(n)) return '';
  return Number(n).toLocaleString('fr-FR', { maximumFractionDigits: d }).replace(/[\u202f\u00a0]/g, ' ');
}
