// Spike (Phase 0): PDF importieren, seitenbreit anzeigen, mit Pencil/Maus schreiben, exportieren, wieder einlesen.
// Misst auf dem iPad, was der Plan offen laesst (Render-Deckel, Speicher, persist). Wird nach Phase 0 geloescht.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import {exportieren, zerlegen} from './export.js';
import {markerHex} from './pdftinte.js';

const V = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs';
const OPT = {cMapUrl: V + 'cmaps/', cMapPacked: true, standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/',
  iccUrl: V + 'iccs/', enableXfa: false};

const $ = s => document.querySelector(s);
const protokoll = (...t) => { const z = document.createElement('div'); z.textContent = t.join(' '); $('#protokoll').prepend(z); };
const Z = {original: null, doc: null, seiten: [], notizen: [], seite: 0, werkzeug: 'stift', deckel: 12e6};

async function laden(bytes, {notizen, seiten} = {}) {
  const t0 = performance.now();
  if (Z.aufgabe) Z.aufgabe.destroy();
  Z.original = bytes;
  Z.aufgabe = pdfjs.getDocument({data: bytes.slice(), ...OPT});
  Z.doc = await Z.aufgabe.promise;
  Z.seiten = seiten || [...Array(Z.doc.numPages)].map((_, index) => ({art: 'quelle', index}));
  Z.notizen = notizen || Z.seiten.map(() => ({striche: [], texte: []}));
  Z.seite = 0;
  protokoll(`geladen: ${Z.doc.numPages} Seiten in ${Math.round(performance.now() - t0)} ms`);
  await zeigen();
}

async function masse(i) {                        // angezeigte Seitengroesse in pt
  const s = Z.seiten[i];
  if (s.art === 'neu') return {w: s.w, h: s.h};
  const vp = (await Z.doc.getPage(s.index + 1)).getViewport({scale: 1});
  return {w: vp.width, h: vp.height};
}

let renderAuftrag = null;
async function zeigen() {
  if (!Z.doc) return;
  const i = Z.seite, s = Z.seiten[i], {w, h} = await masse(i);
  const kasten = $('.pdf-seite'), bild = $('canvas.pdf-bild');
  const breite = $('main').clientWidth - 16;
  kasten.style.width = breite + 'px'; kasten.style.height = breite * h / w + 'px';
  const zoom = window.visualViewport ? Math.max(1, visualViewport.scale) : 1;
  let r = (window.devicePixelRatio || 1) * zoom * breite / w;            // Geraetepixel je pt
  r = Math.min(r, Math.sqrt(Z.deckel / (w * h)));
  const t0 = performance.now();
  bild.width = Math.round(w * r); bild.height = Math.round(h * r);
  const c = bild.getContext('2d');
  if (renderAuftrag) renderAuftrag.cancel();
  if (s.art === 'neu') {
    c.fillStyle = '#fff'; c.fillRect(0, 0, bild.width, bild.height);
    const k = 72 / 25.4 * 5 * r; c.strokeStyle = '#c5d6e3'; c.lineWidth = Math.max(1, r * .5);
    for (let x = k; x < bild.width; x += k) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, bild.height); c.stroke(); }
    for (let y = k; y < bild.height; y += k) { c.beginPath(); c.moveTo(0, y); c.lineTo(bild.width, y); c.stroke(); }
  } else {
    const page = await Z.doc.getPage(s.index + 1);
    renderAuftrag = page.render({canvas: bild, canvasContext: c, viewport: page.getViewport({scale: r})});
    try { await renderAuftrag.promise; } catch (e) { if (e && e.name === 'RenderingCancelledException') return; throw e; }
    renderAuftrag = null;
  }
  $('#seite').textContent = `${i + 1} / ${Z.seiten.length}`;
  document.body.dataset.gerendert = String(i);
  protokoll(`Seite ${i + 1}: ${bild.width}x${bild.height} px (${(bild.width * bild.height / 1e6).toFixed(1)} MP) in ${Math.round(performance.now() - t0)} ms`);
  tinteMalen();
}

/* --- Tinte (stark vereinfacht; im echten App-Code kommt sie aus tinte/stift.js) --- */
const DICKE = {stift: 5 / 1600, marker: 36 / 1600};
function tinteMalen() {
  for (const [sel, marker] of [['canvas.marker', true], ['canvas.tinte', false]]) {
    const cv = $(sel), k = $('.pdf-seite'), r = window.devicePixelRatio || 1;
    cv.width = k.clientWidth * r; cv.height = k.clientHeight * r;
    const c = cv.getContext('2d'); c.setTransform(r, 0, 0, r, 0, 0); c.lineCap = c.lineJoin = 'round';
    const W = k.clientWidth, H = k.clientHeight;
    for (const s of (Z.notizen[Z.seite] || {striche: []}).striche) {
      if (Boolean(s.marker) !== marker) continue;
      c.strokeStyle = c.fillStyle = s.marker ? markerHex(s.farbe) : s.farbe; c.lineWidth = s.breite * W;
      const p = s.pkte;
      c.beginPath(); c.moveTo(p[0][0] * W, p[0][1] * H);
      for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(p[i][0] * W, p[i][1] * H, (p[i][0] + p[i + 1][0]) / 2 * W, (p[i][1] + p[i + 1][1]) / 2 * H);
      const l = p[p.length - 1]; c.lineTo(l[0] * W, l[1] * H); c.stroke();
    }
  }
}
let strich = null;
const flaeche = () => $('canvas.tinte');
document.addEventListener('pointerdown', e => {
  if (e.target !== flaeche() || e.pointerType === 'touch' || !Z.doc) return;
  const r = flaeche().getBoundingClientRect(), m = Z.werkzeug === 'marker';
  strich = {farbe: m ? '#facc15' : '#1b1f24', breite: m ? DICKE.marker : DICKE.stift, pkte: [], ...(m ? {marker: true} : {})};
  strich.pkte.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
  Z.notizen[Z.seite].striche.push(strich);
  flaeche().setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => {
  if (!strich) return;
  const r = flaeche().getBoundingClientRect();
  for (const p of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) strich.pkte.push([(p.clientX - r.left) / r.width, (p.clientY - r.top) / r.height]);
  tinteMalen();
});
document.addEventListener('pointerup', () => { strich = null; });
document.addEventListener('pointercancel', () => { strich = null; });

/* --- Speicher: Original + Notizen in IndexedDB (prueft, ob sie das Loeschen/Neu-Hinzufuegen der App ueberleben) --- */
const db = () => new Promise((ok, fehler) => {
  const r = indexedDB.open('mynotes-spike', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('daten');
  r.onsuccess = () => ok(r.result); r.onerror = () => fehler(r.error);
});
async function merken() {
  const d = await db(), tx = d.transaction('daten', 'readwrite');
  tx.objectStore('daten').put({original: new Blob([Z.original]), seiten: Z.seiten, notizen: Z.notizen, zeit: Date.now()}, 'aktuell');
  await new Promise(ok => { tx.oncomplete = ok; });
  protokoll('gemerkt');
}
async function zurueckholen() {
  const d = await db(), r = d.transaction('daten').objectStore('daten').get('aktuell');
  const w = await new Promise(ok => { r.onsuccess = () => ok(r.result); });
  if (!w) { protokoll('nichts gemerkt'); return; }
  await laden(new Uint8Array(await w.original.arrayBuffer()), {seiten: w.seiten, notizen: w.notizen});
  protokoll('aus IndexedDB, gemerkt am ' + new Date(w.zeit).toLocaleString());
}
async function speicherInfo() {
  const s = navigator.storage, p = s && s.persist ? await s.persist() : 'keine API';
  const e = s && s.estimate ? await s.estimate() : {};
  const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  protokoll(`persist(): ${p}; persisted(): ${s && s.persisted ? await s.persisted() : '-'}; belegt ${((e.usage || 0) / 1e6).toFixed(1)} MB ` +
    `von ${((e.quota || 0) / 1e9).toFixed(1)} GB; Home-Bildschirm-App: ${app}`);
}

async function exportiereUndTeile() {
  const t0 = performance.now();
  const bytes = await exportieren(Z.original, Z.seiten, Z.notizen, {titel: 'myNotes-Spike'});
  protokoll(`Export: ${(bytes.length / 1e6).toFixed(2)} MB in ${Math.round(performance.now() - t0)} ms`);
  const datei = new File([bytes], 'mynotes-spike.pdf', {type: 'application/pdf'});
  if (navigator.canShare && navigator.canShare({files: [datei]})) {
    $('#teilen').hidden = false;
    $('#teilen').onclick = async () => { try { await navigator.share({files: [datei]}); protokoll('geteilt'); } catch (e) { protokoll('Teilen: ' + e.name); } };
  } else {
    const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(datei), download: datei.name});
    a.click();
  }
  return bytes;
}

async function alleSeiten() {                    // Belastung: jede Seite einmal rendern (Speicher, Zeit)
  const t0 = performance.now();
  for (let i = 0; i < Z.seiten.length; i++) { Z.seite = i; await zeigen(); }
  protokoll(`alle ${Z.seiten.length} Seiten in ${Math.round(performance.now() - t0)} ms`);
}

$('#datei').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  const bytes = new Uint8Array(await f.arrayBuffer());
  const z = await zerlegen(bytes).catch(err => { protokoll('zerlegen: ' + err.message); return null; });
  if (z) { await laden(z.original, z); protokoll('bearbeitbares myNotes-PDF erkannt'); } else await laden(bytes);
});
$('#zurueck').onclick = () => { if (Z.seite > 0) { Z.seite--; zeigen(); } };
$('#vor').onclick = () => { if (Z.seite < Z.seiten.length - 1) { Z.seite++; zeigen(); } };
$('#plus').onclick = async () => {
  if (!Z.doc) return;
  const {w, h} = await masse(Z.seite);
  Z.seiten.splice(Z.seite + 1, 0, {art: 'neu', w, h}); Z.notizen.splice(Z.seite + 1, 0, {striche: [], texte: []});
  Z.seite++; zeigen();
};
$('#werkzeug').onclick = () => { Z.werkzeug = Z.werkzeug === 'stift' ? 'marker' : 'stift'; $('#werkzeug').textContent = Z.werkzeug === 'stift' ? 'Stift' : 'Marker'; };
$('#export').onclick = () => exportiereUndTeile().catch(e => protokoll('Export-Fehler: ' + e.message));
$('#alle').onclick = () => alleSeiten().catch(e => protokoll('Fehler: ' + e.message));
$('#merken').onclick = () => merken().catch(e => protokoll('Fehler: ' + e.message));
$('#holen').onclick = () => zurueckholen().catch(e => protokoll('Fehler: ' + e.message));
$('#speicher').onclick = () => speicherInfo();
$('#deckel').onchange = e => { Z.deckel = Number(e.target.value) * 1e6; zeigen(); };
let zoomRuhe = 0;
if (window.visualViewport) visualViewport.addEventListener('resize', () => { clearTimeout(zoomRuhe); zoomRuhe = setTimeout(zeigen, 200); });
addEventListener('error', e => protokoll('Fehler: ' + e.message));
addEventListener('unhandledrejection', e => protokoll('Fehler: ' + (e.reason && e.reason.message)));

// Fuer den Browser-Test
window.spike = {
  laden: async b64 => { const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const z = await zerlegen(bytes);
    if (z) await laden(z.original, z); else await laden(bytes); return Boolean(z); },
  notizen: n => { Z.notizen = n; tinteMalen(); },
  plus: () => $('#plus').onclick(),
  zeige: async i => { Z.seite = i; await zeigen(); },
  exportieren: async () => { const b = await exportieren(Z.original, Z.seiten, Z.notizen, {titel: 'Test'}); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); },
  zustand: () => ({seiten: Z.seiten, notizen: Z.notizen, anzahl: Z.doc && Z.doc.numPages}),
  original: () => { let s = ''; const b = Z.original; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); },
};
document.body.dataset.bereit = 'ja';
