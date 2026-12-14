// Tests de bout en bout dans Chromium (Playwright). Lance son propre serveur statique.
// Usage : node tests/e2e.cjs
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const PDFLib = require('../vendor/pdf-lib.min.js');

const ROOT = path.join(__dirname, '..');
const FX = path.join(__dirname, 'fixtures');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(FX, 'affiche.pdf'))) require('./make-fixtures.cjs');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf' };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const f = path.join(ROOT, u === '/' ? 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, () => resolve(srv));
  });
}

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(['ok', name]);
    console.log('  ✓', name);
  } catch (e) {
    results.push(['fail', name, e]);
    console.log('  ✗', name, '\n    ', e.message.split('\n').slice(0, 6).join('\n     '));
  }
}

(async () => {
  const srv = await serve();
  const url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/fonts\.g/.test(m.text()) && errors.push(m.text()));
  page.on('requestfailed', () => {}); // Google Fonts peut être bloqué hors ligne : sans incidence

  const ready = () => page.waitForSelector('html[data-ready="1"]');
  const settle = () => page.waitForTimeout(400);
  const rows = (sel) => page.locator(`${sel} tbody tr`);
  const pieceRow = (i) => rows('#table-pieces').nth(i);
  const compareText = () => page.locator('#table-compare tbody').innerText();
  async function download(click) {
    const [dl] = await Promise.all([page.waitForEvent('download'), click()]);
    const p = path.join(OUT, dl.suggestedFilename());
    await dl.saveAs(p);
    return p;
  }

  await page.goto(url);
  await ready();
  await settle();

  await step('Ouverture : exemple chargé, laize recommandée, sans erreur', async () => {
    assert.equal(await rows('#table-pieces').count(), 5);
    assert.equal(await rows('#table-compare').count(), 5);
    const best = page.locator('#table-compare tr.best');
    assert.equal(await best.count(), 1);
    assert.equal(await best.getAttribute('data-laize'), '127');
    assert.match(await page.locator('#critere').innerText(), /chute la plus faible/);
    // la laize recommandée est celle qui a la plus petite chute parmi les laizes utilisables
    const chutes = await page.$$eval('#table-compare tbody tr:not(.disabled)', (trs) => trs.map((tr) => [tr.dataset.laize, parseFloat(tr.cells[1].innerText.replace(',', '.'))]));
    const min = Math.min(...chutes.map((c) => c[1]));
    assert.equal(chutes.find((c) => c[0] === '127')[1], min);
    assert.equal(await page.locator('#canvas svg g.piece').count(), 111);
    assert.deepEqual(errors, []);
  });

  await step('Mise en page : aperçu sur toute la hauteur, ¾ puis ½ de la largeur', async () => {
    const box = async () => page.evaluate(() => {
      const v = document.querySelector('.viewer').getBoundingClientRect();
      return { w: v.width / innerWidth, bottom: innerHeight - v.bottom, top: v.top };
    });
    let b = await box();
    assert.ok(b.w > 0.65 && b.w < 0.8, `largeur ¾ : ${b.w}`);
    assert.ok(b.bottom <= 20, 'jusqu’en bas de l’écran');
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true, 'la page ne défile pas, seule la colonne de gauche défile');
    const svgW1 = Number(await page.locator('#canvas svg').getAttribute('width'));
    await page.click('button[data-width=half]');
    await settle();
    b = await box();
    assert.ok(b.w > 0.45 && b.w < 0.52, `largeur ½ : ${b.w}`);
    const svgW2 = Number(await page.locator('#canvas svg').getAttribute('width'));
    assert.ok(svgW2 < svgW1, 'le plan s’adapte à la largeur');
    await page.reload();
    await ready();
    assert.equal(await page.getAttribute('.layout', 'data-width'), 'half', 'choix mémorisé');
    await page.click('button[data-width=three]');
    await settle();
  });

  await step('Tout effacer : états vides, exports désactivés', async () => {
    await page.click('#btn-reset');
    await settle();
    assert.match(await compareText(), /Ajoutez au moins un fichier/);
    assert.equal(await page.locator('#btn-pdf').isDisabled(), true);
    assert.equal(await page.locator('#btn-svg').isDisabled(), true);
  });

  await step('Import PDF multipage, PNG (dpi lu) et SVG : dimensions et vignettes', async () => {
    await page.setInputFiles('#input-files', [path.join(FX, 'affiche.pdf'), path.join(FX, 'logo.png'), path.join(FX, 'sticker.svg')]);
    await page.waitForFunction(() => document.querySelectorAll('#table-pieces tbody tr').length === 4);
    await settle();
    const vals = await page.$$eval('#table-pieces tbody tr', (trs) =>
      trs.map((tr) => [tr.querySelector('[data-k=nom]').value, tr.querySelector('[data-k=w]').value, tr.querySelector('[data-k=h]').value]),
    );
    assert.deepEqual(vals, [
      ['affiche p1', '14.8', '21'],
      ['affiche p2', '10', '5'], // page tournée de 90° : affichée en paysage
      ['logo', '10.16', '5.08'], // 600 × 300 px à 150 dpi
      ['sticker', '8', '4'],
    ]);
    const srcs = await page.$$eval('#table-pieces img.thumb', (imgs) => imgs.map((i) => i.src.slice(0, 22)));
    assert.equal(srcs.length, 4);
    srcs.forEach((s) => assert.equal(s, 'data:image/png;base64,'));
    assert.equal(await page.locator('#canvas svg image').count(), 0); // pas encore de laize
  });

  await step('Format non pris en charge : message d’erreur', async () => {
    await page.setInputFiles('#input-files', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('bonjour') });
    await page.waitForSelector('#import-errors:not([hidden])');
    assert.match(await page.locator('#import-errors').innerText(), /Format non pris en charge : notes\.txt/);
    assert.equal(await rows('#table-pieces').count(), 4);
  });

  await step('Glisser-déposer un fichier', async () => {
    const b64 = fs.readFileSync(path.join(FX, 'sticker.svg')).toString('base64');
    const dt = await page.evaluateHandle((data) => {
      const dt = new DataTransfer();
      const bin = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      dt.items.add(new File([bin], 'depose.svg', { type: 'image/svg+xml' }));
      return dt;
    }, b64);
    await page.dispatchEvent('#dropzone', 'drop', { dataTransfer: dt });
    await page.waitForFunction(() => document.querySelectorAll('#table-pieces tbody tr').length === 5);
    assert.equal(await pieceRow(4).locator('[data-k=nom]').inputValue(), 'depose');
  });

  await step('Supprimer une ligne', async () => {
    await pieceRow(4).locator('[data-act=del]').click();
    await settle();
    assert.equal(await rows('#table-pieces').count(), 4);
  });

  await step('Proportions verrouillées puis libres', async () => {
    const w = pieceRow(2).locator('[data-k=w]');
    const h = pieceRow(2).locator('[data-k=h]');
    await w.fill('20.32');
    assert.equal(await h.inputValue(), '10.16');
    await pieceRow(2).locator('[data-act=lock]').click();
    assert.match(await pieceRow(2).innerText(), /ratio libre/);
    await pieceRow(2).locator('[data-k=w]').fill('30');
    assert.equal(await pieceRow(2).locator('[data-k=h]').inputValue(), '10.16');
  });

  await step('Rectangle de simulation + laizes avec prix : comparaison et recommandation', async () => {
    await page.click('#btn-add-piece');
    const r = pieceRow(4);
    await r.locator('[data-k=nom]').fill('Bande');
    await r.locator('[data-k=w]').fill('35');
    await r.locator('[data-k=h]').fill('10');
    await r.locator('[data-k=qty]').fill('3');
    await pieceRow(0).locator('[data-k=qty]').fill('4');
    await page.click('#btn-add-roll');
    await page.click('#btn-add-roll');
    const rolls = rows('#table-rolls');
    await rolls.nth(0).locator('[data-k=laize]').fill('30');
    await rolls.nth(0).locator('[data-k=prixMl]').fill('2000');
    await rolls.nth(1).locator('[data-k=laize]').fill('50');
    await rolls.nth(1).locator('[data-k=prixMl]').fill('3000');
    await settle();
    assert.equal(await rows('#table-compare').count(), 2);
    assert.equal(await page.locator('#table-compare tr.best').count(), 1);
    assert.match(await page.locator('#summary').innerText(), /Coût vinyle/);
    assert.ok((await page.locator('#canvas svg image').count()) >= 5, 'vignettes dans l’aperçu');
  });

  await step('Rotation désactivée : pièce trop large signalée', async () => {
    await page.uncheck('#opt-rotate');
    await settle();
    assert.match(await page.locator('#table-compare tr[data-laize="30"]').innerText(), /trop large/);
    await page.check('#opt-rotate');
    await settle();
    assert.doesNotMatch(await page.locator('#table-compare tr[data-laize="30"]').innerText(), /trop large/);
  });

  await step('Stock insuffisant : laize écartée', async () => {
    const r50 = rows('#table-rolls').nth(1);
    await r50.locator('[data-k=stockMl]').fill('0.1');
    await settle();
    assert.match(await page.locator('#table-compare tr[data-laize="50"]').innerText(), /Insuffisant/);
    assert.notEqual(await page.locator('#table-compare tr.best').getAttribute('data-laize'), '50');
    await r50.locator('[data-k=stockMl]').fill('');
    await settle();
  });

  await step('Saisie invalide : champ en erreur et ligne ignorée', async () => {
    await pieceRow(4).locator('[data-k=w]').fill('-2');
    await settle();
    assert.equal(await pieceRow(4).locator('[data-k=w]').getAttribute('aria-invalid'), 'true');
    assert.match(await page.locator('#pieces-total').innerText(), /1 ligne\(s\) ignorée\(s\)/);
    await pieceRow(4).locator('[data-k=w]').fill('35');
    await settle();
    assert.equal(await pieceRow(4).locator('[data-k=w]').getAttribute('aria-invalid'), 'false');
  });

  await step('Choisir une autre laize dans le tableau', async () => {
    await page.click('#table-compare tr[data-laize="50"]');
    assert.match(await page.locator('#viewer-title').innerText(), /50 cm/);
    await page.locator('[data-k=qty]').first().fill('5');
    await settle();
    assert.match(await page.locator('#viewer-title').innerText(), /50 cm/, 'le choix reste après un recalcul');
  });

  await step('Zoom de l’aperçu', async () => {
    const w1 = Number(await page.locator('#canvas svg').getAttribute('width'));
    await page.locator('#zoom').fill('2');
    const w2 = Number(await page.locator('#canvas svg').getAttribute('width'));
    assert.ok(w2 > w1 * 1.5);
    assert.equal(await page.locator('#zoom-val').innerText(), '200 %');
    await page.click('#zoom-out');
    assert.equal(await page.locator('#zoom-val').innerText(), '175 %');
    await page.click('#zoom-in');
    assert.equal(await page.locator('#zoom-val').innerText(), '200 %');
    await page.locator('#zoom').fill('1');
    assert.equal(await page.locator('#zoom-val').innerText(), '100 %');
  });

  await step('Barres de défilement et zoom aux couleurs de la page', async () => {
    const st = await page.evaluate(() => {
      const thumb = getComputedStyle(document.querySelector('.panel'), '::-webkit-scrollbar-thumb').backgroundColor;
      const track = getComputedStyle(document.querySelector('.panel'), '::-webkit-scrollbar-track').backgroundColor;
      return { thumb, track, pct: getComputedStyle(document.querySelector('#zoom')).getPropertyValue('--pct') };
    });
    assert.equal(st.thumb, 'rgb(16, 185, 129)');
    assert.equal(st.track, 'rgb(226, 232, 240)');
    assert.ok(st.pct.trim().endsWith('%'));
  });

  let pdfPath;
  await step('Export PDF : taille de page = laize, une page par plaque, CutContour, fichiers intégrés', async () => {
    pdfPath = await download(() => page.click('#btn-pdf'));
    assert.match(path.basename(pdfPath), /imposition-laize-50cm\.pdf/);
    const bytes = fs.readFileSync(pdfPath);
    const doc = await PDFLib.PDFDocument.load(bytes);
    const mm = 72 / 25.4;
    assert.equal(doc.getPageCount(), 1);
    const { width } = doc.getPage(0).getSize();
    assert.ok(Math.abs(width - 500 * mm) < 0.05, `largeur ${width / mm} mm`);
    const txt = bytes.toString('latin1');
    assert.match(txt, /\/Separation \/CutContour \/DeviceCMYK/);
    assert.ok((txt.match(/\/Subtype \/Image/g) || []).length >= 2, 'PNG et SVG convertis intégrés');
    assert.ok((txt.match(/\/Subtype \/Form/g) || []).length >= 2, 'pages PDF intégrées');
    assert.match(await page.locator('#toast').innerText(), /PDF exporté/);
  });

  await step('Export PDF sans contour de découpe', async () => {
    await page.uncheck('#opt-cut');
    const p = await download(() => page.click('#btn-pdf'));
    assert.doesNotMatch(fs.readFileSync(p).toString('latin1'), /CutContour/);
    await page.check('#opt-cut');
  });

  await step('Longueur max de plaque : plusieurs plaques et plusieurs pages PDF', async () => {
    await page.fill('#opt-maxlen', '0.3');
    await settle();
    const plaques = Number(await page.locator('#table-compare tr[data-laize="50"] td').nth(5).innerText());
    assert.ok(plaques >= 2, `plaques=${plaques}`);
    const p = await download(() => page.click('#btn-pdf'));
    const doc = await PDFLib.PDFDocument.load(fs.readFileSync(p));
    assert.equal(doc.getPageCount(), plaques);
    await page.fill('#opt-maxlen', '');
    await settle();
  });

  await step('Plaque de plus de 5,08 m : export refusé avec explication', async () => {
    await pieceRow(4).locator('[data-k=qty]').fill('200');
    await settle();
    await page.click('#btn-pdf');
    await page.waitForSelector('#toast.error:not([hidden])');
    assert.match(await page.locator('#toast').innerText(), /5,08 m/);
    await pieceRow(4).locator('[data-k=qty]').fill('3');
    await settle();
  });

  await step('Export du plan SVG', async () => {
    const p = await download(() => page.click('#btn-svg'));
    const svg = fs.readFileSync(p, 'utf8');
    assert.match(svg, /^<svg /);
    assert.ok((svg.match(/class="piece"/g) || []).length > 5);
  });

  await step('Imprimer le plan appelle l’impression du navigateur', async () => {
    await page.evaluate(() => {
      window.__printed = 0;
      window.print = () => window.__printed++;
    });
    await page.click('#btn-print');
    assert.equal(await page.evaluate(() => window.__printed), 1);
  });

  await step('Rechargement : saisie et fichiers importés conservés', async () => {
    const before = await page.$$eval('#table-pieces [data-k=nom]', (els) => els.map((e) => e.value));
    await page.reload();
    await ready();
    await settle();
    const after = await page.$$eval('#table-pieces [data-k=nom]', (els) => els.map((e) => e.value));
    assert.deepEqual(after, before);
    assert.equal(await page.locator('#table-pieces img.thumb[src^="data:image/png"]').count(), 4);
    assert.equal(await page.locator('#opt-cut').isChecked(), true);
  });

  let projectPath;
  await step('Enregistrer puis rouvrir le projet (avec fichiers)', async () => {
    projectPath = await download(() => page.click('#btn-project-export'));
    const data = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
    assert.equal(data.format, 'imposition-vinyle');
    assert.equal(Object.keys(data.files).length, 3);
    await page.click('#btn-reset');
    await settle();
    assert.equal(await page.locator('#table-pieces img.thumb').count(), 0);
    await page.setInputFiles('#input-project', projectPath);
    await page.waitForFunction(() => document.querySelectorAll('#table-pieces img.thumb').length === 4);
    await settle();
    assert.equal(await rows('#table-rolls').count(), 2);
    const p = await download(() => page.click('#btn-pdf'));
    assert.ok(fs.statSync(p).size > 2000);
  });

  await step('Projet invalide : message d’erreur', async () => {
    await page.setInputFiles('#input-project', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
    await page.waitForSelector('#toast.error:not([hidden])');
    assert.match(await page.locator('#toast').innerText(), /Impossible d’ouvrir le projet/);
  });

  await step('Aucune erreur JavaScript pendant tout le parcours', async () => {
    assert.deepEqual(errors, []);
  });

  await step('Sans IndexedDB (navigation privée) : import et export fonctionnent quand même', async () => {
    const ctx2 = await browser.newContext({ acceptDownloads: true });
    await ctx2.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: undefined });
    });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    p2.on('pageerror', (e) => errs2.push(e.message));
    await p2.goto(url);
    await p2.waitForSelector('html[data-ready="1"]');
    await p2.setInputFiles('#input-files', [path.join(FX, 'logo.png')]);
    await p2.waitForFunction(() => document.querySelectorAll('#table-pieces img.thumb').length === 1);
    await p2.waitForTimeout(400);
    const [dl] = await Promise.all([p2.waitForEvent('download'), p2.click('#btn-pdf')]);
    const f = path.join(OUT, 'sans-idb.pdf');
    await dl.saveAs(f);
    assert.match(fs.readFileSync(f).toString('latin1'), /\/Subtype \/Image/);
    assert.deepEqual(errs2, []);
    await ctx2.close();
  });

  await page.screenshot({ path: path.join(OUT, 'app.png'), fullPage: true });
  await browser.close();
  srv.close();
  const failed = results.filter((r) => r[0] === 'fail');
  console.log(`\n${results.length - failed.length}/${results.length} scénarios réussis`);
  process.exit(failed.length ? 1 : 0);
})();
