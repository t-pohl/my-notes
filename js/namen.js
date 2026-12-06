// Namen von Ordnern und Dokumenten: sortieren wie ein Mensch (7 < 9 < 10hf) und gleiche Namen erkennen
// (Groß/klein egal). Je Ordner gibt es jeden Ordnernamen und jeden Dokumenttitel nur einmal.
export const sortierer = new Intl.Collator('de', {numeric: true, sensitivity: 'base'});
export const gleich = (a, b) => sortierer.compare(a, b) === 0;

// Titel, den es unter `vorhandene` noch nicht gibt: titel, sonst "titel (2)", "titel (3)", ...
export function freierTitel(titel, vorhandene) {
  const frei = t => !vorhandene.some(v => gleich(v, t));
  if (frei(titel)) return titel;
  for (let n = 2; ; n++) if (frei(`${titel} (${n})`)) return `${titel} (${n})`;
}
