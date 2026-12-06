// Spike (Phase 0): Export mit pdf-lib und Zerlegen beim Re-Import (bearbeitbares PDF).
// Je Seite zwei eigene Inhaltsstroeme: "q" vor dem Original (schuetzt vor unausgeglichenem Grafikzustand) und
// "Q ... Tinte ..." danach; /MyNotesTinte [vor nach] an der Seite merkt sich beide, damit der Re-Import genau sie
// wieder entfernt. Die Notizen liegen als Anhang mynotes.json bei.
import {SCHRIFT} from './schrift.js';
import {stiftOps, markerOps, textOps, karoOps, anzeigeMatrix} from './pdftinte.js';

const ANHANG = 'mynotes.json', FORMAT = 'mynotes', VERSION = 1;

function schriftObjekte(ctx, L) {             // GlyphLessFont wie im Tafelbild-Export (folien.js pdf(), Objekte 3-8)
  const ttf = Uint8Array.from(atob(SCHRIFT), c => c.charCodeAt(0));
  const datei = ctx.register(ctx.stream(ttf, {Length1: ttf.length}));
  const karte = new Uint8Array(131072); for (let i = 1; i < karte.length; i += 2) karte[i] = 1;
  const gid = ctx.register(ctx.flateStream(karte));
  const bereiche = [];
  for (let hb = 0; hb < 256; hb++) if (hb < 0xD8 || hb > 0xDF) { const x = hb.toString(16).padStart(2, '0'); bereiche.push(`<${x}00> <${x}ff> <${x}00>`); }
  let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n';
  for (let i = 0; i < bereiche.length; i += 100) { const b = bereiche.slice(i, i + 100); cmap += `${b.length} beginbfrange\n${b.join('\n')}\nendbfrange\n`; }
  cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
  const uni = ctx.register(ctx.flateStream(cmap));
  const besch = ctx.register(ctx.obj({Type: 'FontDescriptor', FontName: 'GlyphLessFont', Flags: 5, FontBBox: [0, -200, 500, 800],
    ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 800, StemV: 80, FontFile2: datei}));
  const cid = ctx.register(ctx.obj({Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'GlyphLessFont',
    CIDSystemInfo: {Registry: L.PDFString.of('Adobe'), Ordering: L.PDFString.of('Identity'), Supplement: 0},
    FontDescriptor: besch, DW: 500, CIDToGIDMap: gid}));
  return ctx.register(ctx.obj({Type: 'Font', Subtype: 'Type0', BaseFont: 'GlyphLessFont', Encoding: 'Identity-H',
    DescendantFonts: [cid], ToUnicode: uni}));
}

// Ressourcen der Seite als eigene Kopie (sonst landen unsere Namen in geerbten/geteilten Woerterbuechern)
function eigeneRessourcen(ctx, L, node) {
  const N = L.PDFName.of, alt = ctx.lookupMaybe(node.getInheritableAttribute(N('Resources')), L.PDFDict);
  const res = alt ? alt.clone(ctx) : ctx.obj({});
  for (const k of ['Font', 'XObject', 'ExtGState']) {
    const d = res.lookupMaybe(N(k), L.PDFDict);
    res.set(N(k), d ? d.clone(ctx) : ctx.obj({}));
  }
  node.set(N('Resources'), res);
  return k => res.lookup(N(k), L.PDFDict);
}

function inhaltAlsListe(ctx, L, node) {
  const N = L.PDFName.of, c = node.get(N('Contents')), v = c && ctx.lookup(c);
  if (v instanceof L.PDFArray) return v;
  const liste = ctx.obj(c ? [c] : []);
  node.set(N('Contents'), liste);
  return liste;
}

// seiten: [{art: 'quelle', index} | {art: 'neu', w, h}], notizen: [{striche, texte}] je Ausgabeseite
export async function exportieren(original, seiten, notizen, {titel = 'myNotes'} = {}) {
  const L = window.PDFLib, N = L.PDFName.of;
  let pdf;
  try { pdf = await L.PDFDocument.load(original, {updateMetadata: false}); }
  catch (e) {
    if (!/encrypt/i.test(String(e && e.message))) throw e;
    pdf = await L.PDFDocument.load(original, {updateMetadata: false, password: ''});
  }
  const ctx = pdf.context;
  seiten.forEach((s, i) => { if (s.art === 'neu') pdf.insertPage(i, [s.w, s.h]); });
  let schrift = null;
  const gs = ctx.register(ctx.obj({Type: 'ExtGState', BM: 'Multiply'}));
  for (let i = 0; i < seiten.length; i++) {
    const seite = pdf.getPage(i), node = seite.node, n = notizen[i] || {striche: [], texte: []};
    const neu = seiten[i].art === 'neu';
    const {W, H, cm} = anzeigeMatrix(neu ? 0 : seite.getRotation().angle, seite.getCropBox());
    const res = eigeneRessourcen(ctx, L, node);
    let o = `Q\nq ${cm} cm\n`;
    if (neu) o += karoOps(W, H);
    const farben = [...new Set(n.striche.filter(s => s.marker).map(s => s.farbe))];
    farben.forEach((farbe, k) => {
      const form = ctx.register(ctx.flateStream(markerOps(n.striche.filter(s => s.marker && s.farbe === farbe), W, H),
        {Type: 'XObject', Subtype: 'Form', BBox: [0, 0, W, H], Group: {S: 'Transparency', I: true}, Resources: {}}));
      res('XObject').set(N(`MNm${k}`), form);
    });
    if (farben.length) { res('ExtGState').set(N('MNgs'), gs); o += 'q /MNgs gs ' + farben.map((_, k) => `/MNm${k} Do`).join(' ') + ' Q\n'; }
    o += stiftOps(n.striche, W, H);
    if (n.texte && n.texte.length) {
      schrift = schrift || schriftObjekte(ctx, L);
      res('Font').set(N('MNF'), schrift);
      o += textOps(n.texte, W, H, 'MNF');
    }
    o += 'Q\n';
    const vor = ctx.register(ctx.flateStream('q\n')), nach = ctx.register(ctx.flateStream(o));
    const liste = inhaltAlsListe(ctx, L, node);
    liste.insert(0, vor); liste.push(nach);
    node.set(N('MyNotesTinte'), ctx.obj([vor, nach]));
  }
  const daten = {format: FORMAT, version: VERSION, seiten: seiten.map((s, i) => ({...s, striche: (notizen[i] || {}).striche || [],
    texte: (notizen[i] || {}).texte || []}))};
  await pdf.attach(new TextEncoder().encode(JSON.stringify(daten)), ANHANG,
    {mimeType: 'application/json', description: 'myNotes: Striche zum Weiterbearbeiten'});
  pdf.setTitle(titel);
  pdf.setProducer('myNotes');
  return pdf.save();
}

// Re-Import: hat das PDF einen passenden Anhang und je Seite genau unsere Stroeme am Rand, wird es zurueck in
// Original + Notizen zerlegt. Sonst null (normal importieren, Tinte bleibt eingebrannt).
export async function zerlegen(bytes) {
  const L = window.PDFLib, N = L.PDFName.of;
  const pdf = await L.PDFDocument.load(bytes, {updateMetadata: false, ignoreEncryption: true});
  if (pdf.isEncrypted) return null;           // eigene Exporte sind nie verschluesselt
  const anhang = pdf.getAttachments().find(a => a.name === ANHANG);
  if (!anhang) return null;
  let daten;
  try { daten = JSON.parse(new TextDecoder().decode(anhang.data)); } catch (_) { return null; }
  if (daten.format !== FORMAT || daten.version !== VERSION || daten.seiten.length !== pdf.getPageCount()) return null;
  const ctx = pdf.context;
  for (let i = 0; i < daten.seiten.length; i++) {
    const node = pdf.getPage(i).node, m = node.lookupMaybe(N('MyNotesTinte'), L.PDFArray);
    const c = ctx.lookupMaybe(node.get(N('Contents')), L.PDFArray);
    if (!m || m.size() !== 2 || !c || c.size() < 2) return null;
    const gleich = (a, b) => a instanceof L.PDFRef && b instanceof L.PDFRef && a.tag === b.tag;
    if (!gleich(c.get(0), m.get(0)) || !gleich(c.get(c.size() - 1), m.get(1))) return null;
    c.remove(c.size() - 1); c.remove(0);
    node.delete(N('MyNotesTinte'));
  }
  for (let i = daten.seiten.length - 1; i >= 0; i--) if (daten.seiten[i].art === 'neu') pdf.removePage(i);
  pdf.detach(ANHANG);
  const original = await pdf.save();
  return {original, seiten: daten.seiten.map(({striche, texte, ...s}) => s),
    notizen: daten.seiten.map(s => ({striche: s.striche, texte: s.texte}))};
}
