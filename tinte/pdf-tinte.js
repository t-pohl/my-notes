/* --- Stiftschrift als PDF (TafelPdf): Operatoren fuer Inhaltsstroeme, gemeinsam fuer den PDF-Export der Tafelbilder
       (eigener PDF-Schreiber, TafelExport) und myNotes (pdf-lib). Nur Text, keine Objekte: Jeder Schreiber legt Seiten,
       Ressourcen und die Schrift-Objekte selbst an, mit den Bausteinen von hier.
       - Striche: quadratische Kurven durch die Mittelpunkte wie TafelStift (zeichne), als kubische; Linienenden rund.
         X, Y bilden einen Punkt (relativ, wie die Striche) auf pt ab, b eine relative Strichbreite auf pt.
       - Textmarker: deckend in der aufgehellten Farbe (TafelStift.markerFarbe); in myNotes je Farbe in einer
         Transparenzgruppe, die mit /BM /Multiply auf die Seite kommt (wie die Markerflaechen am Bildschirm).
       - Unsichtbare Textebene (wie OCR-PDFs): Schrift "GlyphLessFont" ohne sichtbare Zeichen (CID = UTF-16,
         ToUnicode identisch), Breite per Tz auf die Wortbreite gestreckt - Suchen, Markieren und Kopieren
         funktionieren. Bausteine der Schrift: ttf(), karte() (CIDToGIDMap), cmap() (ToUnicode). --- */
window.TafelPdf = (function () {
  'use strict';
  // GlyphLessFont: TrueType mit einer leeren Glyphe (Breite 500/1000), erzeugt mit fontTools (FontBuilder)
  const SCHRIFT = 'AAEAAAAKAIAAAwAgT1MvMkUAQ7AAAAEoAAAAYGNtYXAADABzAAABkAAAADRnbHlmAAAAAAAAAcwAAAABaGVhZC2HeZYAAACsAAAANmhoZWEDIgEuAAAA5AAAACRobXR4AfQAAAAAAYgAAAAGbG9jYQAAAAAAAAHEAAAABm1heHAAAwACAAABCAAAACBuYW1lGZ8ZNAAAAdAAAABycG9zdGZrdmwAAAJEAAAAKwABAAAAAQAAtin/5V8PPPUAAwPoAAAAAOc4nFsAAAAA5zicWwAAAAAAAAAAAAAAAwACAAAAAAAAAAEAAAMg/zgAAAH0AAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwH0AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAIAMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAAB9AAAAAAAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAIP//AAAAIP///+EAAQAAAAAAAAAAAAAAAAAAAAAAAAAEADYAAQAAAAAAAQANAAAAAQAAAAAAAgAHAA0AAwABBAkAAQAaABQAAwABBAkAAgAOAC5HbHlwaExlc3NGb250UmVndWxhcgBHAGwAeQBwAGgATABlAHMAcwBGAG8AbgB0AFIAZQBnAHUAbABhAHIAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAECBGxlZXIA';
  const zahl = x => (Math.round(x * 100) / 100).toString();
  // Farbe als PDF-Operanden: '#rrggbb' oder 'rgb(r, g, b)' (wie TafelStift.markerFarbe)
  function rgb(farbe) {
    let k;
    if (farbe[0] === '#') { const n = parseInt(farbe.slice(1), 16); k = [n >> 16, (n >> 8) & 255, n & 255]; }
    else k = (farbe.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
    return k.map(v => zahl(v / 255)).join(' ');
  }
  // Pfad eines Strichs ohne Malbefehl (der Aufrufer haengt " S" an); X, Y liefern fertige Zahlen (zahl)
  function pfad(p, X, Y) {
    let o = `${X(p[0][0])} ${Y(p[0][1])} m\n`;
    if (p.length === 1) return o + `${X(p[0][0])} ${Y(p[0][1])} l`;
    let a = p[0];
    for (let i = 1; i < p.length - 1; i++) {
      const q = p[i], e = [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2];
      o += `${X(a[0] + 2 / 3 * (q[0] - a[0]))} ${Y(a[1] + 2 / 3 * (q[1] - a[1]))} ` +
        `${X(e[0] + 2 / 3 * (q[0] - e[0]))} ${Y(e[1] + 2 / 3 * (q[1] - e[1]))} ${X(e[0])} ${Y(e[1])} c\n`;
      a = e;
    }
    return o + `${X(p[p.length - 1][0])} ${Y(p[p.length - 1][1])} l`;
  }
  // Striche als Operatoren (ohne "1 J 1 j", das setzt der Aufrufer einmal je Strom). farbe: Strich -> Farbe
  // (Stift: s.farbe; Textmarker: TafelStift.markerFarbe(s.farbe))
  function striche(liste, X, Y, b, farbe = s => s.farbe) {
    let o = '';
    for (const s of liste) {
      if (!s.pkte.length || s.bild) continue;           // Bilder legt der Schreiber selbst an (myNotes: export.js)
      o += `${rgb(farbe(s))} RG ${zahl(s.breite * b)} w\n${pfad(s.pkte, X, Y)} S\n`;
    }
    return o;
  }
  // Unsichtbarer Text: texte [{s, x, y, w, h}] (y oben, h Zeilenhoehe, in Einheiten des Aufrufers), schrift: Name der
  // Ressource; k: Einheit -> pt, x(v), y(v): Lage -> pt (y nach oben). Hoehe = Zeilenrechteck, Grundlinie 20 % darueber.
  function text(texte, schrift, k, x, y) {
    if (!texte.length) return '';
    let o = 'BT 3 Tr\n';
    for (const t of texte) {
      const codes = [...t.s].map(ch => { const c = ch.codePointAt(0); return c > 0xFFFF ? 0x3F : c; });
      const fs = t.h * k;
      o += `/${schrift} ${zahl(fs)} Tf ${zahl(100 * t.w * k / (codes.length * .5 * fs))} Tz 1 0 0 1 ${zahl(x(t.x))} ` +
        `${zahl(y(t.y + t.h) + .2 * fs)} Tm <${codes.map(c => c.toString(16).padStart(4, '0')).join('')}> Tj\n`;
    }
    return o + 'ET\n';
  }
  const ttf = () => Uint8Array.from(atob(SCHRIFT), c => c.charCodeAt(0));
  function karte() {                                     // CIDToGIDMap: jede CID -> Glyphe 1
    const k = new Uint8Array(131072);
    for (let i = 1; i < k.length; i += 2) k[i] = 1;
    return k;
  }
  function cmap() {                                      // ToUnicode: CID = UTF-16-Code (ohne Ersatzzeichen-Haelften)
    const bereiche = [];
    for (let hb = 0; hb < 256; hb++) if (hb < 0xD8 || hb > 0xDF) { const x = hb.toString(16).padStart(2, '0'); bereiche.push(`<${x}00> <${x}ff> <${x}00>`); }
    let c = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
      '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n';
    for (let i = 0; i < bereiche.length; i += 100) {
      const b = bereiche.slice(i, i + 100); c += `${b.length} beginbfrange\n${b.join('\n')}\nendbfrange\n`;
    }
    return c + 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
  }
  return {zahl, rgb, pfad, striche, text, ttf, karte, cmap};
}());
