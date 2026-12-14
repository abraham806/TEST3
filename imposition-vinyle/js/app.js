import { compareLaizes } from './packer.js';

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
    { laize: 61, prixMl: 3500, stockMl: 25 },
    { laize: 106, prixMl: 5500, stockMl: 30 },
    { laize: 127, prixMl: 6500, stockMl: 8 },
    { laize: 137, prixMl: 7000, stockMl: 50 },
    { laize: 152, prixMl: 8000, stockMl: 40 },
  ],
  opts: { gap: 5, marge: 10, amorce: 10, maxLen: '', rotate: true },
};

let state = load() || structuredClone(EXEMPLE);
let selectedIndex = null;
let lastResult = null;

// ---------- persistance ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return s && Array.isArray(s.pieces) ? s : null;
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
const fmt = (n, d = 2) => n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const fcfa = (n) => Math.round(n).toLocaleString('fr-FR') + ' FCFA';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function colorFor(i) {
  return PALETTE[i % PALETTE.length];
}

// ---------- tableaux de saisie ----------
function renderPieces() {
  const tbody = $('#table-pieces tbody');
  tbody.innerHTML = '';
  state.pieces.forEach((p, i) => {
    if (!p.color) p.color = colorFor(i);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="color" data-k="color" value="${p.color}" aria-label="Couleur"></td>
      <td><input type="text" data-k="nom" value="${esc(p.nom)}" aria-label="Nom"></td>
      <td><input type="number" data-k="w" min="0.1" step="0.1" value="${p.w ?? ''}" aria-label="Largeur en cm"></td>
      <td><input type="number" data-k="h" min="0.1" step="0.1" value="${p.h ?? ''}" aria-label="Hauteur en cm"></td>
      <td><input type="number" data-k="qty" min="0" step="1" value="${p.qty ?? ''}" aria-label="Quantité"></td>
      <td><button type="button" class="icon" title="Supprimer" aria-label="Supprimer">✕</button></td>`;
    bindRow(tr, p, () => state.pieces.splice(i, 1));
    tbody.appendChild(tr);
  });
}

function renderRolls() {
  const tbody = $('#table-rolls tbody');
  tbody.innerHTML = '';
  state.rolls.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="number" data-k="laize" min="1" step="1" value="${r.laize ?? ''}" aria-label="Laize en cm"></td>
      <td><input type="number" data-k="prixMl" min="0" step="100" value="${r.prixMl ?? ''}" aria-label="Prix par mètre linéaire"></td>
      <td><input type="number" data-k="stockMl" min="0" step="0.5" value="${r.stockMl ?? ''}" aria-label="Stock en mètres"></td>
      <td><button type="button" class="icon" title="Supprimer" aria-label="Supprimer">✕</button></td>`;
    bindRow(tr, r, () => state.rolls.splice(i, 1));
    tbody.appendChild(tr);
  });
}

function bindRow(tr, obj, remove) {
  tr.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.k;
      obj[k] = inp.type === 'number' ? num(inp.value) : inp.value;
      scheduleSimulate();
    });
  });
  tr.querySelector('button').addEventListener('click', () => {
    remove();
    selectedIndex = null;
    renderAll();
  });
}

function renderOpts() {
  $('#opt-gap').value = state.opts.gap ?? 0;
  $('#opt-marge').value = state.opts.marge ?? 0;
  $('#opt-amorce').value = state.opts.amorce ?? 0;
  $('#opt-maxlen').value = state.opts.maxLen ?? '';
  $('#opt-rotate').checked = !!state.opts.rotate;
}

function bindOpts() {
  const map = { '#opt-gap': 'gap', '#opt-marge': 'marge', '#opt-amorce': 'amorce', '#opt-maxlen': 'maxLen' };
  for (const [sel, k] of Object.entries(map)) {
    $(sel).addEventListener('input', (e) => {
      state.opts[k] = e.target.value === '' ? '' : Number(e.target.value);
      scheduleSimulate();
    });
  }
  $('#opt-rotate').addEventListener('change', (e) => {
    state.opts.rotate = e.target.checked;
    scheduleSimulate();
  });
}

// ---------- simulation ----------
let timer = null;
function scheduleSimulate() {
  clearTimeout(timer);
  timer = setTimeout(simulate, 150);
}

function simulate() {
  save();
  const items = state.pieces
    .map((p, i) => ({ id: i, w: num(p.w) * 10, h: num(p.h) * 10, qty: num(p.qty) || 0 }))
    .filter((p) => p.w > 0 && p.h > 0 && p.qty > 0);
  const stock = state.rolls
    .map((r, i) => ({ id: i, laize: num(r.laize) * 10, prixMl: num(r.prixMl), stockMl: num(r.stockMl) }))
    .filter((r) => r.laize > 0)
    .sort((a, b) => a.laize - b.laize);

  const nb = items.reduce((s, p) => s + p.qty, 0);
  const area = items.reduce((s, p) => s + p.w * p.h * p.qty, 0) / 1e6;
  $('#pieces-total').textContent = nb ? `${nb} exemplaires · ${fmt(area)} m² de visuels` : '';

  if (!items.length || !stock.length) {
    lastResult = null;
    renderCompare();
    renderViewer();
    return;
  }
  const maxLen = num(state.opts.maxLen);
  lastResult = compareLaizes(items, stock, {
    gap: num(state.opts.gap) || 0,
    margeLaterale: num(state.opts.marge) || 0,
    amorce: (num(state.opts.amorce) || 0) * 10,
    allowRotate: !!state.opts.rotate,
    maxLength: maxLen ? maxLen * 1000 : Infinity,
  });
  const bestIdx = lastResult.best ? lastResult.results.indexOf(lastResult.best) : null;
  if (selectedIndex == null || selectedIndex >= lastResult.results.length) selectedIndex = bestIdx ?? 0;
  renderCompare();
  renderViewer();
}

function renderCompare() {
  const tbody = $('#table-compare tbody');
  tbody.innerHTML = '';
  if (!lastResult) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty">Ajoutez au moins un fichier et une laize.</td></tr>';
    $('#critere').textContent = '';
    return;
  }
  $('#critere').textContent = lastResult.critere === 'cout' ? 'Critère : coût le plus bas' : 'Critère : surface de vinyle la plus faible';
  lastResult.results.forEach((r, i) => {
    const tr = document.createElement('tr');
    const laize = `${fmt(r.roll.laize / 10, 0)} cm`;
    if (r.impossible) {
      tr.className = 'disabled';
      tr.innerHTML = `<td>${laize}</td><td colspan="7">${esc(r.raison)}</td>`;
    } else {
      if (r === lastResult.best) tr.classList.add('best');
      if (r.nonPlaces > 0 || r.stockOk === false) tr.classList.add('disabled');
      const stockCell = r.nonPlaces > 0
        ? `<span class="ko">${r.nonPlaces} trop large${r.nonPlaces > 1 ? 's' : ''}</span>`
        : r.stockOk == null ? '—' : r.stockOk ? '<span class="ok">Suffisant</span>' : '<span class="ko">Insuffisant</span>';
      tr.innerHTML = `
        <td>${laize}</td>
        <td>${fmt(r.longueur / 1000)} m</td>
        <td>${r.nbPlaques}</td>
        <td>${fmt(r.surface)} m²</td>
        <td>${fmt(r.utilisation * 100, 1)} %</td>
        <td>${fmt(r.chute)} m²</td>
        <td>${r.cout == null ? '—' : fcfa(r.cout)}</td>
        <td>${stockCell}</td>`;
    }
    if (i === selectedIndex) tr.classList.add('selected');
    tr.addEventListener('click', () => {
      selectedIndex = i;
      renderCompare();
      renderViewer();
    });
    tbody.appendChild(tr);
  });
}

// ---------- aperçu SVG ----------
function renderViewer() {
  const canvas = $('#canvas');
  const r = lastResult && lastResult.results[selectedIndex];
  if (!r || r.impossible) {
    canvas.innerHTML = '<p class="empty">Aucune imposition à afficher.</p>';
    $('#summary').innerHTML = '';
    $('#legend').innerHTML = '';
    $('#viewer-title').textContent = 'Aperçu du rouleau';
    return;
  }
  $('#viewer-title').textContent = `Aperçu · laize ${fmt(r.roll.laize / 10, 0)} cm`;
  $('#summary').innerHTML = `
    <span>Longueur consommée <b>${fmt(r.longueur / 1000)} m</b></span>
    <span>Utilisation <b>${fmt(r.utilisation * 100, 1)} %</b></span>
    <span>Chute <b>${fmt(r.chute)} m²</b></span>
    ${r.cout != null ? `<span>Coût vinyle <b>${fcfa(r.cout)}</b></span>` : ''}
    ${r.nonPlaces ? `<span class="warn">${r.nonPlaces} exemplaire(s) ne rentrent pas dans cette laize</span>` : ''}`;

  const counts = {};
  r.pack.bins.forEach((b) => b.placements.forEach((p) => (counts[p.id] = (counts[p.id] || 0) + 1)));
  $('#legend').innerHTML = state.pieces
    .map((p, i) => (counts[i] ? `<span><i style="background:${p.color}"></i>${esc(p.nom || 'Sans nom')} × ${counts[i]}</span>` : ''))
    .join('');

  canvas.innerHTML = buildSvg(r);
}

function buildSvg(r) {
  const zoom = Number($('#zoom').value) || 1;
  const marge = num(state.opts.marge) || 0;
  const amorce = (num(state.opts.amorce) || 0) * 10;
  const laize = r.roll.laize;
  const scale = (560 / laize) * zoom; // px par mm
  const ruler = 34;
  const binGap = 40;
  const maxLen = num(state.opts.maxLen);
  const bins = r.pack.bins.map((b, i) => {
    const plate = i < r.pack.bins.length - 1 && maxLen ? maxLen * 1000 : b.length;
    return { ...b, drawLen: plate + amorce };
  });
  const totalH = bins.reduce((s, b) => s + b.drawLen, 0);
  const W = laize * scale + ruler + 10;
  const H = totalH * scale + binGap * (bins.length - 1) + ruler + 10;

  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" font-family="system-ui, sans-serif">`;
  out += `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#e2e8f0" stroke-width="2"/></pattern></defs>`;

  // règle horizontale (laize)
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
    // rouleau
    out += `<rect x="${ruler}" y="${y0}" width="${laize * scale}" height="${hPx}" fill="#fff" stroke="#cbd5e1" stroke-width="1" rx="2"/>`;
    // marges latérales et amorce hachurées
    if (marge > 0) {
      out += `<rect x="${ruler}" y="${y0}" width="${marge * scale}" height="${hPx}" fill="url(#hatch)"/>`;
      out += `<rect x="${ruler + (laize - marge) * scale}" y="${y0}" width="${marge * scale}" height="${hPx}" fill="url(#hatch)"/>`;
    }
    if (amorce > 0) out += `<rect x="${ruler}" y="${y0}" width="${laize * scale}" height="${amorce * scale}" fill="url(#hatch)"/>`;

    // règle verticale (mètres)
    out += `<g font-size="10" fill="#94a3b8">`;
    for (let m = 0; m <= b.drawLen + 0.1; m += 100) {
      const py = y0 + m * scale;
      const major = m % 1000 === 0;
      out += `<line x1="${ruler - (major ? 12 : 6)}" y1="${py}" x2="${ruler}" y2="${py}" stroke="#cbd5e1"/>`;
      if (major) out += `<text x="${ruler - 14}" y="${py + 3}" text-anchor="end">${m / 1000} m</text>`;
    }
    out += `</g>`;
    if (bins.length > 1) out += `<text x="${ruler + laize * scale}" y="${y0 - 6}" text-anchor="end" font-size="11" fill="#64748b">Plaque ${bi + 1}</text>`;

    const ox = ruler + marge * scale;
    const oy = y0 + amorce * scale;
    for (const p of b.placements) {
      const piece = state.pieces[p.id] || {};
      const x = ox + p.x * scale;
      const y = oy + p.y * scale;
      const w = p.w * scale;
      const h = p.h * scale;
      const color = piece.color || '#888';
      const label = `${piece.nom || ''} ${fmt(p.rotated ? piece.h : piece.w, 1)}×${fmt(p.rotated ? piece.w : piece.h, 1)}`;
      out += `<g><title>${esc(label)}${p.rotated ? ' (pivoté)' : ''}</title>`;
      out += `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${color}" fill-opacity="0.9" stroke="#fff" stroke-width="0.75" rx="2"/>`;
      if (w > 46 && h > 16) {
        const fs = Math.max(8, Math.min(12, h / 3));
        out += `<text x="${(x + w / 2).toFixed(2)}" y="${(y + h / 2 + fs / 3).toFixed(2)}" text-anchor="middle" font-size="${fs.toFixed(1)}" fill="#fff">${esc(trunc(piece.nom || '', Math.floor(w / (fs * 0.6))))}${p.rotated ? ' ↻' : ''}</text>`;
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

// ---------- actions ----------
function renderAll() {
  renderPieces();
  renderRolls();
  renderOpts();
  simulate();
}

$('#btn-add-piece').addEventListener('click', () => {
  state.pieces.push({ nom: `Fichier ${state.pieces.length + 1}`, w: 50, h: 50, qty: 1, color: colorFor(state.pieces.length) });
  renderAll();
});
$('#btn-add-roll').addEventListener('click', () => {
  state.rolls.push({ laize: 100, prixMl: null, stockMl: null });
  renderAll();
});
$('#btn-exemple').addEventListener('click', () => {
  state = structuredClone(EXEMPLE);
  selectedIndex = null;
  renderAll();
});
$('#btn-reset').addEventListener('click', () => {
  state = { pieces: [], rolls: [], opts: { ...EXEMPLE.opts } };
  selectedIndex = null;
  renderAll();
});
$('#zoom').addEventListener('input', renderViewer);
$('#btn-print').addEventListener('click', () => window.print());
$('#btn-svg').addEventListener('click', () => {
  const svg = $('#canvas svg');
  if (!svg) return;
  const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const r = lastResult.results[selectedIndex];
  a.download = `imposition-laize-${r.roll.laize / 10}cm.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

bindOpts();
renderAll();
