/* --- Blatt-Folien (kariert/liniert/leer): nach unten scrollen bis zur dreifachen Hoehe (CSS: .blatt height 300 %).
       Die Scrollleiste erscheint erst, wenn gescrollt ist (Klasse "gescrollt"). Mausrad/Trackpad und Finger scrollen
       auch, wenn Stift oder Laser an sind (deren Flaechen liegen ueber der Folie); Pencil und Maus schreiben weiter.
       Beim Groessenaendern bleibt der Versatz im Verhaeltnis zur Rahmenhoehe (TafelFolien.basis) gleich: Die Striche
       bleiben am Inhalt (Tafelbild: Hoehe des Folienbereichs; myNotes: Hoehe der Seite).
       Immer aktiv und ohne feste Liste: Auch ein Tafelbild ohne Blatt bekommt per Plus-Knopf tmp-Blaetter. --- */
(function () {
  'use strict';
  const aktivesBlatt = () => window.TafelFolien.scroller();
  const hoehe = f => (f.clientHeight ? window.TafelFolien.basis(f).hoehe : 0);   // 0: Blatt nicht zu sehen
  document.addEventListener('scroll', e => {            // scroll steigt nicht auf: capture, gilt auch fuer neue Blaetter
    const f = e.target;
    if (!(f instanceof Element) || !f.classList.contains('folie-blatt')) return;
    f.classList.toggle('gescrollt', f.scrollTop > 0);
    const h = hoehe(f);
    if (h) f._anteil = f.scrollTop / h;
  }, true);
  addEventListener('resize', () => document.querySelectorAll('.folie-blatt').forEach(f => {
    const h = f._anteil && hoehe(f);
    if (h) f.scrollTop = f._anteil * h;
  }));
  // Mausrad ueber Stift- oder Laserflaeche an die Folie weitergeben (Strg+Rad = Zoomen bleibt beim Browser)
  const rad = e => {
    const f = aktivesBlatt();
    if (!f || e.ctrlKey) return;
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? f.clientHeight : 1;
    const vorher = f.scrollTop;
    f.scrollTop += e.deltaY * k;
    if (f.scrollTop !== vorher && e.cancelable) e.preventDefault();
  };
  // Finger: ein Finger senkrecht scrollt das Blatt selbst (nicht der Browser) - immer, auch hineingezoomt, in der
  // Web-App vom Home-Bildschirm und bei Stift/Laser an (deren Flaechen liegen ueber der Folie). Safari scrollt
  // verschachtelte Bereiche je nach Zoom und Modus unterschiedlich zuverlaessig; so ist es ueberall gleich.
  // Ist das Blatt in Wischrichtung schon am Ende (oben/unten), bleibt die Geste beim Browser (gezoomten Ausschnitt
  // verschieben). Waagrecht, zwei Finger (Zoomen) und der Pencil (touchType "stylus") gehoeren immer dem Browser.
  // Nach dem Loslassen laeuft das Blatt mit der letzten Geschwindigkeit aus.
  let finger = null, auslauf = 0;
  const maxScroll = f => f.scrollHeight - f.clientHeight;
  const zustaendig = e => {
    const f = aktivesBlatt();
    if (!f) return null;
    const ziel = e.target;
    return ziel instanceof Element && (f.contains(ziel) || ziel.matches('.stift-flaeche, .laser-flaeche')) ? f : null;
  };
  document.addEventListener('touchstart', e => {
    cancelAnimationFrame(auslauf);
    const t = e.touches[0], f = zustaendig(e);
    // Pencil: scrollt nur, solange weder Stift noch Laser an sind (sonst schreibt bzw. zeigt er)
    const pencilFrei = !(window.TafelStift && window.TafelStift.an()) && !(window.TafelLaser && window.TafelLaser.an());
    finger = !e.defaultPrevented && e.touches.length === 1 && (t.touchType !== 'stylus' || pencilFrei) && f
      ? {f, x: t.clientX, y: t.clientY, modus: null, v: 0, zeit: e.timeStamp} : null;
  }, {passive: false});
  document.addEventListener('touchmove', e => {
    if (!finger) return;
    if (e.touches.length !== 1) { finger = null; return; }
    const t = e.touches[0], dx = t.clientX - finger.x, dy = t.clientY - finger.y;
    if (finger.modus === null) {
      if (!dx && !dy) return;
      const f = finger.f, kann = dy < 0 ? f.scrollTop < maxScroll(f) - 1 : f.scrollTop > 0;
      finger.modus = Math.abs(dy) >= Math.abs(dx) && kann ? 'blatt' : 'browser';
    }
    if (finger.modus !== 'blatt') return;
    if (e.cancelable) e.preventDefault();
    finger.f.scrollTop -= dy;
    const dt = Math.max(1, e.timeStamp - finger.zeit);
    finger.v = .8 * (-dy / dt) + .2 * finger.v;            // px pro ms, geglaettet
    finger.x = t.clientX; finger.y = t.clientY; finger.zeit = e.timeStamp;
  }, {passive: false});
  const ende = e => {
    if (!finger) return;
    const {f, modus} = finger;
    let v = modus === 'blatt' && e.timeStamp - finger.zeit < 80 ? finger.v : 0;
    finger = null;
    let vorher = performance.now();
    const schritt = jetzt => {
      const dt = Math.min(40, jetzt - vorher); vorher = jetzt;
      f.scrollTop += v * dt; v *= Math.pow(.995, dt);
      if (Math.abs(v) > .02 && f.scrollTop > 0 && f.scrollTop < maxScroll(f) - 1) auslauf = requestAnimationFrame(schritt);
    };
    if (Math.abs(v) > .05) auslauf = requestAnimationFrame(schritt);
  };
  document.addEventListener('touchend', ende);
  document.addEventListener('touchcancel', () => { finger = null; });
  document.querySelectorAll('.stift-flaeche, .laser-flaeche').forEach(el => el.addEventListener('wheel', rad, {passive: false}));
  window.TafelBlatt = {aktiv: aktivesBlatt, stopp: () => cancelAnimationFrame(auslauf)};
}());
