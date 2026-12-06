// Wirt fuer die geteilten Werkzeuge (tinte/, Vertrag in tinte/README.md): window.TafelFolien ueber die Seiten des
// aktiven Dokuments. Jede Seite ist ein section.folie.folie-blatt (scrollt senkrecht, die Seite fuellt die Breite) mit
// einem Kasten .pdf-seite im Seitenformat: darin canvas.pdf-bild (Seite aus dem PDF, render.js) oder ein kariertes
// Blatt (Plus). Der Kasten ist der Rahmen der Striche (basis): x und y sind Anteile der Seite, nichts verzerrt sich
// beim Drehen des iPads. cmBreite ist die echte Breite der Seite (pt / 72 * 2,54): Lineal und Strichdicken messen
// echte cm, ein Kaestchen der Plus-Seiten ist 5 mm.
// Muss vor den tinte-Skripten ausgewertet sein (index.html: Modul zuerst, dann die Skripte mit defer).
const bereich = document.querySelector('main.folien');
const marke = document.querySelector('.seiten-marke');
const MARKE_MS = 1400;
const eintraege = new WeakMap();      // Seiten-Element -> Eintrag aus dok.seiten ({id, art, index | vorlage, w, h})
let seiten = [], aktuell = 0, markeUhr = 0;
let beimWechsel = () => {}, beimPlus = () => {};

const cmVon = e => e.w / 72 * 2.54;

// Ein Seiten-Element fuer einen Eintrag aus dok.seiten (w, h: Groesse der angezeigten Seite in pt, nach /Rotate)
export function seiteBauen(e) {
  const f = document.createElement('section');
  f.className = 'folie folie-blatt folie-pdf';
  f.dataset.seite = e.id;
  const kasten = document.createElement('div');
  kasten.className = 'pdf-seite';
  kasten.style.aspectRatio = `${e.w} / ${e.h}`;
  kasten.style.setProperty('--cm-zahl', String(cmVon(e)));
  if (e.art === 'neu') kasten.innerHTML = '<div class="blatt blatt-kariert" aria-label="Kariertes Blatt"></div>';
  else kasten.innerHTML = '<canvas class="pdf-bild" width="0" height="0" aria-hidden="true"></canvas>';
  f.appendChild(kasten);
  eintraege.set(f, e);
  return f;
}
export const eintrag = f => eintraege.get(f);
export const kasten = f => f.firstElementChild;

// Die Seiten eines Dokuments zeigen (andere Seiten verlassen den Bereich, bleiben aber erhalten: Striche und Verlauf
// haengen am Element); n: Nummer der Seite. Ohne Seiten: kein Dokument offen.
export function setzen(liste, n = 0) {
  for (const f of seiten) if (!liste.includes(f)) f.remove();
  seiten = liste.slice();
  bereich.prepend(...seiten);
  aktuell = -1;
  if (seiten.length) zeige(n, 'mitte');
}

// Neue Seite nach der aktuellen einhaengen (Plus) und zeigen
export function einhaengen(f) {
  seiten.splice(aktuell + 1, 0, f);
  seiten[aktuell].after(f);
  zeige(aktuell + 1);
}

export function zeige(n, art = 'mitte') {
  if (!seiten.length) return;
  const alt = aktuell;
  aktuell = Math.max(0, Math.min(seiten.length - 1, n));
  seiten.forEach((f, i) => f.classList.toggle('aktiv', i === aktuell));
  if (alt !== aktuell) markeZeigen();
  document.dispatchEvent(new CustomEvent('tafel-folie', {detail: aktuell}));
  beimWechsel(aktuell, art);
}

function markeZeigen() {
  marke.textContent = `${aktuell + 1} / ${seiten.length}`;
  marke.hidden = false;
  marke.classList.remove('weg');
  clearTimeout(markeUhr);
  markeUhr = setTimeout(() => marke.classList.add('weg'), MARKE_MS);
}

// Rueckmeldungen an den Editor: wechsel(n, art) nach jedem Seitenwechsel, plus() fuer den Plus-Knopf
export function melden({wechsel, plus}) { beimWechsel = wechsel; beimPlus = plus; }
export const aktuelleNummer = () => aktuell;
export const alle = () => seiten.slice();

function basis(f) {
  const r = (f && f.isConnected ? kasten(f) : bereich).getBoundingClientRect();
  return {links: r.left, oben: r.top, breite: r.width || 1, hoehe: r.height || 1};
}

window.TafelFolien = {
  zeige, einfuegen: () => beimPlus(), aktuell: () => aktuell, folie: () => seiten[aktuell] || null,
  anzahl: () => seiten.length, folien: () => seiten.slice(), titel: f => `Seite ${seiten.indexOf(f) + 1}`,
  basis, cmBreite: f => (f && eintraege.has(f) ? cmVon(eintraege.get(f)) : 32), scroller: () => seiten[aktuell] || null,
};

// Plus-Knopf der Kopfzeile (tinte/werkzeuge.html): beim Tafelbild bindet ihn folien.js, hier der Editor
const plusKnopf = document.querySelector('.folien-neu');
if (plusKnopf) plusKnopf.addEventListener('click', () => beimPlus());

// Pfeiltasten, Bild auf/ab (Presenter), Pos1/Ende blaettern - nur, wenn der Editor zu sehen ist
document.addEventListener('keydown', e => {
  if (!seiten.length || !bereich.offsetParent || e.ctrlKey || e.altKey || e.metaKey
      || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const ziel = {ArrowRight: aktuell + 1, PageDown: aktuell + 1, ArrowLeft: aktuell - 1, PageUp: aktuell - 1,
    Home: 0, End: seiten.length - 1}[e.key];
  if (ziel === undefined) return;
  e.preventDefault();
  zeige(ziel, 'schritt');
});
