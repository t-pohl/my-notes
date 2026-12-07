/* --- Links antippen: Ein kurzer Finger-Tipp auf einen Link folgt ihm, auch wenn Stift oder Laser an sind. Deren
       Flaechen liegen dann ueber der Seite und fangen alles ab; wie in Goodnotes schreiben und zeigen dort nur Pencil
       und Maus (auch ueber einem Link), Finger nie - darum gehoert ihr kurzer Tipp dem Link darunter. Ohne Stift und
       Laser tippt der Finger den Link selbst an (Browser), dafuer braucht es dieses Modul nicht.
       Ein Link ist a[href] (Tafelbild: [Text](URL) im Text, Ziel ein neuer Tab) oder ein Element mit data-tafel-link,
       dessen click der Wirt behandelt (myNotes: Sprung auf eine Seite im selben PDF). Getroffen ist nur, was oben
       liegt: Liegt ueber dem Link etwas anderes (Knopf, Banner), passiert nichts.
       Ein Tipp: ein Finger, hoechstens TIPP_PX bewegt, hoechstens TIPP_MS lang, kein anderer Handler hat die Geste
       (Lineal: touchstart mit preventDefault). Gefolgt wird im touchend: Das ist eine Nutzergeste, ein neuer Tab darf
       sich oeffnen. Der angetippte Link leuchtet kurz auf (tinte.css, .tafel-link-tipp). --- */
(function () {
  'use strict';
  const FLAECHEN = '.stift-flaeche, .laser-flaeche';
  const LINK = 'a[href], [data-tafel-link]';
  const TIPP_PX = 10, TIPP_MS = 600, LEUCHTEN_MS = 400;
  let tipp = null;

  // Oberstes Element unter dem Punkt ausser den Flaechen von Stift und Laser - ist es (in) ein(em) Link?
  function linkUnter(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.matches(FLAECHEN)) continue;
      return el.closest(LINK);
    }
    return null;
  }

  function folgen(a) {
    a.classList.add('tafel-link-tipp');
    setTimeout(() => a.classList.remove('tafel-link-tipp'), LEUCHTEN_MS);
    a.click();
  }

  const finger = (liste, id) => [...liste].find(t => t.identifier === id);
  document.addEventListener('touchstart', e => {
    const t = e.touches[0], ziel = e.target;
    tipp = e.touches.length === 1 && !e.defaultPrevented && t.touchType !== 'stylus'
      && ziel instanceof Element && ziel.matches(FLAECHEN)
      ? {id: t.identifier, x: t.clientX, y: t.clientY, zeit: e.timeStamp} : null;
  }, {passive: true});
  document.addEventListener('touchmove', e => {
    if (!tipp) return;
    const t = finger(e.touches, tipp.id);
    if (e.touches.length !== 1 || !t || Math.hypot(t.clientX - tipp.x, t.clientY - tipp.y) > TIPP_PX) tipp = null;
  }, {passive: true});
  document.addEventListener('touchend', e => {
    const t = tipp;
    tipp = null;
    if (!t || e.touches.length || e.timeStamp - t.zeit > TIPP_MS) return;
    const c = finger(e.changedTouches, t.id);
    if (!c || Math.hypot(c.clientX - t.x, c.clientY - t.y) > TIPP_PX) return;
    const a = linkUnter(c.clientX, c.clientY);
    if (!a) return;
    if (e.cancelable) e.preventDefault();          // kein nachgestellter Klick auf die Flaeche
    folgen(a);
  }, {passive: false});
  document.addEventListener('touchcancel', () => { tipp = null; });

  window.TafelLink = {unter: linkUnter};            // fuer Tests: welcher Link liegt an (x, y)?
}());
