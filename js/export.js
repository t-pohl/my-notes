// PDF-Export von myNotes und sein Gegenstueck beim Import (bearbeitbares PDF). pdf-lib (vendor/pdf-lib, globales
// PDFLib) wird erst beim ersten Gebrauch geladen.
// Export: Das Original bleibt, wie es ist (Vektor, Text, Formulare, Lesezeichen); je Seite kommen zwei eigene
// Inhaltsstroeme dazu: "q" vor dem Original (schuetzt vor unausgeglichenem Grafikzustand) und danach die Notizen:
//   - "Q q <Matrix> cm": Anzeige-pt (y nach oben, Ursprung unten links der angezeigten Seite) -> Benutzerraum der
//     Seite, aus /Rotate und dem sichtbaren Kasten (CropBox geschnitten mit der MediaBox, wie pdf.js)
//   - Textmarker je Farbe als Form-XObject mit /Group /Transparency, deckend in TafelStift.markerFarbe, gezeichnet
//     mit /BM /Multiply - wie die Markerebenen am Bildschirm: gleiche Farbe deckt sich nicht ab, Farben mischen sich
//   - eingefuegte Bilder (tinte/bild.js) als Bild-XObjects unter Textmarker und Schrift, jedes Bild einmal im PDF
//   - Stiftstriche als kubische Kurven (TafelPdf.striche), unsichtbarer Text (GlyphLessFont, TafelPdf.text)
// Plus-Seiten werden karierte Seiten (Kaestchen als Vektor wie .blatt-kariert: hoch 26, quer 36 ueber die Breite), je beschriebene Seitenhoehe eine
// PDF-Seite: max(1, ceil(groesstes y)).
// Bearbeitbar (sobald eine Seite aus dem Original dabei ist, und immer bei leeren Notizen ohne Original, "＋ Notiz"):
// /MyNotesTinte [vor nach Ressourcen Inhalt] an jeder
// Seite (unsere beiden Stroeme und was vorher unter /Resources und /Contents stand) und der Anhang mynotes.json
// {format, version, titel, seiten: [{art, index | vorlage, w, h, pdf: Zahl der PDF-Seiten, striche, texte, ocr?}],
// bilder?: {id: {typ, breite, hoehe, datei}}}
// (ocr: erkannte Handschrift je Zeile wie in der Ablage, damit sie nach dem Re-Import nicht neu erkannt werden muss;
// bilder: die Bilddateien liegen unveraendert als eigene Anhaenge "datei" daneben). Version 2 seit den Bildern,
// zerlegen liest auch Version 1.
// zerlegen() macht beim Re-Import genau das rueckgaengig (unsere Stroeme erkennt es an der Referenz oder, wenn ein
// anderes Programm das PDF nur neu geschrieben hat, am Inhalt); passt etwas nicht (Seiten veraendert), bleibt die
// Tinte eingebrannt.
// Laesst sich das Original mit pdf-lib nicht bearbeiten, werden seine Seiten mit pdf.js zu Bildern (Hinweis).
import * as S from './speicher.js';
import {oeffnen} from './pdf.js';
import {kaestchenZahl} from './seiten.js';

export const ANHANG = 'mynotes.json';
const FORMAT = 'mynotes', VERSION = 2, VERSIONEN = [1, 2], TINTE = 'MyNotesTinte';
const KARO = '0.773 0.839 0.89';                         // #c5d6e3 wie .blatt-kariert (app.css)
const BILD_PX = 4e6;                                      // Bild-Ersatz: hoechstens so viele Pixel je Seite

let pdfLibLaden = null;
export function pdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  pdfLibLaden = pdfLibLaden || new Promise((ok, fehler) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/pdf-lib/pdf-lib.min.js', import.meta.url).href;
    s.onload = () => ok(window.PDFLib);
    s.onerror = () => { pdfLibLaden = null; s.remove(); fehler(new Error('pdf-lib lässt sich nicht laden.')); };
    document.head.appendChild(s);
  });
  return pdfLibLaden;
}

/* ------------------------------------------------------------ Seiten des Ausgabe-PDFs */

// Anzeige-Groesse und Matrix (Anzeige-pt -> Benutzerraum) einer Seite, wie pdf.js sie zeigt
function geometrie(seite) {
  const ordnen = b => ({x0: Math.min(b.x, b.x + b.width), y0: Math.min(b.y, b.y + b.height),
    x1: Math.max(b.x, b.x + b.width), y1: Math.max(b.y, b.y + b.height)});
  const m = ordnen(seite.getMediaBox()), c = ordnen(seite.getCropBox());
  let k = {x0: Math.max(m.x0, c.x0), y0: Math.max(m.y0, c.y0), x1: Math.min(m.x1, c.x1), y1: Math.min(m.y1, c.y1)};
  if (k.x1 <= k.x0 || k.y1 <= k.y0) k = m;
  let r = ((seite.getRotation().angle % 360) + 360) % 360;
  if (r % 90) r = 0;
  const quer = r === 90 || r === 270, b = k.x1 - k.x0, h = k.y1 - k.y0;
  const cm = {0: [1, 0, 0, 1, k.x0, k.y0], 90: [0, 1, -1, 0, k.x1, k.y0], 180: [-1, 0, 0, -1, k.x1, k.y1],
    270: [0, -1, 1, 0, k.x0, k.y1]}[r];
  return {W: quer ? h : b, H: quer ? b : h, cm: cm.map(window.TafelPdf.zahl).join(' ')};
}

// Karo einer Plus-Seite: Linien bei 0, 1, 2 ... Kaestchen von links und von oben (wie das Muster am Bildschirm),
// W / kaestchenZahl breit (hoch 26, quer 36 Kaestchen), 0,5 pt
function karo(W, H) {
  const z = window.TafelPdf.zahl, d = .25;              // Linie im ersten halben pt der Zelle, wie 1 px am Bildschirm
  const k = W / kaestchenZahl(W, H), n = Math.round(W / k);
  let o = `${KARO} RG 0.5 w 0 J\n`;
  for (let i = 0; i < n; i++) o += `${z(i * k + d)} 0 m ${z(i * k + d)} ${z(H)} l\n`;
  for (let i = 0; i * k < H - 1e-6; i++) o += `0 ${z(H - i * k - d)} m ${z(W)} ${z(H - i * k - d)} l\n`;
  return o + 'S\n';
}

// Zahl der PDF-Seiten eines Eintrags: Plus-Seiten so viele, wie beschrieben sind
function seitenZahl(e, n) {
  if (e.art !== 'neu') return 1;
  let unten = 0;
  for (const s of n.striche) for (const p of s.pkte) if (p[1] > unten) unten = p[1];
  for (const t of n.texte) if (t.y > unten) unten = t.y;
  return Math.max(1, Math.ceil(unten));
}

// Was von Seite k (0 = oben) eines Eintrags auf eine PDF-Seite kommt: Striche, die in sie hineinreichen
function teil(n, k, W, H) {
  if (!k && !n.striche.some(s => s.pkte.some(p => p[1] > 1))) return n;
  const striche = n.striche.filter(s => {
    let a = Infinity, b = -Infinity;
    for (const p of s.pkte) { if (p[1] < a) a = p[1]; if (p[1] > b) b = p[1]; }
    const rand = s.breite * W / H / 2;
    return a - rand < k + 1 && b + rand > k;
  });
  return {striche, texte: n.texte.filter(t => t.y < k + 1 && t.y + t.h > k)};
}

// Ressourcen der Seite als eigene Kopie (unsere Namen nie in geerbten oder geteilten Woerterbuechern)
function eigeneRessourcen(L, ctx, node) {
  const N = L.PDFName.of, alt = ctx.lookupMaybe(node.getInheritableAttribute(N('Resources')), L.PDFDict);
  const res = alt ? alt.clone(ctx) : ctx.obj({});
  for (const k of ['Font', 'XObject', 'ExtGState']) {
    const d = res.lookupMaybe(N(k), L.PDFDict);
    res.set(N(k), d ? d.clone(ctx) : ctx.obj({}));
  }
  node.set(N('Resources'), res);
  // freier Name in einem der drei Woerterbuecher
  return (art, wunsch, wert) => {
    const d = res.lookup(N(art), L.PDFDict);
    let name = wunsch;
    for (let i = 2; d.has(N(name)); i++) name = wunsch + i;
    d.set(N(name), wert);
    return name;
  };
}

// Inhalte einer Seite als Liste (Refs der Stroeme)
function inhalte(L, ctx, wert) {
  const v = wert instanceof L.PDFRef ? ctx.lookup(wert) : wert;
  if (v instanceof L.PDFArray) return v.asArray();
  return wert ? [wert] : [];
}

// GlyphLessFont fuer die unsichtbare Textebene (wie im Tafelbild-Export, Objekte 3-8)
function schriftObjekte(L, ctx) {
  const P = window.TafelPdf, ttf = P.ttf();
  const datei = ctx.register(ctx.flateStream(ttf, {Length1: ttf.length}));
  const besch = ctx.register(ctx.obj({Type: 'FontDescriptor', FontName: 'GlyphLessFont', Flags: 5,
    FontBBox: [0, -200, 500, 800], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 800, StemV: 80, FontFile2: datei}));
  const cid = ctx.register(ctx.obj({Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'GlyphLessFont',
    CIDSystemInfo: {Registry: L.PDFString.of('Adobe'), Ordering: L.PDFString.of('Identity'), Supplement: 0},
    FontDescriptor: besch, DW: 500, CIDToGIDMap: ctx.register(ctx.flateStream(P.karte()))}));
  return ctx.register(ctx.obj({Type: 'Font', Subtype: 'Type0', BaseFont: 'GlyphLessFont', Encoding: 'Identity-H',
    DescendantFonts: [cid], ToUnicode: ctx.register(ctx.flateStream(P.cmap()))}));
}

// Notizen einer Ausgabeseite anhaengen. k: Nummer der Seitenhoehe (Plus-Seiten), n: {striche, texte}
function tinteAnhaengen(L, pdf, seite, {karo: mitKaro, k, n}, gemeinsam, bearbeitbar) {
  const ctx = pdf.context, N = L.PDFName.of, P = window.TafelPdf, node = seite.node;
  const {W, H, cm} = geometrie(seite);
  const altRes = node.get(N('Resources')) || L.PDFNull, altInhalt = node.get(N('Contents')) || L.PDFNull;
  const dazu = eigeneRessourcen(L, ctx, node);
  const X = x => P.zahl(x * W), Y = y => P.zahl(H - (y - k) * H);
  let o = `Q\nq ${cm} cm\n`;
  if (mitKaro) o += karo(W, H);
  const namen = new Map();                               // Bild-id -> Name in den Ressourcen dieser Seite
  for (const s of n.striche) {
    const b = s.bild && gemeinsam.bilder && gemeinsam.bilder.get(s.bild);
    if (!b) continue;
    if (!namen.has(s.bild)) namen.set(s.bild, dazu('XObject', 'MyNb', b.ref));
    const [[x0, y0], [x1, y1]] = s.pkte;
    o += `q ${P.zahl((x1 - x0) * W)} 0 0 ${P.zahl((y1 - y0) * H)} ${P.zahl(x0 * W)} ${P.zahl(H - (y1 - k) * H)} cm ` +
      `/${namen.get(s.bild)} Do Q\n`;
  }
  o += '1 J 1 j\n';
  const marker = new Map();
  for (const s of n.striche) if (s.marker) { if (!marker.has(s.farbe)) marker.set(s.farbe, []); marker.get(s.farbe).push(s); }
  if (marker.size) {
    gemeinsam.gs = gemeinsam.gs || ctx.register(ctx.obj({Type: 'ExtGState', BM: 'Multiply'}));
    o += `q /${dazu('ExtGState', 'MyNgs', gemeinsam.gs)} gs\n`;
    for (const liste of marker.values()) {
      const form = ctx.register(ctx.flateStream('1 J 1 j\n' + P.striche(liste, X, Y, W, s => window.TafelStift.markerFarbe(s.farbe)),
        {Type: 'XObject', Subtype: 'Form', BBox: [0, 0, W, H], Group: {S: 'Transparency', I: true}, Resources: {}}));
      o += `/${dazu('XObject', 'MyNm', form)} Do\n`;
    }
    o += 'Q\n';
  }
  o += P.striche(n.striche.filter(s => !s.marker), X, Y, W);
  if (n.texte.length) {
    gemeinsam.schrift = gemeinsam.schrift || schriftObjekte(L, ctx);
    const pt = n.texte.map(t => ({s: t.s, x: t.x * W, y: (t.y - k) * H, w: t.w * W, h: t.h * H}));
    o += P.text(pt, dazu('Font', 'MyNF', gemeinsam.schrift), 1, x => x, y => H - y);
  }
  o += 'Q\n';
  gemeinsam.vor = gemeinsam.vor || ctx.register(ctx.flateStream('q\n'));
  const nach = ctx.register(ctx.flateStream(o));
  node.set(N('Contents'), ctx.obj([gemeinsam.vor, ...inhalte(L, ctx, node.get(N('Contents'))), nach]));
  if (bearbeitbar) node.set(N(TINTE), ctx.obj([gemeinsam.vor, nach, altRes, altInhalt]));
}

/* ------------------------------------------------------------ Laden */

async function originalLaden(L, bytes) {
  try { return await L.PDFDocument.load(bytes, {updateMetadata: false}); }
  catch (e) {
    if (!/encrypt/i.test(String(e && e.message))) throw e;
    return L.PDFDocument.load(bytes, {updateMetadata: false, password: ''});   // nur Besitzer-Passwort
  }
}

// Links auf andere Seiten zoegen beim Kopieren einzelner Seiten das halbe Dokument mit (Ziel-Seite, ihr /Parent ...):
// weg damit, ebenso /P und Artikel-Perlen (/B). Nur an Seiten, die in ein neues Dokument kopiert werden.
function fuerKopieLoesen(L, src, indizes) {
  const N = L.PDFName.of, ctx = src.context;
  for (const i of indizes) {
    const node = src.getPage(i).node;
    node.delete(N('B'));
    const annots = node.lookupMaybe(N('Annots'), L.PDFArray);
    if (!annots) continue;
    const behalten = annots.asArray().filter(r => {
      const a = ctx.lookupMaybe(r, L.PDFDict);
      if (!a) return false;
      a.delete(N('P'));
      if (a.get(N('Subtype')) !== N('Link')) return true;
      const ak = a.lookupMaybe(N('A'), L.PDFDict);
      return !a.has(N('Dest')) && !(ak && ak.get(N('S')) !== N('URI'));
    });
    node.set(N('Annots'), ctx.obj(behalten));
  }
}

// Bild-Ersatz: Seiten des Originals mit pdf.js als JPEG in ein neues PDF (Anzeige-Groesse, ohne Drehung)
async function alsBilder(L, original, indizes, pdf) {
  const aufgabe = oeffnen(new Uint8Array(original)), seiten = [];
  try {
    const doc = await aufgabe.promise;
    for (const i of indizes) {
      const p = await doc.getPage(i + 1), v1 = p.getViewport({scale: 1});
      const v = p.getViewport({scale: Math.min(2, Math.sqrt(BILD_PX / (v1.width * v1.height)))});
      const c = document.createElement('canvas');
      c.width = Math.round(v.width); c.height = Math.round(v.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await p.render({canvas: c, canvasContext: ctx, viewport: v}).promise;
      p.cleanup();
      const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85));
      c.width = c.height = 0;
      const bild = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      const s = pdf.addPage([v1.width, v1.height]);
      s.drawImage(bild, {x: 0, y: 0, width: v1.width, height: v1.height});
      seiten.push(s);
    }
  } finally { aufgabe.destroy(); }
  return seiten;
}

/* ------------------------------------------------------------ Export */

// Kuerzeste Dezimalzahl, die als Float32 (so liegen die Punkte in der Ablage) wieder genau denselben Wert ergibt:
// Re-Import und erneuter Export zeichnen dann exakt dasselbe
function kurz(v) {
  const f = Math.fround(v);
  for (let p = 6; p < 9; p++) { const z = Number(f.toPrecision(p)); if (Math.fround(z) === f) return z; }
  return Number(f.toPrecision(9));
}

// Notizen eines Dokuments aus der Ablage: Map seitenId -> {striche, ocr, texte}
const notizenLaden = dokId => S.notizenVon(dokId);

// Ausgabe-Dokument mit den Seiten des Originals (indizes, in dieser Reihenfolge) und sonst nichts; alle Seiten in
// der Reihenfolge des Originals: das Original selbst (behaelt Lesezeichen, Formulare ...). -> {pdf, quellSeiten}
async function grundlage(L, original, indizes, alle, bilder) {
  if (!indizes.length) return {pdf: await L.PDFDocument.create(), quellSeiten: []};   // nur Plus-Seiten
  if (bilder) {
    const pdf = await L.PDFDocument.create();
    return {pdf, quellSeiten: await alsBilder(L, original, indizes, pdf)};
  }
  const src = await originalLaden(L, original);
  if (alle && indizes.length === src.getPageCount() && indizes.every((x, i) => x === i)) {
    return {pdf: src, quellSeiten: src.getPages()};
  }
  fuerKopieLoesen(L, src, indizes);
  const pdf = await L.PDFDocument.create();
  return {pdf, quellSeiten: (await pdf.copyPages(src, indizes)).map(s => pdf.addPage(s))};
}

// Dokument dok (aus der Ablage) als PDF. nur: id einer Seite (Nur diese Seite) oder null (alle).
// fortschritt(text) meldet, woran gearbeitet wird; notizen: Map seitenId -> {striche, ocr?, texte} statt der Ablage
// (texte [{s, x, y, w, h}]: erkannte Handschrift in Anteilen der Seite wie die Striche). -> {bytes, hinweis}
export async function exportieren(dok, {nur = null, fortschritt = () => {}, notizen = null} = {}) {
  const L = await pdfLib();
  const original = dok.quelle ? await S.originalHolen(dok.quelle) : null;      // leere Notiz: keins
  if (dok.quelle && !original) throw new Error('Das Original-PDF fehlt.');
  notizen = notizen || await notizenLaden(dok.id);
  const eintraege = dok.seiten.filter(e => !nur || e.id === nur);
  if (!eintraege.length) throw new Error('Die Seite gibt es nicht mehr.');
  const indizes = eintraege.filter(e => e.art === 'quelle').map(e => e.index);
  try { return {bytes: await erzeugen(L, dok, original, notizen, eintraege, indizes, !nur, false, fortschritt), hinweis: ''}; }
  catch (err) {
    if (!indizes.length) throw err;
    console.warn('Original nicht mit pdf-lib bearbeitbar, Seiten als Bild', err);
    fortschritt('Seiten werden zu Bildern …');
    return {bytes: await erzeugen(L, dok, original, notizen, eintraege, indizes, !nur, true, fortschritt),
      hinweis: 'Das Original ließ sich nicht direkt übernehmen: Seiten als Bild exportiert (Text nicht durchsuchbar).'};
  }
}

async function erzeugen(L, dok, original, notizen, eintraege, indizes, alle, bilder, fortschritt) {
  const leer = {striche: [], texte: []};
  const {pdf, quellSeiten} = await grundlage(L, original, indizes, alle, bilder);
  // Ausgabeseiten in Dokument-Reihenfolge (die Originalseiten stehen schon in ihrer), Plus-Seiten dazwischen
  const ausgabe = [];                                     // [{seite, e, k, n}]
  let pos = 0, q = 0;
  for (const e of eintraege) {
    const n = notizen.get(e.id) || leer;
    if (e.art === 'quelle') { ausgabe.push({seite: quellSeiten[q++], e, k: 0, n}); pos++; }
    else for (let k = 0; k < seitenZahl(e, n); k++) ausgabe.push({seite: pdf.insertPage(pos++, [e.w, e.h]), e, k, n});
  }
  const bearbeitbar = indizes.length > 0 || !dok.quelle, gemeinsam = {bilder: new Map()};
  // Bilder: jedes einmal einbetten (PNG oder JPEG, wie in der Ablage)
  const bildDaten = new Map();
  for (const {n} of ausgabe) for (const s of n.striche) if (s.bild && !bildDaten.has(s.bild)) bildDaten.set(s.bild, null);
  for (const id of bildDaten.keys()) {
    const b = await S.bildHolen(id);
    if (!b) { console.warn('myNotes: Bild fehlt in der Ablage', id); continue; }
    bildDaten.set(id, b);
    const daten = new Uint8Array(b.daten);
    gemeinsam.bilder.set(id, await (b.typ === 'image/jpeg' ? pdf.embedJpg(daten) : pdf.embedPng(daten)));
  }
  ausgabe.forEach(({seite, e, k, n}, i) => {
    if (i % 10 === 0) fortschritt(`PDF wird erstellt … Seite ${i + 1} von ${ausgabe.length}`);
    const g = geometrie(seite);
    tinteAnhaengen(L, pdf, seite, {karo: e.art === 'neu', k, n: teil(n, k, g.W, g.H)}, gemeinsam, bearbeitbar);
  });
  if (bearbeitbar) {
    let j = 0;
    const seiten = eintraege.map(e => {
      const n = notizen.get(e.id) || leer;
      return {...(e.art === 'quelle' ? {art: 'quelle', index: j++} : {art: 'neu', vorlage: e.vorlage || 'kariert'}),
        w: e.w, h: e.h, pdf: seitenZahl(e, n),
        striche: n.striche.map(s => ({...s, pkte: s.pkte.map(p => [kurz(p[0]), kurz(p[1])])})), texte: n.texte,
        ...(n.ocr && n.ocr.length ? {ocr: n.ocr} : {})};
    });
    const bilder = {};
    for (const [id, b] of bildDaten) {
      if (!b) continue;
      const datei = `mynotes-bild-${id}.${b.typ === 'image/jpeg' ? 'jpg' : 'png'}`;
      bilder[id] = {typ: b.typ, breite: b.breite, hoehe: b.hoehe, datei};
      await pdf.attach(new Uint8Array(b.daten), datei, {mimeType: b.typ, description: 'myNotes: eingefügtes Bild'});
    }
    // eingang: woher eine Lieferung von stundenVorbereiten kam (eingang.js); damit legt der Laptop das Beschriebene
    // aus der NAS-Sicherung in Aus_der_Stunde ab
    await pdf.attach(new TextEncoder().encode(JSON.stringify({format: FORMAT, version: VERSION, titel: dok.titel, seiten,
      ...(Object.keys(bilder).length ? {bilder} : {}), ...(dok.eingang ? {eingang: dok.eingang} : {})})),
      ANHANG, {mimeType: 'application/json',
        description: 'myNotes: Notizen zum Weiterbearbeiten (das PDF wieder in myNotes importieren)'});
  }
  pdf.setTitle(dok.titel);
  pdf.setProducer('myNotes');
  fortschritt('PDF wird gespeichert …');
  return pdf.save({updateFieldAppearances: false});
}

// Dateiname wie beim Tafelbild: Titel und Datum (nur diese Seite: mit Seitenzahl)
export function dateiname(titel, seite = 0) {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  const t = (titel || 'myNotes').replace(/\s*[\\/:*?"<>|]+\s*/g, ' - ').trim();
  return `${t}${seite ? ` – Seite ${seite}` : ''} ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.pdf`;
}

/* ------------------------------------------------------------ Zerlegen (Re-Import) */

// Nicht mehr erreichbare Objekte loeschen (pdf-lib schreibt sonst alles, auch abgeloeste Tinte und den Anhang)
function aufraeumen(L, pdf) {
  const ctx = pdf.context, gesehen = new Set(), offen = [];
  const besuchen = o => {
    if (o instanceof L.PDFRef) { if (!gesehen.has(o.tag)) { gesehen.add(o.tag); offen.push(ctx.lookup(o)); } }
    else if (o instanceof L.PDFDict) for (const [, v] of o.entries()) besuchen(v);
    else if (o instanceof L.PDFArray) for (const v of o.asArray()) besuchen(v);
    else if (o instanceof L.PDFStream) besuchen(o.dict);
  };
  besuchen(ctx.trailerInfo.Root);
  besuchen(ctx.trailerInfo.Info);
  while (offen.length) besuchen(offen.pop());
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!gesehen.has(ref.tag)) ctx.delete(ref);
}

// Bearbeitbares myNotes-PDF zurueck in Original und Notizen. -> {original (Uint8Array; null: leere Notiz, nur
// Plus-Seiten), titel, seiten: [{art, index |
// vorlage, w, h}], striche, texte, ocr: je Seite, ungeprueft, bilder: [{id, typ, daten, breite, hoehe}] ungeprueft,
// eingang ungeprueft} oder null (kein Anhang: normales PDF) oder {eingebrannt: true}
// (Anhang da, aber das PDF passt nicht mehr dazu, oder eine neuere Fassung).
export async function zerlegen(bytes) {
  const L = await pdfLib(), N = L.PDFName.of, nein = {eingebrannt: true};
  let pdf;
  try { pdf = await L.PDFDocument.load(bytes, {updateMetadata: false, ignoreEncryption: true}); }
  catch (_) { return nein; }
  if (pdf.isEncrypted) return nein;                      // eigene Exporte sind nie verschluesselt
  const anhang = pdf.getAttachments().find(a => a.name === ANHANG);
  if (!anhang) return null;
  let d;
  try { d = JSON.parse(new TextDecoder().decode(anhang.data)); } catch (_) { return nein; }
  if (!d || d.format !== FORMAT || !VERSIONEN.includes(d.version) || !Array.isArray(d.seiten)
      || !d.seiten.every(s => Number.isInteger(s.pdf) && s.pdf > 0)
      || d.seiten.reduce((n, s) => n + s.pdf, 0) !== pdf.getPageCount()) return nein;
  const ctx = pdf.context;
  // Derselbe Strom: dieselbe Referenz oder (Programme, die beim Neuschreiben Kopien anlegen) derselbe Inhalt
  const daten = r => {
    const s = ctx.lookup(r);
    try { return s instanceof L.PDFRawStream ? L.decodePDFRawStream(s).decode() : null; } catch (_) { return null; }
  };
  const gleich = (a, b) => {
    if (!(a instanceof L.PDFRef) || !(b instanceof L.PDFRef)) return false;
    if (a.tag === b.tag) return true;
    const x = daten(a), y = daten(b);
    return Boolean(x && y) && x.length === y.length && x.every((v, i) => v === y[i]);
  };
  const weg = [];
  let i = 0;
  for (const s of d.seiten) {
    for (let j = 0; j < s.pdf; j++, i++) {
      const node = pdf.getPage(i).node, m = node.lookupMaybe(N(TINTE), L.PDFArray);
      if (!m || m.size() !== 4) return nein;
      const [vor, nach, altRes, altInhalt] = m.asArray(), jetzt = inhalte(L, ctx, node.get(N('Contents')));
      const soll = [vor, ...inhalte(L, ctx, altInhalt === L.PDFNull ? null : altInhalt), nach];
      if (jetzt.length !== soll.length || !jetzt.every((r, x) => gleich(r, soll[x]))) return nein;
      if (s.art === 'neu') { if (soll.length !== 2) return nein; weg.push(i); }
      if (altInhalt === L.PDFNull) node.delete(N('Contents')); else node.set(N('Contents'), altInhalt);
      if (altRes === L.PDFNull) node.delete(N('Resources')); else node.set(N('Resources'), altRes);
      node.delete(N(TINTE));
    }
  }
  const bilder = [], dateien = new Map(pdf.getAttachments().map(a => [a.name, a]));
  for (const [id, b] of Object.entries(d.bilder && typeof d.bilder === 'object' ? d.bilder : {})) {
    const a = b && dateien.get(b.datei);
    if (!a || b.datei === ANHANG) continue;
    const daten = a.data.buffer.slice(a.data.byteOffset, a.data.byteOffset + a.data.byteLength);
    bilder.push({id, typ: b.typ, daten, breite: b.breite, hoehe: b.hoehe, datei: b.datei});
  }
  const ohneOriginal = !d.seiten.some(s => s.art === 'quelle');
  if (!ohneOriginal) {
    for (const k of weg.reverse()) pdf.removePage(k);
    pdf.detach(ANHANG);
    for (const b of bilder) pdf.detach(b.datei);
    aufraeumen(L, pdf);
  }
  return {original: ohneOriginal ? null : await pdf.save({updateFieldAppearances: false}), titel: d.titel,
    seiten: d.seiten.map(s => (s.art === 'quelle' ? {art: 'quelle', index: s.index, w: s.w, h: s.h}
      : {art: 'neu', vorlage: s.vorlage || 'kariert', w: s.w, h: s.h})),
    striche: d.seiten.map(s => s.striche || []), texte: d.seiten.map(s => s.texte || []), ocr: d.seiten.map(s => s.ocr),
    bilder, eingang: d.eingang};
}
