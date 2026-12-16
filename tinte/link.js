/* --- Anklicken durch Stift und Laser hindurch: Sind Stift oder Laser an, liegen ihre Flaechen ueber der Seite (der
       Laser auch ueber der Kopfzeile) und fangen alles ab. Trotzdem bleibt alles Anklickbare darunter bedienbar:
       Links, Knoepfe, Reiter, Felder, Kaestchen, Knoten einer Simulation ... Ein kurzer Tipp - Finger, Pencil oder
       Maus - darauf klickt es an; wer zieht, schreibt bzw. zeigt wie immer, auch quer ueber einen Knopf.
       Anklickbar ist das oberste Element unter dem Punkt (ohne die Flaechen von Stift und Laser), wenn es (in) einem
       Link, Knopf, Reiter, Feld oder Element mit data-tafel-link (dessen click der Wirt behandelt; myNotes: Sprung
       im selben PDF) liegt oder den Mauszeiger "pointer" hat (so zeigt jede Simulation, was man anklicken kann).
       Gesperrte Knoepfe und Felder sind nicht anklickbar. Liegt ueber dem Ziel etwas anderes, passiert nichts.
       Finger (dieses Modul, Touch-Ereignisse): ein Finger, hoechstens TIPP_PX bewegt, hoechstens TIPP_MS lang, kein
       anderer Handler hat die Geste (Lineal: touchstart mit preventDefault). Geklickt wird im touchend: Das ist eine
       Nutzergeste, ein neuer Tab darf sich oeffnen, ein Feld bekommt die Tastatur.
       Pencil und Maus (laser.js, stift.js): Setzt der Stift auf etwas Anklickbarem auf, wartet er, bis er sich mehr
       als TIPP_PX bewegt (dann schreibt er ab dem Aufsetzpunkt); hebt er vorher ab, ist es ein Klick (pointerup:
       ebenfalls Nutzergeste). Der Laser zeigt sofort und klickt beim Abheben, wenn er sich nicht bewegt hat.
       Textfelder (Code-Editor der Python-Folien, SQL-Eingabe, Eingabefelder) nur per Finger (Nutzerwahl 15.12.2026):
       Pencil und Maus setzen dort Punkte, radieren und kreisen ein wie frueher (unter(x, y, false)); sonst waere
       auf einer Folie, die fast ganz Editor ist, jeder Punkt ein Klick und auf dem iPad ginge die Tastatur auf.
       Das Angeklickte leuchtet kurz auf (tinte.css, .tafel-link-tipp). --- */
(function () {
  'use strict';
  const FLAECHEN = '.stift-flaeche, .laser-flaeche';
  const KLICKBAR = 'a[href], button, [role=tab], [role=button], [role=link], [role=checkbox], [role=radio], input, ' +
    'select, textarea, label, summary, [data-tafel-link], [contenteditable=""], [contenteditable=true]';
  const TEXTFELD = 'textarea, [contenteditable=""], [contenteditable=true], input:not([type=button], [type=submit], ' +
    '[type=reset], [type=checkbox], [type=radio], [type=file], [type=color], [type=image], [type=range])';
  const FELD = `select, ${TEXTFELD}`;                    // bekommt beim Anklicken den Fokus statt eines click
  const TIPP_PX = 10, TIPP_MS = 600, LEUCHTEN_MS = 400, DOPPEL_MS = 500;
  let tipp = null, letzter = null;

  // Oberstes Element unter dem Punkt ausser den Flaechen von Stift und Laser - ist es anklickbar? -> Element oder null.
  // textfelder false (Pencil und Maus): ein Textfeld zaehlt nicht als anklickbar
  function unter(x, y, textfelder = true) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.matches(FLAECHEN)) continue;
      const k = el.closest(KLICKBAR);
      if (k) return k.matches(':disabled') || (!textfelder && k.matches(TEXTFELD)) ? null : k;
      return getComputedStyle(el).cursor === 'pointer' ? el : null;
    }
    return null;
  }

  // Klickt el an (x, y: Client-px): Felder bekommen den Fokus (Auswahllisten klappen auf), alles andere einen click
  // - HTML mit el.click() (Links folgen, Kaestchen schalten um; WebKit folgt einem selbst gebauten click auf einen
  // Link nicht), SVG (Knoten, Kanten) mit einem gebauten -, zweimal kurz nacheinander auch einen dblclick.
  function klicken(el, x, y) {
    el.classList.add('tafel-link-tipp');
    setTimeout(() => el.classList.remove('tafel-link-tipp'), LEUCHTEN_MS);
    if (el.matches(FELD)) {
      el.focus();
      if (el.tagName === 'SELECT' && el.showPicker) try { el.showPicker(); } catch (_) { /* ohne Nutzergeste */ }
      return;
    }
    const jetzt = performance.now(), doppelt = letzter && letzter.el === el && jetzt - letzter.zeit < DOPPEL_MS;
    letzter = doppelt ? null : {el, zeit: jetzt};
    const art = {bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0};
    if (el instanceof HTMLElement) el.click(); else el.dispatchEvent(new MouseEvent('click', {...art, detail: doppelt ? 2 : 1}));
    if (doppelt && el.isConnected) el.dispatchEvent(new MouseEvent('dblclick', {...art, detail: 2}));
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
    const el = unter(c.clientX, c.clientY);
    if (!el) return;
    if (e.cancelable) e.preventDefault();          // kein nachgestellter Klick auf die Flaeche
    klicken(el, c.clientX, c.clientY);
  }, {passive: false});
  document.addEventListener('touchcancel', () => { tipp = null; });

  /* Fokus weg beim Tippen daneben: Hat ein Textfeld den Fokus (Code-Editor, SQL, Eingabezeile), zeigt das iPad eine
     Leiste dazu - mit Hardware-Tastatur schwebt sie unten ueber der Seite (Kurzbefehle B I U, Sprache, Diktat) und
     verdeckt etwa die Abspiel-Knoepfe der Turtle. Sie bleibt, bis das Feld den Fokus verliert; ein Tipp auf
     Nicht-Anklickbares (Buehne, Aufgabentext, Flaechen von Stift und Laser, Lineal) nimmt ihn ihm auf dem iPad aber
     nicht. Darum hier: Landet ein Tipp neben dem Feld auf nichts Anklickbarem, verliert es den Fokus (wie am Rechner).
     Finger: erst beim Abheben und nur bei einem Tipp (wer wischt, scrollt nur). Pencil und Maus: gleich beim Aufsetzen,
     auch ueber einem Textfeld (dort schreiben sie, s. o.). Knoepfe, Links, Reiter behalten den Fokus im Feld
     (Ausfuehren, Leiste des Editors), ein anderes Feld nimmt ihn sich selbst. */
  const fokusFeld = () => {
    const f = document.activeElement;
    return f instanceof HTMLElement && f.matches(TEXTFELD) ? f : null;
  };
  function daneben(e) {                                  // liegt der Zeiger auf nichts Anklickbarem neben dem Feld?
    const feld = fokusFeld();
    if (!feld) return null;
    const ueberFlaeche = e.target instanceof Element && e.target.matches(FLAECHEN);
    const el = unter(e.clientX, e.clientY, e.pointerType === 'touch' || !ueberFlaeche);
    return el ? null : feld;
  }
  let fingerTipp = null;
  window.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') {
      fingerTipp = e.isPrimary && fokusFeld() ? {id: e.pointerId, clientX: e.clientX, clientY: e.clientY, zeit: e.timeStamp} : null;
      return;
    }
    const feld = daneben(e);
    if (feld) feld.blur();
  }, true);
  window.addEventListener('pointerup', e => {
    const t = fingerTipp;
    if (!t || t.id !== e.pointerId) return;
    fingerTipp = null;
    if (e.timeStamp - t.zeit > TIPP_MS || Math.hypot(e.clientX - t.clientX, e.clientY - t.clientY) > TIPP_PX) return;
    const feld = daneben(e);
    if (feld) feld.blur();
  }, true);
  window.addEventListener('pointercancel', e => { if (fingerTipp && fingerTipp.id === e.pointerId) fingerTipp = null; }, true);

  // fuer laser.js und stift.js: unter(x, y, textfelder), klicken(el, x, y), getippt(a, b): blieb der Zeiger von a bis
  // b ein Tipp?
  window.TafelLink = {unter, klicken, getippt: (a, b) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY) <= TIPP_PX};
}());
