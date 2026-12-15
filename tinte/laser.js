/* --- Laserpointer wie in Goodnotes: roter Punkt folgt Maus/Stift, beim Ziehen eine leuchtende Spur. Mehrere
       Striche kurz nacheinander bleiben zusammen stehen und verblassen erst gemeinsam. Eine durchsichtige Flaeche
       liegt ueber der ganzen Seite samt Kopfzeile (nur Laser-, Stift-, Plus- und Export-Knopf liegen darueber); ein
       kurzer Tipp auf etwas Anklickbares darunter (Reiter, Knopf, Link, ...) klickt es trotzdem an (link.js). --- */
(function () {
  'use strict';
  const knopf = document.querySelector('.folien-laser');
  const flaeche = document.querySelector('.laser-flaeche');
  const ctx = flaeche.getContext('2d');
  const HALTEN = 500, VERBLASSEN = 700;          // ms nach dem letzten Absetzen: erst stehen lassen, dann ausblenden
  let an = false, punkt = null, striche = [], strich = null, laeuft = false, letztesEnde = 0;

  // Pinch-Zoom (iPad): Spur und Punkt behalten auf dem Bildschirm ihre Groesse (k = 1 / Zoom), die Flaeche wird
  // schaerfer gezeichnet (hoechstens ~12 Mio. Pixel).
  const vv = window.visualViewport;
  const zoom = () => (vv && vv.scale > 1 ? vv.scale : 1);
  // Zeichenkoordinaten = CSS-Groesse der Flaeche (W x H), nie innerWidth/innerHeight: Safari auf dem iPad meldet
  // beim Pinch-Zoom dort nur den sichtbaren Ausschnitt - die Flaeche war dann gestreckt, die Spur versetzt und zu dick.
  let k = 1, W = 1, H = 1;
  function groesse() {
    W = flaeche.clientWidth || document.documentElement.clientWidth || 1;
    H = flaeche.clientHeight || document.documentElement.clientHeight || 1;
    const r = Math.min((window.devicePixelRatio || 1) * zoom(), Math.max(1, Math.sqrt(12e6 / (W * H))));
    flaeche.width = Math.round(W * r); flaeche.height = Math.round(H * r);
    ctx.setTransform(r, 0, 0, r, 0, 0);
    k = 1 / zoom();
  }
  if (vv) vv.addEventListener('resize', () => { if (an) { groesse(); starten(); } });

  // iPad (iPadOS meldet sich als Mac, verraet sich aber durch den Touchscreen): Safari beendet das Vollbild bei
  // schnellen Wischgesten selbst. Darum den Vollbildmodus beim Einschalten des Lasers vorher verlassen und beim
  // Ausschalten wiederherstellen - der Knopfdruck ist die Nutzergeste, die requestFullscreen braucht.
  const IPAD = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let vollbildVorher = false;

  // Direkt zwischen Laser und Stift umschalten: Der Stift-Knopf liegt (wie der Laser-Knopf) ueber der Laser-Flaeche.
  // Beim Wechsel gibt das eine Werkzeug sein "Vollbild vorher" ans andere weiter, statt es zwischendurch
  // wiederherzustellen (iPad).
  function schalten(neu, uebergabe) {
    if (neu === an) return false;
    const erbe = neu && window.TafelStift && window.TafelStift.an() ? window.TafelStift.schalten(false, true) : false;
    let vorher = false;
    if (IPAD) {
      if (neu) {
        const voll = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        vollbildVorher = voll || erbe;
        if (voll) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else if (uebergabe) { vorher = vollbildVorher; vollbildVorher = false; }
      else if (vollbildVorher) {
        vollbildVorher = false;
        const el = document.documentElement, rf = el.requestFullscreen || el.webkitRequestFullscreen;
        if (rf) { const p = rf.call(el); if (p && p.catch) p.catch(() => {}); }
      }
    }
    an = neu;                                 // Laser und Stift nie gleichzeitig (siehe oben)
    flaeche.hidden = !an;
    knopf.setAttribute('aria-pressed', String(an));
    document.body.classList.toggle('laser-an', an);
    punkt = null; striche = []; strich = null; klick = null;
    if (an) { groesse(); starten(); }
    return vorher;
  }
  window.TafelLaser = {schalten, an: () => an, striche: () => striche.length, zeichnen: () => malen(performance.now())};

  function starten() { if (!laeuft) { laeuft = true; requestAnimationFrame(malen); } }

  function linie(pkte, alpha) {
    if (pkte.length < 2 || alpha <= 0) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(pkte[0].x, pkte[0].y);
    for (let i = 1; i < pkte.length - 1; i++) {
      const mx = (pkte[i].x + pkte[i + 1].x) / 2, my = (pkte[i].y + pkte[i + 1].y) / 2;
      ctx.quadraticCurveTo(pkte[i].x, pkte[i].y, mx, my);
    }
    const l = pkte[pkte.length - 1]; ctx.lineTo(l.x, l.y);
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(255, 40, 40, .9)'; ctx.shadowBlur = 18;
    ctx.strokeStyle = 'rgba(255, 60, 60, .55)'; ctx.lineWidth = 12 * k; ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffe4e4'; ctx.lineWidth = 3.5 * k; ctx.stroke();
    ctx.restore();
  }

  function malen(jetzt) {
    ctx.clearRect(0, 0, W, H);
    const alpha = strich ? 1 : Math.min(1, 1 - (jetzt - letztesEnde - HALTEN) / VERBLASSEN);
    if (alpha <= 0) striche = [];
    striche.forEach(s => {
      if (!s.blatt) { linie(s.pkte, alpha); return; }
      // Spur auf einem Blatt: liegt in Inhaltskoordinaten, wandert beim Scrollen mit und wird auf die Folie
      // beschnitten (nach oben herausgescrollt verschwindet sie unter der Kopfzeile, statt darueber zu liegen)
      const st = s.blatt.scrollTop, r = flaeche.getBoundingClientRect(), b = s.blatt.getBoundingClientRect();
      const fx = W / (r.width || 1), fy = H / (r.height || 1);
      ctx.save();
      ctx.beginPath(); ctx.rect((b.left - r.left) * fx, (b.top - r.top) * fy, b.width * fx, b.height * fy); ctx.clip();
      linie(s.pkte.map(p => ({x: p.x, y: p.y - st * fy})), alpha);
      ctx.restore();
    });
    if (punkt) {
      ctx.save();
      ctx.shadowColor = 'rgba(255, 30, 30, 1)'; ctx.shadowBlur = 22;
      ctx.fillStyle = 'rgba(255, 50, 50, .85)';
      ctx.beginPath(); ctx.arc(punkt.x, punkt.y, 9 * k, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = '#fff5f5';
      ctx.beginPath(); ctx.arc(punkt.x, punkt.y, 3.5 * k, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (an && (punkt || striche.length)) requestAnimationFrame(malen); else laeuft = false;
  }

  const pos = e => {                         // relativ zur Flaeche, umgerechnet auf ihre Zeichenkoordinaten
    const r = flaeche.getBoundingClientRect();
    return {x: (e.clientX - r.left) * W / (r.width || 1), y: (e.clientY - r.top) * H / (r.height || 1)};
  };
  // Beginnt die Spur auf einem scrollbaren Blatt, gehoert sie zum Inhalt: Punkte mit Scrollversatz speichern
  const blattUnter = e => {
    const f = window.TafelBlatt && window.TafelBlatt.aktiv();
    if (!f) return null;
    const b = f.getBoundingClientRect();
    return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom ? f : null;
  };
  const inhalt = (p, blatt) => (blatt ? {x: p.x, y: p.y + blatt.scrollTop * H / (flaeche.getBoundingClientRect().height || H)} : p);
  // Wie in Goodnotes: Nur Apple Pencil (pointerType "pen") und Maus zeigen. Finger zeigen nie, sie navigieren:
  // ein oder zwei Finger verschieben, zwei Finger zoomen (touch-action: pan-x pan-y pinch-zoom, siehe CSS).
  const zeigt = e => e.pointerType !== 'touch';
  let stiftUnten = false;                                  // Pencil liegt auf (fuer Browser ohne Touch.touchType)
  // Aufgesetzt auf etwas Anklickbarem (link.js; Finger erledigt link.js selbst): bleibt es ein Tipp, klickt das
  // Abheben es an, statt eine Spur zu hinterlassen
  let klick = null;                                        // pointerdown auf Anklickbarem, bis der Zeiger sich bewegt
  flaeche.addEventListener('pointerdown', e => {
    if (!zeigt(e)) return;                                 // Finger: Browser verschiebt/zoomt
    e.preventDefault();
    if (e.pointerType === 'pen') stiftUnten = true;
    flaeche.setPointerCapture(e.pointerId);
    klick = e.button === 0 && window.TafelLink && TafelLink.unter(e.clientX, e.clientY, false) ? e : null;
    punkt = pos(e); const blatt = blattUnter(e);
    strich = {pkte: [inhalt(punkt, blatt)], blatt}; striche.push(strich); starten();
  });
  flaeche.addEventListener('pointermove', e => {
    if (!zeigt(e)) return;
    if (klick && klick.pointerId === e.pointerId && !TafelLink.getippt(klick, e)) klick = null;
    const liste = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (strich) (liste.length ? liste : [e]).forEach(c => strich.pkte.push(inhalt(pos(c), strich.blatt)));
    punkt = pos(e); starten();
  });
  function absetzen(e) {
    if (!zeigt(e)) return;
    if (e.pointerType === 'pen') stiftUnten = false;
    const k = klick && klick.pointerId === e.pointerId && e.type === 'pointerup' && TafelLink.getippt(klick, e)
      && TafelLink.unter(e.clientX, e.clientY, false);
    klick = null;
    if (k) { striche = striche.filter(s => s !== strich); TafelLink.klicken(k, e.clientX, e.clientY); }
    if (strich) { letztesEnde = performance.now(); strich = null; }
    if (e.pointerType !== 'mouse') punkt = null;   // Pencil: Punkt verschwindet beim Absetzen
    starten();
  }
  flaeche.addEventListener('pointerup', absetzen);
  flaeche.addEventListener('pointercancel', absetzen);
  flaeche.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !strich) punkt = null; });
  flaeche.addEventListener('contextmenu', e => e.preventDefault());
  // Der Pencil loest nie eine Geste aus (Safari meldet ihn als Touch mit touchType "stylus"); Finger schon.
  const mitStift = e => stiftUnten || [...e.changedTouches].some(t => t.touchType === 'stylus');
  flaeche.addEventListener('touchstart', e => { if (e.cancelable && mitStift(e)) e.preventDefault(); }, {passive: false});
  flaeche.addEventListener('touchmove', e => { if (e.cancelable && mitStift(e)) e.preventDefault(); }, {passive: false});

  knopf.addEventListener('click', () => schalten(!an));
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;   // Tippen in Feldern (SQL!)
    if (e.key === 'l' || e.key === 'L') schalten(!an);
    else if (e.key === 'Escape' && an) schalten(false);
  });
  addEventListener('resize', () => { if (an) groesse(); });
}());
