/* --- Blaettern mit dem Finger wie in Goodnotes: Ist die Seite ganz herausgezoomt, wechselt ein langes waagrechtes
       Wischen mit einem Finger (mindestens ein Drittel der Breite) die Folie: nach links zur naechsten, nach rechts
       zur vorigen. Die Folie folgt dem Finger samt Stiftschrift (verschoben wird main.folien mit den Stift-Ebenen),
       nach dem Loslassen gleitet sie hinaus und die neue herein; zu kurz gewischt federt sie zurueck, an der ersten
       bzw. letzten Folie gibt sie nur ein Stueck nach. Gilt auch mit Stift oder Laser an (Finger schreiben und zeigen
       nie). Nicht: Pencil (touchType "stylus"), zwei Finger, hineingezoomt (dann verschiebt der Finger den Ausschnitt),
       und wo die Geste schon jemandem gehoert: Kopfzeile mit Reitern, Auftrags-Banner (eigenes Wischen), Knoepfe,
       Eingabefelder, Zeitleiste von Videos, Ziehbares in Simulationen (Graph-Canvas, draggable, touch-action ohne
       pan-x wie bei Puzzleteilen), ein Bereich, der in Wischrichtung
       noch waagrecht scrollen kann, und Gesten, die ein anderer Handler per preventDefault uebernommen hat (Blatt
       senkrecht scrollen, Knoten ziehen). Muss nach dem Blatt-Scrollen stehen: dessen touchmove laeuft zuerst. --- */
(function () {
  'use strict';
  const bereich = document.querySelector('main.folien');
  if (!bereich || !window.TafelFolien) return;
  const vv = window.visualViewport;
  const herausgezoomt = () => !vv || vv.scale < 1.01;
  const sanft = matchMedia('(prefers-reduced-motion: reduce)');
  const SPERRE = '.folien-kopf, .folien-werkzeuge, .auswahl-leiste, .auswahl-feld, .blatt-texte, button, a[href], input, select, textarea, audio,'
    + ' [draggable=true], [contenteditable]:not([contenteditable=false]), canvas:not(.stift-flaeche):not(.marker-flaeche)';
  // Darf ein Wischen, das hier beginnt, blaettern? Nicht, wo ein Element waagrechtes Ziehen selbst uebernimmt
  // (touch-action ohne pan-x, z. B. "none" bei Puzzleteilen, die per Pointer-Events gezogen werden), und nicht auf der
  // Zeitleiste eines Videos (unteres Viertel, mindestens 80 px) - der Rest eines Videos fuellt oft die ganze Folie.
  function wischbar(ziel, x, y) {
    if (!(ziel instanceof Element)) return false;
    if (ziel.matches('.laser-flaeche')) {               // Laser an: liegt ueber allem, auch ueber der Kopfzeile
      const b = bereich.getBoundingClientRect();
      return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    }
    if (!bereich.contains(ziel) || ziel.closest(SPERRE)) return false;
    for (let el = ziel; el && el !== bereich; el = el.parentElement) {
      const ta = getComputedStyle(el).touchAction || 'auto';
      if (ta !== 'auto' && ta !== 'manipulation' && !ta.includes('pan-x')) return false;
      if (el.tagName === 'VIDEO') {
        const r = el.getBoundingClientRect();
        if (y > r.bottom - Math.max(80, r.height / 4)) return false;
      }
    }
    return true;
  }
  const ANLAUF = 10;                                      // px, bis die Richtung feststeht
  let wisch = null, laeuft = false, timer = 0;

  function setzen(x, ms) {
    bereich.style.transition = ms ? `transform ${Math.round(ms)}ms cubic-bezier(.25, .8, .3, 1)` : 'none';
    bereich.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
  }
  function danach(ms, f) { clearTimeout(timer); timer = setTimeout(f, ms); }
  function fertig() { bereich.style.transition = ''; bereich.style.transform = ''; laeuft = false; }
  const nachbar = r => { const n = TafelFolien.aktuell() + r; return n >= 0 && n < TafelFolien.anzahl() ? n : null; };
  // Kann ein Bereich zwischen Ziel und Folienflaeche noch in Wischrichtung scrollen (Finger nach links = Inhalt nach rechts)?
  function scrolltSelbst(el, dx) {
    for (; el && el !== bereich; el = el.parentElement) {
      if (el.scrollWidth <= el.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowX)) continue;
      if (dx < 0 ? el.scrollLeft < el.scrollWidth - el.clientWidth - 1 : el.scrollLeft > 0) return true;
    }
    return false;
  }
  function zurueck(x) {
    if (!x) { fertig(); return; }
    laeuft = true;
    const ms = sanft.matches ? 0 : 160 + 140 * Math.min(1, Math.abs(x) / bereich.clientWidth);
    setzen(0, ms); danach(ms, fertig);
  }
  let offen = null;                                       // Folie, die gerade hinausgleitet und noch nicht gezeigt ist
  // r = +1 naechste, -1 vorige Folie; x = wie weit der Finger die Folie schon verschoben hat (Pfeil-Knopf: 0).
  // Laeuft noch ein Wechsel (Pfeil schnell mehrmals getippt), wird er sofort beendet - kein Schritt geht verloren.
  function blaettern(r, x = 0) {
    if (laeuft) { clearTimeout(timer); if (offen !== null) TafelFolien.zeige(offen, 'schritt'); offen = null; fertig(); }
    const ziel = TafelFolien.aktuell() + r, breite = bereich.clientWidth;
    if (ziel < 0 || ziel >= TafelFolien.anzahl()) return;
    if (sanft.matches) { TafelFolien.zeige(ziel, 'schritt'); fertig(); return; }
    laeuft = true; offen = ziel;
    const raus = 80 + 140 * (1 - Math.min(1, Math.abs(x) / breite));
    setzen(-r * breite, raus);
    danach(raus, () => {
      offen = null;
      TafelFolien.zeige(ziel, 'schritt');
      setzen(r * breite, 0);
      void bereich.offsetWidth;                           // Startlage uebernehmen, sonst gleitet nichts
      setzen(0, 240);
      danach(240, fertig);
    });
  }

  document.addEventListener('touchstart', e => {
    if (wisch) { const x = wisch.x; wisch = null; zurueck(x); return; }   // zweiter Finger: zoomen, nicht blaettern
    if (laeuft || e.defaultPrevented || e.touches.length !== 1 || !herausgezoomt()) return;   // z. B. Finger auf dem Lineal
    const t = e.touches[0], ziel = e.target;
    if (t.touchType === 'stylus' || !wischbar(ziel, t.clientX, t.clientY)) return;
    wisch = {ziel, x0: t.clientX, y0: t.clientY, x: 0, modus: null};
  }, {passive: true});

  document.addEventListener('touchmove', e => {
    if (!wisch) return;
    if (e.touches.length !== 1 || !herausgezoomt() || e.defaultPrevented) {   // ein anderer Handler hat die Geste
      const x = wisch.x; wisch = null; zurueck(x); return;
    }
    const t = e.touches[0], dx = t.clientX - wisch.x0, dy = t.clientY - wisch.y0;
    if (wisch.modus === null) {
      if (Math.hypot(dx, dy) < ANLAUF) return;
      if (Math.abs(dx) < 1.5 * Math.abs(dy) || scrolltSelbst(wisch.ziel, dx)) { wisch = null; return; }
      wisch.modus = 'blaettern';
    }
    if (e.cancelable) e.preventDefault();
    const r = dx < 0 ? 1 : -1;
    wisch.x = nachbar(r) === null ? dx / 4 : dx;         // keine Folie mehr in dieser Richtung: nur nachgeben
    setzen(wisch.x, 0);
  }, {passive: false});

  const ende = e => {
    if (!wisch) return;
    const {x, modus} = wisch;
    wisch = null;
    if (modus !== 'blaettern') return;
    const r = x < 0 ? 1 : -1;
    if (e.type === 'touchend' && Math.abs(x) >= bereich.clientWidth / 3 && nachbar(r) !== null) blaettern(r, x);
    else zurueck(x);
  };
  document.addEventListener('touchend', ende);
  document.addEventListener('touchcancel', ende);
  window.TafelWischen = {wischbar, blaettern: r => blaettern(r)};   // wischbar: fuer den Test; blaettern: Pfeile der Reiterleiste
}());
