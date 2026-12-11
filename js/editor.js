// Editor von myNotes: Kopfzeile wie bei den Tafelbildern (tinte/), aber die Reiter sind die offenen Dokumente (Titel
// und x), links der Home-Knopf (zur Ordneransicht, die Reiter bleiben offen), rechts Stift, Laser, Plus, Minus
// (minus.js: aktuelle Seite loeschen) und Export (TafelDialog: "Alle Seiten" oder "Nur diese Seite", export.js).
// Ein Reiter haelt seine Seiten-Elemente, auch wenn ein anderer aktiv ist: Striche und Rueckgaengig-Verlauf
// ueberstehen den Wechsel. Gezeichnet (pdf.js) wird nur im aktiven Dokument (render.js), geladen ist nur dessen PDF.
// Gespeichert wird wie bei TafelSpeicher: 0,4 s nach jeder Aenderung (tafel-schrift, tafel-ocr) und sofort beim
// Verlassen, beim Schliessen eines Reiters und wenn die App in den Hintergrund geht. Offene Reiter: Sitzung 'editor'.
// Handschrift-Erkennung (tinte/schrift.js, nur mit Geraete-Code): Ergebnisse je Seite mit den Strichen gespeichert,
// dazu die Kaesten fuer die unsichtbare Textebene des Exports.
// "Bildschirm fuellen" (dok.fuellen, seiten.js) gilt fuer alle Seiten eines Dokuments; geaendert wird es im Menue der
// Kachel (start.js), ein offener Reiter uebernimmt es beim naechsten Zeigen (abgleichen).
// Erst nach DOMContentLoaded benutzen (start()): Die tinte-Skripte laufen nach den Modulen.
import * as S from './speicher.js';
import * as Seiten from './seiten.js';
import * as Render from './render.js';
import {oeffnen} from './pdf.js';
import {groessenNachtragen, vorschau} from './import.js';
import * as Minus from './minus.js';
import {exportieren, dateiname} from './export.js';

const SPEICHERN_MS = 400, SITZUNG_MS = 300;
const wurzel = document.documentElement;
const leiste = document.querySelector('.folien-reiter');
const meldung = document.querySelector('.editor-meldung');
let reiter = [];                  // [{id, titel, dok, seiten: [Elemente] | null, seite}] in der Reihenfolge der Leiste
let aktiv = null;                 // aktiver Reiter
let geladen = null;               // PDF des aktiven Reiters: {id, aufgabe, doc}
let wahl = 0;                     // laufende Nummer: nur die juengste Aktivierung zeigt etwas
let reiterLeiste = null, sitzungGelesen = null, verlassen = () => {};
let stiftFuer = null;             // Dokument, das beim naechsten Zeigen mit Stift an aufgeht (neue Notiz)
let minusMenue = {zu() {}};       // Rueckfrage des Minus-Knopfs (minus.js)
const reiterVon = new WeakMap();  // Seiten-Element -> Reiter
const T = () => window.TafelStift, L = () => window.TafelLaser, SCHRIFT = () => window.TafelSchrift;
const dokHref = (id, seite) => `#/dok/${encodeURIComponent(id)}${seite ? `/${seite + 1}` : ''}`;
const e = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export const sichtbar = () => wurzel.classList.contains('im-editor');

function melden(text) {
  meldung.hidden = !text;
  meldung.textContent = text || '';
}

/* ------------------------------------------------------------ Speichern */

const schmutzig = new Set();      // Seiten-Elemente mit ungespeicherten Strichen oder neuer Erkennung
const ocrStand = new WeakMap();   // Seite -> erkannte Handschrift wie zuletzt gespeichert oder geladen (JSON)
let speicherUhr = 0, kette = Promise.resolve();
const spaeterSpeichern = () => { clearTimeout(speicherUhr); speicherUhr = setTimeout(speichern, SPEICHERN_MS); };

// Punkte sofort nach jeder Aenderung auf Float32 runden, wie sie in der Ablage liegen: Fingerabdruecke der
// Handschrift-Erkennung (Form der Zeile) und der Export sind dann vor und nach dem Neuladen dieselben
function runden(liste) {
  for (const s of liste || []) for (const p of s.pkte) { p[0] = Math.fround(p[0]); p[1] = Math.fround(p[1]); }
}

document.addEventListener('tafel-schrift', () => {
  const f = window.TafelFolien.folie();
  if (!f || !reiterVon.has(f)) return;
  const liste = new Map(T().alle()).get(f);
  runden(liste);
  Seiten.wachsen(f, liste);
  schmutzig.add(f);
  spaeterSpeichern();
});

// Erkannte Handschrift der jetzigen Zeilen einer Seite: [[Fingerabdruck, Text]] oder undefined
const ocrVon = f => { const o = SCHRIFT() && SCHRIFT().sichern(f); return o && o.length ? o : undefined; };
// Ihre Kaesten fuer den Export in Anteilen der Seite (TafelSchrift rechnet in px des Rahmens)
function texteVon(f) {
  const b = window.TafelFolien.basis(f);
  return SCHRIFT().texte(f, b.breite, b.hoehe)
    .map(t => ({s: t.s, x: t.x / b.breite, y: t.y / b.hoehe, w: t.w / b.breite, h: t.h / b.hoehe}));
}
// Neue Ergebnisse (TafelSchrift erkennt auch Seiten anderer Reiter): Seiten mit geaenderter Erkennung vormerken
function ocrAbgleichen() {
  for (const r of reiter) for (const f of r.seiten || []) {
    if (JSON.stringify(ocrVon(f) || null) !== (ocrStand.get(f) || 'null')) schmutzig.add(f);
  }
}
document.addEventListener('tafel-ocr', () => { ocrAbgleichen(); if (schmutzig.size) spaeterSpeichern(); });

// Alle ungespeicherten Notizen schreiben (der Reihe nach, nie zwei Schreibvorgaenge gleichzeitig)
export function speichern() {
  clearTimeout(speicherUhr);
  if (!schmutzig.size) return kette;
  const alle = new Map(T().alle()), jeDok = new Map();
  for (const f of schmutzig) {
    const r = reiterVon.get(f);
    if (!r) continue;
    if (!jeDok.has(r.id)) jeDok.set(r.id, []);
    const ocr = ocrVon(f);
    ocrStand.set(f, JSON.stringify(ocr || null));
    jeDok.get(r.id).push([f.dataset.seite, {striche: (alle.get(f) || []).map(s => ({...s})),
      ...(ocr ? {ocr, texte: texteVon(f)} : {})}]);
  }
  schmutzig.clear();
  kette = kette.then(async () => {
    for (const [id, seiten] of jeDok) {
      try { await S.notizenSchreiben(id, seiten); }
      catch (err) { melden(`Notizen nicht gespeichert: ${err.message || err}`); }
    }
  });
  return kette;
}

// Offene Reiter merken: Oeffnen, Wechseln und Schliessen sofort, Seitenwechsel gesammelt (SITZUNG_MS)
let sitzungUhr = 0;
function sitzungMerken(sofort = true) {
  clearTimeout(sitzungUhr);
  sitzungUhr = 0;
  const schreiben = () => {
    sitzungUhr = 0;
    return S.sitzungSchreiben('editor', {offen: reiter.map(r => ({id: r.id, seite: r.seite})), aktiv: aktiv && aktiv.id})
      .catch(() => {});
  };
  if (sofort) return schreiben();
  sitzungUhr = setTimeout(schreiben, SITZUNG_MS);
  return null;
}
const allesSichern = () => Promise.all([sitzungUhr ? sitzungMerken() : null, speichern()]);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') allesSichern(); });
addEventListener('pagehide', () => allesSichern());

/* ------------------------------------------------------------ Reiterleiste */

function leisteZeichnen() {
  leiste.innerHTML = reiter.map(r => `<div class="dok-reiter${r === aktiv ? ' aktiv' : ''}" data-id="${e(r.id)}">
    <button type="button" role="tab" class="reiter-titel" aria-selected="${r === aktiv}" title="${e(r.titel)}">${e(r.titel)}</button>
    <button type="button" class="reiter-zu" aria-label="„${e(r.titel)}“ schließen" title="Schließen">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none"
        stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div>`).join('');
  if (reiterLeiste) { reiterLeiste.ueberlauf(); reiterLeiste.folgen(-1, 'mitte', false); }
}

leiste.addEventListener('click', ev => {
  const h = ev.target.closest('.dok-reiter');
  if (!h) return;
  const r = reiter.find(x => x.id === h.dataset.id);
  if (!r) return;
  if (ev.target.closest('.reiter-zu')) schliessen(r);
  else if (r !== aktiv) wechseln(r);
});

function wechseln(r, art = 'mitte') {
  history.replaceState(null, '', dokHref(r.id, r.seite));
  aktivieren(r, r.seite, art);
}

/* ------------------------------------------------------------ Oeffnen und Schliessen */

// Seiten-Elemente eines Reiters bauen (einmal): Eintraege aus dok.seiten, Striche aus der Ablage
async function aufbauen(r, doc) {
  if (await groessenNachtragen(r.dok.seiten, doc)) await S.dokumentAendern(r.id, {seiten: r.dok.seiten});
  const notizen = await S.notizenVon(r.id);
  r.seiten = r.dok.seiten.map(eintrag => {
    const f = Seiten.seiteBauen(eintrag);
    Seiten.fuellen(f, r.dok.fuellen);
    reiterVon.set(f, r);
    return f;
  });
  r.seiten.forEach(f => {
    const n = notizen.get(f.dataset.seite);
    if (!n) return;
    if (n.striche.length) { T().laden(f, n.striche); Seiten.wachsen(f, n.striche); }
    if (n.ocr && SCHRIFT()) SCHRIFT().laden(f, n.ocr);
    ocrStand.set(f, JSON.stringify(n.ocr || null));
  });
}

// Leere Notiz ("＋ Notiz", nur Plus-Seiten): kein PDF, doc null
async function pdfLaden(r) {
  if (!r.dok.quelle) return {id: r.id, aufgabe: {destroy() {}}, doc: null};
  const daten = await S.originalHolen(r.dok.quelle);
  if (!daten) throw new Error('Das Original-PDF fehlt.');
  const aufgabe = oeffnen(new Uint8Array(daten));
  try { return {id: r.id, aufgabe, doc: await aufgabe.promise}; }
  catch (err) { aufgabe.destroy(); throw err; }
}

// Reiter zeigen: PDF laden (falls ein anderes geladen ist), Seiten bauen (beim ersten Mal), Seite n zeigen
async function aktivieren(r, n = r.seite, art = 'mitte') {
  const meine = ++wahl;
  const vorher = aktiv;
  aktiv = r;
  leisteZeichnen();
  if (reiterLeiste) reiterLeiste.folgen(reiter.indexOf(vorher), art, true);
  sitzungMerken();
  if (vorher && vorher !== r && vorher.seiten) vorher.seiten.forEach(Render.freigeben);
  Render.setzen(geladen && geladen.id === r.id ? geladen.doc : null);
  try {
    let neu = null;
    if (!geladen || geladen.id !== r.id) neu = await pdfLaden(r);
    if (meine !== wahl) { if (neu) neu.aufgabe.destroy(); return; }
    if (neu) {
      if (geladen) geladen.aufgabe.destroy();
      geladen = neu;
    }
    if (!r.seiten) await aufbauen(r, geladen.doc);
    if (meine !== wahl) return;
    Render.setzen(geladen.doc);
    Seiten.setzen(r.seiten, Math.min(n || 0, r.seiten.length - 1));
    if (stiftFuer === r.id) { stiftFuer = null; if (sichtbar() && !T().an()) T().schalten(true); }
    melden('');
  } catch (err) {
    if (meine !== wahl) return;
    melden(`„${r.titel}“ lässt sich nicht öffnen: ${err.message || err}`);
    reiter = reiter.filter(x => x !== r);
    aktiv = null;
    leisteZeichnen();
    sitzungMerken();
    Seiten.setzen([]);
  }
}

// Seitenwechsel (seiten.js): merken, Adresse, zeichnen
Seiten.melden({
  wechsel(n) {
    if (!aktiv) return;
    aktiv.seite = n;
    if (sichtbar()) history.replaceState(null, '', dokHref(aktiv.id, n));
    sitzungMerken(false);
    Render.zeichnen();
  },
  plus: format => plus(format).catch(err => melden(`Seite nicht eingefügt: ${err.message || err}`)),
});

// Plus-Menue (tinte/plus.js): nach der aktuellen Seite eine karierte Seite A4 hoch oder quer (waechst nach unten),
// zeigen, Stift an
async function plus(format) {
  const r = aktiv;
  if (!r || !r.seiten || !sichtbar()) return;
  const {w, h} = Seiten.A4, groesse = format === 'quer' ? {w: h, h: w} : {w, h};
  const f = Seiten.seiteBauen({id: S.neueId(), art: 'neu', vorlage: 'kariert', ...groesse});
  Seiten.fuellen(f, r.dok.fuellen);
  reiterVon.set(f, r);
  Seiten.einhaengen(f);
  r.seiten = Seiten.alle();
  if (!T().an()) T().schalten(true);
  r.dok.seiten = r.seiten.map(Seiten.eintrag);
  await S.dokumentAendern(r.id, {seiten: r.dok.seiten, geaendert: Date.now()});
}

// Minus (minus.js, nach der Rueckfrage): die aktuelle Seite samt Strichen, Verlauf und Handschrift aus dem Dokument
// nehmen, die naechste zeigen (nach der letzten die vorige). Nie die einzige Seite. Geschrieben wird in der Kette
// des Speicherns: Striche der Seite, die gerade noch geschrieben werden, liegen dann schon da und gehen mit weg.
// War es die erste Seite, bekommt die Kachel eine neue Vorschau (karierte Seite: keine, die Kachel zeigt Karo).
async function minus() {
  const r = aktiv;
  if (!r || !r.seiten || r.seiten.length < 2 || !sichtbar()) return;
  const n = Seiten.aktuelleNummer(), f = r.seiten[n], doc = geladen && geladen.id === r.id ? geladen.doc : null;
  schmutzig.delete(f);
  Render.freigeben(f);
  T().entfernen(f);
  Seiten.herausnehmen(f);
  reiterVon.delete(f);
  r.seiten = Seiten.alle();
  r.dok.seiten = r.seiten.map(Seiten.eintrag);
  const felder = {seiten: r.dok.seiten}, erste = r.dok.seiten[0];
  kette = kette.then(async () => {
    if (n === 0 && r.dok.quelle) {
      try { felder.vorschau = erste.art === 'quelle' && doc ? await vorschau(doc, erste.index + 1) : null; }
      catch (err) { console.warn('myNotes: keine neue Vorschau', err); }
    }
    await S.seiteLoeschen(r.id, f.dataset.seite, felder);
  }).catch(err => melden(`Seite nicht gelöscht: ${err.message || err}`));
  return kette;
}

async function schliessen(r) {
  await speichern();
  const i = reiter.indexOf(r);
  if (i < 0) return;
  reiter.splice(i, 1);
  if (r.seiten) r.seiten.forEach(f => { Render.freigeben(f); T().entfernen(f); f.remove(); });
  if (geladen && geladen.id === r.id) { Render.setzen(null); geladen.aufgabe.destroy(); geladen = null; }
  if (r === aktiv) {
    aktiv = null;
    const naechster = reiter[Math.min(i, reiter.length - 1)];
    if (naechster) { wechseln(naechster); return; }
    Seiten.setzen([]);
    sitzungMerken();
    verlassen(r.dok.ordner);
    return;
  }
  leisteZeichnen();
  sitzungMerken();
}

// Reiter aus der letzten Sitzung (nur Dokumente, die es noch gibt), einmal beim ersten Zeigen
async function sitzungLaden() {
  const s = await S.sitzungLesen('editor').catch(() => null);
  for (const o of (s && s.offen) || []) {
    if (reiter.some(r => r.id === o.id)) continue;
    const dok = await S.dokumentHolen(o.id).catch(() => null);
    if (dok) reiter.push({id: dok.id, titel: dok.titel, dok, seiten: null, seite: o.seite || 0});
  }
}

// Reiter eines geloeschten Dokuments wegnehmen (ohne zu speichern: es gibt nichts mehr, wohin). War er aktiv, wird
// sein Nachbar der aktive (nur vermerkt; gezeigt wird er beim naechsten Zeigen)
function wegnehmen(r) {
  const i = reiter.indexOf(r);
  if (i < 0) return;
  reiter.splice(i, 1);
  if (r.seiten) r.seiten.forEach(f => { Render.freigeben(f); T().entfernen(f); f.remove(); });
  if (geladen && geladen.id === r.id) { Render.setzen(null); geladen.aufgabe.destroy(); geladen = null; }
  if (r === aktiv) { aktiv = reiter[Math.min(i, reiter.length - 1)] || null; Seiten.setzen([]); }
}

// Ein Dokument wurde geloescht ('mynotes-dok-weg', speicher.js): seinen Reiter sofort schliessen, auch wenn der
// Editor gerade nicht zu sehen ist, und die Sitzung schreiben ("Letztes Dokument" zeigt dann nicht ins Leere).
// Der Reihe nach, ein Ordner loescht viele auf einmal
let wegKette = Promise.resolve();
document.addEventListener('mynotes-dok-weg', ev => {
  const id = ev.detail && ev.detail.id;
  wegKette = wegKette.then(async () => {
    if (!sitzungGelesen) sitzungGelesen = sitzungLaden();
    await sitzungGelesen;
    const r = reiter.find(x => x.id === id);
    if (!r) return;
    const warAktiv = r === aktiv, sichtbarVorher = sichtbar();
    wegnehmen(r);
    if (sichtbarVorher && warAktiv) {
      if (aktiv) { const n = aktiv; aktiv = null; wechseln(n); return; }
      leisteZeichnen();
      await sitzungMerken();
      verlassen(r.dok.ordner);
      return;
    }
    if (sichtbarVorher) leisteZeichnen();
    await sitzungMerken();
    document.dispatchEvent(new CustomEvent('mynotes-reiter'));
  }).catch(err => console.warn('myNotes: Reiter nicht geschlossen', err));
});

// Titel und Seiten aus der Ablage auffrischen; Reiter geloeschter Dokumente schliessen
async function abgleichen() {
  for (const r of reiter.slice()) {
    const dok = await S.dokumentHolen(r.id).catch(() => null);
    if (!dok) {
      const warAktiv = r === aktiv;
      wegnehmen(r);
      if (warAktiv) aktiv = null;
      continue;
    }
    r.titel = dok.titel;
    r.dok.titel = dok.titel; r.dok.ordner = dok.ordner;
    if (!!r.dok.fuellen !== !!dok.fuellen) {
      r.dok.fuellen = dok.fuellen;
      if (r.seiten) r.seiten.forEach(f => Seiten.fuellen(f, dok.fuellen));
    }
  }
}

/* ------------------------------------------------------------ Zeigen und Verlassen (app.js) */

// Dokument id im Editor zeigen (Seite n, sonst die zuletzt gezeigte). -> false, wenn es das Dokument nicht gibt
export async function zeigen(id, n) {
  if (!sitzungGelesen) sitzungGelesen = sitzungLaden();
  await sitzungGelesen;
  await abgleichen();
  let r = reiter.find(x => x.id === id);
  if (!r) {
    const dok = await S.dokumentHolen(id).catch(() => null);
    if (!dok) { leisteZeichnen(); return false; }
    r = {id, titel: dok.titel, dok, seiten: null, seite: 0};
    reiter.splice(aktiv ? reiter.indexOf(aktiv) + 1 : reiter.length, 0, r);
  }
  wurzel.classList.add('im-editor');
  document.title = `${r.titel} · myNotes`;
  if (r !== aktiv || n !== undefined || !r.seiten) await aktivieren(r, n ?? r.seite);
  else { leisteZeichnen(); Render.zeichnen(); }
  return true;
}

// Neue leere Notiz (start.js): beim Oeffnen gleich mit Stift an, wie nach Plus
export function mitStiftOeffnen(id) { stiftFuer = id; }

// Zurueck zur Startseite: speichern, Stift und Laser aus, Editor ausblenden (Reiter bleiben offen)
export async function ausblenden() {
  if (!sichtbar()) return;
  if (T() && T().an()) T().schalten(false);
  if (L() && L().an()) L().schalten(false);
  minusMenue.zu();
  wurzel.classList.remove('im-editor');
  if (aktiv && aktiv.seiten) aktiv.seiten.forEach(Render.freigeben);
  melden('');
  await allesSichern();
}

// Vor dem Neuladen (neue Version, offline.js): alles schreiben
export const sichern = () => allesSichern();

/* ------------------------------------------------------------ Export (tinte/dialog.js) */

// Fehlende Handschrift hoechstens 3 s nachholen (nur mit Geraete-Code), speichern, dann aus der Ablage exportieren
// (dieselben Float32-Punkte wie nach einem Re-Import)
async function exportErstellen(umfang) {
  const r = aktiv, D = window.TafelDialog;
  if (!r || !r.seiten) throw new Error('Kein Dokument offen.');
  const n = Seiten.aktuelleNummer(), f = r.seiten[n];
  D.verdecken('PDF wird erstellt …');
  D.dialog.querySelectorAll('.export-start').forEach(b => { b.disabled = true; });
  if (SCHRIFT()) await SCHRIFT().nachholen(umfang === 'diese' ? [f] : r.seiten, D.verdecken);
  ocrAbgleichen();
  await speichern();
  const dok = await S.dokumentHolen(r.id);
  if (!dok) throw new Error('Das Dokument gibt es nicht mehr.');
  const nur = umfang === 'diese' ? f.dataset.seite : null;
  const {bytes, hinweis} = await exportieren(dok, {nur, fortschritt: D.verdecken});
  melden(hinweis);
  return new File([bytes], dateiname(dok.titel, nur ? n + 1 : 0), {type: 'application/pdf'});
}

// Einmal nach DOMContentLoaded (app.js): Reiterleiste (tinte/reiter.js), Home-Knopf, Groessenwechsel.
// zurueck(ordner): zur Ordneransicht (app.js setzt die Adresse)
export function start(zurueck) {
  verlassen = zurueck;
  reiterLeiste = window.TafelReiter(leiste, {reiter: () => [...leiste.children], aktuell: () => reiter.indexOf(aktiv)});
  document.querySelector('.folien-home').addEventListener('click', () => verlassen(aktiv ? aktiv.dok.ordner : null));
  if (window.TafelDialog) {
    window.TafelDialog.anmelden({
      knoepfe: () => [['alle', `Alle Seiten <small>(${aktiv && aktiv.seiten ? aktiv.seiten.length : 0})</small>`],
        ['diese', `Nur diese Seite <small>(${Seiten.aktuelleNummer() + 1})</small>`]],
      erstellen: exportErstellen,
    });
  }
  minusMenue = Minus.einrichten(minus);   // nach dem Export-Knopf (tinte/dialog.js): Minus kommt zwischen Plus und ihn
  const bereich = document.querySelector('main.folien');
  let uhr = 0;
  new ResizeObserver(() => { clearTimeout(uhr); uhr = setTimeout(() => { if (sichtbar()) Render.zeichnen(); }, 150); })
    .observe(bereich);
}
