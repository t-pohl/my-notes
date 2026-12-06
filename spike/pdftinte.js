// Spike (Phase 0): Striche -> PDF-Operatoren. Vorlage fuer tinte/pdf-tinte.js (TafelPdf) in Phase 1.
// Koordinaten: Striche relativ zur angezeigten Seite (x, y in 0..1, y nach unten), Breite relativ zur Seitenbreite.
// Ausgabe in "Anzeige-pt, y nach oben" (Ursprung unten links der angezeigten Seite); die Matrix aus anzeigeMatrix()
// bildet das auf den Benutzerraum der Seite ab (/Rotate, CropBox).

const zahl = x => (Math.round(x * 100) / 100).toString();
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => zahl(v / 255)).join(' '); };
export const MARKER_DECKUNG = .5;
export const markerHex = hex => {          // wie markerFarbe in folien.js, als #rrggbb
  const n = parseInt(hex.slice(1), 16), k = [n >> 16, (n >> 8) & 255, n & 255];
  return '#' + k.map(c => Math.round(255 - MARKER_DECKUNG * (255 - c)).toString(16).padStart(2, '0')).join('');
};

// Pfad eines Strichs: quadratische Kurven durch die Mittelpunkte wie zeichne() in folien.js, als kubische
function pfad(p, X, Y) {
  let o = `${X(p[0][0])} ${Y(p[0][1])} m\n`;
  if (p.length === 1) return o + `${X(p[0][0])} ${Y(p[0][1])} l\n`;
  let a = p[0];
  for (let i = 1; i < p.length - 1; i++) {
    const q = p[i], e = [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2];
    o += `${X(a[0] + 2 / 3 * (q[0] - a[0]))} ${Y(a[1] + 2 / 3 * (q[1] - a[1]))} ` +
      `${X(e[0] + 2 / 3 * (q[0] - e[0]))} ${Y(e[1] + 2 / 3 * (q[1] - e[1]))} ${X(e[0])} ${Y(e[1])} c\n`;
    a = e;
  }
  return o + `${X(p[p.length - 1][0])} ${Y(p[p.length - 1][1])} l\n`;
}

// Stiftstriche (ohne Marker) als Operatoren
export function stiftOps(striche, W, H) {
  const X = x => zahl(x * W), Y = y => zahl(H - y * H);
  let o = '1 J 1 j\n';
  for (const s of striche) {
    if (s.marker || !s.pkte.length) continue;
    o += `${rgb(s.farbe)} RG ${zahl(s.breite * W)} w\n` + pfad(s.pkte, X, Y) + 'S\n';
  }
  return o;
}

// Textmarker einer Farbe: deckend in der aufgehellten Farbe (Inhalt einer Transparenzgruppe, die mit Multiply
// auf die Seite kommt - gleiche Farbe deckt sich nicht ab, verschiedene Farben mischen sich wie am Bildschirm)
export function markerOps(striche, W, H) {
  const X = x => zahl(x * W), Y = y => zahl(H - y * H);
  let o = '1 J 1 j\n';
  for (const s of striche) {
    if (!s.pkte.length) continue;
    o += `${rgb(markerHex(s.farbe))} RG ${zahl(s.breite * W)} w\n` + pfad(s.pkte, X, Y) + 'S\n';
  }
  return o;
}

// Unsichtbarer Text (3 Tr) mit der GlyphLessFont (CID = UTF-16), Wortbreite per Tz. t: {s, x, y, w, h} relativ.
export function textOps(texte, W, H, schrift) {
  if (!texte.length) return '';
  let o = 'BT 3 Tr\n';
  for (const t of texte) {
    const codes = [...t.s].map(ch => { const c = ch.codePointAt(0); return c > 0xFFFF ? 0x3F : c; });
    const fs = t.h * H;
    o += `/${schrift} ${zahl(fs)} Tf ${zahl(100 * t.w * W / (codes.length * .5 * fs))} Tz 1 0 0 1 ${zahl(t.x * W)} ` +
      `${zahl(H - (t.y + t.h) * H + .2 * fs)} Tm <${codes.map(c => c.toString(16).padStart(4, '0')).join('')}> Tj\n`;
  }
  return o + 'ET\n';
}

// Karo (5 mm) einer eingefuegten Seite, Farbe wie .blatt-kariert in folien.css (#c5d6e3)
export function karoOps(W, H) {
  const k = 72 / 25.4 * 5;
  let o = `0.773 0.839 0.89 RG 0.5 w\n`;
  for (let x = k; x < W; x += k) o += `${zahl(x)} 0 m ${zahl(x)} ${zahl(H)} l S\n`;
  for (let y = H - k; y > 0; y -= k) o += `0 ${zahl(y)} m ${zahl(W)} ${zahl(y)} l S\n`;
  return o;
}

// Anzeige (pt, y nach oben, Ursprung unten links der angezeigten Seite) -> Benutzerraum der Seite.
// box = sichtbarer Kasten (CropBox) {x, y, width, height}, rot = /Rotate (0, 90, 180, 270).
export function anzeigeMatrix(rot, box) {
  const r = ((rot % 360) + 360) % 360, x0 = box.x, y0 = box.y, x1 = box.x + box.width, y1 = box.y + box.height;
  const quer = r === 90 || r === 270;
  const W = quer ? box.height : box.width, H = quer ? box.width : box.height;
  const cm = {0: [1, 0, 0, 1, x0, y0], 90: [0, 1, -1, 0, x1, y0], 180: [-1, 0, 0, -1, x1, y1], 270: [0, -1, 1, 0, x0, y1]}[r];
  return {W, H, cm: cm.map(zahl).join(' ')};
}
