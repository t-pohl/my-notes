// Ordnerfarben (ordner.farbe, '#rrggbb'): gelten fuer die Kacheln und die Seitenleiste der Startseite, sonst nirgends.
// Ein Ordner ohne eigene Farbe hat die des naechsten gefaerbten Ordners darueber (farbeVon); eine eigene Farbe gilt
// fuer ihn und alles darunter. Die Kacheln bekommen CSS-Variablen (variablen) und die Klasse .gefaerbt (app.css).

// Vorgaben wie die Stiftfarben im Editor (tinte/stift.js, FARBEN), ohne Weiss: auf den weissen Dokument-Kacheln
// waere es unsichtbar (mit dem Farbwaehler geht es trotzdem)
export const FARBEN = [['Schwarz', '#1b1f24'], ['Blau', '#2563eb'], ['Rot', '#dc2626'], ['Grün', '#16a34a'],
  ['Orange', '#f97316'], ['Lila', '#9333ea'], ['Braun', '#8b4513'], ['Gelb', '#facc15']];

const WEISS = '#ffffff', SCHWARZ = '#000000', DUNKLE_SCHRIFT = '#1b1f24';

// '#abc', 'abc', '#aabbcc', 'AABBCC' -> '#aabbcc'; alles andere -> null
export function hexLesen(s) {
  const t = String(s ?? '').trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) return '#' + [...t].map(c => c + c).join('');
  return /^[0-9a-f]{6}$/.test(t) ? '#' + t : null;
}

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hex = werte => '#' + werte.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

// anteil 0..1 von mit in farbe gemischt
export function mischen(farbe, mit, anteil) {
  const a = rgb(farbe), b = rgb(mit);
  return hex(a.map((v, i) => v + (b[i] - v) * anteil));
}

// relative Leuchtdichte und Kontrast nach WCAG 2
function leuchtdichte(farbe) {
  const [r, g, b] = rgb(farbe).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b;
}
export function kontrast(a, b) {
  const [x, y] = [leuchtdichte(a), leuchtdichte(b)].sort((p, q) => q - p);
  return (x + .05) / (y + .05);
}

// Helle Farbe (Gelb, Hellgruen ...): weisse Schrift darauf schlecht lesbar -> dunkle Schrift
export const hell = farbe => kontrast(farbe, WEISS) < 3;

// Ordner, dessen Farbe fuer den Ordner id (null: oberste Ebene) gilt: er selbst, wenn er eine hat, sonst der naechste
// gefaerbte darueber, sonst null. alle: Liste aller Ordner. Hoechstens 50 Ebenen (Schutz vor Kreisen in kaputten Daten).
export function farbQuelle(alle, id) {
  for (let o = alle.find(x => x.id === id), n = 0; o && n < 50; o = alle.find(x => x.id === o.eltern), n++) {
    if (hexLesen(o.farbe)) return o;
  }
  return null;
}
// Farbe des Ordners id ('#rrggbb') oder null
export function farbeVon(alle, id) {
  const o = farbQuelle(alle, id);
  return o && hexLesen(o.farbe);
}

// CSS-Variablen zu einer Farbe (style-Attribut):
//   --farbe       die Farbe (Linie unter der Vorschau, Symbol und Markierung in der Seitenleiste)
//   --farbe-a/-b  Verlauf der Ordner-Kachel: dunkel -> Farbe (weisse Schrift, mindestens 4,5:1 oben links) oder bei
//                 hellen Farben aufgehellt -> Farbe (dunkle Schrift)
//   --farbe-text  Schrift auf der Farbe
//   --farbe-hell  Toenung des Textfelds der Dokument-Kachel (dunkle Schrift bleibt lesbar)
//   --farbe-rand  Umriss des Ordnersymbols in der Seitenleiste
export function variablen(farbe) {
  const h = hell(farbe);
  let a = mischen(farbe, h ? WEISS : SCHWARZ, h ? .35 : .3);
  for (let t = .35; !h && kontrast(a, WEISS) < 4.5 && t <= 1; t += .05) a = mischen(farbe, SCHWARZ, t);
  return [['--farbe', farbe], ['--farbe-a', a], ['--farbe-b', farbe], ['--farbe-text', h ? DUNKLE_SCHRIFT : WEISS],
    ['--farbe-hell', mischen(farbe, WEISS, .86)], ['--farbe-rand', mischen(farbe, SCHWARZ, .3)]]
    .map(([k, v]) => `${k}: ${v}`).join('; ');
}
