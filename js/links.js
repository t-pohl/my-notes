// Links eines PDFs (Link-Annotationen) antippbar machen: Die Seiten sind nur Bilder (render.js), darum legt dieses
// Modul ueber jede Seite des PDFs unsichtbare Flaechen an die Stellen der Links (div.pdf-links > a.pdf-link, in
// Anteilen der Seite: wandern beim Drehen und Zoomen mit).
//   - Adresse (https://, mailto: ...; pdf.js laesst nur sichere Protokolle durch): <a href target=_blank>, oeffnet in
//     einem neuen Tab (Web-App: Safari-Ansicht darueber, myNotes bleibt, wie es ist)
//   - Ziel im selben PDF (Lesezeichen, Inhaltsverzeichnis, "naechste Seite"): springt auf die Seite, und auf die Hoehe,
//     wenn das Ziel eine nennt. Seiten, die es in myNotes nicht mehr gibt, sind kein Ziel.
// Mit Stift oder Laser an folgt ein kurzer Tipp (Finger, Pencil, Maus) dem Link durch deren Flaechen hindurch
// (tinte/link.js, data-tafel-link); ohne tippt man den Link selbst an.
// Gebaut wird je Seiten-Element einmal, beim ersten Zeichnen (render.js) - so nur fuer Seiten, die man ansieht.
import * as Seiten from './seiten.js';

const gebaut = new WeakSet();
const AKTIONEN = {NextPage: n => n + 1, PrevPage: n => n - 1, FirstPage: () => 0, LastPage: () => Infinity};

// Ziel im PDF -> {index (Seite des Originals ab 0), y (Anteil der Seitenhoehe) | null} oder null
async function zielLesen(dok, dest) {
  const d = typeof dest === 'string' ? await dok.getDestination(dest) : dest;
  if (!Array.isArray(d) || !d.length) return null;
  const ref = d[0];
  const index = ref && typeof ref === 'object' ? await dok.getPageIndex(ref) : Number.isInteger(ref) ? ref : null;
  if (index === null || index < 0 || index >= dok.numPages) return null;
  const art = d[1] && d[1].name, oben = art === 'XYZ' ? d[3] : art === 'FitH' || art === 'FitBH' ? d[2] : null;
  if (typeof oben !== 'number') return {index, y: null};
  const vp = (await dok.getPage(index + 1)).getViewport({scale: 1});
  const [, y] = vp.convertToViewportPoint(art === 'XYZ' && typeof d[2] === 'number' ? d[2] : 0, oben);
  return {index, y: Math.max(0, Math.min(1, y / vp.height))};
}

// Links der Seite f (Seiten-Element) aus der pdf.js-Seite seite des Dokuments dok
export async function setzen(f, seite, dok) {
  if (gebaut.has(f)) return;
  gebaut.add(f);
  let annots;
  try { annots = await seite.getAnnotations({intent: 'display'}); }
  catch (err) { gebaut.delete(f); console.warn('myNotes: Links nicht gelesen', err); return; }
  const vp = seite.getViewport({scale: 1}), links = [];
  for (const a of annots) {
    if (a.subtype !== 'Link' || !a.rect || a.hidden) continue;
    const el = document.createElement('a');
    el.className = 'pdf-link';
    if (a.url) {
      el.href = a.url; el.target = '_blank'; el.rel = 'noopener noreferrer';
      el.title = a.url;
    } else {
      let ziel = null;
      try {
        if (a.dest != null) ziel = await zielLesen(dok, a.dest);
        else if (AKTIONEN[a.action]) ziel = {aktion: a.action};
      } catch (err) { console.warn('myNotes: Linkziel nicht gelesen', err); }
      if (!ziel) continue;
      el.dataset.tafelLink = '';
      el.setAttribute('role', 'link'); el.tabIndex = 0;
      if (ziel.aktion) { el.dataset.aktion = ziel.aktion; el.title = 'Seite wechseln'; }
      else {
        el.dataset.index = ziel.index;
        if (ziel.y !== null) el.dataset.y = ziel.y;
        el.title = `Seite ${ziel.index + 1}`;
      }
    }
    // Ecken einzeln umrechnen (pdf.js 6 kennt convertToViewportRectangle nicht mehr); gedreht tauschen sie die Rollen
    const [x1, y1] = vp.convertToViewportPoint(a.rect[0], a.rect[1]);
    const [x2, y2] = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
    const l = Math.min(x1, x2) / vp.width, o = Math.min(y1, y2) / vp.height;
    const b = Math.abs(x2 - x1) / vp.width, h = Math.abs(y2 - y1) / vp.height;
    if (b <= 0 || h <= 0) continue;
    Object.assign(el.style, {left: `${l * 100}%`, top: `${o * 100}%`, width: `${b * 100}%`, height: `${h * 100}%`});
    el.setAttribute('aria-label', a.url ? `Link: ${a.url}` : el.title);
    links.push(el);
  }
  if (!links.length) return;
  const schicht = document.createElement('div');
  schicht.className = 'pdf-links';
  schicht.append(...links);
  Seiten.kasten(f).appendChild(schicht);
}

// Sprung im selben PDF: Seite zeigen (die erste mit dieser Originalseite) und auf die Hoehe des Ziels scrollen
function springen(el) {
  const seiten = Seiten.alle(), jetzt = Seiten.aktuelleNummer();
  let n;
  if (el.dataset.aktion) {
    n = Math.min(seiten.length - 1, Math.max(0, AKTIONEN[el.dataset.aktion](jetzt)));
  } else {
    const index = Number(el.dataset.index);
    n = seiten.findIndex(g => { const e = Seiten.eintrag(g); return e && e.art === 'quelle' && e.index === index; });
    if (n < 0) return;
  }
  Seiten.zeige(n, 'mitte');
  const f = seiten[n], box = Seiten.kasten(f), y = el.dataset.y === undefined ? 0 : Number(el.dataset.y);
  f.scrollTop = Math.max(0, box.offsetTop + y * box.offsetHeight - 8);
}

const bereich = document.querySelector('main.folien');
bereich.addEventListener('click', e => {
  const el = e.target instanceof Element && e.target.closest('.pdf-link[data-tafel-link]');
  if (!el) return;
  e.preventDefault();
  springen(el);
});
bereich.addEventListener('keydown', e => {
  const el = e.target instanceof Element && e.target.closest('.pdf-link[data-tafel-link]');
  if (el && e.key === 'Enter') { e.preventDefault(); springen(el); }
});
