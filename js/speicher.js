// Ablage von myNotes auf dem Geraet: IndexedDB "mynotes" (nie "tafelbild-notizen": dessen 14-Tage-Aufraeumen der
// Tafelbilder laeuft fuer den ganzen Origin t-pohl.github.io). Kein Ablaufdatum.
// Binaeres als ArrayBuffer, nie als Blob: WebKit kann Blobs in fluechtigen Sitzungen (privates Surfen, Playwright)
// nicht ablegen ("Error preparing Blob/File data to be stored in object store").
//   ordner     {id, name, eltern (id | null = oberste Ebene), erstellt}
//   dokumente  {id, titel (je Ordner eindeutig), ordner (id | null), erstellt, geaendert,
//               quelle (SHA-256 des Originals), bytes (Groesse des Originals),
//               seiten: [{id, art: 'quelle', index} | {id, art: 'neu', vorlage: 'kariert', w, h}],
//               vorschau (ArrayBuffer, JPEG der ersten Seite),
//               gesichert (Zeit der letzten NAS-Sicherung | null)}
//   originale  SHA-256 -> ArrayBuffer des unveraenderten PDFs (dasselbe PDF zweimal importiert: nur einmal gespeichert)
//   notizen    [dokId, seitenId] -> {striche, ocr} (Editor)
//   sitzung    Schluessel -> Wert (offene Reiter, aktive Seite; Editor)
const NAME = 'mynotes', VERSION = 1;
let verbindung = null;

export function db() {
  if (verbindung) return verbindung;
  verbindung = new Promise((ok, fehler) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('ordner')) d.createObjectStore('ordner', {keyPath: 'id'}).createIndex('eltern', 'eltern');
      if (!d.objectStoreNames.contains('dokumente')) d.createObjectStore('dokumente', {keyPath: 'id'}).createIndex('ordner', 'ordner');
      for (const s of ['originale', 'notizen', 'sitzung']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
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
export async function ordnerAendern(id, felder) {
  return tx('ordner', 'readwrite', async t => {
    const s = t.objectStore('ordner'), o = await erledigt(s.get(id));
    if (!o) throw new Error('Ordner gibt es nicht mehr.');
    Object.assign(o, felder);
    await erledigt(s.put(o));
    return o;
  });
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
  await tx('ordner', 'readwrite', t => { ids.forEach(i => t.objectStore('ordner').delete(i)); });
}

/* --- Dokumente --- */
export const dokumenteAlle = () => tx('dokumente', 'readonly', t => erledigt(t.objectStore('dokumente').getAll()));
export const dokumentHolen = id => tx('dokumente', 'readonly', t => erledigt(t.objectStore('dokumente').get(id)));
export async function dokumenteIn(ordner) {
  // Index ueber null geht nicht (null ist kein gueltiger Schluessel): oberste Ebene ueber alle
  if (ordner === null) return (await dokumenteAlle()).filter(d => d.ordner === null);
  return tx('dokumente', 'readonly', t => erledigt(t.objectStore('dokumente').index('ordner').getAll(ordner)));
}
// Neues Dokument mit seinem Original (Original nur, wenn es noch nicht da ist)
export async function dokumentAnlegen(dok, original) {
  return tx(['dokumente', 'originale'], 'readwrite', async t => {
    const o = t.objectStore('originale');
    if (original && !(await erledigt(o.count(dok.quelle)))) await erledigt(o.put(original, dok.quelle));
    await erledigt(t.objectStore('dokumente').add(dok));
    return dok;
  });
}
export async function dokumentAendern(id, felder) {
  return tx('dokumente', 'readwrite', async t => {
    const s = t.objectStore('dokumente'), d = await erledigt(s.get(id));
    if (!d) throw new Error('Dokument gibt es nicht mehr.');
    Object.assign(d, felder);
    await erledigt(s.put(d));
    return d;
  });
}
// Dokument mit Notizen loeschen; das Original nur, wenn kein anderes Dokument es braucht
export async function dokumentLoeschen(id) {
  return tx(['dokumente', 'originale', 'notizen'], 'readwrite', async t => {
    const s = t.objectStore('dokumente'), d = await erledigt(s.get(id));
    if (!d) return;
    await erledigt(s.delete(id));
    const andere = (await erledigt(s.getAll())).some(x => x.quelle === d.quelle);
    if (!andere) await erledigt(t.objectStore('originale').delete(d.quelle));
    await erledigt(t.objectStore('notizen').delete(IDBKeyRange.bound([id], [id, []])));
  });
}
export const originalHolen = hash => tx('originale', 'readonly', t => erledigt(t.objectStore('originale').get(hash)));
export const originaleZahl = () => tx('originale', 'readonly', t => erledigt(t.objectStore('originale').count()));

// Was myNotes belegt (Originale je einmal, Vorschauen), in Bytes. Nicht navigator.storage.estimate(): Browser geben
// geloeschten Platz erst spaeter frei (Chromium und Safari raeumen ihre Datenbankdateien verzoegert auf), die Zahl
// wuerde nach dem Loeschen nicht kleiner. Dokumente von vor dem Feld bytes werden einmal nachgemessen.
export async function belegung() {
  const doks = await dokumenteAlle(), originale = new Map();
  let summe = 0;
  for (const d of doks) {
    summe += d.vorschau ? d.vorschau.byteLength : 0;
    if (!originale.has(d.quelle) || originale.get(d.quelle) === undefined) originale.set(d.quelle, d.bytes);
  }
  for (const [hash, bytes] of originale) {
    if (bytes !== undefined) { summe += bytes; continue; }
    const o = await originalHolen(hash);
    const n = o ? o.byteLength : 0;
    summe += n;
    for (const d of doks) if (d.quelle === hash && d.bytes === undefined) await dokumentAendern(d.id, {bytes: n});
  }
  return summe;
}
