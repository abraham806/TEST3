import { compareLaizes } from './packer.js';
import { buildPrintPdf, ExportError } from './export.js';
import { ACCEPT, analyzeFile, rasterizeSvg, fileStore, newId, bytesToBase64, base64ToBytes, kindOf } from './files.js';

const STORAGE_KEY = 'imposition-vinyle-v1';
const PALETTE = ['#2563eb', '#f97316', '#16a34a', '#db2777', '#9333ea', '#0891b2', '#ca8a04', '#dc2626', '#4f46e5', '#65a30d', '#0d9488', '#c026d3'];

const EXEMPLE = {
  pieces: [
    { nom: 'Logo vitrine', w: 120, h: 45, qty: 2 },
    { nom: 'Autocollant rond', w: 10, h: 10, qty: 40 },
    { nom: 'Bâche promo', w: 80, h: 60, qty: 3 },
    { nom: 'Plaque véhicule', w: 50, h: 25, qty: 6 },
    { nom: 'Étiquette produit', w: 15, h: 8, qty: 60 },
  ],
  rolls: [
    { laize: 61, prixMl: 3500 },
    { laize: 106, prixMl: 5500 },
    { laize: 127, prixMl: 6500 },
    { laize: 137, prixMl: 7000 },
    { laize: 152, prixMl: 8000 },
  ],
  opts: { gap: 5, marge: 10, maxLen: '', rotate: true, cut: true },
};

let state = load() || structuredClone(EXEMPLE);
let selectedIndex = null;
let userPicked = false;
let lastResult = null;
const thumbs = new Map(); // clé `${fileId}:${pageIndex}` -> dataURL

// ---------- persistance ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!s || !Array.isArray(s.pieces) || !Array.isArray(s.rolls)) return null;
    s.opts = { ...EXEMPLE.opts, ...(s.opts || {}) };
    return s;
  } catch {
    return null;
  }
}
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* stockage indisponible : on continue sans mémoriser */
  }
}

// ---------- utilitaires ----------
const $ = (s) => document.querySelector(s);
const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
const fmt = (n, d = 2) => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const fcfa = (n) => Math.round(n).toLocaleString('fr-FR') + ' FCFA';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const colorFor = (i) => PALETTE[i % PALETTE.length];
const thumbKey = (p) => `${p.fileId}:${p.pageIndex || 0}`;
const round2 = (n) => Math.round(n * 100) / 100;

let toastTimer = null;
function toast(msg, isError = false) {
  const t = $('#toast');
  const dlg = $('#settings');
  (dlg && dlg.open ? dlg : document.body).appendChild(t); // reste visible au-dessus de la fenêtre Paramètres
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), isError ? 7000 : 3500);
}

// Téléchargement : API « downloads » quand la page tourne dans Claude, lien classique sinon.
let claudeDownloads;
async function download(bytesOrBlob, filename, type) {
  const blob = bytesOrBlob instanceof Blob ? bytesOrBlob : new Blob([bytesOrBlob], { type });
  if (claudeDownloads === undefined) claudeDownloads = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
  if (claudeDownloads) {
    try {
      await claudeDownloads.save({ filename, data: blob });
      return true;
    } catch (e) {
      if (e && e.code === 'declined') return false;
      throw new Error(e?.message || 'téléchargement impossible ici');
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}

// ---------- validation ----------
function pieceErrors(p) {
  return {
    w: !(num(p.w) > 0),
    h: !(num(p.h) > 0),
    qty: !(Number.isInteger(num(p.qty)) && num(p.qty) >= 0),
  };
}
function rollErrors(r) {
  return {
    laize: !(num(r.laize) > 0),
    prixMl: r.prixMl != null && r.prixMl !== '' && !(num(r.prixMl) >= 0),
  };
}

// ---------- tableaux de saisie ----------
function renderPieces() {
  const tbody = $('#table-pieces tbody');
  tbody.innerHTML = '';
  if (!state.pieces.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">Aucun fichier pour le moment.</td></tr>';
  }
  state.pieces.forEach((p, i) => {
    if (!p.color) p.color = colorFor(i);
    const tr = document.createElement('tr');
    const thumb = p.fileId ? thumbs.get(thumbKey(p)) : null;
    const lead = p.fileId
      ? `<img class="thumb" alt="" src="${thumb || 'data:,'}" style="border-color:${esc(p.color)}">`
      : `<input type="color" data-k="color" value="${esc(p.color)}" aria-label="Couleur">`;
    const meta = p.fileId
      ? `<span class="name-meta">${esc((p.kind || '').toUpperCase())}${p.ratio ? ` · <button type="button" class="lock" data-act="lock" title="Garder les proportions du fichier">${p.lock !== false ? 'ratio fixe' : 'ratio libre'}</button>` : ''}</span>`
      : '';
    tr.innerHTML = `
      <td>${lead}</td>
      <td><div class="name-cell"><input type="text" data-k="nom" value="${esc(p.nom)}" aria-label="Nom">${meta}</div></td>
      <td><span class="lbl">Largeur (cm)</span><input type="number" data-k="w" min="0.1" step="0.1" value="${p.w ?? ''}" aria-label="Largeur en cm"></td>
      <td><span class="lbl">Hauteur (cm)</span><input type="number" data-k="h" min="0.1" step="0.1" value="${p.h ?? ''}" aria-label="Hauteur en cm"></td>
      <td><span class="lbl">Quantité</span><input type="number" data-k="qty" min="0" step="1" value="${p.qty ?? ''}" aria-label="Quantité"></td>
      <td><button type="button" class="icon" data-act="del" title="Supprimer" aria-label="Supprimer">✕</button></td>`;
    bindRow(tr, p, pieceErrors, () => removePiece(i));
    const lockBtn = tr.querySelector('[data-act=lock]');
    if (lockBtn)
      lockBtn.addEventListener('click', () => {
        p.lock = p.lock === false;
        save();
        renderPieces();
      });
    tbody.appendChild(tr);
  });
}

function renderRolls() {
  const tbody = $('#table-rolls tbody');
  tbody.innerHTML = '';
  if (!state.rolls.length) tbody.innerHTML = '<tr><td colspan="4" class="empty">Ajoutez au moins une laize.</td></tr>';
  state.rolls.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="number" data-k="laize" min="1" step="1" value="${r.laize ?? ''}" aria-label="Laize en cm"></td>
      <td><input type="number" data-k="prixMl" min="0" step="100" value="${r.prixMl ?? ''}" aria-label="Prix par mètre linéaire"></td>
      <td><button type="button" class="icon" data-act="del" title="Supprimer" aria-label="Supprimer">✕</button></td>`;
    bindRow(tr, r, rollErrors, () => {
      state.rolls.splice(i, 1);
      selectedIndex = null;
      renderAll();
    });
    tbody.appendChild(tr);
  });
}

function bindRow(tr, obj, errorsFn, remove) {
  const inputs = [...tr.querySelectorAll('input[data-k]')];
  const mark = () => {
    const errs = errorsFn(obj);
    inputs.forEach((inp) => inp.setAttribute('aria-invalid', errs[inp.dataset.k] ? 'true' : 'false'));
  };
  mark();
  inputs.forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.k;
      obj[k] = inp.type === 'number' ? num(inp.value) : inp.value;
      // Proportions verrouillées pour un fichier importé : l'autre côté suit.
      if (obj.ratio && obj.lock !== false && (k === 'w' || k === 'h') && num(obj[k]) > 0) {
        const other = k === 'w' ? 'h' : 'w';
        obj[other] = round2(k === 'w' ? obj.w / obj.ratio : obj.h * obj.ratio);
        const o = tr.querySelector(`input[data-k=${other}]`);
        if (o) o.value = obj[other];
      }
      mark();
      scheduleSimulate();
    });
  });
  tr.querySelector('[data-act=del]').addEventListener('click', remove);
}

async function removePiece(i) {
  const [p] = state.pieces.splice(i, 1);
  if (p && p.fileId && !state.pieces.some((q) => q.fileId === p.fileId)) await fileStore.del(p.fileId);
  selectedIndex = null;
  renderAll();
}

function renderOpts() {
  $('#opt-gap').value = state.opts.gap ?? 0;
  $('#opt-marge').value = state.opts.marge ?? 0;
  $('#opt-maxlen').value = state.opts.maxLen ?? '';
  $('#opt-rotate').checked = !!state.opts.rotate;
  $('#opt-cut').checked = state.opts.cut !== false;
}

function bindOpts() {
  const map = { '#opt-gap': 'gap', '#opt-marge': 'marge', '#opt-maxlen': 'maxLen' };
  for (const [sel, k] of Object.entries(map)) {
    $(sel).addEventListener('input', (e) => {
      const v = e.target.value === '' ? '' : Number(e.target.value);
      e.target.setAttribute('aria-invalid', v !== '' && !(v >= 0) ? 'true' : 'false');
      state.opts[k] = v;
      scheduleSimulate();
    });
  }
  $('#opt-rotate').addEventListener('change', (e) => {
    state.opts.rotate = e.target.checked;
    scheduleSimulate();
  });
  $('#opt-cut').addEventListener('change', (e) => {
    state.opts.cut = e.target.checked;
    save();
  });
}

// ---------- simulation ----------
let timer = null;
function scheduleSimulate() {
  clearTimeout(timer);
  timer = setTimeout(simulate, 150);
}

function currentOpts() {
  const maxLen = num(state.opts.maxLen);
  return {
    gap: Math.max(0, num(state.opts.gap) || 0),
    margeLaterale: Math.max(0, num(state.opts.marge) || 0),
    amorce: 0,
    allowRotate: !!state.opts.rotate,
    maxLength: maxLen > 0 ? maxLen * 1000 : Infinity,
  };
}

function simulate() {
  save();
  const items = state.pieces
    .map((p, i) => ({ id: i, w: num(p.w) * 10, h: num(p.h) * 10, qty: Math.floor(num(p.qty) || 0) }))
    .filter((p) => p.w > 0 && p.h > 0 && p.qty > 0);
  const stock = state.rolls
    .map((r, i) => ({ id: i, laize: num(r.laize) * 10, prixMl: num(r.prixMl) }))
    .filter((r) => r.laize > 0)
    .sort((a, b) => a.laize - b.laize);

  const nb = items.reduce((s, p) => s + p.qty, 0);
  const area = items.reduce((s, p) => s + p.w * p.h * p.qty, 0) / 1e6;
  const ignored = state.pieces.length - items.length;
  $('#pieces-total').textContent = nb
    ? `${nb} exemplaires · ${fmt(area)} m² de visuels${ignored ? ` · ${ignored} ligne(s) ignorée(s)` : ''}`
    : '';

  const prevLaize = lastResult?.results[selectedIndex]?.roll.laize;
  if (!items.length || !stock.length) {
    lastResult = null;
    renderCompare();
    renderViewer();
    return;
  }
  if (nb > 3000) {
    lastResult = null;
    renderCompare('Trop d’exemplaires (plus de 3 000) : réduisez les quantités.');
    renderViewer();
    return;
  }
  lastResult = compareLaizes(items, stock, currentOpts());
  const bestIdx = lastResult.best ? lastResult.results.indexOf(lastResult.best) : 0;
  const keep = lastResult.results.findIndex((r) => r.roll.laize === prevLaize);
  selectedIndex = userPicked && keep >= 0 ? keep : bestIdx;
  renderCompare();
  renderViewer();
}

// Sélecteur de laize (devant le titre de l'aperçu) et mini-tableau de la laize choisie.
function renderCompare(message) {
  const sel = $('#laize-select');
  const tbody = $('#mini-table tbody');
  if (!lastResult) {
    sel.innerHTML = '<option>Aucune laize</option>';
    sel.disabled = true;
    tbody.innerHTML = `<tr><td colspan="7" class="empty">${esc(message || 'Ouvrez les paramètres pour ajouter des fichiers et des laizes.')}</td></tr>`;
    $('#settings-summary').textContent = message || '';
    return;
  }
  sel.disabled = false;
  const best = lastResult.best;
  sel.innerHTML = lastResult.results
    .map((r, i) => {
      const laize = `${fmt(r.roll.laize / 10, 0)} cm`;
      const note = r.impossible
        ? ' — impossible'
        : r === best
          ? ' — recommandée'
          : r.nonPlaces > 0
            ? ` — ${r.nonPlaces} trop large${r.nonPlaces > 1 ? 's' : ''}`
            : '';
      const price = r.roll.prixMl != null ? ` · ${Math.round(r.roll.prixMl).toLocaleString('fr-FR')} FCFA/ml` : '';
      return `<option value="${i}" data-laize="${r.roll.laize / 10}"${i === selectedIndex ? ' selected' : ''}>Laize ${laize}${price}${note}</option>`;
    })
    .join('');

  $('#settings-summary').textContent = best
    ? `Recommandée : laize ${fmt(best.roll.laize / 10, 0)} cm · chute ${fmt(best.chute)} m²`
    : 'Aucune laize ne convient';

  const r = lastResult.results[selectedIndex];
  const laize = `${fmt(r.roll.laize / 10, 0)} cm`;
  if (r.impossible) {
    tbody.innerHTML = `<tr class="disabled"><td>${laize}</td><td colspan="6">${esc(r.raison)}</td></tr>`;
    return;
  }
  const rolls = r.nbPlaques > 1 ? ` <span class="muted">(${r.nbPlaques} rouleaux)</span>` : '';
  let statut;
  if (r.nonPlaces > 0) statut = `<span class="ko">${r.nonPlaces} ex. trop large${r.nonPlaces > 1 ? 's' : ''} pour cette laize</span>`;
  else if (r === best) statut = '<span class="pill">Recommandée · chute la plus faible</span>';
  else if (best) statut = `<span class="muted">+${fmt(r.chute - best.chute)} m² de chute par rapport à ${fmt(best.roll.laize / 10, 0)} cm</span>`;
  else statut = '—';
  tbody.innerHTML = `<tr class="${r === best ? 'best' : ''}" data-laize="${r.roll.laize / 10}">
    <td>${laize}</td>
    <td><b>${fmt(r.chute)} m²</b></td>
    <td>${r.cout == null ? '—' : fcfa(r.cout)}</td>
    <td>${fmt(r.longueur / 1000)} m${rolls}</td>
    <td>${fmt(r.utilisation * 100, 1)} %</td>
    <td>${fmt(r.surface)} m²</td>
    <td>${statut}</td>
  </tr>`;
}

// ---------- aperçu SVG ----------
function selected() {
  const r = lastResult && lastResult.results[selectedIndex];
  return r && !r.impossible && r.pack.bins.length ? r : null;
}

function renderViewer() {
  const canvas = $('#canvas');
  const r = selected();
  ['#btn-pdf', '#btn-svg', '#btn-print'].forEach((s) => ($(s).disabled = !r));
  if (!r) {
    canvas.innerHTML = '<p class="empty">Aucune imposition à afficher.</p>';
    $('#legend').innerHTML = '';
    return;
  }
  const counts = {};
  r.pack.bins.forEach((b) => b.placements.forEach((p) => (counts[p.id] = (counts[p.id] || 0) + 1)));
  $('#legend').innerHTML = state.pieces
    .map((p, i) => (counts[i] ? `<span><i style="background:${esc(p.color)}"></i>${esc(p.nom || 'Sans nom')} × ${counts[i]}</span>` : ''))
    .join('');

  canvas.innerHTML = buildSvg(r);
}

function buildSvg(r, forExport = false) {
  const zoom = forExport ? 1 : Number($('#zoom').value) || 1;
  const { margeLaterale: marge, amorce } = currentOpts();
  const laize = r.roll.laize;
  const avail = forExport ? 560 : Math.max(240, ($('#canvas').clientWidth || 600) - 34 - 50);
  const scale = (avail / laize) * zoom; // px par mm, l'aperçu remplit la largeur disponible
  const ruler = 34;
  const binGap = 40;
  const bins = r.pack.bins.map((b) => ({ ...b, drawLen: b.length + amorce }));
  const totalH = bins.reduce((s, b) => s + b.drawLen, 0);
  const W = laize * scale + ruler + 10;
  const H = totalH * scale + binGap * (bins.length - 1) + ruler + 24;

  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" font-family="Inter, system-ui, sans-serif">`;
  out += `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#e2e8f0" stroke-width="2"/></pattern></defs>`;

  out += `<g font-size="10" fill="#94a3b8">`;
  const stepX = laize > 1000 ? 100 : 50;
  for (let x = 0; x <= laize + 0.1; x += stepX) {
    const px = ruler + x * scale;
    out += `<line x1="${px}" y1="${ruler - 8}" x2="${px}" y2="${ruler}" stroke="#cbd5e1"/>`;
    if (x % 100 === 0) out += `<text x="${px}" y="${ruler - 11}" text-anchor="middle">${x / 10}</text>`;
  }
  out += `</g>`;

  let y0 = ruler;
  bins.forEach((b, bi) => {
    const hPx = b.drawLen * scale;
    out += `<rect x="${ruler}" y="${y0}" width="${laize * scale}" height="${hPx}" fill="#fff" stroke="#cbd5e1" stroke-width="1" rx="2"/>`;
    if (marge > 0) {
      out += `<rect x="${ruler}" y="${y0}" width="${marge * scale}" height="${hPx}" fill="url(#hatch)"/>`;
      out += `<rect x="${ruler + (laize - marge) * scale}" y="${y0}" width="${marge * scale}" height="${hPx}" fill="url(#hatch)"/>`;
    }
    if (amorce > 0) out += `<rect x="${ruler}" y="${y0}" width="${laize * scale}" height="${amorce * scale}" fill="url(#hatch)"/>`;

    out += `<g font-size="10" fill="#94a3b8">`;
    for (let m = 0; m <= b.drawLen + 0.1; m += 100) {
      const py = y0 + m * scale;
      const major = m % 1000 === 0;
      out += `<line x1="${ruler - (major ? 12 : 6)}" y1="${py}" x2="${ruler}" y2="${py}" stroke="#cbd5e1"/>`;
      if (major) out += `<text x="${ruler - 14}" y="${py + 3}" text-anchor="end">${m / 1000} m</text>`;
    }
    out += `</g>`;
    if (bins.length > 1)
      out += `<text x="${ruler + laize * scale}" y="${y0 - 6}" text-anchor="end" font-size="11" fill="#64748b">Rouleau ${bi + 1} · ${fmt(b.drawLen / 1000)} m</text>`;

    const ox = ruler + marge * scale;
    const oy = y0 + amorce * scale;
    for (const p of b.placements) {
      const piece = state.pieces[p.id] || {};
      const x = ox + p.x * scale;
      const y = oy + p.y * scale;
      const w = p.w * scale;
      const h = p.h * scale;
      const color = esc(piece.color || '#888');
      const label = `${piece.nom || ''} ${fmt(piece.w, 1)}×${fmt(piece.h, 1)} cm`;
      const thumb = piece.fileId ? thumbs.get(thumbKey(piece)) : null;
      out += `<g class="piece" data-id="${p.id}"><title>${esc(label)}${p.rotated ? ' (pivoté)' : ''}</title>`;
      if (thumb) {
        // L'image garde son sens de lecture ; pivotée de 90° anti-horaire si la pièce l'est.
        const iw = p.rotated ? h : w;
        const ih = p.rotated ? w : h;
        const tf = p.rotated
          ? `translate(${x.toFixed(2)} ${(y + h).toFixed(2)}) rotate(-90)`
          : `translate(${x.toFixed(2)} ${y.toFixed(2)})`;
        out += `<image href="${thumb}" width="${iw.toFixed(2)}" height="${ih.toFixed(2)}" preserveAspectRatio="none" transform="${tf}"/>`;
        out += `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="none" stroke="${color}" stroke-width="1.5"/>`;
      } else {
        out += `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${color}" fill-opacity="0.9" stroke="#fff" stroke-width="0.75" rx="2"/>`;
        if (w > 46 && h > 16) {
          const fs = Math.max(8, Math.min(12, h / 3));
          out += `<text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 + fs / 3).toFixed(2)}" text-anchor="middle" font-size="${fs.toFixed(1)}" fill="#fff">${esc(trunc(piece.nom || '', Math.floor(w / (fs * 0.6))))}${p.rotated ? ' ↻' : ''}</text>`;
        }
      }
      out += `</g>`;
    }
    y0 += hPx + binGap;
  });
  out += `</svg>`;
  return out;
}

function trunc(s, n) {
  return s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…';
}

// ---------- import de fichiers ----------
const DROP_TEXT = 'Déposez vos fichiers PDF, PNG, JPG ou SVG ici, ou ajoutez un rectangle pour simuler un format.';

async function importFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const zone = $('#dropzone');
  const errors = [];
  let added = 0;
  zone.classList.add('busy');
  for (const [n, file] of files.entries()) {
    zone.textContent = `Analyse de ${file.name} (${n + 1}/${files.length})…`;
    try {
      if (!kindOf(file)) throw new Error(`Format non pris en charge : ${file.name}. Formats acceptés : PDF, PNG, JPG, SVG.`);
      const bytes = await file.arrayBuffer();
      const sources = await analyzeFile(file, bytes);
      const fileId = newId();
      const rec = { name: file.name, kind: sources[0].kind, type: file.type, bytes, thumbs: {} };
      for (const s of sources) {
        rec.thumbs[s.pageIndex] = s.thumb;
        thumbs.set(`${fileId}:${s.pageIndex}`, s.thumb);
        state.pieces.push({
          nom: s.name,
          w: round2(s.wMm / 10),
          h: round2(s.hMm / 10),
          qty: 1,
          color: colorFor(state.pieces.length),
          fileId,
          kind: s.kind,
          pageIndex: s.pageIndex,
          rotation: s.rotation,
          ratio: s.wMm / s.hMm,
          lock: true,
        });
        added++;
      }
      await fileStore.put(fileId, rec);
    } catch (e) {
      errors.push(e.message || String(e));
    }
  }
  zone.classList.remove('busy');
  zone.textContent = DROP_TEXT;
  const box = $('#import-errors');
  box.hidden = !errors.length;
  box.innerHTML = errors.map((m) => `<p>${esc(m)}</p>`).join('');
  if (added) toast(`${added} fichier${added > 1 ? 's' : ''} ajouté${added > 1 ? 's' : ''}.`);
  renderAll();
}

async function restoreThumbs() {
  const ids = [...new Set(state.pieces.filter((p) => p.fileId).map((p) => p.fileId))];
  const missing = [];
  for (const id of ids) {
    const rec = await fileStore.get(id);
    if (!rec) {
      missing.push(id);
      continue;
    }
    for (const [k, v] of Object.entries(rec.thumbs || {})) thumbs.set(`${id}:${k}`, v);
  }
  if (missing.length) {
    // Fichier introuvable (données du navigateur effacées) : la pièce redevient un rectangle de simulation.
    state.pieces.forEach((p) => {
      if (missing.includes(p.fileId)) {
        delete p.fileId;
        delete p.ratio;
      }
    });
    toast('Certains fichiers importés ne sont plus disponibles : ils sont simulés par des rectangles.', true);
  }
}

// ---------- exports ----------
async function exportPdf() {
  const r = selected();
  if (!r) return;
  const btn = $('#btn-pdf');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Génération…';
  try {
    const { margeLaterale, amorce } = currentOpts();
    const recCache = new Map();
    const getRec = async (id) => {
      if (!recCache.has(id)) recCache.set(id, await fileStore.get(id));
      return recCache.get(id);
    };
    const bytes = await buildPrintPdf(window.PDFLib, r, state.pieces, {
      marge: margeLaterale,
      amorce,
      cutContour: $('#opt-cut').checked,
      getAsset: async (id) => {
        const p = state.pieces[id];
        if (!p || !p.fileId) return null;
        const rec = await getRec(p.fileId);
        if (!rec) return null;
        if (rec.kind === 'svg') return { type: 'png', bytes: await rasterizeSvg(rec.bytes, p.w * 10, p.h * 10, 300) };
        return { type: rec.kind, bytes: rec.bytes, pageIndex: p.pageIndex || 0, rotation: p.rotation || 0 };
      },
    });
    if (!(await download(bytes, `imposition-laize-${r.roll.laize / 10}cm.pdf`, 'application/pdf'))) return;
    toast(`PDF exporté : ${r.pack.bins.length} rouleau${r.pack.bins.length > 1 ? 'x' : ''}.`);
  } catch (e) {
    if (!(e instanceof ExportError)) console.error(e);
    toast(e instanceof ExportError ? e.message : `Échec de l'export PDF : ${e.message}`, true);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

async function exportProject() {
  const files = {};
  for (const id of new Set(state.pieces.filter((p) => p.fileId).map((p) => p.fileId))) {
    const rec = await fileStore.get(id);
    if (rec) files[id] = { name: rec.name, kind: rec.kind, type: rec.type, thumbs: rec.thumbs, data: bytesToBase64(new Uint8Array(rec.bytes)) };
  }
  const json = JSON.stringify({ format: 'imposition-vinyle', version: 1, state, files });
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  try {
    if (await download(new Blob([json], { type: 'application/json' }), `projet-imposition-${stamp}.json`)) toast('Projet enregistré.');
  } catch (e) {
    toast(`Enregistrement impossible : ${e.message}`, true);
  }
}

async function importProject(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== 'imposition-vinyle' || !data.state || !Array.isArray(data.state.pieces) || !Array.isArray(data.state.rolls))
      throw new Error('ce fichier n’est pas un projet d’imposition');
    for (const [id, f] of Object.entries(data.files || {})) {
      const bytes = base64ToBytes(f.data).buffer;
      await fileStore.put(id, { name: f.name, kind: f.kind, type: f.type, thumbs: f.thumbs || {}, bytes });
    }
    state = { ...data.state, opts: { ...EXEMPLE.opts, ...(data.state.opts || {}) } };
    thumbs.clear();
    await restoreThumbs();
    selectedIndex = null;
    userPicked = false;
    renderAll();
    toast('Projet ouvert.');
  } catch (e) {
    toast(`Impossible d’ouvrir le projet : ${e.message}`, true);
  }
}

// ---------- actions ----------
function renderAll() {
  renderPieces();
  renderRolls();
  renderOpts();
  simulate();
}

function bindActions() {
  $('#btn-add-piece').addEventListener('click', () => {
    state.pieces.push({ nom: `Rectangle ${state.pieces.length + 1}`, w: 50, h: 50, qty: 1, color: colorFor(state.pieces.length) });
    renderAll();
  });
  $('#btn-add-roll').addEventListener('click', () => {
    state.rolls.push({ laize: 100, prixMl: null });
    renderAll();
  });
  $('#btn-exemple').addEventListener('click', () => {
    state = structuredClone(EXEMPLE);
    selectedIndex = null;
    userPicked = false;
    renderAll();
  });
  $('#btn-reset').addEventListener('click', async () => {
    for (const id of await fileStore.keys()) await fileStore.del(id);
    thumbs.clear();
    state = { pieces: [], rolls: [], opts: { ...EXEMPLE.opts } };
    selectedIndex = null;
    userPicked = false;
    $('#import-errors').hidden = true;
    renderAll();
    if (!$('#settings').open) $('#settings').showModal();
  });

  const input = $('#input-files');
  input.accept = ACCEPT;
  $('#btn-import').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    await importFiles(input.files);
    input.value = '';
  });
  const zone = $('#dropzone');
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('over');
    importFiles(e.dataTransfer.files);
  });

  $('#laize-select').addEventListener('change', (e) => {
    selectedIndex = Number(e.target.value);
    userPicked = true;
    renderCompare();
    renderViewer();
  });
  const dlg = $('#settings');
  const openSettings = () => {
    if (!dlg.open) dlg.showModal();
  };
  const closeSettings = () => dlg.open && dlg.close();
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-settings-close').addEventListener('click', closeSettings);
  $('#btn-settings-done').addEventListener('click', closeSettings);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) closeSettings(); // clic sur le fond assombri
  });
  dlg.addEventListener('close', () => {
    // l'aperçu a pu changer de taille pendant que la fenêtre était ouverte
    renderViewer();
  });
  if (!state.pieces.length || !state.rolls.length) openSettings();
  const zoom = $('#zoom');
  const syncZoom = () => {
    const v = Number(zoom.value);
    zoom.style.setProperty('--pct', `${((v - zoom.min) / (zoom.max - zoom.min)) * 100}%`);
    $('#zoom-val').textContent = `${Math.round(v * 100)} %`;
  };
  const setZoom = (v) => {
    zoom.value = String(Math.min(Number(zoom.max), Math.max(Number(zoom.min), Math.round(v * 20) / 20)));
    syncZoom();
    renderViewer();
  };
  zoom.addEventListener('input', () => {
    syncZoom();
    renderViewer();
  });
  $('#zoom-out').addEventListener('click', () => setZoom(Number(zoom.value) - 0.25));
  $('#zoom-in').addEventListener('click', () => setZoom(Number(zoom.value) + 0.25));
  syncZoom();
  let lastW = 0;
  const canvasObserver = new ResizeObserver(() => {
    const w = $('#canvas').clientWidth;
    if (Math.abs(w - lastW) > 4) {
      lastW = w;
      renderViewer();
    }
  });
  canvasObserver.observe($('#canvas'));
  $('#btn-print').addEventListener('click', () => window.print());
  $('#btn-pdf').addEventListener('click', exportPdf);
  $('#btn-svg').addEventListener('click', () => {
    const r = selected();
    if (!r) return;
    download(new Blob([buildSvg(r, true)], { type: 'image/svg+xml' }), `plan-laize-${r.roll.laize / 10}cm.svg`).catch((e) =>
      toast(`Export impossible : ${e.message}`, true),
    );
  });
  $('#btn-project-export').addEventListener('click', exportProject);
  const pin = $('#input-project');
  $('#btn-project-import').addEventListener('click', () => pin.click());
  pin.addEventListener('change', async () => {
    if (pin.files[0]) await importProject(pin.files[0]);
    pin.value = '';
  });
}

bindActions();
bindOpts();
await restoreThumbs();
renderAll();
document.documentElement.dataset.ready = '1';
