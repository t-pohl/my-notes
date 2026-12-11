// Lieferungen von stundenVorbereiten (der "Eingang"; nur mit Geraete-Code und nur auf dem Geraet, das sie empfaengt).
// stundenVorbereiten (scripts/stundenVorbereiten) legt die _n-PDFs eines Schultags je myNotes-Ordner (Datei .mynotes
// in Reihe oder Klasse, z. B. /Informatik/10er) nach ~/Schule/Technical/My_Notes/Eingang, Drive bringt sie aufs NAS,
// und hier holt myNotes sie ab (web/app/services/notes: GET /inbox, /inbox/files/<sha256>). Ins Netz schreibt der
// Laptop nichts; die App fragt selbst.
// Empfaenger: genau ein Geraet, das in den Einstellungen "Lieferungen ... empfangen" eingeschaltet hat (zufaellige
// Kennung in der Sitzung 'eingang', das NAS merkt sich die zuletzt eingeschaltete). Gefragt wird nur, solange dieses
// Geraet glaubt, es sei der Empfaenger; antwortet das NAS "ein anderes", hoert es auf.
// Wann: beim Start, wenn die App wieder sichtbar, das Netz wieder da ist, der Code eingerichtet oder die Startseite
// gezeigt wird - nie im Editor (ein offenes Dokument soll nicht unter der Hand verschwinden). Von Hand: der Knopf
// "Vorbereitung syncen" ueber den Kacheln, start.js (jetzt(): fragt sofort und sagt, was dabei herauskam).
// Je Ordner der Liste mit neuer Lieferungs-id (und vollstaendig auf dem NAS, "bereit"):
//   1. Ordner suchen (Gross/klein egal) oder anlegen
//   2. neue PDFs laden (SHA-256 geprueft) und importieren; dok.eingang = {sha256, name, herkunft, behalten}
//      (export.js schreibt es in den Anhang: stundenVorbereiten legt Beschriebenes damit in Aus_der_Stunde ab)
//   3. was frueher geliefert wurde und nicht mehr dabei ist, loeschen - nur Geliefertes, nie _k (behalten), und erst,
//      wenn es fertig aufs NAS gesichert ist (sonst wartet die Lieferung); die Sicherung legt es in den Papierkorb
//   4. ein Dokument mit demselben PDF bleibt samt Notizen und bekommt die neue Herkunft
//   5. id merken, dem NAS "abgeholt" melden
import * as S from './speicher.js';
import {importieren} from './import.js';
import {gleich} from './namen.js';
import * as Sicherung from './sicherung.js';

export const zeiten = {start: 3000, wechsel: 1000, fehler: 60000, anfrage: 600000};
const SITZUNG = 'eingang';    // {geraet, empfaenger: 'this'|'other'|'none'|null, angewandt: {Pfad: id}, fehler, zuletzt}
const FUELLEN = 'mynotes-import-fuellen';   // Haekchen "Bildschirm fuellen" neben dem Import (start.js)

let uhr = null, laeuft = false, nochmal = false, gefragt = 0;
let aktuell = null;           // der laufende Durchgang (Promise), damit jetzt() auf ihn warten kann
let aufgeschoben = false;     // im Editor nicht abgeholt: beim Verlassen des Editors sofort nachholen
const SELTEN = 60000;         // beim Blaettern durch die Ordner hoechstens einmal je Minute fragen

const zugang = () => Sicherung.zugang();
export const eingerichtet = () => Boolean(zugang());

async function standLesen() {
  const s = await S.sitzungLesen(SITZUNG).catch(() => null);
  const st = {geraet: null, empfaenger: null, angewandt: {}, fehler: null, zuletzt: null, ...(s || {})};
  if (!st.geraet) { st.geraet = S.neueId(); await standSchreiben(st); }
  return st;
}
const standSchreiben = s => S.sitzungSchreiben(SITZUNG, s);
const melden = (text = '') => document.dispatchEvent(new CustomEvent('mynotes-eingang', {detail: {text}}));
const pfadSchluessel = pfad => pfad.map(p => p.toLocaleLowerCase('de')).join('/');
const imEditor = () => document.documentElement.classList.contains('im-editor');

async function anfrage(z, geraet, methode, pfad, json) {
  // die Kennung nur an den Eingang: ein NAS ohne ihn laesst den Kopf in /status nicht zu (CORS)
  const kopf = {Authorization: `Bearer ${z.schluessel}`, ...(pfad.startsWith('/inbox') ? {'X-Notes-Device': geraet} : {})};
  if (json) kopf['Content-Type'] = 'application/json';
  try {
    const r = await fetch(`${z.basis}${pfad}`, {method: methode, headers: kopf, body: json ? JSON.stringify(json) : null,
      credentials: 'omit', cache: 'no-store', ...(AbortSignal.timeout ? {signal: AbortSignal.timeout(zeiten.anfrage)} : {})});
    const pdf = (r.headers.get('Content-Type') || '').startsWith('application/pdf');
    let daten = null;
    try { daten = pdf ? await r.arrayBuffer() : await r.json(); } catch (_) { /* leer */ }
    return {ok: r.ok, status: r.status, daten};
  } catch (_) {
    return {ok: false, status: 0, daten: null};
  }
}

const fehlerText = a => (a.status === 0 ? 'Das NAS ist nicht erreichbar.'
  : a.status === 401 ? 'Der Geräte-Code gilt nicht mehr.'
    : a.status === 404 ? 'Das NAS kennt die Lieferungen noch nicht (web/deploy.sh).'
      : (a.daten && a.daten.detail) || `Fehler ${a.status}.`);

// Fuer die Einstellungen: {eingerichtet, unterstuetzt (das NAS kennt den Eingang), empfaenger, fehler, zuletzt}.
// fragen: das NAS fragen (beim Aufklappen), sonst nur der gemerkte Stand
export async function ueberblick({fragen = false} = {}) {
  const s = await standLesen(), z = zugang();
  if (!z) return {eingerichtet: false};
  let unterstuetzt = null;
  if (fragen) {
    const st = await anfrage(z, s.geraet, 'GET', '/status');
    unterstuetzt = st.ok ? Boolean(st.daten && st.daten.inbox) : null;
    if (unterstuetzt) {
      const a = await anfrage(z, s.geraet, 'GET', '/inbox');
      const neu = a.ok ? 'this' : a.status === 409 && a.daten ? a.daten.receiver : s.empfaenger;
      if (neu !== s.empfaenger) { s.empfaenger = neu; await standSchreiben(s); }
    }
  }
  return {eingerichtet: true, unterstuetzt, empfaenger: s.empfaenger, fehler: s.fehler, zuletzt: s.zuletzt};
}

// Dieses Geraet empfaengt (an) oder nicht mehr. -> Text eines Fehlers oder ''
export async function empfangen(an) {
  const z = zugang();
  if (!z) return 'Erst den Geräte-Code einrichten.';
  const s = await standLesen();
  const a = await anfrage(z, s.geraet, 'POST', '/inbox/receiver', {device: s.geraet, receive: an});
  if (!a.ok) return fehlerText(a);
  s.empfaenger = (a.daten && a.daten.receiver) || (an ? 'this' : 'none');
  s.fehler = null;
  await standSchreiben(s);
  melden();
  if (an) planen(zeiten.wechsel);
  return '';
}

export function planen(ms = zeiten.wechsel) {
  clearTimeout(uhr);
  uhr = eingerichtet() ? setTimeout(laufen, ms) : null;
}

async function laufen() {
  uhr = null;
  if (laeuft) { nochmal = true; return; }
  const z = zugang();
  if (!z || navigator.onLine === false) return;
  if (imEditor()) { aufgeschoben = true; return; }
  await durchgang(z);
}

// Ein Durchgang unter der Sperre (nur ein Fenster holt ab). warten: auf die Sperre warten statt auszulassen.
// -> Ergebnis von abarbeiten(), {fehler} bei einer Ausnahme, null wenn ausgelassen
async function durchgang(z, {warten = false} = {}) {
  laeuft = true; nochmal = false;
  let ergebnis = null;
  aktuell = (async () => {
    if (navigator.locks) {
      await navigator.locks.request('mynotes-eingang', warten ? {} : {ifAvailable: true},
        async l => { if (l) ergebnis = await abarbeiten(z); });
    } else ergebnis = await abarbeiten(z);
  })();
  try {
    await aktuell;
  } catch (err) {
    console.warn('Eingang', err);
    ergebnis = {fehler: String((err && err.message) || err)};
  } finally {
    laeuft = false; aktuell = null;
    if (nochmal && !uhr) planen();
  }
  return ergebnis;
}

// Knopf "Vorbereitung syncen": sofort fragen und abholen, auch wenn gerade erst gefragt wurde.
// -> {text, fehler}: was angekommen ist, worauf noch gewartet wird oder warum nichts ging
export async function jetzt() {
  const z = zugang();
  if (!z) return {text: 'Erst den Geräte-Code einrichten.', fehler: true};
  if (navigator.onLine === false) return {text: 'Gerade kein Internet.', fehler: true};
  clearTimeout(uhr); uhr = null;
  while (aktuell) await aktuell.catch(() => {});   // ein laufender Durchgang zuerst; danach frisch fragen
  return beschreiben(await durchgang(z, {warten: true}));
}

function beschreiben(e) {
  if (!e) return {text: 'Gerade holt ein anderes Fenster die Lieferungen ab.', fehler: true};
  if (e.fehler) return {text: e.fehler, fehler: true};
  if (e.empfaenger !== 'this') {
    return {text: e.empfaenger === 'other' ? 'Nicht abgeholt: Ein anderes Gerät hat den Empfang übernommen.'
      : 'Dieses Gerät empfängt keine Lieferungen; erst den Empfang einschalten.', fehler: true};
  }
  const teile = [];
  if (e.texte.length) teile.push(`Angekommen: ${e.texte.join(' · ')}.`);
  if (e.offen.length) teile.push(...e.offen, 'Neuer Versuch in einer Minute.');
  if (e.aufgeschoben) teile.push('Ein Dokument ist offen; der Rest kommt nach dem Schließen des Editors.');
  if (!teile.length) teile.push('Nichts Neues.');
  return {text: teile.join(' '), fehler: e.offen.length > 0};
}

// -> {empfaenger, texte: [angekommen], offen: [worauf gewartet wird], aufgeschoben} oder {fehler}
async function abarbeiten(z) {
  const s = await standLesen();
  if (s.empfaenger !== 'this') return {empfaenger: s.empfaenger};
  gefragt = Date.now();
  aufgeschoben = false;
  const a = await anfrage(z, s.geraet, 'GET', '/inbox');
  if (a.status === 409) {                          // ein anderes Geraet hat uebernommen
    s.empfaenger = (a.daten && a.daten.receiver) || 'other';
    await standSchreiben(s);
    melden();
    return {empfaenger: s.empfaenger};
  }
  if (!a.ok || !a.daten || !Array.isArray(a.daten.ordner)) {
    s.fehler = fehlerText(a);
    await standSchreiben(s);
    planen(zeiten.fehler);
    return {fehler: s.fehler};
  }
  const texte = [], offen = [];
  let warten = false;
  for (const e of a.daten.ordner) {
    if (imEditor()) { aufgeschoben = true; break; }   // inzwischen ein Dokument geoeffnet: beim Verlassen weiter
    const schluessel = pfadSchluessel(e.pfad);
    if (s.angewandt[schluessel] === e.id) continue;
    if (!e.bereit) {                               // Drive hat noch nicht alles aufs NAS gebracht
      offen.push(`${e.pfad.join('/')}: noch nicht vollständig auf dem NAS (Drive lädt noch hoch).`);
      warten = true;
      continue;
    }
    let text;
    try { text = await anwenden(z, s, e); }
    catch (err) {
      s.fehler = `${e.pfad.join('/')}: ${err.message || err}`;
      await standSchreiben(s);
      offen.push(s.fehler);
      warten = true;
      continue;
    }
    if (text === null) { offen.push(s.fehler); warten = true; continue; }
    s.angewandt[schluessel] = e.id;
    Object.assign(s, {fehler: null, zuletzt: Date.now()});
    await standSchreiben(s);
    await anfrage(z, s.geraet, 'POST', '/inbox/done', {id: e.id});
    if (text) texte.push(text);
  }
  if (texte.length) melden(`Aus stundenVorbereiten: ${texte.join(' · ')}`);
  if (warten) planen(zeiten.fehler);
  return {empfaenger: 'this', texte, offen, aufgeschoben};
}

// Ordner zum Pfad (Namen von aussen nach innen), fehlende werden angelegt. -> id
async function ordnerZu(pfad) {
  let eltern = null;
  for (const name of pfad) {
    const alle = await S.ordnerAlle();
    const da = alle.find(o => o.eltern === eltern && gleich(o.name, name));
    eltern = da ? da.id : (await S.ordnerAnlegen(name, eltern)).id;
  }
  return eltern;
}

async function sha256(daten) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
}

// Eine Lieferung in ihren Ordner. -> Text fuer die Meldung ('' wenn sich nichts aenderte) oder null (wartet auf die
// Sicherung); Fehler mit lesbarer Meldung
async function anwenden(z, s, e) {
  const ziel = await ordnerZu(e.pfad), name = e.pfad[e.pfad.length - 1];
  const neu = new Set(e.dateien.map(f => f.sha256));
  let doks = await S.dokumenteIn(ziel);
  const wegDoks = () => (e.leeren ? doks.filter(d => d.eingang && !d.eingang.behalten && !neu.has(d.eingang.sha256)) : []);
  // erst loeschen, wenn der letzte Stand auf dem NAS liegt (von dort erntet stundenVorbereiten ihn)
  if (Sicherung.eingerichtet()) {
    const offen = async () => { const o = await S.ordnerAlle(); return wegDoks().some(d => Sicherung.ausstehend(d, o)); };
    if (await offen()) {
      await Sicherung.jetzt();
      doks = await S.dokumenteIn(ziel);
      if (await offen()) {
        s.fehler = `${e.pfad.join('/')}: wartet, bis die alten Dokumente gesichert sind.`;
        await standSchreiben(s);
        return null;
      }
    }
  }
  let fuellen = true;
  try { fuellen = localStorage.getItem(FUELLEN) !== 'aus'; } catch (_) { /* egal */ }
  let dazu = 0;
  for (const f of e.dateien) {
    const eingang = {sha256: f.sha256, name: f.name, herkunft: f.herkunft, behalten: !!f.behalten};
    const da = doks.find(d => (d.eingang && d.eingang.sha256 === f.sha256) || d.quelle === f.sha256 || d.datei === f.sha256);
    if (da) {                                     // bleibt mit seinen Notizen; Geliefertes bekommt die neue Stunde
      if (da.eingang && JSON.stringify(da.eingang) !== JSON.stringify(eingang)) await S.dokumentAendern(da.id, {eingang});
      continue;
    }
    const a = await anfrage(z, s.geraet, 'GET', `/inbox/files/${f.sha256}`);
    if (!a.ok || !(a.daten instanceof ArrayBuffer)) throw new Error(`${f.name}: ${fehlerText(a)}`);
    if (await sha256(a.daten) !== f.sha256) throw new Error(`${f.name}: kam nicht vollständig an.`);
    await importieren(new File([a.daten], f.name, {type: 'application/pdf'}), ziel, {fuellen, titel: f.titel, eingang});
    dazu++;
  }
  const weg = wegDoks();
  for (const d of weg) await S.dokumentLoeschen(d.id);
  if (!dazu && !weg.length) return '';
  return `${name} – ${[dazu && `${dazu} neu`, weg.length && `${weg.length} entfernt`].filter(Boolean).join(', ')}`;
}

// Einmal nach DOMContentLoaded (app.js)
export function start() {
  document.addEventListener('tafel-geraetecode', () => planen(zeiten.wechsel));
  addEventListener('hashchange', () => {          // zurueck aus dem Editor immer, sonst selten
    if (uhr || aufgeschoben || nochmal || Date.now() - gefragt > SELTEN) planen(zeiten.wechsel);
  });
  addEventListener('online', () => planen(zeiten.wechsel));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') planen(zeiten.wechsel); });
  planen(zeiten.start);
}
