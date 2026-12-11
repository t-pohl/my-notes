// NAS-Sicherung von myNotes (nur mit Geraete-Code: TafelSchrift.zugang(), derselbe Code wie fuer die
// Handschrift-Erkennung; Server web/app/services/notes). Jedes geaenderte Dokument geht als bearbeitbares PDF
// (export.js, alle Seiten, Notizen im Anhang) nach ~/Schule/Technical/My_Notes/Sicherung/<Ordner>/<Titel>.pdf;
// wiederherstellen = dieses PDF importieren. Der Schluessel kann dort nur ablegen und entfernen, nichts lesen.
// Wann: 20 s nachdem zuletzt etwas in der Ablage geaendert wurde (Ereignis 'mynotes-ablage' aus speicher.js), 2 s
// nach einem Wechsel der Ansicht (Dokument verlassen), wenn die App wieder sichtbar oder das Netz wieder da ist,
// wenn der Code eingerichtet wird, und beim Start. Ein Dokument nach dem anderen, nur ein Fenster zugleich.
// Was: Dokumente, deren Stand (geaendert) oder Ziel (Ordner und Titel: umbenannt oder verschoben, die alte Kopie
// raeumt der Server weg) nicht dem von dok.gesichert entspricht; Dokumente, die auf dem NAS liegen (Sitzung
// 'sicherung'), hier aber geloescht sind: DELETE (der Server legt sie in seinen Papierkorb).
// Fehler: still wiederholt (30 s, verdoppelt bis 15 min); den letzten zeigen die Einstellungen. Code falsch (401):
// erst wieder, wenn er neu eingerichtet wird. Zu gross (413) oder nicht exportierbar: dieses Dokument erst wieder,
// wenn es sich aendert.
import * as S from './speicher.js';
import {exportieren} from './export.js';

export const zeiten = {ruhe: 20000, wechsel: 2000, start: 3000, fehler: 30000, fehlerMax: 900000, anfrage: 600000};
const SITZUNG = 'sicherung';        // {aufNas: [dokId], fehler: Text | null, zuletzt: Zeit | null, auslassen: {dokId: geaendert}}

let uhr = null, laeuft = false, nochmal = false, pauseBis = 0, pause = 0, gesperrt = false, aktuell = null;

// Adresse und Schluessel: aus dem Code https://<nas>/api/ocr#KEY wird https://<nas>/api/notes (auch fuer eingang.js)
export function zugang() {
  const z = window.TafelSchrift && window.TafelSchrift.zugang && window.TafelSchrift.zugang();
  return z ? {basis: new URL('../notes', z.basis.replace(/\/*$/, '/')).href, schluessel: z.schluessel} : null;
}
export const eingerichtet = () => Boolean(zugang());

async function standLesen() {
  const s = await S.sitzungLesen(SITZUNG).catch(() => null);
  return {aufNas: [], fehler: null, zuletzt: null, auslassen: {}, ...(s || {})};
}
const standSchreiben = s => S.sitzungSchreiben(SITZUNG, s);

// Ziel eines Dokuments: Ordnernamen von aussen nach innen und Titel
export function zielVon(dok, ordner) {
  const pfad = [];
  for (let o = ordner.find(x => x.id === dok.ordner), n = 0; o && n < 50; o = ordner.find(x => x.id === o.eltern), n++) pfad.unshift(o.name);
  return {pfad, titel: dok.titel};
}
const zielText = z => JSON.stringify([z.pfad, z.titel]);

// Muss das Dokument (noch) gesichert werden?
export function ausstehend(dok, ordner, auslassen = {}) {
  if (auslassen[dok.id] === dok.geaendert) return false;
  const g = dok.gesichert;
  return !g || g.stand !== dok.geaendert || g.ziel !== zielText(zielVon(dok, ordner));
}

// Fuer die Kacheln: '' (keine Sicherung), 'laeuft', 'ausstehend' oder 'gesichert'
export function zustandVon(dok, ordner) {
  if (!eingerichtet()) return '';
  if (dok.id === aktuell) return 'laeuft';
  return ausstehend(dok, ordner) ? 'ausstehend' : 'gesichert';
}

// Fuer die Einstellungen: {eingerichtet, laeuft, fehler, zuletzt, offen (Zahl ausstehender Dokumente)}
export async function ueberblick() {
  const [s, doks, ordner] = await Promise.all([standLesen(), S.dokumenteAlle(), S.ordnerAlle()]);
  return {eingerichtet: eingerichtet(), laeuft: Boolean(aktuell), fehler: s.fehler, zuletzt: s.zuletzt,
    offen: doks.filter(d => ausstehend(d, ordner, s.auslassen)).length};
}

const melden = () => document.dispatchEvent(new CustomEvent('mynotes-sicherung'));

// Zeit einer Sicherung: heute "14:05", sonst "05.12."
export function zeitText(ms) {
  const d = new Date(ms), heute = new Date();
  return d.toDateString() === heute.toDateString()
    ? d.toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})
    : d.toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit'}) + '.';
}
// Marke einer Kachel: [Zustand, Text]
export function marke(dok, ordner) {
  const z = zustandVon(dok, ordner);
  return [z, {laeuft: '☁ wird gesichert …', ausstehend: '☁ ausstehend',
    gesichert: dok.gesichert ? `☁ gesichert ${zeitText(dok.gesichert.zeit)}` : ''}[z] || ''];
}

// Naechsten Lauf in ms planen (frueheste Zeit gewinnt nicht: jede Aenderung schiebt ihn hinaus, wie eine Ruhezeit)
export function planen(ms = zeiten.ruhe) {
  clearTimeout(uhr);
  if (!eingerichtet()) { uhr = null; return; }
  uhr = setTimeout(laufen, Math.max(ms, pauseBis - Date.now()));
}

async function laufen() {
  uhr = null;
  if (laeuft) { nochmal = true; return; }
  const z = zugang();
  if (!z || gesperrt || navigator.onLine === false) return;
  laeuft = true; nochmal = false;
  try {
    if (navigator.locks) await navigator.locks.request('mynotes-sicherung', {ifAvailable: true}, l => l && abarbeiten(z));
    else await abarbeiten(z);
  } catch (err) {
    console.warn('Sicherung', err);
  } finally {
    laeuft = false; aktuell = null;
    melden();
    if (nochmal && !uhr) planen();
  }
}

async function anfrage(z, methode, id, bytes = null, ziel = null) {
  const kopf = {Authorization: `Bearer ${z.schluessel}`};
  if (bytes) Object.assign(kopf, {'Content-Type': 'application/pdf',
    'X-Notes-Path': encodeURIComponent(JSON.stringify(ziel.pfad)), 'X-Notes-Title': encodeURIComponent(ziel.titel)});
  try {
    const r = await fetch(`${z.basis}/backup/${encodeURIComponent(id)}`, {method: methode, headers: kopf, body: bytes,
      credentials: 'omit', cache: 'no-store', ...(AbortSignal.timeout ? {signal: AbortSignal.timeout(zeiten.anfrage)} : {})});
    let detail = '';
    try { detail = (await r.json()).detail || ''; } catch (_) { /* kein JSON */ }
    return {ok: r.ok, status: r.status, detail, warten: Number(r.headers.get('Retry-After')) || 0};
  } catch (_) {
    return {ok: false, status: 0, detail: '', warten: 0};
  }
}

// Fehler, der den Lauf beendet: merken, spaeter wieder versuchen (401: erst mit neuem Code)
async function abbrechen(a, s) {
  if (a.status === 401) {
    gesperrt = true;
    s.fehler = 'Der Geräte-Code gilt nicht mehr. Den aktuellen von der Seite Handschrift-Erkennung einfügen.';
  } else {
    pause = Math.min(pause ? pause * 2 : zeiten.fehler, zeiten.fehlerMax);
    pauseBis = Date.now() + Math.max(pause, a.warten * 1000);
    s.fehler = a.status === 0 ? 'Das NAS ist nicht erreichbar.'
      : a.status === 404 ? 'Die Sicherung ist auf dem NAS nicht eingerichtet.'      // aelterer Server
        : a.detail || `Fehler ${a.status}.`;
    planen(0);
  }
  await standSchreiben(s);
}

async function abarbeiten(z) {
  const s = await standLesen();
  const [doks, ordner] = await Promise.all([S.dokumenteAlle(), S.ordnerAlle()]);
  // geloescht: vom NAS in den Papierkorb
  const da = new Set(doks.map(d => d.id));
  for (const id of s.aufNas.filter(i => !da.has(i))) {
    const a = await anfrage(z, 'DELETE', id);
    if (!a.ok && a.status !== 404) return abbrechen(a, s);
    s.aufNas = s.aufNas.filter(i => i !== id);
    await standSchreiben(s);
  }
  // geaendert, umbenannt, verschoben (die am laengsten wartenden zuerst)
  const offen = doks.filter(d => ausstehend(d, ordner, s.auslassen)).sort((a, b) => a.geaendert - b.geaendert);
  for (const alt of offen) {
    const dok = await S.dokumentHolen(alt.id);
    if (!dok) continue;
    const ziel = zielVon(dok, await S.ordnerAlle());
    aktuell = dok.id;
    melden();
    let bytes;
    try { ({bytes} = await exportieren(dok)); }
    catch (err) {
      console.warn('Sicherung: Export', dok.titel, err);
      s.auslassen[dok.id] = dok.geaendert;
      s.fehler = `„${dok.titel}“ ließ sich nicht als PDF erzeugen: ${err.message || err}`;
      await standSchreiben(s);
      continue;
    }
    if (!s.aufNas.includes(dok.id)) { s.aufNas.push(dok.id); await standSchreiben(s); }
    const a = await anfrage(z, 'PUT', dok.id, bytes, ziel);
    if (a.status === 413) {
      s.auslassen[dok.id] = dok.geaendert;
      s.fehler = `„${dok.titel}“ ist zu groß für die Sicherung (${a.detail || 'zu groß'}).`;
      await standSchreiben(s);
      continue;
    }
    if (!a.ok) return abbrechen(a, s);
    await S.dokumentAendern(dok.id, {gesichert: {zeit: Date.now(), stand: dok.geaendert, ziel: zielText(ziel)}})
      .catch(() => {});                              // inzwischen geloescht: der naechste Lauf raeumt es weg
    delete s.auslassen[dok.id];
    Object.assign(s, {fehler: null, zuletzt: Date.now()});
    pause = 0; pauseBis = 0;
    await standSchreiben(s);
    aktuell = null;
    melden();
  }
}

// Sofort sichern und warten, bis der Lauf fertig ist (eingang.js: bevor es Geliefertes loescht)
export async function jetzt() {
  for (let i = 0; laeuft && i < 6000; i++) await new Promise(ok => setTimeout(ok, 100));
  clearTimeout(uhr);
  uhr = null;
  await laufen();
}

// Einmal nach DOMContentLoaded (app.js)
export function start() {
  document.addEventListener('mynotes-ablage', () => planen(zeiten.ruhe));
  document.addEventListener('tafel-geraetecode', () => { gesperrt = false; pause = 0; pauseBis = 0; planen(zeiten.wechsel); melden(); });
  addEventListener('hashchange', () => { if (uhr) planen(zeiten.wechsel); });   // nur, wenn etwas aussteht
  addEventListener('online', () => planen(zeiten.wechsel));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') planen(zeiten.wechsel); });
  planen(zeiten.start);
}
