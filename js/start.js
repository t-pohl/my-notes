// Startseite von myNotes: Ordner und Dokumente als Kacheln (Aussehen aus stil.css wie die Schul-Websites),
// Krumenpfad, ueber den Kacheln eine Zeile kleiner Symbol-Knoepfe (Name im title und aria-label): "PDF importieren"
// (auch per Ziehen), "Bildschirm fuellen", "Neue Notiz" (leere karierte Notiz, A4 hoch), "Neuer Ordner", "Auswählen",
// "Vorbereitung syncen", rechts Kacheln|Liste. Je Kachel ein Menue: Umbenennen, Verschieben, Loeschen.
// "Letztes Dokument" (Uhr-Symbol und Titel) steht rechts neben der Ueberschrift.
// "Bildschirm fuellen" (dok.fuellen, seiten.js): Haekchen neben dem Import fuer neue PDFs (voreingestellt an, gemerkt in
// localStorage), je PDF-Dokument im Menue der Kachel umschaltbar.
// Seitenleiste links (im Editor nicht, die Startseite ist dann weg): "Home" (oberste Ebene), darunter die Favoriten
// (ordner.favorit, je Ordner im Menue der Kachel an/aus; alphabetisch, ein Tipp oeffnet den Ordner), unten
// "Einstellungen" (eigene Seite #/einstellungen statt der Kacheln). Der kleine Knopf oben rechts klappt sie zu einer
// schmalen Leiste ein (nur Symbole, bei Favoriten darunter die ersten vier Zeichen) und wieder aus (gemerkt in
// localStorage).
// "Vorbereitung syncen" (Symbol-Knopf nach "Auswählen", nur auf dem Geraet, das die Lieferungen von stundenVorbereiten
// empfaengt, eingang.js): holt sie sofort (das Symbol dreht sich solange) und sagt in der Meldungszeile, was dabei
// herauskam.
// Farbe (ordner.farbe, farben.js): je Ordner im Menue der Kachel ("Farbe …": Vorgaben, Farbwaehler, Hexcode); faerbt
// die Kacheln des Ordners, seiner Unterordner (ohne eigene Farbe) und ihrer Dokumente und die Eintraege der Seitenleiste.
// Auswahl (wie Goodnotes): eine Kachel mit zwei Fingern halten oder "Auswählen" - dann waehlt ein Tipp Kacheln an und ab,
// die Leiste oben verschiebt oder loescht alle gewaehlten auf einmal; "Fertig", Escape oder ein anderer Ordner beendet.
// Ansicht Kacheln oder Liste (Knoepfe neben "Letztes Dokument", gemerkt in localStorage): dasselbe Markup, die Klasse
// .liste an .kacheln macht in app.css Zeilen daraus (Ordnersymbol bzw. kleine Vorschau, Titel, Angaben, ⋯).
// Welche Ansicht gilt, entscheidet app.js (Routen); hier zeigen(ordner).
import * as S from './speicher.js';
import {importieren, SchonDa} from './import.js';
import {speicherStand, dauerhaftErbitten} from './offline.js';
import {sortierer, gleich, freierTitel} from './namen.js';
import * as Sicherung from './sicherung.js';
import * as Eingang from './eingang.js';
import {A4} from './seiten.js';
import {mitStiftOeffnen} from './editor.js';
import {FARBEN, hexLesen, farbQuelle, farbeVon, variablen} from './farben.js';

const $ = sel => document.querySelector(sel);
const kacheln = $('.kacheln'), krumen = $('.krumen'), titel = $('.ordner-titel'), leer = $('.leer');
const meldungZeile = $('.start-meldung'), speicherZeile = $('.speicher-status');
const leiste = $('.seitenleiste'), favoritenListe = $('.favoriten-liste');
const dateien = $('.dateien'), einstellungen = $('.einstellungen'), letztes = $('.letztes-dokument');
const WURZEL = 'Home', NAME_MAX = 120, SICHER_MS = 4000, NOTIZ = 'Notiz';
let ordner = null;            // aktueller Ordner (id) oder null
let einstellungenAn = false;  // statt der Kacheln die Einstellungen (#/einstellungen)
let zeichnung = 0;            // laufende Nummer: nur die juengste Darstellung schreibt ins DOM
let bildUrls = [];            // Vorschau-URLs der gezeigten Kacheln (beim Neuzeichnen freigeben)

const e = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const zahl = (n, eins, mehr) => `${n} ${n === 1 ? eins : mehr}`;
const datum = ms => new Date(ms).toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric'});
// Klasse und Stil einer gefaerbten Kachel oder Zeile (farbe: '#rrggbb' oder null)
const faerbung = farbe => (farbe ? {klasse: ' gefaerbt', stil: ` style="${variablen(farbe)}"`} : {klasse: '', stil: ''});

export const ordnerHref = id => (id ? `#/ordner/${encodeURIComponent(id)}` : '#/');

// Ordner id (null: oberste Ebene) zeigen
export async function zeigen(id) {
  auswahlBeenden();
  ordner = id;
  seiteWaehlen(false);
  await Promise.all([zeichnen(), letztesAnzeigen(), syncAnzeigen()]);
  speicherAnzeigen();
}

// Die Einstellungen zeigen (Kacheln, Knoepfe und Krumen weg)
export async function einstellungenZeigen() {
  auswahlBeenden();
  menueZu();
  ordner = null;
  seiteWaehlen(true);
  await zeichnen();
  speicherAnzeigen();
}

function seiteWaehlen(an) {
  einstellungenAn = an;
  dateien.hidden = an;
  einstellungen.hidden = !an;
  if (an) {
    krumen.hidden = letztes.hidden = true;
    titel.textContent = 'Einstellungen';
    document.title = 'Einstellungen · myNotes';
  }
  for (const a of leiste.querySelectorAll('.leiste-eintrag')) a.removeAttribute('aria-current');
  if (an) leiste.querySelector('.leiste-einstellungen').setAttribute('aria-current', 'page');
}

// "Vorbereitung syncen": nur, solange dieses Geraet die Lieferungen empfaengt (der gemerkte Stand, ohne das NAS zu
// fragen; antwortet es spaeter "ein anderes", meldet eingang.js das und der Knopf verschwindet)
const syncKnopf = $('.eingang-jetzt');
async function syncAnzeigen() {
  const u = await Eingang.ueberblick().catch(() => null);
  syncKnopf.hidden = !(u && u.eingerichtet && u.empfaenger === 'this');
}
syncKnopf.addEventListener('click', async () => {
  syncKnopf.disabled = true;
  syncKnopf.classList.add('laeuft');
  syncKnopf.setAttribute('aria-busy', 'true');
  melden('');
  let e;
  try { e = await Eingang.jetzt(); }
  catch (err) { e = {text: String((err && err.message) || err), fehler: true}; }
  finally { syncKnopf.disabled = false; syncKnopf.classList.remove('laeuft'); syncKnopf.removeAttribute('aria-busy'); }
  melden(e.text, e.fehler);
  syncAnzeigen().catch(() => {});
});
document.addEventListener('tafel-geraetecode', () => { syncAnzeigen().catch(() => {}); });

// "Letztes Dokument": zurueck in den Reiter, der im Editor zuletzt aktiv war (Sitzung 'editor', editor.js),
// auf der Seite, auf der er stand. Nur, wenn es das Dokument noch gibt (und nicht in den Einstellungen).
async function letztesAnzeigen() {
  const s = await S.sitzungLesen('editor').catch(() => null);
  const offen = (s && s.offen) || [];
  const id = (s && s.aktiv) || (offen.length ? offen[offen.length - 1].id : null);
  const dok = id ? await S.dokumentHolen(id).catch(() => null) : null;
  letztes.hidden = !dok || einstellungenAn;
  if (!dok) { letztes.removeAttribute('href'); return; }
  letztes.href = `#/dok/${encodeURIComponent(dok.id)}`;
  letztes.title = `Letztes Dokument: „${dok.titel}“ öffnen`;
  letztes.setAttribute('aria-label', `Letztes Dokument: ${dok.titel}`);
  letztes.querySelector('.letztes-titel').textContent = dok.titel;
}

/* ------------------------------------------------------------ Darstellung */

async function zeichnen() {
  const nr = ++zeichnung;
  const [alle, doks] = await Promise.all([S.ordnerAlle(), S.dokumenteAlle()]);
  if (nr !== zeichnung) return;
  const hier = ordner && alle.find(o => o.id === ordner);
  if (ordner && !hier) {                    // geloescht oder alter Link
    history.replaceState(null, '', '#/');
    ordner = null;
    return zeichnen();
  }
  favoritenZeichnen(alle);
  if (einstellungenAn) return;
  // Krumen: Home > ... > aktueller Ordner
  const pfad = [];
  for (let o = hier; o; o = alle.find(x => x.id === o.eltern)) pfad.unshift(o);
  krumen.innerHTML = pfad.length ? [`<a href="#/">${e(WURZEL)}</a>`, ...pfad.slice(0, -1).map(o =>
    `<a href="${ordnerHref(o.id)}">${e(o.name)}</a>`), `<span>${e(hier.name)}</span>`].join(' <span class="trenner">›</span> ') : '';
  krumen.hidden = !pfad.length;
  titel.textContent = hier ? hier.name : WURZEL;
  document.title = hier ? `${hier.name} · myNotes` : 'myNotes';
  const home = leiste.querySelector('.leiste-home');
  if (hier) home.removeAttribute('aria-current'); else home.setAttribute('aria-current', 'page');

  const unter = alle.filter(o => o.eltern === ordner).sort((a, b) => sortierer.compare(a.name, b.name));
  const dokHier = doks.filter(d => d.ordner === ordner).sort((a, b) => sortierer.compare(a.titel, b.titel));
  bildUrls.forEach(u => URL.revokeObjectURL(u));
  bildUrls = [];
  const html = [];
  for (const o of unter) {
    const nO = alle.filter(x => x.eltern === o.id).length, nD = doks.filter(d => d.ordner === o.id).length;
    const sub = [nO && zahl(nO, 'Ordner', 'Ordner'), zahl(nD, 'Dokument', 'Dokumente')].filter(Boolean).join(' · ');
    const f = faerbung(farbeVon(alle, o.id));
    html.push(huelle('ordner', o.id, o.name, {klasse: 'favorit-umschalten', text: 'Favorit', an: !!o.favorit}, `<a class="stufen-kachel ordner-kachel${f.klasse}"${f.stil} href="${ordnerHref(o.id)}">
        <span class="liste-symbol">${ORDNER_BILD}</span><span class="stufen-kachel-titel">${e(o.name)}</span><span class="stufen-kachel-sub">${sub}</span></a>`));
  }
  const fDok = faerbung(farbeVon(alle, ordner));       // alle Dokumente hier liegen im selben Ordner
  for (const d of dokHier) {
    const url = d.vorschau ? URL.createObjectURL(new Blob([d.vorschau], {type: 'image/jpeg'})) : '';
    if (url) bildUrls.push(url);
    const schalter = d.quelle ? {klasse: 'fuellen-umschalten', text: 'Bildschirm füllen', an: !!d.fuellen} : null;
    html.push(huelle('dok', d.id, d.titel, schalter, `<a class="feld-kachel dok-kachel${fDok.klasse}"${fDok.stil} href="#/dok/${encodeURIComponent(d.id)}">
        <span class="dok-vorschau${url || (d.quelle && d.seiten[0].art !== 'neu') ? '' : ' dok-vorschau-kariert'}"${url ? ` style="background-image: url('${url}')"` : ''}></span>
        <span class="dok-text"><span class="feld-kachel-titel">${e(d.titel)}</span>
        <span class="feld-kachel-text">${zahl(d.seiten.length, 'Seite', 'Seiten')} · ${datum(d.geaendert)}</span>
        ${markeHtml(d, alle)}</span></a>`));
  }
  kacheln.innerHTML = html.join('\n');
  leer.hidden = html.length > 0;
  auswahlKnopf.hidden = ansichtWahl.hidden = !html.length;
  auswahlZeigen();
}

// Stand der NAS-Sicherung je Dokument (nur mit Geraete-Code), nach jedem Schritt der Sicherung neu
function markeHtml(d, alle) {
  const [z, text] = Sicherung.marke(d, alle);
  return `<span class="sicherung-marke" data-zustand="${z}"${text ? '' : ' hidden'}>${e(text)}</span>`;
}
async function markenAktualisieren() {
  if (document.documentElement.classList.contains('im-editor')) return;
  const [alle, doks] = await Promise.all([S.ordnerAlle(), S.dokumenteAlle()]);
  for (const d of doks) {
    const m = kacheln.querySelector(`.kachel-huelle[data-art="dok"][data-id="${CSS.escape(d.id)}"] .sicherung-marke`);
    if (!m) continue;
    const [z, text] = Sicherung.marke(d, alle);
    m.dataset.zustand = z; m.textContent = text; m.hidden = !text;
  }
}
document.addEventListener('mynotes-sicherung', () => { markenAktualisieren().catch(() => {}); });
// Reiter eines geloeschten Dokuments geschlossen (editor.js): "Letztes Dokument" auffrischen
document.addEventListener('mynotes-reiter', () => { letztesAnzeigen().catch(() => {}); });
// Lieferungen von stundenVorbereiten (eingang.js): melden, was kam, und neu zeichnen (nur auf der Startseite);
// auch, wenn ein anderes Geraet den Empfang uebernommen hat ("Vorbereitung syncen" verschwindet dann)
document.addEventListener('mynotes-eingang', ev => {
  if (document.documentElement.classList.contains('im-editor')) return;
  if (ev.detail && ev.detail.text) melden(ev.detail.text);
  zeichnen().catch(() => {});
  syncAnzeigen().catch(() => {});
});

// Favoriten in der Seitenleiste: alle Ordner mit favorit, alphabetisch; der aktuelle Ordner ist markiert. Gibt es zwei
// Favoriten mit demselben Namen, steht darunter, in welchem Ordner sie liegen. Eingeklappt zeigt die Leiste statt des
// Namens nur seine ersten vier Zeichen (.favorit-kurz; der ganze Name bleibt fuer Vorleser und im title).
const ORDNER_BILD = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
function favoritenZeichnen(alle) {
  const ortVon = o => { const el = alle.find(x => x.id === o.eltern); return el ? el.name : WURZEL; };
  const favs = alle.filter(o => o.favorit)
    .sort((a, b) => sortierer.compare(a.name, b.name) || sortierer.compare(ortVon(a), ortVon(b)));
  favoritenListe.hidden = !favs.length;
  favoritenListe.innerHTML = favs.map(o => {
    const doppelt = favs.some(x => x !== o && gleich(x.name, o.name));
    const ort = doppelt ? `<span class="favorit-ort">in ${e(ortVon(o))}</span>` : '';
    const f = faerbung(farbeVon(alle, o.id));
    const kurz = [...o.name].slice(0, 4).join('');
    return `<li><a class="favorit${f.klasse}"${f.stil} href="${ordnerHref(o.id)}" title="${e(o.name)}${doppelt ? ` (in ${e(ortVon(o))})` : ''}"${o.id === ordner && !einstellungenAn ? ' aria-current="page"' : ''}>${ORDNER_BILD}
      <span class="favorit-kurz" aria-hidden="true">${e(kurz)}</span><span class="favorit-text"><span class="favorit-name">${e(o.name)}</span>${ort}</span></a></li>`;
  }).join('');
}

// schalter: Eintrag mit Haekchen im Menue ({klasse, text, an}: Ordner "Favorit", Dokument mit PDF "Bildschirm
// füllen") oder null (keiner)
function huelle(art, id, name, schalter, kachel) {
  return `<div class="kachel-huelle" data-art="${art}" data-id="${e(id)}">${kachel}
      <button type="button" class="kachel-menue-knopf" aria-haspopup="true" aria-expanded="false"
        aria-label="Optionen für „${e(name)}“">⋯</button>
      <div class="kachel-menue" role="menu" hidden>
        <button type="button" role="menuitem" class="umbenennen">Umbenennen</button>
        <button type="button" role="menuitem" class="verschieben">Verschieben …</button>
        ${art === 'ordner' ? '<button type="button" role="menuitem" class="farbe-waehlen">Farbe …</button>' : ''}
        ${schalter ? `<button type="button" role="menuitemcheckbox" class="schalter ${schalter.klasse}"
          aria-checked="${schalter.an}">${e(schalter.text)}</button>` : ''}
        <button type="button" role="menuitem" class="loeschen">Löschen</button>
      </div></div>`;
}

export function melden(text, fehler = false) {
  meldungZeile.hidden = !text;
  meldungZeile.textContent = text || '';
  meldungZeile.classList.toggle('fehler', fehler);
}

// Dauerhaft ja/nein (Browser) und was die Dokumente belegen (selbst gezaehlt: die Zahl des Browsers sinkt nach dem
// Loeschen erst viel spaeter)
async function speicherAnzeigen() {
  const [s, belegt] = await Promise.all([speicherStand(), S.belegung().catch(() => null)]);
  const groesse = b => (b > 0 && b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB`
    : `${(b / 1e6).toLocaleString('de-DE', {maximumFractionDigits: b < 1e7 ? 1 : 0})} MB`);
  speicherZeile.textContent = [s.dauerhaft === true ? 'Speicher dauerhaft ✓'
    : s.dauerhaft === false ? 'Speicher nicht dauerhaft: Bei Platzmangel darf der Browser Dokumente löschen – wichtige als PDF exportieren.'
      : '', belegt !== null && `Dokumente: ${groesse(belegt)}`].filter(Boolean).join(' · ');
}

/* ------------------------------------------------------------ Menue je Kachel */

let offenesMenue = null;
function menueZu() {
  if (!offenesMenue) return;
  offenesMenue.hidden = true;
  offenesMenue.previousElementSibling.setAttribute('aria-expanded', 'false');
  const l = offenesMenue.querySelector('.loeschen');
  l.classList.remove('sicher');
  l.textContent = 'Löschen';
  offenesMenue = null;
}

kacheln.addEventListener('click', async ev => {
  const h = ev.target.closest('.kachel-huelle');
  if (!h) return;
  const knopf = ev.target.closest('button');
  if (!knopf) return;
  const {art, id} = h.dataset, menue = h.querySelector('.kachel-menue');
  if (knopf.classList.contains('kachel-menue-knopf')) {
    const war = offenesMenue === menue;
    menueZu();
    if (!war) {
      menue.hidden = false;
      knopf.setAttribute('aria-expanded', 'true');
      offenesMenue = menue;
      menue.querySelector('button').focus();
    }
    return;
  }
  try {
    if (knopf.classList.contains('umbenennen')) { menueZu(); await umbenennen(art, id); }
    else if (knopf.classList.contains('verschieben')) { menueZu(); await verschieben(art, id); }
    else if (knopf.classList.contains('farbe-waehlen')) { menueZu(); await farbeWaehlen(id); }
    else if (knopf.classList.contains('fuellen-umschalten')) { menueZu(); await fuellenUmschalten(id, knopf); }
    else if (knopf.classList.contains('favorit-umschalten')) { menueZu(); await favoritUmschalten(id); }
    else if (knopf.classList.contains('loeschen')) await loeschen(art, id, knopf);
  } catch (err) {
    melden(err.message || String(err), true);
  }
});
document.addEventListener('click', ev => {
  if (offenesMenue && !ev.target.closest('.kachel-huelle .kachel-menue, .kachel-menue-knopf')) menueZu();
});
document.addEventListener('keydown', ev => {
  if (ev.key !== 'Escape') return;
  if (!offenesMenue && !document.querySelector('.ordner-wahl')) auswahlBeenden();   // ein Fenster schliesst zuerst
  menueZu();
});

// Loeschen braucht zwei Tipps (erster: rot "Wirklich löschen?"), wie "Notizen löschen" bei den Websites
async function loeschen(art, id, knopf) {
  if (!knopf.classList.contains('sicher')) {
    let text = 'Wirklich löschen?';
    if (art === 'ordner') {
      const [alle, doks] = await Promise.all([S.ordnerAlle(), S.dokumenteAlle()]);
      const ids = [id, ...S.unterordner(alle, id).map(o => o.id)];
      const n = doks.filter(d => ids.includes(d.ordner)).length;
      if (n || ids.length > 1) text = `Mit Inhalt löschen (${zahl(n, 'Dokument', 'Dokumente')})?`;
    }
    knopf.classList.add('sicher');
    knopf.textContent = text;
    setTimeout(() => { if (knopf.isConnected && knopf.classList.contains('sicher')) { knopf.classList.remove('sicher'); knopf.textContent = 'Löschen'; } }, SICHER_MS);
    return;
  }
  menueZu();
  if (art === 'ordner') await S.ordnerLoeschen(id);
  else await S.dokumentLoeschen(id);
  melden('Gelöscht.');
  await zeichnen();
  speicherAnzeigen();
}

/* ------------------------------------------------------------ Dialoge (Name, Ordnerwahl) */

// Kleines Fenster ueber der Seite. inhalt: HTML; aufbauen(fenster, schliessen) haengt die Knoepfe an.
// -> Promise, das mit dem Wert aus schliessen(wert) erfuellt wird (Abbrechen, Escape, Tipp daneben: null)
function fenster(inhalt, aufbauen) {
  return new Promise(ok => {
    const huelle = document.createElement('div');
    huelle.className = 'ordner-wahl';
    huelle.innerHTML = `<div role="dialog" aria-modal="true">${inhalt}</div>`;
    const zu = wert => { huelle.remove(); document.removeEventListener('keydown', taste); ok(wert); };
    const taste = ev => { if (ev.key === 'Escape') zu(null); };
    huelle.addEventListener('click', ev => { if (ev.target === huelle) zu(null); });
    document.addEventListener('keydown', taste);
    document.body.appendChild(huelle);
    aufbauen(huelle.firstElementChild, zu);
  });
}

// Name erfragen; pruefen(name) (async) wirft bei unzulaessigem Namen: Meldung im Fenster, es bleibt offen
function nameFragen(ueberschrift, wert, knopf, pruefen = async () => {}) {
  return fenster(`<h2>${e(ueberschrift)}</h2><form class="name-form"><input class="name-feld" type="text"
      maxlength="${NAME_MAX}" required value="${e(wert)}" autocomplete="off" enterkeyhint="done">
      <p class="name-fehler" role="alert" hidden></p>
      <div class="fenster-knoepfe"><button type="button" class="knopf abbrechen">Abbrechen</button>
      <button type="submit" class="knopf knopf-haupt">${e(knopf)}</button></div></form>`, (f, zu) => {
    const feld = f.querySelector('.name-feld'), fehler = f.querySelector('.name-fehler');
    f.querySelector('.abbrechen').addEventListener('click', () => zu(null));
    feld.addEventListener('input', () => { fehler.hidden = true; });
    f.querySelector('form').addEventListener('submit', async ev => {
      ev.preventDefault();
      const name = feld.value.trim();
      if (!name) return;
      try { await pruefen(name); zu(name); }
      catch (err) { fehler.textContent = err.message || String(err); fehler.hidden = false; feld.focus(); }
    });
    feld.focus();
    feld.select();
  });
}

// Je Ordner jeden Ordnernamen und jeden Dokumenttitel nur einmal (Gross/klein egal). wo: Ordner, in dem der Name
// frei sein muss (id | null); ausser: das Ding selbst (Umbenennen). Wirft mit lesbarer Meldung, wenn vergeben.
async function nameFrei(art, name, wo, ausser = null) {
  const da = art === 'ordner'
    ? (await S.ordnerAlle()).find(o => o.eltern === wo && o.id !== ausser && gleich(o.name, name))
    : (await S.dokumenteIn(wo)).find(d => d.id !== ausser && gleich(d.titel, name));
  if (!da) return;
  const was = art === 'ordner' ? `einen Ordner „${da.name}“` : `ein Dokument „${da.titel}“`;
  if (wo === ordner) throw new Error(`${was[0].toUpperCase()}${was.slice(1)} gibt es hier schon.`);
  const ziel = wo ? (await S.ordnerHolen(wo)).name : WURZEL;
  throw new Error(`In „${ziel}“ gibt es schon ${was}.`);
}

async function neuerOrdner() {
  const hier = ordner;
  const name = await nameFragen('Neuer Ordner', '', 'Anlegen', n => nameFrei('ordner', n, hier));
  if (!name) return;
  await S.ordnerAnlegen(name, hier);
  melden('');
  await zeichnen();
}

// Leere Notiz ohne PDF: eine karierte Seite A4 hoch (Plus-Seite, waechst nach unten), Name erfragt (vorbelegt
// "Notiz", im Ordner frei), dann gleich im Editor mit Stift an
async function neueNotiz() {
  const hier = ordner;
  const vorschlag = freierTitel(NOTIZ, (await S.dokumenteIn(hier)).map(d => d.titel));
  const titel = await nameFragen('Neue Notiz', vorschlag, 'Anlegen', n => nameFrei('dok', n, hier));
  if (!titel) return;
  const jetzt = Date.now();
  const dok = {id: S.neueId(), titel, ordner: hier, erstellt: jetzt, geaendert: jetzt, quelle: null, bytes: 0,
    seiten: [{id: S.neueId(), art: 'neu', vorlage: 'kariert', w: A4.w, h: A4.h}], vorschau: null, gesichert: null};
  await S.dokumentAnlegen(dok, null);
  melden('');
  mitStiftOeffnen(dok.id);
  location.hash = `#/dok/${encodeURIComponent(dok.id)}`;
  dauerhaftErbitten().catch(() => {});
}

async function umbenennen(art, id) {
  const ding = art === 'ordner' ? await S.ordnerHolen(id) : await S.dokumentHolen(id);
  if (!ding) return zeichnen();
  const alt = art === 'ordner' ? ding.name : ding.titel;
  const name = await nameFragen(art === 'ordner' ? 'Ordner umbenennen' : 'Dokument umbenennen', alt, 'Umbenennen',
    n => nameFrei(art, n, art === 'ordner' ? ding.eltern : ding.ordner, id));
  if (!name || name === alt) return;
  if (art === 'ordner') await S.ordnerAendern(id, {name});
  else await S.dokumentAendern(id, {titel: name});
  melden('');
  await zeichnen();
}

// Ordnerbaum zum Verschieben; ein Ordner kann nicht in sich selbst oder einen seiner Unterordner
async function verschieben(art, id) {
  const alle = await S.ordnerAlle(), ding = art === 'ordner' ? alle.find(o => o.id === id) : await S.dokumentHolen(id);
  if (!ding) return zeichnen();
  const jetzt = art === 'ordner' ? ding.eltern : ding.ordner;
  const gesperrt = new Set(art === 'ordner' ? [id, ...S.unterordner(alle, id).map(o => o.id)] : []);
  const name = art === 'ordner' ? ding.name : ding.titel;
  const ziel = await zielWaehlen(`„${name}“ verschieben nach`, alle, jetzt, gesperrt);
  if (!ziel) return;
  await nameFrei(art, name, ziel.id, id);
  if (art === 'ordner') await S.ordnerAendern(id, {eltern: ziel.id});
  else await S.dokumentAendern(id, {ordner: ziel.id});
  melden(`„${name}“ verschoben nach „${zielName(alle, ziel.id)}“.`);
  await zeichnen();
}
const zielName = (alle, id) => (id ? alle.find(o => o.id === id).name : WURZEL);

// Fenster mit dem Ordnerbaum (alle: Liste aller Ordner); jetzt (dort liegt es schon) und gesperrt (Set) sind nicht
// waehlbar. -> {id} (null: oberste Ebene) oder null (abgebrochen)
function zielWaehlen(ueberschrift, alle, jetzt, gesperrt) {
  const zeilen = [];
  const ast = (eltern, tiefe) => {
    for (const o of alle.filter(x => x.eltern === eltern).sort((a, b) => sortierer.compare(a.name, b.name))) {
      zeilen.push({id: o.id, name: o.name, tiefe});
      ast(o.id, tiefe + 1);
    }
  };
  ast(null, 1);
  const liste = [{id: null, name: WURZEL, tiefe: 0}, ...zeilen].map(z => `<li><button type="button" data-ziel="${e(z.id ?? '')}"
      style="padding-left: ${.6 + z.tiefe * 1.2}rem"${z.id === jetzt || gesperrt.has(z.id) ? ' disabled' : ''}>📁 ${e(z.name)}</button></li>`);
  return fenster(`<h2>${e(ueberschrift)}</h2><ul>${liste.join('')}</ul>
      <div class="fenster-knoepfe"><button type="button" class="knopf abbrechen">Abbrechen</button></div>`, (f, zu) => {
    f.querySelector('.abbrechen').addEventListener('click', () => zu(null));
    for (const b of f.querySelectorAll('[data-ziel]')) b.addEventListener('click', () => zu({id: b.dataset.ziel || null}));
  });
}

// "Bildschirm füllen" eines Dokuments an/aus (der Export bleibt gleich: kein neuer Stand, keine neue Sicherung)
async function fuellenUmschalten(id, knopf) {
  const dok = await S.dokumentHolen(id);
  if (!dok) return zeichnen();
  const an = !dok.fuellen;
  await S.dokumentAendern(id, {fuellen: an});
  knopf.setAttribute('aria-checked', String(an));
  melden(`„${dok.titel}“: Bildschirm füllen ${an ? 'an' : 'aus'}.`);
}

// Ordner als Favorit an/aus: Seitenleiste und Haekchen im Menue neu
async function favoritUmschalten(id) {
  const o = await S.ordnerHolen(id);
  if (!o) return zeichnen();
  const an = !o.favorit;
  await S.ordnerAendern(id, {favorit: an});
  melden(an ? `„${o.name}“ steht jetzt in den Favoriten.` : `„${o.name}“ ist kein Favorit mehr.`);
  await zeichnen();
}

// Farbe eines Ordners: vorgegebene Farben (wie die Stiftfarben), "Keine eigene Farbe" (dann die des Ordners darueber),
// Farbwaehler und Hexcode (#abc oder #aabbcc, auch ohne #). Gewaehlt wird im Fenster, "Übernehmen" speichert. Oben
// eine Probe (Ordner-Kachel im Kleinen). Wie Favorit: keine neue NAS-Sicherung.
async function farbeWaehlen(id) {
  const alle = await S.ordnerAlle(), o = alle.find(x => x.id === id);
  if (!o) return zeichnen();
  const von = o.eltern ? farbQuelle(alle, o.eltern) : null, geerbt = von && hexLesen(von.farbe);
  const eigen = hexLesen(o.farbe);
  const kreise = [['Keine eigene Farbe', ''], ...FARBEN].map(([name, wert]) => `<button type="button" class="farb-kreis${wert ? '' : ' farb-keine'}"
      data-farbe="${wert}" title="${e(name)}" aria-label="${e(name)}" aria-pressed="false"${wert ? ` style="--farbe: ${wert}"` : ''}></button>`).join('');
  const ergebnis = await fenster(`<h2>Farbe für „${e(o.name)}“</h2><form class="farb-form">
      <div class="farb-probe"><span></span></div>
      <div class="farb-kreise" role="group" aria-label="Vorgegebene Farben">${kreise}</div>
      <div class="farb-eigen"><label for="farb-waehler">Eigene Farbe</label>
        <input id="farb-waehler" class="farb-waehler" type="color" value="${eigen || geerbt || FARBEN[1][1]}" aria-label="Farbwähler">
        <input class="hex-feld" type="text" maxlength="7" placeholder="#2563eb" autocomplete="off" autocapitalize="off"
          spellcheck="false" enterkeyhint="done" aria-label="Hexcode" value="${eigen || ''}"></div>
      <p class="farb-hinweis">${geerbt ? `Ohne eigene Farbe hat der Ordner die Farbe von „${e(von.name)}“.` : 'Ohne eigene Farbe bleibt der Ordner ungefärbt.'}</p>
      <p class="name-fehler" role="alert" hidden></p>
      <div class="fenster-knoepfe"><button type="button" class="knopf abbrechen">Abbrechen</button>
      <button type="submit" class="knopf knopf-haupt">Übernehmen</button></div></form>`, (f, zu) => {
    const waehler = f.querySelector('.farb-waehler'), feld = f.querySelector('.hex-feld');
    const fehler = f.querySelector('.name-fehler'), probe = f.querySelector('.farb-probe');
    probe.firstElementChild.textContent = o.name;
    let wahl = eigen;                       // '#rrggbb' oder null (keine eigene Farbe)
    const zeigen = () => {
      const sichtbar = wahl || geerbt;
      probe.classList.toggle('gefaerbt', !!sichtbar);
      probe.setAttribute('style', sichtbar ? variablen(sichtbar) : '');
      for (const k of f.querySelectorAll('.farb-kreis')) k.setAttribute('aria-pressed', String((k.dataset.farbe || null) === wahl));
    };
    const setzen = (farbe, quelle) => {
      wahl = farbe;
      fehler.hidden = true;
      if (farbe && quelle !== waehler) waehler.value = farbe;
      if (quelle !== feld) feld.value = farbe || '';
      zeigen();
    };
    for (const k of f.querySelectorAll('.farb-kreis')) k.addEventListener('click', () => setzen(k.dataset.farbe || null, k));
    waehler.addEventListener('input', () => setzen(hexLesen(waehler.value), waehler));
    feld.addEventListener('input', () => {
      fehler.hidden = true;
      const farbe = hexLesen(feld.value);
      if (farbe) setzen(farbe, feld);
      else if (!feld.value.trim()) setzen(null, feld);
    });
    f.querySelector('.abbrechen').addEventListener('click', () => zu(null));
    f.querySelector('form').addEventListener('submit', ev => {
      ev.preventDefault();
      if (feld.value.trim() && !hexLesen(feld.value)) {
        fehler.textContent = 'Kein gültiger Hexcode – sechs Zeichen 0–9 und a–f, z. B. #2563eb.';
        fehler.hidden = false;
        feld.focus();
        return;
      }
      zu({farbe: wahl});
    });
    zeigen();
    (f.querySelector('.farb-kreis[aria-pressed=true]') || f.querySelector('.farb-kreis')).focus();
  });
  if (!ergebnis || ergebnis.farbe === eigen) return;
  await S.ordnerAendern(id, {farbe: ergebnis.farbe});
  melden('');
  await zeichnen();
}

// Seitenleiste ein- und ausklappen; eingeklappt bleiben die Symbole (Favoriten mit vier Zeichen). Die Wahl bleibt
// (auch nach dem Neuladen; der Schluessel stammt aus der Zeit, als die Leiste nur Favoriten hatte).
const KLAPPE_SCHLUESSEL = 'mynotes-favoriten', klappe = $('.leiste-klappe');
function klappeSetzen(zu) {
  leiste.classList.toggle('zu', zu);
  klappe.setAttribute('aria-expanded', String(!zu));
  const text = zu ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen';
  klappe.title = text;
  klappe.setAttribute('aria-label', text);
}
try { klappeSetzen(localStorage.getItem(KLAPPE_SCHLUESSEL) === 'zu'); } catch { /* ohne Speicher: ausgeklappt */ }
klappe.addEventListener('click', () => {
  const zu = !leiste.classList.contains('zu');
  klappeSetzen(zu);
  try { localStorage.setItem(KLAPPE_SCHLUESSEL, zu ? 'zu' : 'auf'); } catch { /* egal */ }
});

// Ansicht Kacheln oder Liste; die Wahl bleibt (auch nach dem Neuladen) und gilt fuer alle Ordner
const ANSICHT_SCHLUESSEL = 'mynotes-ansicht', ansichtWahl = $('.ansicht-wahl');
function ansichtSetzen(liste) {
  kacheln.classList.toggle('liste', liste);
  ansichtWahl.querySelector('.ansicht-kacheln').setAttribute('aria-pressed', String(!liste));
  ansichtWahl.querySelector('.ansicht-liste').setAttribute('aria-pressed', String(liste));
}
try { ansichtSetzen(localStorage.getItem(ANSICHT_SCHLUESSEL) === 'liste'); } catch { /* ohne Speicher: Kacheln */ }
ansichtWahl.addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  const liste = b.classList.contains('ansicht-liste');
  menueZu();
  ansichtSetzen(liste);
  try { localStorage.setItem(ANSICHT_SCHLUESSEL, liste ? 'liste' : 'kacheln'); } catch { /* egal */ }
});

/* ------------------------------------------------------------ Auswahl mehrerer Kacheln */

// Auswahlmodus wie in Goodnotes: eine Kachel mit zwei Fingern halten (oder "Auswählen") startet ihn. Dann waehlt ein
// Tipp auf eine Kachel sie an oder ab (statt sie zu oeffnen), die Menues ⋯ sind weg, statt der Knoepfe oben steht die
// Leiste "n ausgewählt · Alle auswählen · Verschieben … · Löschen · Fertig". Gewaehlt wird nur im gezeigten Ordner:
// ein anderer Ordner, "Fertig" oder Escape beendet den Modus.
const ansicht = $('.ansicht-start'), auswahlLeiste = $('.mehrfach-leiste'), auswahlZahl = $('.mehrfach-zahl');
const auswahlKnopf = $('.auswaehlen'), alleKnopf = $('.mehrfach-alle');
const auswahlVerschieben = $('.mehrfach-verschieben'), auswahlLoeschen = $('.mehrfach-loeschen');
const HALTEN_MS = 450, RUHE_PX = 12, KLICK_SPERRE_MS = 350, SPERRE_HOECHSTENS_MS = 3000;
let auswahl = null;           // Map "art:id" -> {art, id} der gewaehlten Kacheln im Auswahlmodus, sonst null
let klickSperre = 0;          // bis dahin keine Klicks auf Kacheln (Halten mit zwei Fingern: bis kurz nach dem Loslassen)
const schluessel = h => `${h.dataset.art}:${h.dataset.id}`;

function auswahlStarten() {
  if (auswahl) return;
  menueZu();
  auswahl = new Map();
  ansicht.classList.add('mehrfach-an');
  auswahlLeiste.hidden = false;
  auswahlZeigen();
}

function auswahlBeenden() {
  if (!auswahl) return;
  auswahl = null;
  ansicht.classList.remove('mehrfach-an');
  auswahlLeiste.hidden = true;
  loeschenZurueck();
  for (const h of kacheln.querySelectorAll('.kachel-huelle.gewaehlt')) h.classList.remove('gewaehlt');
}

// Haken an den Kacheln und die Leiste nach der Auswahl; Gewaehltes, das es nicht mehr gibt, faellt heraus
function auswahlZeigen() {
  if (!auswahl) return;
  const da = new Set();
  for (const h of kacheln.querySelectorAll('.kachel-huelle')) {
    const k = schluessel(h);
    da.add(k);
    h.classList.toggle('gewaehlt', auswahl.has(k));
  }
  for (const k of auswahl.keys()) if (!da.has(k)) auswahl.delete(k);
  const n = auswahl.size;
  auswahlZahl.textContent = n ? `${n} ausgewählt` : kacheln.classList.contains('liste') ? 'Einträge antippen' : 'Kacheln antippen';
  alleKnopf.textContent = n && n === da.size ? 'Keine auswählen' : 'Alle auswählen';
  alleKnopf.disabled = !da.size;
  auswahlVerschieben.disabled = auswahlLoeschen.disabled = !n;
  loeschenZurueck();
}

function waehlen(h, an) {
  const k = schluessel(h);
  if (an) auswahl.set(k, {art: h.dataset.art, id: h.dataset.id});
  else auswahl.delete(k);
  auswahlZeigen();
}

// Im Auswahlmodus oeffnet ein Tipp nichts, er waehlt an oder ab (Erfassungsphase: vor dem Menue-Handler oben)
kacheln.addEventListener('click', ev => {
  if (!auswahl && Date.now() > klickSperre) return;
  const h = ev.target.closest('.kachel-huelle');
  if (!h) return;
  ev.preventDefault();
  ev.stopPropagation();
  if (auswahl && Date.now() > klickSperre) waehlen(h, !auswahl.has(schluessel(h)));
}, true);

// Zwei Finger auf einer Kachel, still gehalten (HALTEN_MS, hoechstens RUHE_PX bewegt): Auswahlmodus mit dieser Kachel.
// Bewegen (Scrollen, Zoomen), ein dritter Finger oder Loslassen bricht ab. Der Pencil zaehlt nicht als Finger.
let halten = null;            // {start: Map Finger -> [x, y], uhr}
function haltenAbbrechen() {
  if (!halten) return;
  clearTimeout(halten.uhr);
  halten = null;
}
const finger = ev => [...ev.touches].filter(t => t.touchType !== 'stylus');
kacheln.addEventListener('touchstart', ev => {
  haltenAbbrechen();
  const f = finger(ev);
  if (f.length !== 2 || ev.touches.length !== 2) return;
  const h = f.map(t => t.target instanceof Element && t.target.closest('.kachel-huelle')).find(Boolean);
  if (!h || ev.target.closest('.kachel-menue')) return;
  halten = {start: new Map(f.map(t => [t.identifier, [t.clientX, t.clientY]])), uhr: setTimeout(() => {
    halten = null;
    if (!h.isConnected) return;
    auswahlStarten();
    klickSperre = Date.now() + SPERRE_HOECHSTENS_MS;   // kein Klick beim Loslassen, der sie wieder abwaehlt (touchend)
    waehlen(h, true);
  }, HALTEN_MS)};
}, {passive: true});
kacheln.addEventListener('touchmove', ev => {
  if (!halten) return;
  for (const t of ev.touches) {
    const s = halten.start.get(t.identifier);
    if (!s || Math.hypot(t.clientX - s[0], t.clientY - s[1]) > RUHE_PX) { haltenAbbrechen(); return; }
  }
}, {passive: true});
// am document: auch wenn die Kachel unter den Fingern inzwischen neu gezeichnet wurde
for (const typ of ['touchend', 'touchcancel']) {
  document.addEventListener(typ, ev => {
    haltenAbbrechen();
    if (!ev.touches.length) klickSperre = Math.min(klickSperre, Date.now() + KLICK_SPERRE_MS);
  }, {passive: true});
}
addEventListener('scroll', haltenAbbrechen, {passive: true});

// Gewaehltes mit Namen, in der Reihenfolge der Kacheln (erst Ordner, dann Dokumente);
// -> {alle (alle Ordner), doks (alle Dokumente), dinge: [{art, id, name}]}
async function auswahlDinge() {
  const [alle, doks] = await Promise.all([S.ordnerAlle(), S.dokumenteAlle()]);
  const dinge = [];
  for (const h of kacheln.querySelectorAll('.kachel-huelle.gewaehlt')) {
    const {art, id} = h.dataset;
    const ding = art === 'ordner' ? alle.find(o => o.id === id) : doks.find(d => d.id === id);
    if (ding) dinge.push({art, id, name: art === 'ordner' ? ding.name : ding.titel});
  }
  return {alle, doks, dinge};
}
// "2 Ordner und 3 Dokumente", "1 Dokument" (ein einziges: mit Namen)
function wasText(dinge) {
  if (dinge.length === 1) return `„${dinge[0].name}“`;
  const nO = dinge.filter(d => d.art === 'ordner').length, nD = dinge.length - nO;
  return [nO && zahl(nO, 'Ordner', 'Ordner'), nD && zahl(nD, 'Dokument', 'Dokumente')].filter(Boolean).join(' und ');
}

function loeschenZurueck() {
  auswahlLoeschen.classList.remove('sicher');
  auswahlLoeschen.textContent = 'Löschen';
}

// Loeschen braucht zwei Tipps wie im Menue: der erste nennt, was weg waere (bei Ordnern mit allem darin)
async function auswahlLoeschenKlick() {
  const {alle, doks, dinge} = await auswahlDinge();
  if (!auswahl || !dinge.length) return auswahlZeigen();
  if (!auswahlLoeschen.classList.contains('sicher')) {
    const ordnerIds = dinge.filter(d => d.art === 'ordner').flatMap(d => [d.id, ...S.unterordner(alle, d.id).map(o => o.id)]);
    const drin = doks.filter(d => ordnerIds.includes(d.ordner)).length;
    const nD = dinge.filter(d => d.art === 'dok').length;
    const mit = ordnerIds.length > dinge.length - nD || drin
      ? ` mit Inhalt (insgesamt ${zahl(drin + nD, 'Dokument', 'Dokumente')})` : '';
    auswahlLoeschen.classList.add('sicher');
    auswahlLoeschen.textContent = `${wasText(dinge)}${mit} löschen?`;
    setTimeout(() => { if (auswahlLoeschen.classList.contains('sicher')) loeschenZurueck(); }, SICHER_MS);
    return;
  }
  loeschenZurueck();
  for (const d of dinge) {
    if (d.art === 'ordner') await S.ordnerLoeschen(d.id);
    else await S.dokumentLoeschen(d.id);
  }
  auswahlBeenden();
  melden(`${wasText(dinge)} gelöscht.`);
  await zeichnen();
  speicherAnzeigen();
}

// Alles Gewaehlte in einen Ordner; ist dort ein Name schon vergeben, wird nichts verschoben
async function auswahlVerschiebenKlick() {
  loeschenZurueck();
  const {alle, dinge} = await auswahlDinge();
  if (!auswahl || !dinge.length) return auswahlZeigen();
  const gesperrt = new Set(dinge.filter(d => d.art === 'ordner')
    .flatMap(d => [d.id, ...S.unterordner(alle, d.id).map(o => o.id)]));
  const ziel = await zielWaehlen(`${wasText(dinge)} verschieben nach`, alle, ordner, gesperrt);
  if (!ziel) return;
  const fehler = [];
  for (const d of dinge) await nameFrei(d.art, d.name, ziel.id, d.id).catch(err => fehler.push(err.message || String(err)));
  if (fehler.length) throw new Error(`Nichts verschoben: ${fehler.join(' ')}`);
  for (const d of dinge) {
    if (d.art === 'ordner') await S.ordnerAendern(d.id, {eltern: ziel.id});
    else await S.dokumentAendern(d.id, {ordner: ziel.id});
  }
  auswahlBeenden();
  melden(`${wasText(dinge)} verschoben nach „${zielName(alle, ziel.id)}“.`);
  await zeichnen();
}

const mitMeldung = arbeit => () => arbeit().catch(err => melden(err.message || String(err), true));
auswahlKnopf.addEventListener('click', () => { melden(''); auswahlStarten(); });
$('.mehrfach-fertig').addEventListener('click', auswahlBeenden);
alleKnopf.addEventListener('click', () => {
  const alleDa = auswahl.size && alleKnopf.textContent === 'Keine auswählen';
  for (const h of kacheln.querySelectorAll('.kachel-huelle')) {
    if (alleDa) auswahl.delete(schluessel(h));
    else auswahl.set(schluessel(h), {art: h.dataset.art, id: h.dataset.id});
  }
  auswahlZeigen();
});
auswahlLoeschen.addEventListener('click', mitMeldung(auswahlLoeschenKlick));
auswahlVerschieben.addEventListener('click', mitMeldung(auswahlVerschiebenKlick));

/* ------------------------------------------------------------ Import (Knopf und Ziehen) */

// Haekchen "Bildschirm füllen" fuer die naechsten Importe: voreingestellt an, die Wahl bleibt
const FUELLEN_SCHLUESSEL = 'mynotes-import-fuellen';
const fuellenWahl = $('.import-fuellen');
try { fuellenWahl.checked = localStorage.getItem(FUELLEN_SCHLUESSEL) !== 'aus'; } catch { /* ohne Speicher: an */ }
fuellenWahl.addEventListener('change', () => {
  try { localStorage.setItem(FUELLEN_SCHLUESSEL, fuellenWahl.checked ? 'an' : 'aus'); } catch { /* egal */ }
});

let importLaeuft = false;
async function dateienImportieren(dateien) {
  dateien = [...dateien].filter(d => /\.pdf$/i.test(d.name) || d.type === 'application/pdf');
  if (!dateien.length) { melden('Keine PDF-Datei dabei.', true); return; }
  if (importLaeuft) { melden('Ein Import läuft noch.', true); return; }
  importLaeuft = true;
  const ziel = ordner, fehler = [], hinweise = [];
  let ok = 0;
  try {
    for (const [i, d] of dateien.entries()) {
      melden(`Importiere ${i + 1}/${dateien.length}: ${d.name} …`);
      try {
        const {hinweis} = await importieren(d, ziel, {fuellen: fuellenWahl.checked});
        ok++;
        if (hinweis) hinweise.push(hinweis);
      } catch (err) { (err instanceof SchonDa ? hinweise : fehler).push(err.message || String(err)); }
      if (ziel === ordner) await zeichnen();
    }
  } finally { importLaeuft = false; }
  const text = ok ? `${zahl(ok, 'PDF', 'PDFs')} importiert.` : '';
  melden([text, ...hinweise, ...fehler].filter(Boolean).join(' '), fehler.length > 0);
  if (ok) { await dauerhaftErbitten(); speicherAnzeigen(); }
}

const eingabe = $('.importieren input');
eingabe.addEventListener('change', () => {
  const dateien = [...eingabe.files];
  eingabe.value = '';                      // dieselbe Datei gleich noch einmal waehlbar
  if (dateien.length) dateienImportieren(dateien);
});

const hinweis = $('.ziehen-hinweis');
let ziehTiefe = 0;
// nur auf der Startseite (im Editor gibt es keinen Ordner, in den ein PDF fallen koennte)
const mitDateien = ev => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files')
  && !document.documentElement.classList.contains('im-editor') && !einstellungenAn;
document.addEventListener('dragenter', ev => { if (mitDateien(ev)) { ziehTiefe++; hinweis.hidden = false; } });
document.addEventListener('dragleave', ev => { if (mitDateien(ev) && --ziehTiefe <= 0) { ziehTiefe = 0; hinweis.hidden = true; } });
document.addEventListener('dragover', ev => { if (mitDateien(ev)) ev.preventDefault(); });
document.addEventListener('drop', ev => {
  if (!mitDateien(ev)) return;
  ev.preventDefault();
  ziehTiefe = 0;
  hinweis.hidden = true;
  dateienImportieren(ev.dataTransfer.files);
});

/* ------------------------------------------------------------ Start */

$('.neuer-ordner').addEventListener('click', () => neuerOrdner().catch(err => melden(err.message || String(err), true)));
$('.neue-notiz').addEventListener('click', () => neueNotiz().catch(err => melden(err.message || String(err), true)));
