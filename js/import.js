// PDFs importieren: Original pruefen und ablegen (SHA-256, doppelte nur einmal), Seiten zaehlen, Vorschau der ersten
// Seite. Dasselbe PDF zweimal in denselben Ordner gibt es nicht (in einen anderen schon: eigene Notizen je Klasse);
// ein anderes PDF mit schon vergebenem Titel heisst "Titel (2)".
// Bearbeitbare myNotes-PDFs (Anhang mynotes.json, export.js) werden zerlegt: Original ohne Tinte und Plus-Seiten,
// die Striche wieder als Notizen (bearbeitbar). Passt das PDF nicht mehr zum Anhang (mit einem anderen Programm
// veraendert), wird es normal importiert, die Tinte bleibt eingebrannt (Hinweis). Ob ein Anhang da ist, fragt pdf.js
// (billig); pdf-lib wird nur dann geladen. Ein Export einer leeren Notiz ("＋ Notiz", nur Plus-Seiten) wird wieder
// eine leere Notiz ohne Original.
// fuellen: "Bildschirm fuellen" (Haekchen neben dem Import-Knopf, start.js) wird dok.fuellen (seiten.js).
// titel, eingang: eine Lieferung von stundenVorbereiten (eingang.js) gibt den Titel vor und vermerkt ihre Herkunft
// (dok.eingang); ein bearbeitbares PDF bringt sein eingang im Anhang mit.
import {oeffnen} from './pdf.js';
import {dokumentAnlegen, dokumenteIn, neueId} from './speicher.js';
import {freierTitel} from './namen.js';
import {zerlegen, ANHANG} from './export.js';

const VORSCHAU_BREITE = 480;   // px; Kachel ~ 260 px breit, auf dem iPad doppelt dicht

async function sha256(daten) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
}

function istPdf(bytes) {               // %PDF- in den ersten 1024 Bytes (manche Dateien haben Muell davor)
  const kopf = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  return kopf.includes('%PDF-');
}

// Vorschau fuer die Kachel: JPEG der Seite nummer (1 = erste) des PDFs. -> ArrayBuffer oder null
export async function vorschau(doc, nummer = 1) {
  const seite = await doc.getPage(nummer);
  const v1 = seite.getViewport({scale: 1}), v = seite.getViewport({scale: VORSCHAU_BREITE / v1.width});
  const c = document.createElement('canvas');
  c.width = Math.round(v.width); c.height = Math.round(v.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await seite.render({canvas: c, canvasContext: ctx, viewport: v}).promise;
  seite.cleanup();
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .8));
  c.width = c.height = 0;                // Speicher sofort frei (iPad)
  return blob ? blob.arrayBuffer() : null;
}

// Groesse der angezeigten Seite in pt (nach /Rotate), wie pdf.js sie zeichnet
async function groesse(doc, index) {
  const v = (await doc.getPage(index + 1)).getViewport({scale: 1});
  return {w: v.width, h: v.height};
}

// Eintraege fuer dok.seiten, je Seite des PDFs
async function seitenGroessen(doc, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({id: neueId(), art: 'quelle', index: i, ...await groesse(doc, i)});
  return out;
}

// Dokumente von vor den Seitengroessen: w, h nachtragen (aendert die Eintraege). -> true, wenn etwas fehlte
export async function groessenNachtragen(seiten, doc) {
  let fehlte = false;
  for (const e of seiten) {
    if (e.art !== 'quelle' || e.w) continue;
    Object.assign(e, await groesse(doc, e.index));
    fehlte = true;
  }
  return fehlte;
}

const titelAus = name => name.replace(/\.pdf$/i, '').trim() || 'Ohne Titel';

// Schon im Ordner (dasselbe PDF): kein Fehler im eigentlichen Sinn, die Meldung ist nur ein Hinweis
export class SchonDa extends Error {}

async function mitAnhang(doc) {                        // pdf.js 6: Map Name -> {filename, ...} oder null
  const a = await doc.getAttachments().catch(() => null);
  const liste = a instanceof Map ? [...a.values()] : Object.values(a || {});
  return liste.some(x => x && x.filename === ANHANG);
}

// Ein Strich aus dem Anhang (fremde Datei: nur, was TafelStift kennt, und nur gueltige Werte). bilder: ids der
// Bilder, die mitgekommen und geprueft sind; ein Bild ist {bild, breite: 0, pkte: [oben links, unten rechts]}
function strichPruefen(s, bilder) {
  if (s && typeof s.bild === 'string') {
    const p = Array.isArray(s.pkte) && s.pkte.length === 2 && s.pkte.every(q => Array.isArray(q)
      && Number.isFinite(q[0]) && Number.isFinite(q[1]) && Math.abs(q[0]) < 1e3 && Math.abs(q[1]) < 1e3) ? s.pkte : null;
    return bilder.has(s.bild) && p && p[1][0] > p[0][0] && p[1][1] > p[0][1]
      ? {bild: s.bild, breite: 0, pkte: [[p[0][0], p[0][1]], [p[1][0], p[1][1]]]} : null;
  }
  if (!s || typeof s.farbe !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.farbe) || !(s.breite > 0 && s.breite < 1)
      || !Array.isArray(s.pkte)) return null;
  const pkte = s.pkte.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) < 1e3
    && Math.abs(p[1]) < 1e3).map(p => [p[0], p[1]]);
  return pkte.length ? {farbe: s.farbe.toLowerCase(), breite: s.breite, ...(s.marker ? {marker: true} : {}), pkte} : null;
}

// Herkunft einer Lieferung (Parameter oder Anhang): {sha256, name, herkunft, behalten} oder null
export function eingangPruefen(e) {
  if (!e || typeof e !== 'object' || typeof e.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256)
      || typeof e.name !== 'string' || !e.name || e.name.length > 300
      || typeof e.herkunft !== 'string' || e.herkunft.length > 1000) return null;
  return {sha256: e.sha256, name: e.name, herkunft: e.herkunft, behalten: e.behalten === true};
}

// Erkannte Handschrift aus dem Anhang: [[Fingerabdruck, Text]] und Kaesten {s, x, y, w, h} (nur gueltige Werte)
function ocrPruefen(ocr) {
  return (Array.isArray(ocr) ? ocr : []).filter(e => Array.isArray(e) && typeof e[0] === 'string' && e[0].length < 64
    && typeof e[1] === 'string' && e[1].length < 4000).map(([fp, text]) => [fp, text]);
}
function textePruefen(texte) {
  return (Array.isArray(texte) ? texte : []).filter(t => t && typeof t.s === 'string' && t.s.length < 4000
    && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(t[k]) && Math.abs(t[k]) < 1e3))
    .map(({s, x, y, w, h}) => ({s, x, y, w, h}));
}

// Bilder aus dem Anhang: nur PNG/JPEG, deren SHA-256 zur id passt (sonst koennte eine fremde Datei ein Bild unter
// falscher id ablegen). -> [{id, typ, daten, breite, hoehe}]
async function bilderPruefen(liste) {
  const out = [];
  for (const b of Array.isArray(liste) ? liste : []) {
    if (!b || !['image/png', 'image/jpeg'].includes(b.typ) || !(b.daten instanceof ArrayBuffer)
        || !(b.breite > 0) || !(b.hoehe > 0) || await sha256(b.daten) !== b.id) continue;
    out.push({id: b.id, typ: b.typ, daten: b.daten, breite: b.breite, hoehe: b.hoehe});
  }
  return out;
}

// PDF oeffnen (pdf.js); Fehler mit lesbarer Meldung
async function oeffnenLesbar(daten, name) {
  const aufgabe = oeffnen(daten);
  try { return {aufgabe, doc: await aufgabe.promise}; }
  catch (e) {
    aufgabe.destroy();
    if (e && e.name === 'PasswordException') throw new Error(`${name}: ist mit einem Passwort geschützt.`);
    throw new Error(`${name}: lässt sich nicht öffnen (${e && e.message || e}).`);
  }
}

// Eine Datei (File) in den Ordner (id | null) importieren. -> {dok, hinweis}; Fehler mit lesbarer Meldung (SchonDa:
// liegt dort schon). hinweis: Notizen wieder bearbeitbar bzw. eingebrannt (bearbeitbares PDF), sonst ''
export async function importieren(datei, ordner, {fuellen = false, titel: vorgabe = '', eingang = null} = {}) {
  const daten = new Uint8Array(await datei.arrayBuffer());
  if (!istPdf(daten)) throw new Error(`${datei.name}: ist kein PDF.`);
  const hash = await sha256(daten), hier = await dokumenteIn(ordner);
  const da = hier.find(d => d.quelle === hash || d.datei === hash);
  if (da) throw new SchonDa(`${datei.name}: liegt hier schon${da.titel === titelAus(datei.name) ? '' : ` als „${da.titel}“`}.`);
  let {aufgabe, doc} = await oeffnenLesbar(daten, datei.name);
  try {
    let original = daten, quelle = hash, titel = titelAus(datei.name), hinweis = '', z = null;
    if (await mitAnhang(doc)) {
      z = await zerlegen(daten).catch(err => { console.warn('Zerlegen fehlgeschlagen', err); return {eingebrannt: true}; });
      if (z && !z.eingebrannt && !z.original) {          // leere Notiz: kein Original, nur Plus-Seiten
        original = null; quelle = null;
        titel = titel.replace(/\s+\d{4}-\d{2}-\d{2}$/, '') || titel;
        hinweis = `${datei.name}: Notizen wieder bearbeitbar.`;
      } else if (z && !z.eingebrannt) {
        const neu = await oeffnenLesbar(z.original, datei.name);
        if (neu.doc.numPages !== z.seiten.filter(s => s.art === 'quelle').length) { neu.aufgabe.destroy(); z = {eingebrannt: true}; }
        else {
          aufgabe.destroy();
          ({aufgabe, doc} = neu);
          original = z.original; quelle = await sha256(original);
          titel = titel.replace(/\s+\d{4}-\d{2}-\d{2}$/, '') || titel;
          hinweis = `${datei.name}: Notizen wieder bearbeitbar.`;
        }
      }
      if (z && z.eingebrannt) {
        z = null;
        hinweis = `${datei.name}: Notizen eingebrannt, nicht mehr bearbeitbar (das PDF wurde nach dem Export verändert).`;
      }
    }
    const jetzt = Date.now();
    if (vorgabe && vorgabe.trim()) titel = vorgabe.trim();
    const herkunft = eingangPruefen(eingang) || (z && eingangPruefen(z.eingang));
    titel = freierTitel(titel, hier.map(d => d.titel));
    let seiten, notizen = [], bilder = [];
    if (z) {
      bilder = await bilderPruefen(z.bilder);
      const ids = new Set(bilder.map(b => b.id));
      seiten = [];
      for (const [i, s] of z.seiten.entries()) {
        const e = s.art === 'quelle' ? {id: neueId(), art: 'quelle', index: s.index, ...await groesse(doc, s.index)}
          : {id: neueId(), art: 'neu', vorlage: 'kariert', w: Number(s.w) || 595.2756, h: Number(s.h) || 841.8898};
        seiten.push(e);
        const striche = (Array.isArray(z.striche[i]) ? z.striche[i] : []).map(st => strichPruefen(st, ids)).filter(Boolean);
        const ocr = ocrPruefen(z.ocr[i]);
        if (striche.length) notizen.push([e.id, {striche, ...(ocr.length ? {ocr, texte: textePruefen(z.texte[i])} : {})}]);
      }
    } else seiten = await seitenGroessen(doc, doc.numPages);
    const dok = {id: neueId(), titel, ordner, erstellt: jetzt, geaendert: jetzt, quelle, bytes: original ? original.byteLength : 0,
      ...(quelle !== hash ? {datei: hash} : {}), ...(herkunft ? {eingang: herkunft} : {}), fuellen: !!(original && fuellen), seiten, vorschau: original ? await vorschau(doc) : null, gesichert: null};
    const puffer = original && original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength);
    try { await dokumentAnlegen(dok, puffer, notizen, bilder); }
    catch (e) { throw new Error(`${datei.name}: lässt sich nicht speichern (${e && e.message || e}).`); }
    return {dok, hinweis};
  } finally { aufgabe.destroy(); }
}
