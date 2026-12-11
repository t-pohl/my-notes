// Ablage von myNotes auf dem Geraet: IndexedDB "mynotes" (nie "tafelbild-notizen": dessen 14-Tage-Aufraeumen der
// Tafelbilder laeuft fuer den ganzen Origin t-pohl.github.io). Kein Ablaufdatum.
// Binaeres als ArrayBuffer, nie als Blob: WebKit kann Blobs in fluechtigen Sitzungen (privates Surfen, Playwright)
// nicht ablegen ("Error preparing Blob/File data to be stored in object store").
//   ordner     {id, name, eltern (id | null = oberste Ebene), erstellt,
//               favorit? (true: steht in der Seitenleiste "Favoriten" der Startseite, start.js),
//               farbe? ('#rrggbb' oder null: Farbe der Kacheln und der Seitenleiste, erbt sich nach unten, farben.js)}
//   dokumente  {id, titel (je Ordner eindeutig), ordner (id | null), erstellt, geaendert,
//               quelle (SHA-256 des Originals; null: leere Notiz ohne PDF, nur Plus-Seiten, "＋ Notiz"),
//               bytes (Groesse des Originals, 0 ohne),
//               datei? (nur nach dem Re-Import eines bearbeitbaren PDFs: SHA-256 der importierten Datei, quelle ist
//                       dann das zerlegte Original; beides zaehlt als "liegt hier schon"),
//               seiten: [{id, art: 'quelle', index, w, h} | {id, art: 'neu', vorlage: 'kariert', w, h}]
//                       (w, h: Groesse der angezeigten Seite in pt, nach /Rotate; Reihenfolge = Reihenfolge im Dokument),
//               vorschau (ArrayBuffer, JPEG der ersten Seite; null bei leeren Notizen: die Kachel zeigt Karo),
//               gesichert (letzte NAS-Sicherung, sicherung.js: {zeit, stand: geaendert beim Hochladen,
//                          ziel: Ordner und Titel als JSON} | null),
//               eingang? (nur, was stundenVorbereiten geliefert hat, eingang.js: {sha256 des gelieferten PDFs, name
//                         (Dateiname mit Flags), herkunft (Stundenordner unter ~/Schule), behalten (Flag k: die
//                         naechste Lieferung entfernt es nicht)}; steht auch im Anhang des Exports)}
//   originale  SHA-256 -> ArrayBuffer des unveraenderten PDFs (dasselbe PDF zweimal importiert: nur einmal gespeichert)
//   notizen    [dokId, seitenId] -> {striche: [{farbe, breite, marker?, pkte: Float32Array [x0, y0, x1, ...]}],
//                                    ocr?: [[Fingerabdruck, Text]], texte?: [{s, x, y, w, h}]}
//               (Striche wie TafelStift sie haelt, Punkte als Anteile der Seite; Seiten ohne Striche: kein Eintrag.
//               ocr: erkannte Handschrift wie TafelSchrift.sichern sie liefert; texte: daraus die Kaesten fuer die
//               unsichtbare Textebene des Exports, in Anteilen der Seite wie die Striche - nur mit ocr)
//               Ein Bild (tinte/bild.js, "Bild einfügen") ist ein Eintrag der Striche: {bild: id, breite: 0,
//               pkte: [x0, y0, x1, y1]} (Ecken oben links und unten rechts), die Pixel liegen unter bilder.
//   bilder     SHA-256 der Bilddatei -> {typ ('image/png' | 'image/jpeg'), daten (ArrayBuffer), breite, hoehe (px)}
//               (seit Version 2; dasselbe Bild nur einmal; nicht mehr gebrauchte raeumt bilderAufraeumen() beim
//               Start weg - nie waehrend des Bearbeitens: Rueckgaengig kann ein geloeschtes Bild zurueckholen)
//   sitzung    Schluessel -> Wert ('editor': {offen: [{id, seite}], aktiv}; 'sicherung': sicherung.js;
//               'eingang': eingang.js)
// Nach jeder Aenderung an Ordnern, Dokumenten oder Notizen (nicht: Sitzung, Sicherungsvermerk, Favorit) das Ereignis
// 'mynotes-ablage' am document: die NAS-Sicherung wartet auf Ruhe. Nach dem Loeschen eines Dokuments (von Hand, mit
// seinem Ordner oder durch eine Lieferung, eingang.js) zusaetzlich 'mynotes-dok-weg' {detail: {id}}: der Editor
// schliesst seinen Reiter.
const NAME = 'mynotes', VERSION = 2;
let verbindung = null;

export function db() {
  if (verbindung) return verbindung;
  verbindung = new Promise((ok, fehler) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('ordner')) d.createObjectStore('ordner', {keyPath: 'id'}).createIndex('eltern', 'eltern');
      if (!d.objectStoreNames.contains('dokumente')) d.createObjectStore('dokumente', {keyPath: 'id'}).createIndex('ordner', 'ordner');
      for (const s of ['originale', 'notizen', 'sitzung', 'bilder']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
    };
    r.onsuccess = () => {
      const d = r.result;
      d.onversionchange = () => { d.close(); verbindung = null; };   // neuere Fassung in einem anderen Fenster
      d.onclose = () => { verbindung = null; };   // Safari trennt im Hintergrund manchmal: beim naechsten Mal neu oeffnen
      ok(d);
    };
    r.onerror = () => { verbindung = null; fehler(r.error); };
    r.onblocked = () => fehler(new Error('Die Ablage ist in einem anderen Fenster noch offen.'));
  });
  return verbindung;
}

const geaendert = () => document.dispatchEvent(new CustomEvent('mynotes-ablage'));
const melden = async arbeit => { const r = await arbeit; geaendert(); return r; };

const erledigt = r => new Promise((ok, fehler) => { r.onsuccess = () => ok(r.result); r.onerror = () => fehler(r.error); });
// Eine Transaktion: arbeit(t) stellt nur IndexedDB-Anfragen (kein anderes await dazwischen, sonst schliesst sie
// sich); -> Ergebnis von arbeit, sobald alles geschrieben ist
async function tx(stores, modus, arbeit) {
  const t = (await db()).transaction(stores, modus);
  const fertig = new Promise((ok, fehler) => {
    t.oncomplete = ok; t.onerror = () => fehler(t.error); t.onabort = () => fehler(t.error || new Error('abgebrochen'));
  });
  let ergebnis;
  try { ergebnis = await arbeit(t); }
  catch (err) {                                  // nichts halb schreiben
    fertig.catch(() => {});
    try { t.abort(); } catch (_) { /* schon zu Ende */ }
    throw err;
  }
  await fertig;
  return ergebnis;
}

export const neueId = () => (crypto.randomUUID ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));

/* --- Ordner --- */
export const ordnerAlle = () => tx('ordner', 'readonly', t => erledigt(t.objectStore('ordner').getAll()));
export const ordnerHolen = id => tx('ordner', 'readonly', t => erledigt(t.objectStore('ordner').get(id)));
export async function ordnerAnlegen(name, eltern = null) {
  const o = {id: neueId(), name, eltern, erstellt: Date.now()};
  await tx('ordner', 'readwrite', t => erledigt(t.objectStore('ordner').add(o)));
  return o;
}
// Favorit an/aus und Farbe aendern nichts, was die NAS-Sicherung sichert: kein Ereignis
export async function ordnerAendern(id, felder) {
  const arbeit = tx('ordner', 'readwrite', async t => {
    const s = t.objectStore('ordner'), o = await erledigt(s.get(id));
    if (!o) throw new Error('Ordner gibt es nicht mehr.');
    Object.assign(o, felder);
    await erledigt(s.put(o));
    return o;
  });
  return Object.keys(felder).every(k => k === 'favorit' || k === 'farbe') ? arbeit : melden(arbeit);
}
// Alle Unterordner (rekursiv) eines Ordners, aus der Liste aller Ordner
export function unterordner(alle, id) {
  const out = [], offen = [id];
  while (offen.length) {
    const e = offen.pop();
    for (const o of alle) if (o.eltern === e) { out.push(o); offen.push(o.id); }
  }
  return out;
}
// Ordner samt Inhalt (Unterordner, Dokumente, deren Notizen und nicht mehr gebrauchte Originale) loeschen
export async function ordnerLoeschen(id) {
  const alle = await ordnerAlle();
  const ids = [id, ...unterordner(alle, id).map(o => o.id)];
  const doks = (await dokumenteAlle()).filter(d => ids.includes(d.ordner));
  for (const d of doks) await dokumentLoeschen(d.id);
  await melden(tx('ordner', 'readwrite', t => { ids.forEach(i => t.objectStore('ordner').delete(i)); }));
}

/* --- Dokumente --- */
export const dokumenteAlle = () => tx('dokumente', 'readonly', t => erledigt(t.objectStore('dokumente').getAll()));
export const dokumentHolen = id => tx('dokumente', 'readonly', t => erledigt(t.objectStore('dokumente').get(id)));
export async function dokumenteIn(ordner) {
  // Index ueber null geht nicht (null ist kein gueltiger Schluessel): oberste Ebene ueber alle
  if (ordner === null) return (await dokumenteAlle()).filter(d => d.ordner === null);
  return tx('dokumente', 'readonly', t => erledigt(t.objectStore('dokumente').index('ordner').getAll(ordner)));
}
// Neues Dokument mit seinem Original (Original nur, wenn es noch nicht da ist), Notizen ([[seitenId, {striche,
// ocr?, texte?}]], Re-Import) und deren Bildern ([{id, typ, daten, breite, hoehe}]), alles in einem Schritt
export async function dokumentAnlegen(dok, original, notizen = [], bilder = []) {
  return melden(tx(['dokumente', 'originale', 'notizen', 'bilder'], 'readwrite', async t => {
    const o = t.objectStore('originale');
    if (original && !(await erledigt(o.count(dok.quelle)))) await erledigt(o.put(original, dok.quelle));
    for (const {id, ...b} of bilder) t.objectStore('bilder').put(b, id);
    await erledigt(t.objectStore('dokumente').add(dok));
    for (const [seitenId, n] of notizen) t.objectStore('notizen').put(eintragAus(n), [dok.id, seitenId]);
    return dok;
  }));
}
export async function dokumentAendern(id, felder) {
  const arbeit = tx('dokumente', 'readwrite', async t => {
    const s = t.objectStore('dokumente'), d = await erledigt(s.get(id));
    if (!d) throw new Error('Dokument gibt es nicht mehr.');
    Object.assign(d, felder);
    await erledigt(s.put(d));
    return d;
  });
  return Object.keys(felder).every(k => k === 'gesichert') ? arbeit : melden(arbeit);
}
// Dokument mit Notizen loeschen; das Original nur, wenn kein anderes Dokument es braucht
export async function dokumentLoeschen(id) {
  const r = await dokumentEntfernen(id);
  document.dispatchEvent(new CustomEvent('mynotes-dok-weg', {detail: {id}}));
  return r;
}
function dokumentEntfernen(id) {
  return melden(tx(['dokumente', 'originale', 'notizen'], 'readwrite', async t => {
    const s = t.objectStore('dokumente'), d = await erledigt(s.get(id));
    if (!d) return;
    await erledigt(s.delete(id));
    const andere = !d.quelle || (await erledigt(s.getAll())).some(x => x.quelle === d.quelle);
    if (!andere) await erledigt(t.objectStore('originale').delete(d.quelle));
    await erledigt(t.objectStore('notizen').delete(IDBKeyRange.bound([id], [id, []])));
  }));
}
export const originalHolen = hash => tx('originale', 'readonly', t => erledigt(t.objectStore('originale').get(hash)));
export const originaleZahl = () => tx('originale', 'readonly', t => erledigt(t.objectStore('originale').count()));

// Was myNotes belegt (Originale je einmal, Vorschauen, Bilder), in Bytes. Nicht navigator.storage.estimate(): Browser geben
// geloeschten Platz erst spaeter frei (Chromium und Safari raeumen ihre Datenbankdateien verzoegert auf), die Zahl
// wuerde nach dem Loeschen nicht kleiner. Dokumente von vor dem Feld bytes werden einmal nachgemessen.
export async function belegung() {
  const doks = await dokumenteAlle(), originale = new Map();
  let summe = 0;
  for (const d of doks) {
    summe += d.vorschau ? d.vorschau.byteLength : 0;
    if (!d.quelle) continue;                     // leere Notiz: kein Original
    if (!originale.has(d.quelle) || originale.get(d.quelle) === undefined) originale.set(d.quelle, d.bytes);
  }
  summe += await tx('bilder', 'readonly', t => new Promise((ok, fehler) => {
    let n = 0;
    const r = t.objectStore('bilder').openCursor();
    r.onerror = () => fehler(r.error);
    r.onsuccess = () => { const c = r.result; if (!c) { ok(n); return; } n += c.value.daten.byteLength; c.continue(); };
  }));
  for (const [hash, bytes] of originale) {
    if (bytes !== undefined) { summe += bytes; continue; }
    const o = await originalHolen(hash);
    const n = o ? o.byteLength : 0;
    summe += n;
    for (const d of doks) if (d.quelle === hash && d.bytes === undefined) await dokumentAendern(d.id, {bytes: n});
  }
  return summe;
}

/* --- Notizen (Striche und erkannte Handschrift je Seite) --- */
const packen = s => {
  const p = new Float32Array(s.pkte.length * 2);
  s.pkte.forEach(([x, y], i) => { p[2 * i] = x; p[2 * i + 1] = y; });
  return {...s, pkte: p};
};
const entpacken = s => {
  const p = [];
  for (let i = 0; i + 1 < s.pkte.length; i += 2) p.push([s.pkte[i], s.pkte[i + 1]]);
  return {...s, pkte: p};
};
const notizenBereich = dokId => IDBKeyRange.bound([dokId], [dokId, []]);
function eintragAus({striche, ocr, texte}) {
  const e = {striche: striche.map(packen)};
  if (ocr && ocr.length) { e.ocr = ocr; e.texte = texte || []; }
  return e;
}

// Alle Notizen eines Dokuments: Map seitenId -> {striche (Punkte als [[x, y], ...]), ocr, texte} (ocr: undefined,
// texte: [] ohne erkannte Handschrift)
export function notizenVon(dokId) {
  return tx('notizen', 'readonly', t => new Promise((ok, fehler) => {
    const out = new Map(), r = t.objectStore('notizen').openCursor(notizenBereich(dokId));
    r.onerror = () => fehler(r.error);
    r.onsuccess = () => {
      const c = r.result;
      if (!c) { ok(out); return; }
      const v = c.value;
      out.set(c.key[1], {striche: (v.striche || []).map(entpacken), ocr: v.ocr, texte: v.texte || []});
      c.continue();
    };
  }));
}

// Notizen einzelner Seiten schreiben ([[seitenId, {striche, ocr?, texte?}]], keine Striche: Eintrag weg) und das
// Dokument als geaendert vermerken, in einem Schritt. -> false, wenn es das Dokument nicht mehr gibt (dann wird
// nichts geschrieben)
export function notizenSchreiben(dokId, seiten) {
  return melden(tx(['dokumente', 'notizen'], 'readwrite', async t => {
    const d = t.objectStore('dokumente'), dok = await erledigt(d.get(dokId));
    if (!dok) return false;
    const n = t.objectStore('notizen');
    for (const [seitenId, notiz] of seiten) {
      if (notiz.striche.length) n.put(eintragAus(notiz), [dokId, seitenId]);
      else n.delete([dokId, seitenId]);
    }
    dok.geaendert = Date.now();
    await erledigt(d.put(dok));
    return true;
  }));
}

// Eine Seite aus einem Dokument nehmen (Minus im Editor): Felder des Dokuments setzen (seiten: die Liste ohne sie,
// vorschau?), ihre Notizen loeschen, als geaendert vermerken, in einem Schritt. Ihre Bilder raeumt
// bilderAufraeumen() beim naechsten Start weg. -> false, wenn es das Dokument nicht mehr gibt
export function seiteLoeschen(dokId, seitenId, felder) {
  return melden(tx(['dokumente', 'notizen'], 'readwrite', async t => {
    const d = t.objectStore('dokumente'), dok = await erledigt(d.get(dokId));
    if (!dok) return false;
    Object.assign(dok, felder, {geaendert: Date.now()});
    await erledigt(d.put(dok));
    await erledigt(t.objectStore('notizen').delete([dokId, seitenId]));
    return true;
  }));
}

/* --- Bilder ("Bild einfügen", tinte/bild.js ueber bilder.js) --- */
export const bildHolen = id => tx('bilder', 'readonly', t => erledigt(t.objectStore('bilder').get(id)));
export const bildSpeichern = ({id, ...b}) => tx('bilder', 'readwrite', async t => {
  const s = t.objectStore('bilder');
  if (!(await erledigt(s.count(id)))) await erledigt(s.put(b, id));
});
// Bilder, auf die keine Notiz mehr zeigt, loeschen (nur beim Start: siehe oben). -> Zahl der geloeschten
export function bilderAufraeumen() {
  return tx(['notizen', 'bilder'], 'readwrite', t => new Promise((ok, fehler) => {
    const gebraucht = new Set(), r = t.objectStore('notizen').openCursor();
    r.onerror = () => fehler(r.error);
    r.onsuccess = () => {
      const c = r.result;
      if (c) { for (const st of c.value.striche || []) if (st.bild) gebraucht.add(st.bild); c.continue(); return; }
      const k = t.objectStore('bilder').getAllKeys();
      k.onerror = () => fehler(k.error);
      k.onsuccess = () => {
        const weg = k.result.filter(id => !gebraucht.has(id));
        weg.forEach(id => t.objectStore('bilder').delete(id));
        ok(weg.length);
      };
    };
  }));
}

/* --- Sitzung (offene Reiter) --- */
export const sitzungLesen = schluessel => tx('sitzung', 'readonly', t => erledigt(t.objectStore('sitzung').get(schluessel)));
export const sitzungSchreiben = (schluessel, wert) =>
  tx('sitzung', 'readwrite', t => erledigt(t.objectStore('sitzung').put(wert, schluessel)));
