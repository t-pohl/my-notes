/* --- Reiterleiste (TafelReiter): Titel nie gekuerzt; passen nicht alle Reiter hinein, scrollt die Leiste waagrecht
       (Wischen, Mausrad, Trackpad). Keine Pfeil-Knoepfe (sie kosteten Platz in der Kopfzeile): Solange auf einer Seite
       Reiter verdeckt sind, liegt dort ueber dem Rand der Leiste ein Hinweis (Verlauf und Plakette mit der Zahl der
       ganz oder teilweise verdeckten Reiter, "3 ›" rechts, "‹ 3" links). Er haengt am Scrollstand, nicht daran, was
       man sieht: Schliesst der letzte sichtbare Reiter genau buendig mit dem Rand ab und es gibt rechts noch Reiter,
       ist er trotzdem da - nie sind Reiter versteckt, ohne dass es angezeigt wird. Ein Tipp auf den Hinweis schiebt
       die Leiste um gut eine Breite weiter (wechselt nicht den Reiter).
       Wie die Leiste einem Wechsel folgt (art):
         'schritt' (Wischen, Pfeiltasten): um einen Reiter weiter, an Reiterkanten ausgerichtet;
         'mitte'   (Reiter antippen, Ziffern, Pos1/Ende, Plus, beim Oeffnen): der Reiter in die Mitte, so weit Anfang
                   und Ende der Leiste es erlauben.
       In beiden Faellen bleibt der aktive Reiter ganz sichtbar, auch nicht unter einem Hinweis.
       TafelReiter(leiste, {reiter, aktuell}):
         reiter()     die Reiter-Elemente in ihrer Reihenfolge (gemessen wird ihr Rechteck)
         aktuell()    Nummer des aktiven Reiters
       (blaettern und titel aelterer Wirte werden ignoriert.)
       -> {folgen(alt, art, sanft), ueberlauf(), messen()}; ueberlauf() nach Aenderungen an den Reitern, messen()
       nach Aenderungen am Platz (Schrift geladen ...). --- */
window.TafelReiter = function (leiste, optionen) {
  'use strict';
  const {reiter, aktuell} = optionen;
  const kopf = leiste.closest('.folien-kopf');
  const PFEIL = d => `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  function hinweis(r) {
    const h = document.createElement('div');
    h.className = 'reiter-mehr aus ' + (r < 0 ? 'reiter-mehr-links' : 'reiter-mehr-rechts');
    h.innerHTML = '<span class="reiter-mehr-zahl">' + (r < 0 ? PFEIL('M15 5l-7 7 7 7') + '<b></b>' : '<b></b>' + PFEIL('M9 5l7 7-7 7')) + '</span>';
    // Tipp: um die Breite der Leiste ohne die Hinweise weiter
    h.addEventListener('click', () => {
      const weit = Math.max(40, leiste.clientWidth - breite(links) - breite(rechts));
      leiste.scrollBy({left: r * weit, behavior: 'smooth'});
    });
    return h;
  }
  const breite = h => h.offsetWidth || 0;
  const links = hinweis(-1), rechts = hinweis(1);
  leiste.before(links); leiste.after(rechts);

  // Hinweise nach dem Scrollstand; Zahl: Reiter, die ganz oder teilweise jenseits des Rands oder unter dem Hinweis liegen
  function hinweiseSetzen() {
    if (!kopf) return;
    const max = leiste.scrollWidth - leiste.clientWidth, s = leiste.scrollLeft, lb = leiste.getBoundingClientRect();
    const alle = reiter();
    for (const [h, an, verdeckt] of [
      [links, s > 1, r => r.left < lb.left + breite(links) - 1],
      [rechts, s < max - 1, r => r.right > lb.right - breite(rechts) + 1]]) {
      const n = an ? Math.max(1, alle.filter(x => verdeckt(x.getBoundingClientRect())).length) : 0;
      h.classList.toggle('aus', !an);
      h.querySelector('b').textContent = n ? String(n) : '';
      h.title = n ? `${n} ${n === 1 ? 'weiterer Reiter' : 'weitere Reiter'} ${h === links ? 'links' : 'rechts'}` : '';
    }
  }
  const ueberlauf = () => hinweiseSetzen();
  // Ziel einer laufenden sanften Bewegung: schnell hintereinander gewechselt, zaehlt jeder Schritt
  let leisteZiel = null, leisteZeit = 0;
  function folgen(alt, art, sanft) {
    const alle = reiter(), n = aktuell();
    if (!alle[n] || leiste.clientWidth === 0) return;
    const lb = leiste.getBoundingClientRect(), cw = leiste.clientWidth;
    const basis = leisteZiel !== null && performance.now() - leisteZeit < 600 ? leisteZiel : leiste.scrollLeft;
    const kante = r => r.getBoundingClientRect().left - lb.left + leiste.scrollLeft;   // in Leisten-Koordinaten
    const max = leiste.scrollWidth - cw, r = alle[n], a = kante(r), w = r.offsetWidth;
    const zl = breite(links), zr = breite(rechts);
    let ziel;
    if (art === 'schritt' && alt !== n) {
      const kanten = alle.map(kante);
      ziel = n > alt ? Math.min(max, ...kanten.filter(k => k > basis + 1))
                     : Math.max(0, ...kanten.filter(k => k < basis - 1));
      if (!isFinite(ziel)) ziel = basis;
    } else ziel = art === 'schritt' ? basis : a + w / 2 - cw / 2;
    if (a < ziel) ziel = a;                                // aktiver Reiter ganz sichtbar ...
    if (a + w > ziel + cw) ziel = a + w - cw;
    if (ziel < max - 1 && a + w > ziel + cw - zr) ziel = a + w - cw + zr;   // ... und nicht unter einem Hinweis
    if (ziel > 1 && a < ziel + zl) ziel = a - zl;
    ziel = Math.round(Math.max(0, Math.min(max, ziel)));
    leisteZiel = ziel; leisteZeit = performance.now();
    if (Math.abs(ziel - leiste.scrollLeft) < 1) { hinweiseSetzen(); return; }
    leiste.scrollTo({left: ziel, behavior: sanft ? 'smooth' : 'auto'});
  }
  leiste.addEventListener('scroll', () => requestAnimationFrame(hinweiseSetzen), {passive: true});
  const messen = () => { ueberlauf(); folgen(aktuell(), 'schritt', false); };
  addEventListener('resize', messen);
  // erst im naechsten Frame (WebKit meldet sonst "ResizeObserver loop"); Reiter dazu oder weg: neu zaehlen
  let rahmen = 0;
  const spaeter = () => { cancelAnimationFrame(rahmen); rahmen = requestAnimationFrame(ueberlauf); };
  if (window.ResizeObserver) new ResizeObserver(spaeter).observe(leiste);
  if (window.MutationObserver) new MutationObserver(spaeter).observe(leiste, {childList: true});
  return {folgen, ueberlauf, messen};
};
