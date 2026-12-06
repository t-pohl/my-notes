// PDFs importieren: Original pruefen und ablegen (SHA-256, doppelte nur einmal), Seiten zaehlen, Vorschau der ersten
// Seite. Dasselbe PDF zweimal in denselben Ordner gibt es nicht (in einen anderen schon: eigene Notizen je Klasse);
// ein anderes PDF mit schon vergebenem Titel heisst "Titel (2)". Bearbeitbare myNotes-PDFs (Anhang mynotes.json)
// werden spaeter hier zerlegt (Phase 4).
import {oeffnen} from './pdf.js';
import {dokumentAnlegen, dokumenteIn, neueId} from './speicher.js';
import {freierTitel} from './namen.js';

const VORSCHAU_BREITE = 480;   // px; Kachel ~ 260 px breit, auf dem iPad doppelt dicht

async function sha256(daten) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
}

function istPdf(bytes) {               // %PDF- in den ersten 1024 Bytes (manche Dateien haben Muell davor)
  const kopf = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  return kopf.includes('%PDF-');
}

async function vorschau(doc) {
  const seite = await doc.getPage(1);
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

// Eine Datei (File) in den Ordner (id | null) importieren. -> Dokument; Fehler mit lesbarer Meldung (SchonDa: liegt
// dort schon)
export async function importieren(datei, ordner) {
  const daten = new Uint8Array(await datei.arrayBuffer());
  if (!istPdf(daten)) throw new Error(`${datei.name}: ist kein PDF.`);
  const hash = await sha256(daten), hier = await dokumenteIn(ordner);
  const da = hier.find(d => d.quelle === hash);
  if (da) throw new SchonDa(`${datei.name}: liegt hier schon${da.titel === titelAus(datei.name) ? '' : ` als „${da.titel}“`}.`);
  const aufgabe = oeffnen(daten);
  let doc;
  try { doc = await aufgabe.promise; }
  catch (e) {
    aufgabe.destroy();
    if (e && e.name === 'PasswordException') throw new Error(`${datei.name}: ist mit einem Passwort geschützt.`);
    throw new Error(`${datei.name}: lässt sich nicht öffnen (${e && e.message || e}).`);
  }
  try {
    const n = doc.numPages, jetzt = Date.now();
    const titel = freierTitel(titelAus(datei.name), hier.map(d => d.titel));
    const dok = {id: neueId(), titel, ordner, erstellt: jetzt, geaendert: jetzt, quelle: hash, bytes: daten.byteLength,
      seiten: await seitenGroessen(doc, n),
      vorschau: await vorschau(doc), gesichert: null};
    try { await dokumentAnlegen(dok, daten.buffer); }
    catch (e) { throw new Error(`${datei.name}: lässt sich nicht speichern (${e && e.message || e}).`); }
    return dok;
  } finally { aufgabe.destroy(); }
}
