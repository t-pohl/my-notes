// Wirt fuer die geteilten Werkzeuge (tinte/, Vertrag in tinte/README.md): window.TafelFolien ueber die Seiten des
// aktiven Dokuments. Jede Seite ist ein section.folie.folie-blatt (scrollt senkrecht, die Seite fuellt die Breite) mit
// einem Kasten .pdf-seite im Seitenformat: darin canvas.pdf-bild (Seite aus dem PDF, render.js) oder ein kariertes
// Blatt (Plus). Der Kasten ist der Rahmen der Striche (basis, eine Seitenhoehe): x und y sind Anteile der Seite,
// nichts verzerrt sich beim Drehen des iPads. cmBreite ist die Zahl der Kaestchen ueber die Seite (kaestchenZahl: hoch
// 26, quer 36, wie die Blaetter der Tafelbilder): ein Kaestchen der Plus-Seiten ist 1 cm am Lineal, auch auf Seiten aus
// einem PDF misst das Lineal so (nicht die echte Groesse der Seite); die Strichdicken wachsen mit.
// Plus-Seiten (A4 hoch oder quer, Plus-Menue tinte/plus.js) wachsen nach unten wie die Blaetter der Tafelbilder:
// Unter der letzten beschriebenen Seite liegt immer eine leere, wer weiterscrollt, beginnt die naechste Seite (y > 1
// im Rahmen der ersten). Jede Seite hat ihr eigenes Raster (wie spaeter im Export), gestrichelte Marken am Rand
// zeigen die Grenzen (tinte.css).
// "Bildschirm fuellen" (dok.fuellen, beim Import gewaehlt, je Dokument umschaltbar; fuer Praesentationen): Seiten
// ohne Rand und Schatten; Seiten aus dem PDF im Querformat werden auf die ganze Flaeche gezogen (hoehe = Flaeche,
// hoechstens STRECKEN-mal gestreckt oder gestaucht, sonst bleibt ein Rest bzw. die Seite scrollt), Hochformat fuellt
// die Breite und scrollt. Die Striche bleiben Anteile der Seite: basis().hoehe ist die gezogene Hoehe, der Export
// bringt alles ins Originalformat zurueck.
// Muss vor den tinte-Skripten ausgewertet sein (index.html: Modul zuerst, dann die Skripte mit defer).
const bereich = document.querySelector('main.folien');
const marke = document.querySelector('.seiten-marke');
const MARKE_MS = 1400;
const eintraege = new WeakMap();      // Seiten-Element -> Eintrag aus dok.seiten ({id, art, index | vorlage, w, h})
const hoehen = new WeakMap();         // Plus-Seite -> Zahl der Seitenhoehen (beschriebene und eine leere)
let seiten = [], aktuell = 0, markeUhr = 0;
export const A4 = {w: 595.2756, h: 841.8898};   // pt, A4 hoch; Plus-Seiten im Querformat tauschen w und h
export const STRECKEN = 1.3;                    // "Bildschirm fuellen": so weit wird eine Querformat-Seite hoechstens verzerrt
let beimWechsel = () => {}, beimPlus = () => {};

// Kaestchen ueber die Breite einer Seite (w, h: Groesse in pt): hoch 26, quer 36 - wie im Tafelbild (folien.js)
export const kaestchenZahl = (w, h) => (w > h ? 36 : 26);
const cmVon = e => kaestchenZahl(e.w, e.h);

// Ein Seiten-Element fuer einen Eintrag aus dok.seiten (w, h: Groesse der angezeigten Seite in pt, nach /Rotate)
export function seiteBauen(e) {
  const f = document.createElement('section');
  f.className = 'folie folie-blatt folie-pdf';
  f.dataset.seite = e.id;
  const kasten = document.createElement('div');
  kasten.className = 'pdf-seite';
  kasten.style.aspectRatio = `${e.w} / ${e.h}`;
  kasten.style.setProperty('--cm-zahl', String(cmVon(e)));
  kasten.style.setProperty('--seite-hb', String(e.h / e.w));        // fuer die gezogene Hoehe (app.css, .strecken)
  f.appendChild(kasten);
  eintraege.set(f, e);
  if (e.art === 'neu') hoeheSetzen(f, 2);
  else kasten.innerHTML = '<canvas class="pdf-bild" width="0" height="0" aria-hidden="true"></canvas>';
  return f;
}

// Plus-Seite k Seitenhoehen hoch: je Seite ein kariertes Blatt, dazwischen die Marken
function hoeheSetzen(f, k) {
  const e = eintraege.get(f), box = kasten(f), v = e.h / e.w;       // Seitenhoehe in Kastenbreiten
  hoehen.set(f, k);
  box.style.aspectRatio = `${e.w} / ${e.h * k}`;
  let html = '';
  for (let i = 0; i < k; i++) {
    html += `<div class="blatt blatt-kariert" style="top: calc(100cqw * ${i * v}); height: calc(100cqw * ${v})"></div>`;
    if (i) html += `<div class="blatt-seitenende" style="top: calc(100cqw * ${i * v})" aria-hidden="true"><span>Seite ${i + 1}</span></div>`;
  }
  box.innerHTML = html;
}

// Nach jeder Aenderung der Striche einer Plus-Seite (editor.js): reichen sie in die leere Seite, kommt eine dazu
export function wachsen(f, striche) {
  if (!hoehen.has(f)) return;
  let unten = 0;
  for (const s of striche || []) for (const p of s.pkte) if (p[1] > unten) unten = p[1];
  const k = Math.floor(unten) + 2;
  if (k > hoehen.get(f)) hoeheSetzen(f, k);
}
export const hoehe = f => hoehen.get(f) || 1;

// "Bildschirm fuellen" fuer eine Seite an oder aus (Aussehen in app.css): .fuellen ohne Rand, .strecken zusaetzlich
// auf die Flaeche gezogen (nur Seiten aus dem PDF im Querformat)
export function fuellen(f, an) {
  const e = eintraege.get(f);
  f.classList.toggle('fuellen', !!an);
  f.classList.toggle('strecken', !!an && !!e && e.art === 'quelle' && e.w > e.h);
}

// So viel hoeher (> 1) oder niedriger als im Seitenformat steht die Seite da (1: nicht gezogen). Zu sehen: gemessen;
// sonst (Nachbarseite) wie in app.css aus der Flaeche gerechnet; Editor ausgeblendet: wie zuletzt gemessen
const streckungZuletzt = new WeakMap();
export function streckung(f) {
  const e = eintraege.get(f);
  if (!e || !f.classList.contains('strecken')) return 1;
  const r = f.isConnected ? kasten(f).getBoundingClientRect() : null;
  let q;
  if (r && r.width > 0 && r.height > 0) q = r.height / (r.width * e.h / e.w);
  else if (bereich.clientHeight) {
    q = Math.min(STRECKEN, Math.max(1 / STRECKEN, bereich.clientHeight / ((bereich.clientWidth || breiteZuletzt) * e.h / e.w)));
  } else return streckungZuletzt.get(f) || 1;
  streckungZuletzt.set(f, q);
  return q;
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

// Seite herausnehmen (Minus, nie die letzte) und die naechste zeigen, nach der letzten Seite die vorige
export function herausnehmen(f) {
  const i = seiten.indexOf(f);
  if (i < 0 || seiten.length < 2) return;
  seiten.splice(i, 1);
  f.remove();
  aktuell = -1;                     // Nummer und Marke neu, auch wenn die Nummer gleich bleibt
  zeige(Math.min(i, seiten.length - 1));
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

// Rueckmeldungen an den Editor: wechsel(n, art) nach jedem Seitenwechsel, plus(format) fuer das Plus-Menue
export function melden({wechsel, plus}) { beimWechsel = wechsel; beimPlus = plus; }
export const aktuelleNummer = () => aktuell;
export const alle = () => seiten.slice();

// Rahmen der Striche: der Kasten, eine Seitenhoehe hoch (Plus-Seiten sind laenger). Nicht zu sehen (Seite eines
// anderen Reiters, Editor ausgeblendet): Seitenformat in der zuletzt gemessenen Breite - TafelSchrift bildet die
// Zeilen auch dieser Seiten in px, das Format muss stimmen und die Groesse ungefaehr.
let breiteZuletzt = 1000;
function basis(f) {
  const e = f && eintraege.get(f);
  if (!e) {
    const r = bereich.getBoundingClientRect();
    return {links: r.left, oben: r.top, breite: r.width || 1, hoehe: r.height || 1};
  }
  const r = f.isConnected ? kasten(f).getBoundingClientRect() : null;
  if (r && r.width > 0) {
    breiteZuletzt = r.width;
    return {links: r.left, oben: r.top, breite: r.width,
      hoehe: f.classList.contains('strecken') ? r.height : r.width * e.h / e.w};
  }
  return {links: 0, oben: 0, breite: breiteZuletzt, hoehe: breiteZuletzt * e.h / e.w * streckung(f)};
}

window.TafelFolien = {
  zeige, einfuegen: ({format} = {}) => beimPlus(format), aktuell: () => aktuell, folie: () => seiten[aktuell] || null,
  anzahl: () => seiten.length, folien: () => seiten.slice(), titel: f => `Seite ${seiten.indexOf(f) + 1}`,
  basis, cmBreite: f => (f && eintraege.has(f) ? cmVon(eintraege.get(f)) : 36), scroller: () => seiten[aktuell] || null,
  laenge: f => hoehe(f),             // Seitenhoehen der Seite (Plus-Seiten wachsen), fuer TafelStift.bildEinfuegen
  // bildAblage setzt bilder.js, bild(id) (Pixel eines eingefuegten Bilds) tinte/bild.js
};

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
