/* --- Reiterleiste (TafelReiter): Titel nie gekuerzt; passen nicht alle Reiter hinein, scrollt die Leiste waagrecht,
       und links (nach dem Home-Knopf) bzw. rechts (vor den Werkzeugen) erscheint ein Pfeil, solange auf der Seite
       Reiter verdeckt sind. Ein Pfeil ruft blaettern(-1 | +1) des Wirts (Tafelbild: wie ein Wischen zur vorigen bzw.
       naechsten Folie; myNotes: voriges bzw. naechstes Dokument); die Leiste folgt dem Wechsel ueber folgen().
       Wie die Leiste einem Wechsel folgt (art):
         'schritt' (Pfeil, Wischen, Pfeiltasten): um einen Reiter weiter, an Reiterkanten ausgerichtet;
         'mitte'   (Reiter antippen, Ziffern, Pos1/Ende, Plus, beim Oeffnen): der Reiter in die Mitte, so weit Anfang
                   und Ende der Leiste es erlauben.
       In beiden Faellen bleibt der aktive Reiter ganz sichtbar.
       TafelReiter(leiste, {reiter, aktuell, blaettern, titel}):
         reiter()     die Reiter-Elemente in ihrer Reihenfolge (gemessen wird ihr Rechteck)
         aktuell()    Nummer des aktiven Reiters
         blaettern(r) Pfeil getippt (r = -1 links, +1 rechts); der Wirt prueft die Grenzen
         titel        [links, rechts]: Beschriftung der Pfeile
       -> {folgen(alt, art, sanft), ueberlauf(), messen()}; messen nach Aenderungen am Platz (Schrift geladen ...). --- */
window.TafelReiter = function (leiste, optionen) {
  'use strict';
  const {reiter, aktuell, blaettern, titel} = optionen;
  const kopf = leiste.closest('.folien-kopf');
  const PFEIL = d => `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  function pfeil(r) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'folien-pfeil aus ' + (r < 0 ? 'folien-pfeil-zurueck' : 'folien-pfeil-vor');
    b.title = titel[r < 0 ? 0 : 1]; b.setAttribute('aria-label', b.title);
    b.innerHTML = PFEIL(r < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7');
    b.addEventListener('click', () => blaettern(r));
    return b;
  }
  const links = pfeil(-1), rechts = pfeil(1);
  leiste.before(links); leiste.after(rechts);
  // Pfeile nur, wenn die Reiter ohne sie nicht hineinpassen; dann ist ihr Platz immer da (kein Springen)
  function ueberlauf() {
    if (!kopf) return;
    kopf.classList.remove('reiter-ueberlauf');
    if (leiste.scrollWidth > leiste.clientWidth + 1) kopf.classList.add('reiter-ueberlauf');
    pfeileSetzen();
  }
  function pfeileSetzen() {
    if (!kopf) return;
    const max = leiste.scrollWidth - leiste.clientWidth, s = leiste.scrollLeft;
    links.classList.toggle('aus', !(s > 1)); rechts.classList.toggle('aus', !(s < max - 1));
  }
  // Ziel einer laufenden sanften Bewegung: schnell hintereinander getippt, zaehlt jeder Schritt
  let leisteZiel = null, leisteZeit = 0;
  function folgen(alt, art, sanft) {
    const alle = reiter(), n = aktuell();
    if (!alle[n] || leiste.clientWidth === 0) return;
    const lb = leiste.getBoundingClientRect(), cw = leiste.clientWidth;
    const basis = leisteZiel !== null && performance.now() - leisteZeit < 600 ? leisteZiel : leiste.scrollLeft;
    const kante = r => r.getBoundingClientRect().left - lb.left + leiste.scrollLeft;   // in Leisten-Koordinaten
    const max = leiste.scrollWidth - cw, r = alle[n], a = kante(r), w = r.offsetWidth;
    let ziel;
    if (art === 'schritt' && alt !== n) {
      const kanten = alle.map(kante);
      ziel = n > alt ? Math.min(max, ...kanten.filter(k => k > basis + 1))
                     : Math.max(0, ...kanten.filter(k => k < basis - 1));
      if (!isFinite(ziel)) ziel = basis;
    } else ziel = art === 'schritt' ? basis : a + w / 2 - cw / 2;
    if (a < ziel) ziel = a;                                // aktiver Reiter ganz sichtbar
    if (a + w > ziel + cw) ziel = a + w - cw;
    ziel = Math.round(Math.max(0, Math.min(max, ziel)));
    leisteZiel = ziel; leisteZeit = performance.now();
    if (Math.abs(ziel - leiste.scrollLeft) < 1) return;
    leiste.scrollTo({left: ziel, behavior: sanft ? 'smooth' : 'auto'});
  }
  leiste.addEventListener('scroll', () => requestAnimationFrame(pfeileSetzen), {passive: true});
  const messen = () => { ueberlauf(); folgen(aktuell(), 'schritt', false); };
  addEventListener('resize', messen);
  // erst im naechsten Frame: ueberlauf() aendert die Breite der Leiste selbst (WebKit meldet sonst "ResizeObserver loop")
  let rahmen = 0;
  if (window.ResizeObserver) new ResizeObserver(() => {
    cancelAnimationFrame(rahmen); rahmen = requestAnimationFrame(ueberlauf);
  }).observe(leiste);
  return {folgen, ueberlauf, messen};
};
