// Seiten aus dem PDF zeichnen (pdf.js): nur die aktuelle Seite und ihre beiden Nachbarn, die Canvas aller anderen
// werden freigegeben (iPad: wenig Grafikspeicher). Aufloesung: Seitenbreite x devicePixelRatio, hoechstens DECKEL
// Pixel je Canvas (auf dem iPad gemessen: 12 MP problemlos, eine Seite in 3-160 ms).
// Schaerfe beim Zoomen: Steht der Pinch-Zoom (oder das Scrollen) RUHE_MS still, zeichnet eine Detail-Flaeche nur den
// sichtbaren Ausschnitt der Seite in devicePixelRatio x Zoom - so bleibt Text auch stark vergroessert scharf.
// Gezeichnet wird in ein neues Canvas, das erst fertig das alte ersetzt (kein weisses Aufblitzen).
// Beim ersten Zeichnen einer Seite legt links.js ihre Links darueber.
// "Bildschirm fuellen" (seiten.js): Eine auf die Flaeche gezogene Seite wird gleich gezogen gezeichnet (senkrecht
// mal Seiten.streckung, Matrix [1 0 0 q 0 0] vor der Seite), nicht als Bild hochskaliert - sie bleibt scharf.
import {pdfjs} from './pdf.js';
import * as Seiten from './seiten.js';
import * as Links from './links.js';

const DECKEL = 12e6, RUHE_MS = 200, NACHBARN = 1;
const vv = window.visualViewport;
const zoom = () => (vv && vv.scale > 1 ? vv.scale : 1);
let pdf = null;                    // PDFDocumentProxy des aktiven Dokuments
const laufend = new Map();         // Seiten-Element -> RenderTask (Seite)
const groesse = new WeakMap();     // Canvas -> 'BxH', wie gezeichnet
let detail = null, detailAuftrag = null, detailUhr = 0, nummer = 0;

const pdfSeite = f => {
  const e = Seiten.eintrag(f);
  return e && e.art === 'quelle' ? e : null;
};

// Neues Dokument (oder keins): alles Laufende abbrechen; die Canvas der alten Seiten gibt freigeben() frei
export function setzen(neu) {
  for (const t of laufend.values()) t.cancel();
  laufend.clear();
  detailWeg();
  pdf = neu;
}

// Canvas einer Seite freigeben (Speicher sofort zurueck)
export function freigeben(f) {
  const t = laufend.get(f);
  if (t) { t.cancel(); laufend.delete(f); }
  const c = f.querySelector('.pdf-bild');
  if (c && c.width) { c.width = c.height = 0; groesse.delete(c); }
}

// Nach jedem Seitenwechsel, Groessenwechsel und Oeffnen: Nachbarn zeichnen, den Rest freigeben
export function zeichnen() {
  const seiten = Seiten.alle(), n = Seiten.aktuelleNummer();
  detailWeg();
  seiten.forEach((f, i) => { if (Math.abs(i - n) > NACHBARN) freigeben(f); });
  const breite = seiten[n] ? Seiten.kasten(seiten[n]).clientWidth : 0;
  if (!breite || !pdf) return;
  for (const i of [n, n + 1, n - 1]) if (seiten[i]) seiteZeichnen(seiten[i], breite);
  detailPlanen();
}

async function seiteZeichnen(f, breite) {
  const e = pdfSeite(f), alt = f.querySelector('.pdf-bild');
  if (!e || !alt) return;
  const q = Seiten.streckung(f);
  const s = Math.min((window.devicePixelRatio || 1) * breite / e.w, Math.sqrt(DECKEL / (e.w * e.h * q)));
  const bw = Math.round(e.w * s), bh = Math.round(e.h * s * q), soll = `${bw}x${bh}`;
  if (groesse.get(alt) === soll || (laufend.has(f) && laufend.get(f).soll === soll)) return;
  if (laufend.has(f)) laufend.get(f).cancel();
  const dok = pdf;
  const c = document.createElement('canvas');
  c.className = 'pdf-bild'; c.setAttribute('aria-hidden', 'true');
  c.width = bw; c.height = bh;
  let task;
  try {
    const seite = await dok.getPage(e.index + 1);
    if (dok !== pdf) return;
    Links.setzen(f, seite, dok);                // einmal je Seite: Links des PDFs antippbar (links.js)
    task = seite.render({canvas: c, canvasContext: c.getContext('2d'), viewport: seite.getViewport({scale: s}),
      ...(q !== 1 ? {transform: [1, 0, 0, bh / (e.h * s), 0, 0]} : {}),
      background: '#ffffff', annotationMode: pdfjs.AnnotationMode.ENABLE});
    task.soll = soll;
    laufend.set(f, task);
    await task.promise;
  } catch (err) {
    c.width = c.height = 0;
    if (err && err.name === 'RenderingCancelledException') return;
    console.warn('myNotes: Seite nicht gezeichnet', err);
    return;
  } finally { if (laufend.get(f) === task) laufend.delete(f); }
  if (dok !== pdf || !f.contains(alt)) { c.width = c.height = 0; return; }
  groesse.set(c, soll);
  alt.replaceWith(c);
  alt.width = alt.height = 0;
}

/* --- Detail beim Zoomen --- */

// Sichtbarer Ausschnitt in Client-Koordinaten (wie stift.js: pageLeft + Lage des Dokuments, stimmt in Safari gezoomt)
function ausschnitt() {
  if (!vv) return {l: 0, t: 0, w: innerWidth, h: innerHeight};
  const d = document.documentElement.getBoundingClientRect();
  return {l: vv.pageLeft + d.left, t: vv.pageTop + d.top, w: vv.width, h: vv.height};
}

function detailWeg() {
  clearTimeout(detailUhr);
  if (detailAuftrag) { detailAuftrag.cancel(); detailAuftrag = null; }
  if (detail) { detail.remove(); detail.width = detail.height = 0; detail = null; }
}

function detailPlanen() {
  clearTimeout(detailUhr);
  if (zoom() < 1.05) { detailWeg(); return; }
  detailUhr = setTimeout(detailZeichnen, RUHE_MS);
}

async function detailZeichnen() {
  const f = Seiten.alle()[Seiten.aktuelleNummer()], e = f && pdfSeite(f);
  if (!e || !pdf || zoom() < 1.05) { detailWeg(); return; }
  const box = Seiten.kasten(f), r = box.getBoundingClientRect(), a = ausschnitt();
  const x0 = Math.max(r.left, a.l), y0 = Math.max(r.top, a.t);
  const x1 = Math.min(r.right, a.l + a.w), y1 = Math.min(r.bottom, a.t + a.h);
  if (x1 - x0 < 2 || y1 - y0 < 2) { detailWeg(); return; }
  const iw = x1 - x0, ih = y1 - y0;
  const k = Math.min((window.devicePixelRatio || 1) * zoom(), Math.sqrt(DECKEL / (iw * ih)));   // Pixel je CSS-px
  const s = k * r.width / e.w, dx = (x0 - r.left) * k, dy = (y0 - r.top) * k;
  const q = Seiten.streckung(f) === 1 ? 1 : r.height / (r.width * e.h / e.w);     // gezogene Seite (seiten.js)
  const meine = ++nummer, dok = pdf;
  if (detailAuftrag) { detailAuftrag.cancel(); detailAuftrag = null; }
  const c = document.createElement('canvas');
  c.className = 'pdf-detail'; c.setAttribute('aria-hidden', 'true');
  c.width = Math.round(iw * k); c.height = Math.round(ih * k);
  try {
    const seite = await dok.getPage(e.index + 1);
    if (meine !== nummer) return;
    detailAuftrag = seite.render({canvas: c, canvasContext: c.getContext('2d'), viewport: seite.getViewport({scale: s}),
      transform: [1, 0, 0, q, -dx, -dy], background: '#ffffff', annotationMode: pdfjs.AnnotationMode.ENABLE});
    await detailAuftrag.promise;
  } catch (err) {
    c.width = c.height = 0;
    if (!(err && err.name === 'RenderingCancelledException')) console.warn('myNotes: Ausschnitt nicht gezeichnet', err);
    return;
  }
  detailAuftrag = null;
  if (meine !== nummer || dok !== pdf || !box.isConnected) { c.width = c.height = 0; return; }
  Object.assign(c.style, {left: `${x0 - r.left}px`, top: `${y0 - r.top}px`, width: `${iw}px`, height: `${ih}px`});
  if (detail) { detail.remove(); detail.width = detail.height = 0; }
  detail = c;
  box.appendChild(c);
}

if (vv) { vv.addEventListener('resize', detailPlanen); vv.addEventListener('scroll', detailPlanen); }
// Scrollen der Seite verschiebt den sichtbaren Teil: gezoomt danach ein neues Detail
document.addEventListener('scroll', e => {
  if (e.target === Seiten.alle()[Seiten.aktuelleNummer()] && (detail || zoom() >= 1.05)) detailPlanen();
}, true);
