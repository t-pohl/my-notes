/* --- Stift wie in Goodnotes: auf die Folien schreiben. Eine Eingabeflaeche liegt ueber dem Folienbereich (Reiter
       und Werkzeuge bleiben bedienbar), gemalt wird auf eigenen Flaechen im Streifen (siehe streifenSetzen: auf
       scrollenden Seiten scrollen sie mit); solange der Stift an ist, faengt sie alles ab, nur ein kurzer Tipp auf etwas
       Anklickbares darunter (Knopf, Link, Feld, Knoten einer Simulation ...) klickt es an (link.js). Was geschrieben wurde,
       bleibt je Folie stehen (auch beim Folienwechsel und mit Stift aus), bis es geloescht wird. Koordinaten relativ
       zum Rahmen der Folie (TafelFolien.basis, siehe rahmen()), damit die Schrift beim Vollbild/Groessenwechsel
       mitwandert. Jede fertige Aenderung meldet das Ereignis "tafel-schrift"; der Wirt merkt sich die Schrift dann
       (Tafelbild: TafelSpeicher). --- */
(function () {
  'use strict';
  const FARBEN = [['Schwarz', '#1b1f24'], ['Weiß', '#ffffff'], ['Blau', '#2563eb'], ['Rot', '#dc2626'],
    ['Grün', '#16a34a'], ['Orange', '#f97316'], ['Lila', '#9333ea'], ['Braun', '#8b4513'], ['Gelb', '#facc15']];
  const knopf = document.querySelector('.folien-stift');
  const palette = document.querySelector('.stift-palette');
  const bereich = document.querySelector('main.folien');
  if (!knopf || !palette || !bereich) return;
  // Eingabe: faengt bei Stift an Pencil, Maus und Finger ab (Klassen fuer den Zeiger), malt selbst nichts
  const flaeche = document.createElement('canvas');
  flaeche.className = 'stift-flaeche';
  flaeche.width = flaeche.height = 1;
  // Schrift (Stift, Lasso, Radierer-Kreis): eine Ebene im Streifen wie Textmarker, Bilder und Lineal
  const schriftFlaeche = document.createElement('canvas');
  schriftFlaeche.className = 'schrift-flaeche tinte-ebene';
  const ctx = schriftFlaeche.getContext('2d');
  // Textmarker: eigene Flaeche unter der Schrift, mit mix-blend-mode: multiply ueber der Folie. Text unter der Markierung
  // bleibt schwarz und lesbar. Jede Farbe malt (aufgehellt, MARKER_DECKUNG) deckend auf ihre eigene unsichtbare Ebene,
  // darum deckt sich gleiche Farbe nicht ab (zwei gelbe Striche bleiben an der Kreuzung gelb). Die sichtbare Flaeche ist
  // das Produkt (multiply) aller Ebenen: Verschiedene Farben mischen sich wie echte Textmarker (Gelb ueber Blau gruenlich,
  // Orange ueber Gelb kraeftiger, Schwarz ueber Gelb dunkler).
  // Fluessig auf dem iPad: Waehrend eines Strichs wird nur das kleine Rechteck um das neue Stueck neu gemischt (mischen).
  // Bisher schiefgegangen: ein Puffer je Farbe, bei jeder Bewegung ueber die ganze Flaeche gemischt (extrem langsam bis
  // Absturz); 'darken' (je Kanal das Minimum) mischte nur manche Farben (Orange deckte Gelb, Schwarz deckte alles); je
  // Farbe eine sichtbare Flaeche mit CSS-multiply (der Browser mischt jedes Bild alle Ebenen: deutlich weniger Bilder/s).
  // Alle Markerflaechen haben die halbe Aufloesung (breite, weiche Striche brauchen keine Retina-Schaerfe; 1/4 Speicher).
  const markerFlaeche = document.createElement('canvas');
  markerFlaeche.className = 'marker-flaeche tinte-ebene';
  const mctx = markerFlaeche.getContext('2d');
  /* Bilder (myNotes: Knopf "Bild einfügen", app/js/bilder.js): Ein Bild ist ein Eintrag in der Strichliste
     {bild: id, breite: 0, pkte: [[x0, y0], [x1, y1]]} (Ecke oben links und unten rechts, relativ wie Striche). So gelten
     Rueckgaengig, Lasso (auswaehlen, verschieben, ausschneiden, duplizieren, loeschen) und Speichern fuer Bilder wie fuer
     Striche; Radierer, Farbe, Dicke und Handschrift lassen sie aus. Die Pixel liefert der Wirt: TafelFolien.bild(id) ->
     Bild (CanvasImageSource) oder null (noch nicht geladen: graue Flaeche, der Wirt ruft TafelStift.malen()).
     Gezeichnet auf einer eigenen Flaeche unter Textmarker und Schrift; sie hat nur Pixel, solange die Folie Bilder hat. */
  const bildFlaeche = document.createElement('canvas');
  bildFlaeche.className = 'bild-flaeche tinte-ebene';
  const bctx = bildFlaeche.getContext('2d');
  let br = 1;                                // Aufloesung der Bildflaeche (wie die Schrift, siehe groesse)
  // Lineal (siehe linealMalen): eigene Flaeche ueber dem Textmarker, unter der Schrift (Linien am Lineal liegen darueber)
  const linealFlaeche = document.createElement('canvas');
  linealFlaeche.className = 'lineal-flaeche tinte-ebene';
  const lctx = linealFlaeche.getContext('2d');
  // Der laufende Strich, wenn er sich nicht Stueck fuer Stueck malen laesst (siehe liveMalen): eine kleine Flaeche ueber
  // der Schrift, nur so gross wie der Strich (0 x 0, solange keiner darauf steht)
  const liveFlaeche = document.createElement('canvas');
  liveFlaeche.className = 'live-flaeche tinte-ebene';
  liveFlaeche.width = liveFlaeche.height = 0;
  const lvctx = liveFlaeche.getContext('2d');
  // Reihenfolge = Stapel bei gleichem z-index (Lineal unter der Schrift); die Eingabe liegt immer im Folienbereich
  const EBENEN = [bildFlaeche, markerFlaeche, linealFlaeche, schriftFlaeche, liveFlaeche];
  // Radierer-Kreis (siehe kreisSetzen): ein Element ueber dem Folienbereich, das nur verschoben wird
  const kreis = document.createElement('div');
  kreis.className = 'radierer-kreis';
  kreis.hidden = true;
  bereich.append(...EBENEN, flaeche, kreis);
  const markerEbenen = new Map();            // Farbe -> 2d-Kontext ihrer unsichtbaren Ebene (nur Farben auf der Folie)
  let mr = 1;                                // Aufloesung der Markerflaechen (siehe groesse)
  const markerGroesse = c => {
    c.canvas.width = Math.round(BW * mr); c.canvas.height = Math.round(BH * mr);
    c.setTransform(mr, 0, 0, mr, 0, 0); c.lineCap = 'round'; c.lineJoin = 'round';
  };
  function markerCtx(farbe) {
    let c = markerEbenen.get(farbe);
    if (!c) { c = document.createElement('canvas').getContext('2d'); markerEbenen.set(farbe, c); markerGroesse(c); }
    return c;
  }
  // Sichtbare Markerflaeche im Rechteck (Pixel der Markerflaechen; ohne Angabe ganz) neu aus den Ebenen mischen
  function mischen(x = 0, y = 0, w = markerFlaeche.width, h = markerFlaeche.height) {
    if (w <= 0 || h <= 0) return;
    mctx.save(); mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(x, y, w, h);
    mctx.globalCompositeOperation = 'multiply';
    markerEbenen.forEach(c => mctx.drawImage(c.canvas, x, y, w, h, x, y, w, h));
    mctx.restore();
  }
  const MARKER_DECKUNG = .5;
  const markerFarbe = hex => {
    const n = parseInt(hex.slice(1), 16), k = [n >> 16, (n >> 8) & 255, n & 255];
    return `rgb(${k.map(c => Math.round(255 - MARKER_DECKUNG * (255 - c))).join(',')})`;
  };
  // Dicken: Stift = Linienbreite, Radierer = Radius, Marker = Linienbreite (= Durchmesser des Radierers),
  // jeweils in Einheiten: LINEAL_CM (50) je cm am Lineal, ein cm ist ein Kaestchen (quer 36, hoch 26 ueber das Blatt
  // bzw. die Seite): die Dicken wachsen mit den Kaestchen
  const DICKEN = {stift: [3, 5, 9], radierer: [8, 18, 36], marker: [16, 36, 72]};
  const dicke = {stift: 1, radierer: 1, marker: 1};   // gewaehlte Stufe je Werkzeug (0 duenn, 1 mittel, 2 dick)
  let an = false, farbe = FARBEN[0][1], werkzeug = 'stift', strich = null, zeiger = null;
  let wartet = null;                         // Stift auf Anklickbarem aufgesetzt (siehe pointerdown)
  let W = 1, H = 1;                          // Groesse des Folienbereichs (px); Punkte in "px der Flaeche" beziehen sich darauf
  let BW = 1, BH = 1, ST = 0, zr = 1;        // Streifen: Breite, Hoehe, oben (px im Inhalt des Blatts), Aufloesung
  let lasso = null;                          // {pfad: [[x, y] relativ], auswahl: Striche (null = wird noch gezogen), laenge}
  let protokoll = null;                      // Diagnose des Lassos, das gerade gezogen wird (nur mit ?stift-diagnose)
  // Folien-Element -> Liste von Strichen {farbe, breite, pkte: [[x, y] relativ]}. Am Element, nicht an der Nummer:
  // eine eingefuegte tmp-Folie verschiebt die Nummern der Folien dahinter.
  const seiten = new Map(), folie = () => window.TafelFolien.folie();
  const striche = () => seiten.get(folie()) || setzen([]);
  const setzen = liste => { seiten.set(folie(), liste); return liste; };
  // Rueckgaengig/Wiederholen je Folie: Stapel von Zustaenden (Listen von Strichen). Ein Zustand im Stapel ist nie die
  // gerade bemalte Liste, darum reicht eine flache Kopie (Striche selbst werden nach dem Absetzen nicht mehr veraendert).
  const verlaeufe = new Map();
  const geaendert = () => document.dispatchEvent(new Event('tafel-schrift'));   // fuer TafelSpeicher
  const verlauf = () => verlaeufe.get(folie()) || (verlaeufe.set(folie(), {zurueck: [], vor: []}), verlaeufe.get(folie()));
  function merken(vorher) { const v = verlauf(); v.zurueck.push(vorher); v.vor = []; verlaufKnoepfe(); }
  function blaettern(von, nach) {             // rueckgaengig: von = zurueck, nach = vor; wiederholen umgekehrt
    const v = verlauf();
    if (!v[von].length) return false;
    v[nach].push(striche());
    setzen(v[von].pop());
    strich = null; lasso = null; gerade = null; linie = null; ruhig(); malen(); verlaufKnoepfe();   // Auswahl gehoert zum alten Zustand: weg
    geaendert();
    return true;
  }
  const rueckgaengig = () => blaettern('zurueck', 'vor'), wiederholen = () => blaettern('vor', 'zurueck');
  function verlaufKnoepfe() {
    const v = verlauf();
    palette.querySelector('[data-werkzeug="zurueck"]').disabled = !v.zurueck.length;
    palette.querySelector('[data-werkzeug="vor"]').disabled = !v.vor.length;
  }

  FARBEN.forEach(([name, wert]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'stift-farbe'; b.title = name; b.setAttribute('aria-label', name);
    b.style.setProperty('--farbe', wert); b.dataset.farbe = wert;
    palette.appendChild(b);
  });
  palette.insertAdjacentHTML('beforeend', '<hr>' + ['dünn', 'mittel', 'dick'].map((name, i) =>
    `<button type="button" class="stift-dicke" data-dicke="${i}" title="${name}" aria-label="${name}">` +
    `<span style="--d:${[5, 9, 15][i]}px"></span></button>`).join(''));
  palette.insertAdjacentHTML('beforeend',
    '<hr><button type="button" class="stift-werkzeug" data-werkzeug="stift" title="Stift: normal schreiben (zurück vom Textmarker oder Radierer)" aria-label="Stift">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M16.5 3.5l4 4L8 20l-5 1 1-5z"/><path d="M14 6l4 4"/></g></svg></button>' +
    '<button type="button" class="stift-werkzeug" data-werkzeug="marker" title="Textmarker (M): durchscheinend, Farben mischen sich" aria-label="Textmarker">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">' +
    '<path d="m9 15 7.5-7.5a2.1 2.1 0 0 1 3 3L12 18z"/><path d="m9 15-2.5 2.5 3 3L12 18"/><path d="M3 21h4.5" stroke-linecap="round"/></g></svg></button>' +
    '<button type="button" class="stift-werkzeug" data-werkzeug="radierer" title="Radierer: Striche wegwischen" aria-label="Radierer">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">' +
    '<path d="M3.5 15.5 13 6l6 6-8 8H8z"/><path d="M8.5 10.5l6 6"/><path d="M11 20h9"/></g></svg></button>' +
    '<button type="button" class="stift-werkzeug" data-werkzeug="lasso" title="Lasso: Schrift einkreisen und verschieben" aria-label="Lasso">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
    '<path d="M8.6 15.4C5.6 14.6 3.5 12.6 3.5 10.2 3.5 7 7.3 4.5 12 4.5s8.5 2.5 8.5 5.7-3.8 5.7-8.5 5.7" stroke-dasharray="2.2 2.6"/>' +
    '<path d="M8.6 15.4c-1.3.9-1.2 2.6.2 3.2s1.4 2 .3 2.9"/></g></svg></button>' +
    '<button type="button" class="stift-werkzeug" data-werkzeug="lineal" title="Lineal: ein Finger verschiebt, zwei Finger drehen; der Stift zieht an der Kante gerade Linien" aria-label="Lineal">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M2.8 15.6 15.6 2.8l5.6 5.6L8.4 21.2z"/><path d="M6.3 12.1l2 2M9.1 9.3l1.3 1.3M11.9 6.5l2 2M14.7 3.7l1.3 1.3"/></g></svg></button>' +
    '<button type="button" class="stift-werkzeug" data-werkzeug="loeschen" title="Alles auf dieser Folie löschen" aria-label="Folie leeren">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
    '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></g></svg></button>' +
    '<hr><button type="button" class="stift-werkzeug" data-werkzeug="zurueck" title="Rückgängig (Strg+Z)" aria-label="Rückgängig">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></g></svg></button>' +
    '<button type="button" class="stift-werkzeug" data-werkzeug="vor" title="Wiederholen (Strg+Umschalt+Z)" aria-label="Wiederholen">' +
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></g></svg></button>');

  function waehlen(w) {                     // Radierer/Marker/Lasso umschalten; erneut gedrueckt = zurueck zum Stift
    werkzeug = w === 'stift' || werkzeug === w ? 'stift' : w;
    if (werkzeug === 'marker' && farbe === '#ffffff') farbe = '#facc15';
    if (werkzeug !== 'lasso') abwaehlen();
    markieren();
  }
  function markieren() {
    const ohneFarbe = werkzeug === 'radierer' || werkzeug === 'lasso';
    palette.querySelectorAll('.stift-farbe').forEach(b => {
      b.setAttribute('aria-pressed', String(!ohneFarbe && b.dataset.farbe === farbe));
      b.disabled = werkzeug === 'marker' && b.dataset.farbe === '#ffffff';   // weisser Marker waere unsichtbar
    });
    ['stift', 'radierer', 'marker', 'lasso'].forEach(w =>
      palette.querySelector(`[data-werkzeug="${w}"]`).setAttribute('aria-pressed', String(werkzeug === w)));
    palette.querySelector('[data-werkzeug="lineal"]').setAttribute('aria-pressed', String(Boolean(lineal() && lineal().an)));
    palette.querySelectorAll('.stift-dicke').forEach(b => {
      b.disabled = werkzeug === 'lasso';      // das Lasso hat keine Dicke
      b.setAttribute('aria-pressed', String(Number(b.dataset.dicke) === dicke[werkzeug]));
      b.classList.toggle('radierer', werkzeug === 'radierer');
      b.classList.toggle('marker', werkzeug === 'marker');
      b.style.setProperty('--farbe', werkzeug === 'radierer' ? 'transparent' : werkzeug === 'marker' ? markerFarbe(farbe) : farbe);
      b.title = ['dünn', 'mittel', 'dick'][b.dataset.dicke] + ({radierer: ' (Radierer)', marker: ' (Textmarker)'}[werkzeug] || ' (Stift)');
    });
    knopf.style.setProperty('--farbe', farbe);
    flaeche.classList.toggle('radiert', werkzeug === 'radierer');
    flaeche.classList.toggle('lasso', werkzeug === 'lasso');
    kreisSetzen();                            // anderes Werkzeug: weg; andere Dicke: andere Groesse
  }
  palette.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.farbe) {                    // Farbe waehlen = schreiben wollen; Marker bleibt Marker
      farbe = b.dataset.farbe;
      if (werkzeug === 'radierer' || werkzeug === 'lasso') { werkzeug = 'stift'; abwaehlen(); }
    }
    else if (b.dataset.dicke) dicke[werkzeug] = Number(b.dataset.dicke);   // gilt fuer das gerade gewaehlte Werkzeug
    else if (['stift', 'radierer', 'marker', 'lasso'].includes(b.dataset.werkzeug)) waehlen(b.dataset.werkzeug);
    else if (b.dataset.werkzeug === 'lineal') linealSchalten();   // Umschalter, kein Werkzeug: Stift/Marker/... bleiben
    else if (b.dataset.werkzeug === 'loeschen') {
      lasso = null;
      if (striche().length) { merken(striche()); setzen([]); geaendert(); }
      malen();
    }
    else if (b.dataset.werkzeug === 'zurueck') rueckgaengig();
    else if (b.dataset.werkzeug === 'vor') wiederholen();
    markieren();
  });

  // Aufloesung: beim Hineinzoomen (iPad: Pinch-Zoom) schaerfer, aber hoechstens ~12 Mio. Pixel je Flaeche (iOS-Grenze)
  const vv = window.visualViewport;
  const zoom = () => (vv && vv.scale > 1 ? vv.scale : 1);
  function groesse() {
    W = bereich.clientWidth || 1; H = bereich.clientHeight || 1;
    streifenSetzen();
    malen();
  }
  /* Streifen: Auf einer scrollenden Seite (TafelFolien.scroller(): Blatt im Tafelbild, Seite in myNotes) liegen die
     Ebenen (Schrift, Textmarker, Bilder, Lineal) im Blatt selbst und scrollen mit ihm. Beim Scrollen wird nichts neu
     gemalt; Schrift und Seite verschiebt der Browser gemeinsam, sie sitzen in jedem Bild aufeinander.
     Bisher schiefgegangen: Die Ebenen lagen fest ueber dem Folienbereich und wurden bei jedem scroll-Ereignis mit dem
     neuen Versatz ganz neu gemalt. Safari scrollt die Seite selbst, das Malen kam ein Bild oder mehr spaeter an:
     Schrift und Textmarker zitterten beim Scrollen gegen die Seite (Bildschirmaufnahme vom iPad, Marker bis eine halbe
     Tabellenzeile daneben).
     Eine Flaeche ueber die ganze Seite waere zu gross (iPad: ~12 Mio. Pixel je Flaeche), darum ein Streifen: der
     sichtbare Teil und je ein Rand darueber und darunter, zusammen STREIFEN_MAX Hoehen (hineingezoomt weniger, damit die
     Aufloesung bleibt, aber mindestens STREIFEN_MIN). Kommt der Rand beim Scrollen naeher als STREIFEN_NACH Hoehen,
     wird der Streifen um den sichtbaren Teil herum neu gesetzt und gemalt (malen, ueber streifenPasst); kommt das Bild
     dafuer spaet, deckt der alte Streifen noch alles ab. Der Streifen ragt nie ueber das Ende der Seite hinaus (sonst
     wuerde sie laenger). Seiten, die nicht scrollen: die Ebenen liegen wie die Eingabe ueber dem Folienbereich.
     Punkte und UI rechnen weiter in px des Folienbereichs (rahmen); gemalt wird mit imStreifen(R). */
  const STREIFEN_MAX = 2, STREIFEN_MIN = 1.5, STREIFEN_NACH = .15;
  function streifenSetzen() {
    const f = window.TafelFolien.scroller(), ort = f || bereich;
    const umgezogen = EBENEN.some(e => e.parentNode !== ort);
    if (umgezogen) ort.append(...EBENEN);
    const wunsch = (window.devicePixelRatio || 1) * zoom();
    let bw = W, bh = H, st = 0;
    if (f) {
      const h = f.clientHeight || 1;
      bw = f.clientWidth || 1;
      let inhalt = f.scrollHeight;
      if (umgezogen || ST + BH >= inhalt - 1) {            // haelt der Streifen die Seite lang? ohne ihn messen
        EBENEN.forEach(e => { e.style.display = 'none'; });
        inhalt = f.scrollHeight;
        EBENEN.forEach(e => { e.style.display = ''; });
      }
      bh = Math.max(1, Math.min(inhalt, Math.round(Math.max(STREIFEN_MIN * h, Math.min(STREIFEN_MAX * h, 12e6 / (bw * wunsch * wunsch))))));
      st = Math.round(Math.max(0, Math.min(inhalt - bh, f.scrollTop - (bh - h) / 2)));
    }
    const r = Math.min(wunsch, Math.max(1, Math.sqrt(12e6 / (bw * bh))));
    if (bw !== BW || bh !== BH || r !== zr || schriftFlaeche.width <= 1) {
      BW = bw; BH = bh; zr = r;
      schriftFlaeche.width = Math.round(BW * r); schriftFlaeche.height = Math.round(BH * r);
      mr = Math.max(1, r / 2);
      markerFlaeche.width = Math.round(BW * mr); markerFlaeche.height = Math.round(BH * mr);
      markerEbenen.forEach(markerGroesse);
      br = r; bildGroesse();
    }
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ST = st;
    [bildFlaeche, markerFlaeche, schriftFlaeche].forEach(e => {
      e.style.left = '0px'; e.style.top = ST + 'px'; e.style.width = BW + 'px'; e.style.height = BH + 'px';
    });
  }
  function streifenPasst() {                 // liegt der Streifen im richtigen Blatt und deckt den sichtbaren Teil mit Rand?
    const f = window.TafelFolien.scroller();
    if (schriftFlaeche.parentNode !== (f || bereich)) return false;
    if (!f) return BW === W && BH === H;
    const h = f.clientHeight, oben = f.scrollTop, rand = STREIFEN_NACH * h, ende = f.scrollHeight;
    return f.clientWidth === BW && (ST <= 0 || ST <= oben - rand) && (ST + BH >= ende - 1 || ST + BH >= oben + h + rand);
  }
  function lage() {                          // Versatz des Streifens gegen den Folienbereich (px)
    const a = schriftFlaeche.getBoundingClientRect(), b = bereich.getBoundingClientRect();
    return {x: a.left - b.left, y: a.top - b.top};
  }
  const imStreifen = R => { const o = lage(); return {...R, x0: R.x0 - o.x, y0: R.y0 - o.y}; };   // Rahmen zum Malen
  function stil(ctx, s, R) {
    ctx.strokeStyle = ctx.fillStyle = s.marker ? markerFarbe(s.farbe) : s.farbe;
    ctx.lineWidth = s.breite * R.w;
    if (s.farbe === '#ffffff' && !s.marker) { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 2; } else ctx.shadowBlur = 0;
  }
  function zeichne(s, R, c = s.marker ? markerCtx(s.farbe) : ctx) {
    const p = s.pkte;
    if (!p.length) return;
    const X = x => R.x0 + x * R.w, Y = y => R.y0 + y * R.h;
    stil(c, s, R);
    if (p.length === 1) {                    // Punkt
      c.beginPath(); c.arc(X(p[0][0]), Y(p[0][1]), c.lineWidth / 2, 0, Math.PI * 2); c.fill(); return;
    }
    const P = i => [X(p[i][0]), Y(p[i][1])], M = i => [X((p[i][0] + p[i + 1][0]) / 2), Y((p[i][1] + p[i + 1][1]) / 2)];
    c.beginPath(); c.moveTo(...P(0));
    for (let i = 1; i < p.length - 1; i++) stueck(c, p, i, P, M);
    c.lineTo(...P(p.length - 1));
    c.stroke();
  }
  /* Ein Stueck der Kurve: von der Mitte davor ueber Punkt i (Kontrollpunkt) zur Mitte danach (P, M: px der Flaeche).
     Kehrt der Weg bei i um (Knick ueber 120 Grad), wird daraus kein Kurvenstueck, sondern gerade bis zum Punkt und dort
     ein neuer Teilpfad; die runden Enden beider Teile runden die Wende. Bisher schiefgegangen: Safari auf dem iPad
     (CoreGraphics) malte ein Kurvenstueck, dessen drei Punkte auf einer Geraden liegen und dessen Kontrollpunkt jenseits
     beider Enden liegt (Spitze), mit fehlender halber Strichbreite: rechteckig ausgeschnittene Stuecke am t und g, auch
     nach dem Neuladen, beim Zoomen wandernd; im PDF, in Chromium und WebKit unter Linux richtig. Das Glaetten erzeugt
     genau solche Wenden (f laeuft immer geradewegs auf q zu), echte Pencil-Punkte seltener. */
  function wende(p, i, P) {                  // knickt der Weg bei Punkt i um mehr als 120 Grad? (gleiche Punkte zaehlen nicht)
    const [x, y] = P(i);
    let j = i - 1, k = i + 1, a, b;
    while (j >= 0 && (a = P(j))[0] === x && a[1] === y) j--;
    while (k < p.length && (b = P(k))[0] === x && b[1] === y) k++;
    if (j < 0 || k >= p.length) return false;
    const ax = x - a[0], ay = y - a[1], bx = b[0] - x, by = b[1] - y;
    return ax * bx + ay * by < -.5 * Math.hypot(ax, ay) * Math.hypot(bx, by);
  }
  function stueck(c, p, i, P, M) {
    if (wende(p, i, P)) { c.lineTo(...P(i)); c.moveTo(...P(i)); c.lineTo(...M(i)); }
    else c.quadraticCurveTo(...P(i), ...M(i));
  }
  // Fluessig auf dem iPad: Ein Strich wird Stueck fuer Stueck gezeichnet, nie die ganze Ebene mit allen Strichen neu.
  // Aufsetzen (nur ein Punkt): der Punkt. Jede Bewegung: die neuen Kurvenstuecke (ab = erstes neues, wie in zeichne).
  // Absetzen (ende): das letzte gerade Stueck bis zum Endpunkt. Kosten bleiben gleich, egal wie voll die Folie ist.
  // Die Ueberlappungen der Stuecke fallen nicht auf: Stiftfarben sind deckend, jede Markerfarbe malt deckend auf ihre
  // eigene Ebene; danach wird nur das Rechteck um das neue Stueck neu gemischt (mischen).
  // Weisser Stift: sein Schatten wuerde an jeder Naht grau, darum steht der laufende Strich ganz auf der Live-Flaeche
  // (liveMalen) und kommt erst beim Absetzen auf die Schrift (festschreiben).
  function weiter(s, ab, ende) {
    if (s.farbe === '#ffffff' && !s.marker) { liveZeigen(s); return; }
    const R = imStreifen(rahmen()), p = s.pkte, n = p.length, c = s.marker ? markerCtx(s.farbe) : ctx;
    const punkt = i => [R.x0 + p[i][0] * R.w, R.y0 + p[i][1] * R.h];
    const mitte = i => [R.x0 + (p[i][0] + p[i + 1][0]) / 2 * R.w, R.y0 + (p[i][1] + p[i + 1][1]) / 2 * R.h];
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    stil(c, s, R);
    if (n === 1) {                           // Aufsetzen: Punkt (wie in zeichne)
      if (ende) { c.restore(); return; }     // nur getippt: der Punkt steht schon
      ab = 1; c.beginPath(); c.arc(...punkt(0), c.lineWidth / 2, 0, Math.PI * 2); c.fill();
    } else {
      ab = Math.max(ab, 1);
      if (n - 2 < ab && !ende) { c.restore(); return; }
      c.beginPath(); c.moveTo(...(ab === 1 ? punkt(0) : mitte(ab - 1)));
      for (let i = ab; i <= n - 2; i++) stueck(c, p, i, punkt, mitte);
      if (ende) c.lineTo(...punkt(n - 1));
      c.stroke();
    }
    c.restore();
    if (!s.marker) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = ab - 1; i < n; i++) {
      const [x, y] = punkt(Math.max(i, 0));
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const rand = s.breite * R.w / 2 + 2;
    const X0 = Math.max(0, Math.floor((x0 - rand) * mr)), Y0 = Math.max(0, Math.floor((y0 - rand) * mr));
    const X1 = Math.min(markerFlaeche.width, Math.ceil((x1 + rand) * mr)), Y1 = Math.min(markerFlaeche.height, Math.ceil((y1 + rand) * mr));
    mischen(X0, Y0, X1 - X0, Y1 - Y0);
  }
  // Bildflaeche: Pixel nur, solange die Folie Bilder hat (sonst 0 x 0, spart Speicher auf dem iPad)
  function bildGroesse() {
    const mit = striche().some(s => s.bild), bw = mit ? Math.round(BW * br) : 0, bh = mit ? Math.round(BH * br) : 0;
    if (bildFlaeche.width !== bw || bildFlaeche.height !== bh) { bildFlaeche.width = bw; bildFlaeche.height = bh; }
    bctx.setTransform(br, 0, 0, br, 0, 0);
  }
  function bilderMalen(R = imStreifen(rahmen())) {   // R: Rahmen im Streifen
    bildGroesse();
    if (!bildFlaeche.width) return;
    bctx.clearRect(0, 0, BW, BH);
    const quelle = window.TafelFolien.bild;
    striche().forEach(s => {
      if (!s.bild) return;
      const [[x0, y0], [x1, y1]] = s.pkte, x = R.x0 + x0 * R.w, y = R.y0 + y0 * R.h, w = (x1 - x0) * R.w, h = (y1 - y0) * R.h;
      if (x + w < 0 || y + h < 0 || x > BW || y > BH) return;
      const b = quelle ? quelle(s.bild) : null;
      if (b) { bctx.imageSmoothingQuality = 'high'; bctx.drawImage(b, x, y, w, h); }
      else { bctx.fillStyle = '#e5eaee'; bctx.fillRect(x, y, w, h); }
    });
  }
  /* Live-Flaeche: Was sich nicht Stueck fuer Stueck malen laesst (siehe weiter), steht waehrend des Strichs auf einer
     eigenen kleinen Flaeche ueber der Schrift und wird je Bewegung dort ganz neu gemalt: der weisse Stift (Schatten) und
     die gerade Linie, deren Ende der Stift zieht (begradigen, Lineal; linieSetzen). Das kostet so viel wie der eine
     Strich, nicht wie die volle Folie. Beim Absetzen kommt er auf die Schrift (festschreiben); er ist der oberste
     Strich, darum sieht sie danach genauso aus wie nach malen().
     Bisher schiefgegangen: dafuer je Bewegung die ganze Schriftebene mit allen Strichen neu (malen). Auf einer Folie
     voller weisser Schrift kam neue Schrift auf dem iPad mit grosser Verzoegerung und in Stuecken an (Bildschirmaufnahme
     Dez. 2026, Folie als PDF in myNotes). Gemessen je Bewegung samt Malen, 400 Striche auf der Seite: WebKit 870 ms,
     Chromium 107 ms; schwarz 2 bzw. 0,1 ms, gleich wie auf der leeren Seite.
     Die Flaeche liegt im Streifen neben der Schrift, ihre Pixel auf deren Raster; sie ist etwas groesser als der Strich
     (LIVE_RAND), damit sie nicht bei jedem neuen Stueck neu entsteht, und hat 0 x 0 Pixel, solange keiner darauf steht. */
  const LIVE_RAND = 150;                    // px um den Strich, wenn die Flaeche neu entsteht
  let live = null, liveBox = null;          // der Strich auf der Live-Flaeche; ihr Rechteck in Pixeln der Schrift
  function liveZeigen(s, gemalt) {          // s steht (ab jetzt) auf der Live-Flaeche; gemalt: steht noch auf der Schrift
    if (live === s) { liveMalen(); return; }
    live = s;
    if (gemalt) malen('stift'); else liveMalen();   // malen laesst ihn auf der Schrift weg und ruft liveMalen
  }
  function liveMalen() {
    const s = live, Z = imStreifen(rahmen()), W0 = schriftFlaeche.width, H0 = schriftFlaeche.height;
    const kx = W0 / BW, ky = H0 / BH, rand = s.breite * Z.w / 2 + 4;   // halbe Strichbreite und Schatten
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    s.pkte.forEach(([x, y]) => {
      x = Z.x0 + x * Z.w; y = Z.y0 + y * Z.h;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    });
    // in Pixeln der Schrift (gemalt mit zr wie dort, gezeigt mit kx, ky wie dort)
    const X0 = Math.max(0, Math.floor((x0 - rand) * zr)), Y0 = Math.max(0, Math.floor((y0 - rand) * zr));
    const X1 = Math.min(W0, Math.ceil((x1 + rand) * zr)), Y1 = Math.min(H0, Math.ceil((y1 + rand) * zr));
    let b = liveBox;
    const raster = `${W0}x${H0}@${ST}/${zr}`;   // anderer Streifen: Rechteck neu
    if (!b || b.raster !== raster || X0 < b.x || Y0 < b.y || X1 > b.x + b.w || Y1 > b.y + b.h) {
      const d = Math.round(LIVE_RAND * zr), x = Math.max(0, X0 - d), y = Math.max(0, Y0 - d);
      b = liveBox = {x, y, raster, w: Math.max(0, Math.min(W0, X1 + d) - x), h: Math.max(0, Math.min(H0, Y1 + d) - y)};
      liveFlaeche.width = b.w; liveFlaeche.height = b.h;
      const st = liveFlaeche.style;
      st.left = b.x / kx + 'px'; st.top = ST + b.y / ky + 'px'; st.width = b.w / kx + 'px'; st.height = b.h / ky + 'px';
    } else { lvctx.setTransform(1, 0, 0, 1, 0, 0); lvctx.clearRect(0, 0, b.w, b.h); }
    if (!b.w || !b.h) return;               // ganz ausserhalb des Streifens
    lvctx.setTransform(zr, 0, 0, zr, -b.x, -b.y);
    lvctx.lineCap = 'round'; lvctx.lineJoin = 'round';
    zeichne(s, Z, lvctx);
  }
  function liveWeg() { live = null; liveBox = null; liveFlaeche.width = liveFlaeche.height = 0; }
  function festschreiben() {                // Strich ist fertig: von der Live-Flaeche auf die Schrift
    const s = live;
    liveWeg();
    if (!streifenPasst()) { malen(); return; }
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    zeichne(s, imStreifen(rahmen()));
    ctx.restore();
  }
  // Nur die Ebene neu zeichnen, die sich aendert: Beim Schreiben bleibt die Markerflaeche unberuehrt und umgekehrt
  // (ebene 'stift' oder 'marker'; ohne Angabe alle, auch Bilder, z. B. nach Radieren, Rueckgaengig, Folienwechsel).
  // Der Streifen passt nicht mehr (anderes Blatt, weggescrollt, Groesse): neu setzen, dann alle Ebenen.
  function malen(ebene) {
    if (protokoll) protokoll.malen.push({t: performance.now(), ebene: ebene || 'alle', streifen: streifenPasst() ? 'passt' : 'neu'});
    if (live && live !== strich) liveWeg();  // Strich vorbei (Rueckgaengig, Folienwechsel, Stift aus): gehoert zur Schrift
    if (!streifenPasst()) { streifenSetzen(); ebene = undefined; }
    const R = rahmen(), Z = imStreifen(R);   // R: Folienbereich (Leiste), Z: im Streifen (gemalt)
    const stift = ebene !== 'marker', marker = ebene !== 'stift';
    if (!ebene) { linealMalen(); bilderMalen(Z); }
    if (marker) {                            // Ebenen von Farben, die nicht mehr vorkommen, fallen weg (Speicher)
      const farben = new Set(striche().filter(s => s.marker).map(s => s.farbe));
      markerEbenen.forEach((c, f) => { if (farben.has(f)) c.clearRect(0, 0, BW, BH); else markerEbenen.delete(f); });
      striche().forEach(s => { if (s.marker) zeichne(s, Z); });
      mischen();
    }
    if (!stift) return;
    ctx.clearRect(0, 0, BW, BH);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    lassoToenen(Z);
    striche().forEach(s => { if (!s.marker && !s.bild && s !== live) zeichne(s, Z); });
    if (live) liveMalen();
    lassoLinie(Z);
    ctx.restore();
    kreisSetzen(R);
    leisteSetzen(R);
  }
  /* Radierer-Kreis: zeigt, wie viel der Radierer erwischt. Ein eigenes Element, das bei jeder Bewegung nur verschoben
     wird. Bisher schiefgegangen: auf die Schrift gemalt, darum malte jede Bewegung des Radierers alle Ebenen der Seite
     neu, auch ueber leeren Stellen (Bildschirmaufnahme Dez. 2026: Schrift verschwand auf einer vollen Folie erst lange
     nach dem Kreis; gemessen je Bewegung, 400 Striche: WebKit 886 ms, Chromium 110 ms). */
  /* Nur ein Rechteck neu malen, nicht die ganze Seite: Radieren (die Stellen der entfernten Striche, stellenMalen),
     Verschieben einer Lasso-Auswahl (alte und neue Lage, verschieben) und Textmarker (markerNeu). Im Rechteck (auf die
     Pixel der Flaeche gerundet, damit keine halben Pixel am Rand bleiben) wird alles geleert und jeder Strich, der
     hineinreicht, in seiner Reihenfolge neu gemalt, auf der Schrift dazu Toenung und Linie des Lassos: wie malen.
     Bilder bleiben (Radierer und Marker lassen sie aus; verschobene Bilder malt bilderMalen).
     Bisher schiefgegangen: dafuer je Bewegung die ganze Seite neu (Radierer: je Treffer und Meldung des Pencils;
     Lasso: Ziehen einer Auswahl auf einer Folie voller weisser Schrift ruckte, Bildschirmaufnahme Dez. 2026; gemessen
     je Bewegung, 12 von 400 Strichen ausgewaehlt: WebKit 619 ms, Chromium 76 ms). */
  const boxen = new WeakMap();               // Punkte eines Strichs -> Rechteck [x0, y0, x1, y1] relativ (n: Zahl der Punkte)
  function box(s) {
    let b = boxen.get(s.pkte);
    if (!b || b.n !== s.pkte.length) {       // ein Strich waechst nur, solange er geschrieben wird
      b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of s.pkte) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
      b.n = s.pkte.length;
      boxen.set(s.pkte, b);
    }
    return b;
  }
  const flaecheVon = (s, Z) => {             // Rechteck, das der Strich bemalt (px im Streifen, mit Schatten)
    const [x0, y0, x1, y1] = box(s), r = s.breite * Z.w / 2 + 4;
    return [Z.x0 + x0 * Z.w - r, Z.y0 + y0 * Z.h - r, Z.x0 + x1 * Z.w + r, Z.y0 + y1 * Z.h + r];
  };
  function umfassen(q, r) {                  // q waechst um das Rechteck r (beide [x0, y0, x1, y1])
    q[0] = Math.min(q[0], r[0]); q[1] = Math.min(q[1], r[1]); q[2] = Math.max(q[2], r[2]); q[3] = Math.max(q[3], r[3]);
    return q;
  }
  const leer = () => [Infinity, Infinity, -Infinity, -Infinity];
  function stellenMalen(weg) {               // nach dem Radieren: die Stellen der entfernten Striche
    if (!weg.length) return;
    if (!streifenPasst() || live) { malen(); return; }
    const Z = imStreifen(rahmen()), q = leer();
    weg.forEach(s => umfassen(q, flaecheVon(s, Z)));
    rechteckMalen(q, weg.some(s => !s.marker), weg.some(s => s.marker), Z);
  }
  function rechteckMalen([X0, Y0, X1, Y1], stift, marker, Z = imStreifen(rahmen())) {   // px im Streifen
    if (!streifenPasst()) { malen(); return; }
    X0 = Math.max(X0, 0); Y0 = Math.max(Y0, 0); X1 = Math.min(X1, BW); Y1 = Math.min(Y1, BH);
    if (X1 <= X0 || Y1 <= Y0) return;        // ausserhalb des Streifens: nichts zu sehen
    const darin = striche().filter(s => {
      if (s.bild) return false;
      const [a, b, c, d] = flaecheVon(s, Z);
      return a < X1 && c > X0 && b < Y1 && d > Y0;
    });
    const leeren = (c, k) => {               // Rechteck auf Pixel der Flaeche (Aufloesung k) runden, abschneiden, leeren
      const x = Math.floor(X0 * k) / k, y = Math.floor(Y0 * k) / k, w = Math.ceil(X1 * k) / k - x, h = Math.ceil(Y1 * k) / k - y;
      c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.clearRect(x, y, w, h);
      c.lineCap = 'round'; c.lineJoin = 'round';
    };
    if (stift) {
      leeren(ctx, zr);
      lassoToenen(Z);
      darin.forEach(s => { if (!s.marker && s !== live) zeichne(s, Z); });
      lassoLinie(Z);
      ctx.restore();
    }
    if (marker) {
      markerEbenen.forEach(c => leeren(c, mr));
      darin.forEach(s => { if (s.marker && markerEbenen.has(s.farbe)) zeichne(s, Z); });
      markerEbenen.forEach(c => c.restore());
      const x = Math.floor(X0 * mr), y = Math.floor(Y0 * mr);
      mischen(x, y, Math.ceil(X1 * mr) - x, Math.ceil(Y1 * mr) - y);
    }
  }
  function kreisSetzen(R) {
    const zeigen = Boolean(an && werkzeug === 'radierer' && zeiger);
    if (kreis.hidden === zeigen) kreis.hidden = !zeigen;
    if (!zeigen) return;
    if (!R) R = rahmen();
    const r = radius(R), x = R.x0 + zeiger[0] * R.w - r, y = R.y0 + zeiger[1] * R.h - r;
    kreis.style.width = kreis.style.height = 2 * r + 'px';
    kreis.style.transform = `translate(${x}px, ${y}px)`;
  }

  /* Lasso wie in Goodnotes: einkreisen (gestrichelt; setzt man vor dem Startpunkt ab, schliesst eine gerade Linie
     zum Startpunkt), dann alle ausgewaehlten Striche (Stift und Textmarker) als Ganzes verschieben. Ausgewaehlt ist ein
     Strich, wenn mindestens die Haelfte seiner Punkte im Lasso liegt. Die Auswahl bleibt nach dem Verschieben stehen
     (nachschieben); jede Verschiebung ist ein Schritt fuers Rueckgaengigmachen. Pencil/Maus ausserhalb der Auswahl:
     Auswahl weg und gleich ein neues Lasso; ein Finger-Tipp ausserhalb: Auswahl weg (Finger verschieben nie).
     Striche in den Rueckgaengig-Zustaenden werden nie veraendert: Beim Verschieben ersetzen Kopien die ausgewaehlten
     Striche in der Liste der Folie. Fluessig: Je Bewegung wird nur das Rechteck neu gemalt, das Auswahl und Lasso alt
     und neu bedecken (rechteckMalen; Textmarker: markerNeu). */
  /* Die Linie des Lassos ist zweifarbig gestrichelt: dunkle Striche, die Luecken weiss. So ist sie auf jedem Grund zu
     sehen, auf weissem Papier wie eine dunkle gestrichelte Linie. Das Muster rechnet lassoStrich selbst aus: Jedes
     Stueck ist eine eigene durchgezogene Linie, weiss und dunkel stossen genau aneinander, beim Ziehen setzt jedes neue
     Stueck das Muster fort (lasso.laenge).
     Bisher schiefgegangen: nur dunkel gestrichelt, auf dunkelblauen Folien kaum zu sehen; dann zweimal derselbe Pfad
     mit setLineDash und lineDashOffset (weiss in den Luecken des dunklen Musters): Safari auf dem iPad legte die
     beiden Muster stellenweise uebereinander (hohle Striche mit weissem Saum, Punkte), auch beim Neumalen des ganzen
     Lassos, Chromium und WebKit unter Linux nicht (Bildschirmaufnahmen Dez. 2026). */
  const LASSO_STRICH = 6, LASSO_LUECKE = 5;
  /* Das Lasso nimmt einen Punkt erst, wenn er so weit (px) vom letzten entfernt ist. Bisher schiefgegangen: jede
     Meldung des Pencils als Punkt. Safari meldet ihn 240-mal je Sekunde auf einem Raster von 0,5 px; langsam gezogen
     zittert der Pfad darum hin und her, das Strichmuster wird entlang des Zickzacks gemessen, weisse und dunkle Stuecke
     liegen uebereinander, und die Linie zerfaellt in Punkte und Krumen (Bildschirmaufnahme Dez. 2026). Den groesseren
     Teil davon machten allerdings doppelte Meldungen (siehe frisch). */
  const LASSO_SCHRITT_PX = 3;
  function lassoStrich(c, pkte, versatz = 0) {   // Linie durch pkte (px) zweifarbig; versatz: Stelle im Muster am Anfang
    const T = LASSO_STRICH + LASSO_LUECKE, pfade = [new Path2D(), new Path2D()];   // [dunkel, weiss]
    let d = versatz, offen = -1;             // offen: Farbe des Stuecks, das am aktuellen Punkt endet (-1: keins)
    for (let i = 1; i < pkte.length; i++) {
      const [ax, ay] = pkte[i - 1], [bx, by] = pkte[i], L = Math.hypot(bx - ax, by - ay);
      if (!L) continue;
      const ux = (bx - ax) / L, uy = (by - ay) / L;
      for (let t = 0; t < L;) {
        const m = d - Math.floor(d / T) * T, farbe = m < LASSO_STRICH ? 0 : 1, f = pfade[farbe];
        const rest = Math.max((farbe ? T : LASSO_STRICH) - m, 1e-6), s = Math.min(rest, L - t);   // bis Stueck- oder Strecken-Ende
        if (offen !== farbe) f.moveTo(ax + ux * t, ay + uy * t);
        f.lineTo(ax + ux * (t + s), ay + uy * (t + s));
        t += s; d += s;
        offen = s < rest ? farbe : -1;       // Strecke zu Ende, Stueck nicht: das naechste setzt es ohne Absatz fort
      }
    }
    c.save();
    c.shadowBlur = 0; c.lineWidth = 1.5; c.lineCap = 'butt'; c.lineJoin = 'round'; c.setLineDash([]);
    c.strokeStyle = '#ffffff'; c.stroke(pfade[1]);
    c.strokeStyle = '#0f3d4a'; c.stroke(pfade[0]);
    c.restore();
    return d;
  }
  const lassoPunkte = (Z, ab = 0) => lasso.pfad.slice(ab).map(([x, y]) => [Z.x0 + x * Z.w, Z.y0 + y * Z.h]);
  function lassoToenen(Z) {                  // fertiges Lasso leicht getoent, unter der Schrift
    if (!(an && lasso && lasso.auswahl)) return;
    ctx.beginPath();
    lassoPunkte(Z).forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
    ctx.fillStyle = 'rgba(15,61,74,.06)'; ctx.fill();
  }
  function lassoLinie(Z) {                   // ueber der Schrift; fertig: geschlossen (Endpunkt -> Startpunkt)
    if (!(an && lasso)) return;
    const k = lassoPunkte(Z);
    if (lasso.auswahl && k.length) k.push(k[0]);
    lassoStrich(ctx, k);
  }
  function lassoWeiter(ab) {                 // nur die neuen Stuecke des Lassos; das Strichmuster setzt nahtlos fort
    const Z = imStreifen(rahmen()), versatz = lasso.laenge;
    lasso.laenge = lassoStrich(ctx, lassoPunkte(Z, ab), versatz);
    if (protokoll) protokoll.stuecke.push({t: performance.now(), ab, bis: lasso.pfad.length - 1, versatz, laenge: lasso.laenge,
      x0: Z.x0, y0: Z.y0, w: Z.w, h: Z.h, ST, zr});
  }
  function innen(pfad, x, y) {               // Punkt im (geschlossenen) Lasso? Strahl nach rechts, Kreuzungen zaehlen
    let drin = false;
    for (let i = 0, j = pfad.length - 1; i < pfad.length; j = i++) {
      const [xi, yi] = pfad[i], [xj, yj] = pfad[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) drin = !drin;
    }
    return drin;
  }
  /* Treffer auf Striche ueber ihre Strecken, nicht ueber ihre Punkte: Eine gerade Linie hat nur zwei Punkte (ihre
     Enden) – Radierer und Lasso trafen sie frueher nur dort. Auch ein schnell gezogener Radierer springt zwischen zwei
     Meldungen ueber duenne Linien: Darum zaehlt die Strecke, die er seit der letzten Meldung zurueckgelegt hat. */
  function abstandPS([px, py], [ax, ay], [bx, by]) {        // Punkt zu Strecke, alles in px
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  function abstandSS(a, b, c, d) {                          // Strecke a-b zu Strecke c-d, in px (0, wenn sie sich kreuzen)
    const k = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (k(a, b, c) * k(a, b, d) < 0 && k(c, d, a) * k(c, d, b) < 0) return 0;
    return Math.min(abstandPS(a, c, d), abstandPS(b, c, d), abstandPS(c, a, b), abstandPS(d, a, b));
  }
  function beruehrt(s, a, b, d, R) {                        // kommt die Strecke a-b (relativ) dem Strich s naeher als d px?
    if (s.bild) return false;                               // Bilder: nie (Radierer); Treffer siehe imBild
    const [x0, y0, x1, y1] = box(s), dx = d / R.w, dy = d / R.h;   // weit weg vom Rechteck des Strichs: kein Treffer
    if (Math.max(a[0], b[0]) < x0 - dx || Math.min(a[0], b[0]) > x1 + dx ||
        Math.max(a[1], b[1]) < y0 - dy || Math.min(a[1], b[1]) > y1 + dy) return false;
    const P = q => [q[0] * R.w, q[1] * R.h], A = P(a), B = P(b), k = s.pkte;
    if (k.length === 1) return abstandPS(P(k[0]), A, B) < d;
    for (let i = 1; i < k.length; i++) if (abstandSS(P(k[i - 1]), P(k[i]), A, B) < d) return true;
    return false;
  }
  const imBild = (s, [x, y]) => {                           // Punkt (relativ) im Bild s?
    const [[x0, y0], [x1, y1]] = s.pkte;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1;
  };
  const bildBei = p => striche().slice().reverse().find(s => s.bild && imBild(s, p)) || null;   // oberstes Bild
  const rechteck = ([[x0, y0], [x1, y1]]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];        // als Lasso-Pfad
  function abtasten(s, R) {                                 // Punkte entlang des Strichs, hoechstens 5 px auseinander
    if (s.bild) {                                           // Bild: 7 x 7 Punkte ueber die Flaeche
      const [[x0, y0], [x1, y1]] = s.pkte, aus = [];
      for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) aus.push([x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * j / 6]);
      return aus;
    }
    const k = s.pkte, aus = [k[0]];
    for (let i = 1; i < k.length; i++) {
      const [x0, y0] = k[i - 1], [x1, y1] = k[i], n = Math.max(1, Math.ceil(Math.hypot((x1 - x0) * R.w, (y1 - y0) * R.h) / 5));
      for (let j = 1; j <= n; j++) aus.push([x0 + (x1 - x0) * j / n, y0 + (y1 - y0) * j / n]);
    }
    return aus;
  }
  function auswaehlen() {                    // Lasso fertig gezogen: Striche waehlen; leere Auswahl = kein Lasso
    const p = lasso.pfad, R = rahmen();      // mindestens die Haelfte der Laenge im Lasso (abgetastet, siehe oben)
    const auswahl = p.length < 3 ? [] : striche().filter(s => {
      const k = abtasten(s, R);
      return k.reduce((n, [x, y]) => n + innen(p, x, y), 0) * 2 >= k.length;
    });
    lasso = auswahl.length ? {...lasso, auswahl} : null;
    malen('stift');
  }
  function abwaehlen() {
    flaeche.classList.remove('verschiebbar');
    if (lasso) { lasso = null; malen('stift'); }
  }
  function getroffen([x, y]) {               // in der Auswahl: im Lasso oder auf einem ausgewaehlten Strich
    if (!lasso || !lasso.auswahl) return false;
    if (innen(lasso.pfad, x, y)) return true;
    const R = rahmen();
    return lasso.auswahl.some(s => (s.bild ? imBild(s, [x, y]) : beruehrt(s, [x, y], [x, y], s.breite * R.w / 2 + 10, R)));
  }
  function anfassen(p) {                     // Verschieben beginnt: Kopien statt der ausgewaehlten Striche
    const paare = lasso.auswahl.map(s => [s, {...s}]), kopie = new Map(paare);
    const vorher = striche();
    setzen(vorher.map(s => kopie.get(s) || s));
    lasso.auswahl = paare.map(([, k]) => k);
    const marker = paare.filter(([s]) => s.marker).map(([s]) => s);
    let mbox = null;                          // Rechteck (relativ) um die ausgewaehlten Markierungen
    if (marker.length) {
      mbox = [Infinity, Infinity, -Infinity, -Infinity];
      marker.forEach(s => s.pkte.forEach(([x, y]) => {
        mbox[0] = Math.min(mbox[0], x); mbox[1] = Math.min(mbox[1], y); mbox[2] = Math.max(mbox[2], x); mbox[3] = Math.max(mbox[3], y);
      }));
      mbox.rand = Math.max(...marker.map(s => s.breite)) * rahmen().w / 2 + 2;
    }
    strich = {verschieben: true, start: p, dx: 0, dy: 0, vorher, paare, pfad: lasso.pfad, mbox,
      bilder: paare.some(([s]) => s.bild)};
  }
  function verschieben([x, y]) {
    const s = strich, dx = x - s.start[0], dy = y - s.start[1], adx = s.dx, ady = s.dy;
    if (dx === adx && dy === ady) return;
    const R = rahmen(), Z = imStreifen(R);
    const lage = () => {                     // Rechteck um Lasso und ausgewaehlte Striche der Schrift (px im Streifen)
      const q = leer();
      lasso.pfad.forEach(([px, py]) => umfassen(q, [Z.x0 + px * Z.w - 3, Z.y0 + py * Z.h - 3, Z.x0 + px * Z.w + 3, Z.y0 + py * Z.h + 3]));
      s.paare.forEach(([, k]) => { if (!k.marker && !k.bild) umfassen(q, flaecheVon(k, Z)); });
      return q;
    };
    const alt = lage();
    s.dx = dx; s.dy = dy;
    s.paare.forEach(([o, k]) => { k.pkte = o.pkte.map(([px, py]) => [px + dx, py + dy]); });
    lasso.pfad = s.pfad.map(([px, py]) => [px + dx, py + dy]);
    if (s.mbox) {
      const [x0, y0, x1, y1] = s.mbox, r = s.mbox.rand;
      markerNeu(R.x0 + (Math.min(adx, dx) + x0) * R.w - r, R.y0 + (Math.min(ady, dy) + y0) * R.h - r,
        R.x0 + (Math.max(adx, dx) + x1) * R.w + r, R.y0 + (Math.max(ady, dy) + y1) * R.h + r, R);
    }
    if (s.bilder) bilderMalen();
    rechteckMalen(umfassen(alt, lage()), true, false, Z);   // Schrift: nur alte und neue Lage
    leisteSetzen(R);
  }
  function markerNeu(x0, y0, x1, y1, R) {    // Markerflaechen nur in diesem Rechteck (px des Folienbereichs) neu malen
    const Z = imStreifen(R), dx = Z.x0 - R.x0, dy = Z.y0 - R.y0;   // in px des Streifens
    rechteckMalen([x0 + dx, y0 + dy, x1 + dx, y1 + dy], false, true, Z);
  }

  /* Auswahl-Leiste wie in Goodnotes: Unter einer fertigen Lasso-Auswahl (kein Platz: darueber, sonst unten im
     sichtbaren Ausschnitt) steht eine kleine Leiste. Ihr erster Knopf zeigt die Farbe der Auswahl, sind alle Striche
     gleich gefaerbt, sonst einen Farbkreis; er klappt "Farbe ändern" mit den Stiftfarben auf. Jeder Tipp auf eine Farbe
     faerbt die ganze Auswahl um (ein Schritt fuers Rueckgaengigmachen), das Feld bleibt offen. Textmarker werden mit
     umgefaerbt, nur nicht weiss (unsichtbar). Ein Tipp daneben oder Esc schliesst das Feld, die Auswahl bleibt; der
     Tipp tut sonst nichts. Der Knopf daneben klappt "Strichdicke ändern" auf (dünn, mittel, dick wie im Stiftmenue):
     Stiftstriche bekommen die Stiftdicke, Textmarker die Markerdicke der Stufe; gedrueckt ist die Stufe, wenn alle
     Striche sie haben. Sonst wie "Farbe ändern"; es ist immer hoechstens eines der beiden Felder offen. Der Muelleimer (auch Entf/Ruecktaste) loescht die ausgewaehlten Striche, ein Schritt
     fuers Rueckgaengigmachen; Auswahl und Leiste sind danach weg. Beim Verschieben ist die Leiste weg, danach wieder da.
     Duplizieren: Kopie DUPLIKAT_PX nach rechts unten, die Kopie ist dann ausgewaehlt. Ausschneiden (auch Strg/Cmd+X):
     wie der Muelleimer, die Striche kommen aber in die Ablage (gilt im ganzen Tafelbild, auf jeder Folie, in myNotes
     auch in jedem anderen Dokument; Neuladen leert sie). Kopieren (auch Strg/Cmd+C): nur in die Ablage, die Auswahl
     bleibt stehen, der Knopf zeigt kurz einen Haken - zum Uebertragen auf eine andere Seite oder in ein anderes Dokument.
     Die Ablage haelt die Striche in cm (Kaestchen), nicht relativ zum Rahmen: auf einer Seite anderen Formats (quer/hoch,
     anderes PDF) kommen sie unverzerrt und gleich gross in Kaestchen an. Einfuegen: mit dem Lasso (Pencil/Maus) auf die Folie tippen, ohne dass etwas ausgewaehlt ist -> dort
     erscheint "Einfügen"; ein Tipp darauf setzt die Ablage mittig an diese Stelle (im sichtbaren Teil der Folie),
     ausgewaehlt. Der naechste Tipp daneben oder Esc schliesst es. Strg/Cmd+V fuegt an der alten Stelle ein (und
     waehlt das Lasso). Jedes Einfuegen und Duplizieren ist ein Schritt fuers Rueckgaengigmachen.
     Weitere Knoepfe: ein <button data-aktion="..."> in LEISTE und die Funktion in AKTIONEN.
     Hineingezoomt behalten Leiste und Feld ihre Groesse auf dem Bildschirm (scale 1/zoom, wie die Werkzeuge). */
  const HAKEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" ' +
    'stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const KOPIEREN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>' +
    '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/></g></svg>';
  const LEISTE = '<button type="button" class="auswahl-farbe" data-aktion="farbe" aria-haspopup="true" aria-expanded="false">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10.5 4 4 4-4" fill="none" stroke="currentColor" ' +
    'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
    '<button type="button" class="auswahl-dicke" data-aktion="dicke" aria-haspopup="true" aria-expanded="false">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round">' +
    '<path d="M4.5 5.5h15" stroke-width="1.3"/><path d="M4.5 11h15" stroke-width="2.5"/><path d="M4.5 17.5h15" stroke-width="4.2"/></g></svg></button>' +
    '<span class="auswahl-trenner"></span>' +
    '<button type="button" class="auswahl-ausschneiden" data-aktion="ausschneiden" title="Ausschneiden (Strg+X)" aria-label="Ausschneiden">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
    '<circle cx="6" cy="6" r="2.8"/><circle cx="6" cy="18" r="2.8"/><path d="M8.2 7.7 20 17M8.2 16.3 20 7M13.4 12h0"/></g></svg></button>' +
    '<button type="button" class="auswahl-kopieren" data-aktion="kopieren" title="Kopieren (Strg+C)" aria-label="Kopieren">' +
    KOPIEREN_SVG + '</button>' +
    '<button type="button" class="auswahl-duplizieren" data-aktion="duplizieren" title="Duplizieren" aria-label="Duplizieren">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/><rect x="8.5" y="8.5" width="12" height="12" rx="2"/>' +
    '<path d="M14.5 11.5v6M11.5 14.5h6"/></g></svg></button>' +
    '<button type="button" class="auswahl-loeschen" data-aktion="loeschen" title="Auswahl löschen" aria-label="Auswahl löschen">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
    '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></g></svg></button>';
  const leiste = Object.assign(document.createElement('div'), {className: 'auswahl-leiste', hidden: true, innerHTML: LEISTE});
  leiste.setAttribute('role', 'toolbar'); leiste.setAttribute('aria-label', 'Auswahl');
  const farbFeld = Object.assign(document.createElement('div'), {className: 'auswahl-feld auswahl-farben', hidden: true,
    innerHTML: '<div class="auswahl-titel">Farbe ändern</div><div class="auswahl-raster">' + FARBEN.map(([name, wert]) =>
      `<button type="button" data-farbe="${wert}" style="--farbe:${wert}" class="${hell(wert) ? 'hell' : ''}" ` +
      `title="${name}" aria-label="${name}" aria-pressed="false">${HAKEN}</button>`).join('') + '</div>'});
  farbFeld.setAttribute('role', 'group'); farbFeld.setAttribute('aria-label', 'Farbe ändern');
  const DICKE_NAMEN = ['dünn', 'mittel', 'dick'];
  const dickeFeld = Object.assign(document.createElement('div'), {className: 'auswahl-feld auswahl-dicken', hidden: true,
    innerHTML: '<div class="auswahl-titel">Strichdicke ändern</div><div class="auswahl-raster">' + DICKE_NAMEN.map((name, i) =>
      `<button type="button" data-dicke="${i}" title="${name}" aria-label="${name}" aria-pressed="false">` +
      `<span style="--d:${[5, 9, 15][i]}px"></span></button>`).join('') + '</div>'});
  dickeFeld.setAttribute('role', 'group'); dickeFeld.setAttribute('aria-label', 'Strichdicke ändern');
  const einfuegenKnopf = Object.assign(document.createElement('button'), {type: 'button', className: 'auswahl-einfuegen',
    hidden: true, textContent: 'Einfügen'});
  bereich.append(leiste, farbFeld, dickeFeld, einfuegenKnopf);
  const DUPLIKAT_PX = 24;                    // Versatz der Kopie beim Duplizieren (px der Folie)
  let ablage = null;                         // ausgeschnitten/kopiert: {striche, pfad (Lasso), box [x0, y0, x1, y1]} in cm
  let einfuegenBei = null;                   // Stelle (relativ zum Rahmen), an der "Einfügen" steht
  let einfuegenWeg = null;                   // der pointerdown, der "Einfügen" gerade geschlossen hat
  const farbKnopf = leiste.querySelector('.auswahl-farbe'), dickeKnopf = leiste.querySelector('.auswahl-dicke');
  const trenner = leiste.querySelector('.auswahl-trenner');
  const FELDER = {farbe: [farbFeld, farbKnopf], dicke: [dickeFeld, dickeKnopf]};   // Aktion -> [Feld, Knopf]
  let feldOffen = null;                      // 'farbe', 'dicke' oder null
  function hell(hex) {                       // heller Hintergrund: Haken und Pfeil dunkel
    const n = parseInt(hex.slice(1), 16);
    return .299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255) > 170;
  }
  const klappen = name => () => (feldOffen === name ? feldZu() : feldAuf(name));
  const AKTIONEN = {farbe: klappen('farbe'), dicke: klappen('dicke'), ausschneiden, kopieren, duplizieren,
    loeschen: auswahlLoeschen};
  einfuegenKnopf.addEventListener('click', () => { if (einfuegenBei) einfuegen(einfuegenBei); });
  leiste.addEventListener('click', e => {
    const b = e.target.closest('[data-aktion]');
    if (b && AKTIONEN[b.dataset.aktion]) AKTIONEN[b.dataset.aktion]();
  });
  farbFeld.addEventListener('click', e => {
    const b = e.target.closest('[data-farbe]');
    if (b && !b.disabled) umfaerben(b.dataset.farbe);
  });
  dickeFeld.addEventListener('click', e => {
    const b = e.target.closest('[data-dicke]');
    if (b) verdicken(Number(b.dataset.dicke));
  });
  function feldAuf(name) {
    feldZu();
    const [feld, knopf] = FELDER[name];
    feld.hidden = false; knopf.setAttribute('aria-expanded', 'true'); feldOffen = name;
    leisteSetzen();
  }
  function feldZu() {
    Object.values(FELDER).forEach(([feld, knopf]) => { feld.hidden = true; knopf.setAttribute('aria-expanded', 'false'); });
    feldOffen = null;
  }
  // Ein Tipp neben Leiste und Feld schliesst das Feld; auf der Folie tut er sonst nichts (kein neues Lasso, kein Abwaehlen)
  // "Einfügen" schliesst jeder pointerdown daneben; der Tipp tut sonst, was er immer tut (nur kein neues "Einfügen")
  document.addEventListener('pointerdown', e => {
    if (einfuegenBei && e.target !== einfuegenKnopf) { einfuegenZu(); einfuegenWeg = e; }
  }, true);
  document.addEventListener('pointerdown', e => {
    if (!feldOffen || FELDER[feldOffen][0].contains(e.target) || leiste.contains(e.target)) return;
    feldZu();
    if (e.target === flaeche) { e.stopPropagation(); if (e.pointerType !== 'touch') e.preventDefault(); }
  }, true);
  function umfaerben(f) {
    aendern(s => (!s.bild && s.farbe !== f && !(s.marker && f === '#ffffff') ? {...s, farbe: f} : null));
  }
  const dickeVon = (s, i) => DICKEN[s.marker ? 'marker' : 'stift'][i] / einheiten();   // relativ, wie strich.breite
  const stufe = s => [0, 1, 2].find(i => Math.abs(s.breite - dickeVon(s, i)) < 1e-6) ?? -1;
  function verdicken(i) {
    aendern(s => (!s.bild && stufe(s) !== i ? {...s, breite: dickeVon(s, i)} : null));
  }
  function aendern(kopie) {                  // Kopien (kopie(s), null: bleibt) ersetzen die Striche (siehe anfassen)
    if (!lasso || !lasso.auswahl) return;
    const neu = new Map();
    lasso.auswahl.forEach(s => { const k = kopie(s); if (k) neu.set(s, k); });
    if (!neu.size) return;
    const vorher = striche();
    merken(vorher);
    setzen(vorher.map(s => neu.get(s) || s));
    lasso.auswahl = lasso.auswahl.map(s => neu.get(s) || s);
    malen(); geaendert();
  }
  function auswahlLoeschen() {               // die ausgewaehlten Striche weg (Rueckgaengig holt sie zurueck)
    if (!lasso || !lasso.auswahl) return;
    const weg = new Set(lasso.auswahl), vorher = striche();
    merken(vorher);
    setzen(vorher.filter(s => !weg.has(s)));
    lasso = null; feldZu();
    malen(); geaendert();
  }
  const verschoben = (liste, dx, dy) => liste.map(s => ({...s, pkte: s.pkte.map(([x, y]) => [x + dx, y + dy])}));
  const pfadVerschoben = (pfad, dx, dy) => pfad.map(([x, y]) => [x + dx, y + dy]);
  // relativ zum Rahmen R <-> cm (Kaestchen); breite ist relativ zur Rahmenbreite
  function skaliert(liste, pfad, fx, fy) {
    const p = ([x, y]) => [x * fx, y * fy];
    return {striche: liste.map(s => ({...s, breite: s.breite * fx, pkte: s.pkte.map(p)})), pfad: pfad.map(p)};
  }
  function inAblage() {                      // die Auswahl (Kopien in cm) in die Ablage
    const R = rahmen(), fx = R.w / R.cm, fy = R.h / R.cm, [x0, y0, x1, y1] = auswahlBox(lasso.auswahl);
    ablage = {...skaliert(lasso.auswahl, lasso.pfad, fx, fy), box: [x0 * fx, y0 * fy, x1 * fx, y1 * fy]};
  }
  function ausschneiden() {
    if (!lasso || !lasso.auswahl) return;
    inAblage();
    auswahlLoeschen();
  }
  const kopierenKnopf = leiste.querySelector('.auswahl-kopieren');
  let kopiertTimer = null;
  function kopieren() {                      // nur in die Ablage; Auswahl und Leiste bleiben, kurz ein Haken
    if (!lasso || !lasso.auswahl) return;
    inAblage();
    feldZu();
    clearTimeout(kopiertTimer);
    kopierenKnopf.innerHTML = HAKEN; kopierenKnopf.classList.add('kopiert');
    kopiertTimer = setTimeout(() => { kopierenKnopf.innerHTML = KOPIEREN_SVG; kopierenKnopf.classList.remove('kopiert'); }, 1200);
  }
  function hinzu(neu, pfad) {                // neue Striche obenauf, ausgewaehlt; ein Schritt fuers Rueckgaengigmachen
    const vorher = striche();
    merken(vorher);
    setzen(vorher.concat(neu));
    lasso = {pfad, auswahl: neu, laenge: 0};
    feldZu(); einfuegenZu();
    if (werkzeug !== 'lasso') { werkzeug = 'lasso'; markieren(); }
    malen(); geaendert();
  }
  function duplizieren() {
    if (!lasso || !lasso.auswahl) return;
    const R = rahmen(), dx = DUPLIKAT_PX / R.w, dy = DUPLIKAT_PX / R.h;
    hinzu(verschoben(lasso.auswahl, dx, dy), pfadVerschoben(lasso.pfad, dx, dy));
  }
  function einfuegen(ziel) {                 // ziel: Mitte der Ablage dorthin (relativ zum Rahmen); ohne: alte Stelle
    if (!ablage) return;
    const R = rahmen(), gx = R.cm / R.w, gy = R.cm / R.h, a = skaliert(ablage.striche, ablage.pfad, gx, gy);
    const [x0, y0, x1, y1] = [ablage.box[0] * gx, ablage.box[1] * gy, ablage.box[2] * gx, ablage.box[3] * gy];
    let dx = ziel ? ziel[0] - (x0 + x1) / 2 : 0, dy = ziel ? ziel[1] - (y0 + y1) / 2 : 0;
    if (ziel) {                              // im Folienbereich halten (wenn es hineinpasst); relativ zum Rahmen:
      const l = -R.x0 / R.w, o = -R.y0 / R.h, b = W / R.w, h = H / R.h;   // links, oben, Breite, Hoehe
      if (x1 - x0 <= b) dx = Math.max(l - x0, Math.min(l + b - x1, dx));
      if (y1 - y0 <= h) dy = Math.max(o - y0, Math.min(o + h - y1, dy));
    }
    hinzu(verschoben(a.striche, dx, dy), pfadVerschoben(a.pfad, dx, dy));
  }
  function einfuegenZeigen(p) { einfuegenBei = p; einfuegenSetzen(); }
  function einfuegenZu() { einfuegenBei = null; einfuegenKnopf.hidden = true; }
  function einfuegenSetzen() {               // "Einfügen" mittig ueber der Stelle (kein Platz: darunter)
    if (!einfuegenBei || !an || werkzeug !== 'lasso' || !ablage) { if (einfuegenBei || !einfuegenKnopf.hidden) einfuegenZu(); return; }
    einfuegenKnopf.hidden = false;
    const k = 1 / zoom(), a = sichtbar(), rand = 8 * k, R = rahmen();
    const x = R.x0 + einfuegenBei[0] * R.w, y = R.y0 + einfuegenBei[1] * R.h;
    einfuegenKnopf.style.transform = `scale(${k})`;
    const bw = einfuegenKnopf.offsetWidth * k, bh = einfuegenKnopf.offsetHeight * k;
    let top = y - 14 * k - bh;
    if (top < a.y0 + rand) top = y + 14 * k;
    einfuegenKnopf.style.left = Math.max(a.x0 + rand, Math.min(a.x1 - rand - bw, x - bw / 2)) + 'px';
    einfuegenKnopf.style.top = top + 'px';
  }
  function sichtbar() {                      // sichtbarer Teil der Folienflaeche in ihren px (hineingezoomt kleiner)
    const r = bereich.getBoundingClientRect(), a = ausschnitt();
    return {x0: Math.max(0, a.l - r.left), y0: Math.max(0, a.t - r.top),
      x1: Math.min(W, a.l + a.w - r.left), y1: Math.min(H, a.t + a.h - r.top)};
  }
  /* Groesse aendern: Ist ein Bild in der Auswahl, sitzt an der rechten unteren Ecke der ausgewaehlten Striche und
     Bilder ein runder Griff. Ziehen (Pencil, Maus, auch ein Finger) skaliert die ganze Auswahl um ihre linke obere
     Ecke, das Seitenverhaeltnis bleibt (Strichdicken bleiben); ein Schritt fuers Rueckgaengigmachen. Wie beim
     Verschieben ersetzen Kopien die ausgewaehlten Striche. Hineingezoomt behaelt der Griff seine Groesse. */
  const GRIFF_MIN_PX = 24;                   // so klein wird die Auswahl hoechstens (laengere Seite, px der Folie)
  const griff = Object.assign(document.createElement('div'), {className: 'auswahl-griff', hidden: true,
    title: 'Größe ändern (ziehen)'});
  griff.setAttribute('aria-label', 'Größe ändern');
  bereich.append(griff);
  function auswahlBox(liste) {               // [x0, y0, x1, y1] relativ um alle Punkte
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    liste.forEach(s => s.pkte.forEach(([x, y]) => {
      b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
    }));
    return b;
  }
  function griffSetzen(R) {
    const zeigen = an && lasso && lasso.auswahl && lasso.auswahl.some(s => s.bild) && !(strich && strich.verschieben);
    griff.hidden = !zeigen;
    if (!zeigen) return;
    if (!R) R = rahmen();
    const [, , x1, y1] = auswahlBox(lasso.auswahl);
    griff.style.transform = `translate(-50%, -50%) scale(${1 / zoom()})`;
    griff.style.left = R.x0 + x1 * R.w + 'px'; griff.style.top = R.y0 + y1 * R.h + 'px';
  }
  griff.addEventListener('pointerdown', e => {
    if (!an || !lasso || !lasso.auswahl || e.button > 0 || strich) return;
    e.preventDefault(); e.stopPropagation();
    try { griff.setPointerCapture(e.pointerId); } catch (_) { /* nachgestellte Ereignisse (Tests) */ }
    feldZu(); einfuegenZu();
    const R = rahmen(), [x0, y0, x1, y1] = auswahlBox(lasso.auswahl);
    const paare = lasso.auswahl.map(s => [s, {...s}]), kopie = new Map(paare), vorher = striche();
    setzen(vorher.map(s => kopie.get(s) || s));
    lasso.auswahl = paare.map(([, k]) => k);
    strich = {skalieren: true, id: e.pointerId, a: [x0, y0], d: [(x1 - x0) * R.w, (y1 - y0) * R.h], vorher, paare,
      pfad: lasso.pfad, f: 1};
    leisteSetzen(R);
  });
  griff.addEventListener('pointermove', e => {
    const s = strich;
    if (!s || !s.skalieren || e.pointerId !== s.id) return;
    const R = rahmen(), p = pos(e, R), vx = (p[0] - s.a[0]) * R.w, vy = (p[1] - s.a[1]) * R.h;
    const l2 = s.d[0] * s.d[0] + s.d[1] * s.d[1] || 1;
    const f = Math.max(GRIFF_MIN_PX / Math.max(s.d[0], s.d[1], 1), (vx * s.d[0] + vy * s.d[1]) / l2);   // Projektion auf die Diagonale
    if (f === s.f) return;
    s.f = f;
    const sk = ([x, y]) => [s.a[0] + (x - s.a[0]) * f, s.a[1] + (y - s.a[1]) * f];
    s.paare.forEach(([o, k]) => { k.pkte = o.pkte.map(sk); });
    lasso.pfad = s.pfad.map(sk);
    malen();
  });
  const griffLos = e => {
    const s = strich;
    if (!s || !s.skalieren || e.pointerId !== s.id) return;
    strich = null;
    if (s.f !== 1) { merken(s.vorher); geaendert(); }
    malen();
  };
  griff.addEventListener('pointerup', griffLos);
  griff.addEventListener('pointercancel', griffLos);

  // Bild einfuegen (Wirt, z. B. myNotes "Bild einfügen"): id fuer TafelFolien.bild, Groesse in Pixeln des Bilds; bei:
  // [clientX, clientY] (Ablegen per Ziehen) oder ohne: mitten in den sichtbaren Teil der Seite. Hoechstens 70 % des
  // sichtbaren Teils und nicht groesser als das Bild am Bildschirm (Geraetepixel). seite: true -> so gross wie die
  // (erste Hoehe der) Seite mit 1 cm Rand, mittig (Bild als neue Seite). Stift an, Lasso, das Bild ausgewaehlt
  // (Griff zum Groesse-Aendern). -> true, wenn eingefuegt
  function bildEinfuegen({id, breite, hoehe, bei = null, seite = false}) {
    if (!folie() || !id || !(breite > 0) || !(hoehe > 0)) return false;
    if (!an) schalten(true);
    if (seite) {
      const R = rahmen(), k = Math.min((R.w - 2 * R.cm) / breite, (R.h - 2 * R.cm) / hoehe);
      const w = breite * k / R.w, h = hoehe * k / R.h, x0 = (1 - w) / 2, y0 = (1 - h) / 2;
      const pkte = [[x0, y0], [x0 + w, y0 + h]];
      hinzu([{bild: id, breite: 0, pkte}], rechteck(pkte));
      return true;
    }
    const R = rahmen(), a = sichtbar(), laenge = (window.TafelFolien.laenge && window.TafelFolien.laenge(folie())) || 1;
    const bx0 = Math.max(a.x0, R.x0), by0 = Math.max(a.y0, R.y0);
    const bx1 = Math.min(a.x1, R.x0 + R.w), by1 = Math.min(a.y1, R.y0 + R.h * laenge);
    const kw = Math.max(40, bx1 - bx0), kh = Math.max(40, by1 - by0);
    const k = Math.min(.7 * kw / breite, .7 * kh / hoehe, 1 / (window.devicePixelRatio || 1));
    const w = breite * k, h = hoehe * k;
    let cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    if (bei) {
      const r = bereich.getBoundingClientRect();
      cx = Math.max(bx0 + w / 2, Math.min(bx1 - w / 2, bei[0] - r.left));
      cy = Math.max(by0 + h / 2, Math.min(by1 - h / 2, bei[1] - r.top));
    }
    const x0 = (cx - w / 2 - R.x0) / R.w, y0 = (cy - h / 2 - R.y0) / R.h;
    const pkte = [[x0, y0], [x0 + w / R.w, y0 + h / R.h]];
    hinzu([{bild: id, breite: 0, pkte}], rechteck(pkte));
    return true;
  }

  function leisteSetzen(R) {                 // nach jedem Malen der Stiftflaeche, Zoomen und Verschieben
    einfuegenSetzen();
    griffSetzen(R);
    if (!an || !lasso || !lasso.auswahl || (strich && (strich.verschieben || strich.skalieren))) {
      if (!leiste.hidden) { leiste.hidden = true; feldZu(); }
      return;
    }
    const strichAuswahl = lasso.auswahl.filter(s => !s.bild), nurBilder = !strichAuswahl.length;
    farbKnopf.hidden = dickeKnopf.hidden = trenner.hidden = nurBilder;   // Bilder haben keine Farbe und Dicke
    const farben = new Set(strichAuswahl.map(s => s.farbe)), eine = farben.size === 1 ? [...farben][0] : null;
    const name = eine && (FARBEN.find(([, w]) => w === eine) || [eine])[0];
    farbKnopf.classList.toggle('bunt', !eine);
    farbKnopf.classList.toggle('hell', Boolean(eine && hell(eine)));
    if (eine) farbKnopf.style.setProperty('--farbe', eine);
    farbKnopf.title = eine ? `Farbe: ${name} (ändern)` : 'Mehrere Farben (ändern)';
    farbKnopf.setAttribute('aria-label', farbKnopf.title);
    const nurMarker = strichAuswahl.every(s => s.marker);
    farbFeld.querySelectorAll('[data-farbe]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.farbe === eine));
      b.disabled = nurMarker && b.dataset.farbe === '#ffffff';    // weisser Textmarker waere unsichtbar
    });
    const stufen = new Set(strichAuswahl.map(stufe)), st = stufen.size === 1 ? [...stufen][0] : -1;
    dickeKnopf.title = st >= 0 ? `Strichdicke: ${DICKE_NAMEN[st]} (ändern)` : 'Strichdicke ändern';
    dickeKnopf.setAttribute('aria-label', dickeKnopf.title);
    dickeFeld.style.setProperty('--farbe', eine && !hell(eine) ? eine : '#1b1f24');
    dickeFeld.querySelectorAll('[data-dicke]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.dicke) === st)));
    leiste.hidden = false;
    // Rechteck um Lasso und ausgewaehlte Striche, px der Folienflaeche
    if (!R) R = rahmen();
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const dazu = (x, y, r) => { x = R.x0 + x * R.w; y = R.y0 + y * R.h;
      box[0] = Math.min(box[0], x - r); box[1] = Math.min(box[1], y - r);
      box[2] = Math.max(box[2], x + r); box[3] = Math.max(box[3], y + r); };
    lasso.pfad.forEach(([x, y]) => dazu(x, y, 0));
    lasso.auswahl.forEach(s => s.pkte.forEach(([x, y]) => dazu(x, y, s.breite * R.w / 2)));
    const k = 1 / zoom(), a = sichtbar(), rand = 12 * k;
    leiste.style.transform = farbFeld.style.transform = dickeFeld.style.transform = `scale(${k})`;
    const lw = leiste.offsetWidth * k, lh = leiste.offsetHeight * k;
    let top = box[3] + rand;
    if (top + lh > a.y1 - rand) { top = box[1] - rand - lh; if (top < a.y0 + rand) top = a.y1 - rand - lh; }
    const left = Math.max(a.x0 + rand, Math.min(a.x1 - rand - lw, (box[0] + box[2]) / 2 - lw / 2));
    leiste.style.left = left + 'px'; leiste.style.top = top + 'px';
    if (!feldOffen) return;
    // Feld unter der Leiste (kein Platz: darueber), mittig unter seinem Knopf, im sichtbaren Ausschnitt
    const [feld, fk] = FELDER[feldOffen];
    const fw = feld.offsetWidth * k, fh = feld.offsetHeight * k, abst = 8 * k;
    const mitte = left + (fk.offsetLeft + fk.offsetWidth / 2) * k;
    let ftop = top + lh + abst;
    if (ftop + fh > a.y1 - abst && top - abst - fh >= a.y0) ftop = top - abst - fh;
    feld.style.left = Math.max(a.x0 + abst, Math.min(a.x1 - abst - fw, mitte - fw / 2)) + 'px';
    feld.style.top = ftop + 'px';
  }

  // iPad: Vollbild waehrend des Schreibens verlassen und danach wiederherstellen (wie beim Laser, siehe dort)
  const IPAD = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let vollbildVorher = false;
  function schalten(neu, uebergabe) {         // uebergabe: der Laser uebernimmt direkt (siehe Laser)
    if (neu === an) return false;
    const erbe = neu && window.TafelLaser && window.TafelLaser.an() ? window.TafelLaser.schalten(false, true) : false;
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
        if (rf) { const pr = rf.call(el); if (pr && pr.catch) pr.catch(() => {}); }
      }
    }
    an = neu; strich = null; zeiger = null; lasso = null; gerade = null; linie = null; geste = null; wartet = null; ruhig();
    flaeche.classList.remove('verschiebbar', 'klickbar');
    flaeche.classList.toggle('aktiv', an);
    palette.hidden = !an;
    knopf.setAttribute('aria-pressed', String(an));
    knopf.closest('.stift-gruppe').classList.toggle('offen', an);
    document.querySelector('.folien-kopf').classList.toggle('stift-an', an);   // Leiste ersetzt die Reiter
    document.body.classList.toggle('stift-an', an);                             // Seitenenden auf Blaettern (TafelExport)
    if (vv) schweben();
    if (an) groesse(); else malen();
    return vorher;
  }
  window.TafelStift = {schalten, an: () => an, malen: () => malen(), striche: () => striche().length, rueckgaengig, wiederholen,
    bildEinfuegen,
    // fuer Tests: Bilder der aktuellen Folie [{bild, x0, y0, x1, y1}] in px der Folie (relativ mal Rahmengroesse)
    bilder: () => { const R = rahmen(); return striche().filter(s => s.bild).map(s => ({bild: s.bild,
      x0: s.pkte[0][0] * R.w, y0: s.pkte[0][1] * R.h, x1: s.pkte[1][0] * R.w, y1: s.pkte[1][1] * R.h})); },
    werkzeug: () => werkzeug, auswahl: () => (lasso && lasso.auswahl ? lasso.auswahl.length : 0),
    // fuer Tests: Punkte des Lassos in px der Folie (relativ mal Rahmengroesse)
    lassoPunkte: () => { const R = rahmen(); return lasso ? lasso.pfad.map(([x, y]) => [x * R.w, y * R.h]) : null; },
    breite: () => striche().length ? striche()[striche().length - 1].breite * einheiten() : null,
    breiten: () => striche().map(s => Math.round(s.breite * einheiten() * 100) / 100),   // fuer Tests: alle Striche, px bei 1600
    // fuer Tests: Punkte des letzten Strichs in px der Folie (relativ mal Rahmengroesse)
    punkte: () => { const R = rahmen(); return striche().length ? striche()[striche().length - 1].pkte.map(([x, y]) => [x * R.w, y * R.h]) : null; },
    // fuer Tests: Lineal der aktuellen Folie (x, y: Mitte des Bands in px wie getBoundingClientRect; winkel 0-180 Grad;
    // anker: Kante, die beim Zoomen liegen bleibt; dicke und cm in px der Seite); mit Angaben setzen (fehlende bleiben)
    lineal(neu) {
      const r = flaeche.getBoundingClientRect();
      if (neu) {
        const R = rahmen(), z = lineal() || (lineale.set(folie(), {an: false, x: (W / 2 - R.x0) / R.w, y: (H / 2 - R.y0) / R.h,
          winkel: 0, anker: 0}), lineal());
        const m = linealMitte(z);
        if ('an' in neu) z.an = neu.an;
        if ('winkel' in neu) z.winkel = neu.winkel;
        if ('anker' in neu) z.anker = neu.anker;
        mitteSetzen(z, 'x' in neu ? neu.x - r.left : m.cx, 'y' in neu ? neu.y - r.top : m.cy);
        linealMalen(); markieren();
      }
      const z = lineal(), m = z && linealMitte(z);
      return {an: Boolean(z && z.an), sichtbar: Boolean(linealLage()), x: z ? r.left + m.cx : null, y: z ? r.top + m.cy : null,
        winkel: z ? grad(z.winkel) : null, anker: z ? z.anker || 0 : null, dicke: LINEAL_PX / zoom(), cm: rahmen().cm};
    },
    // fuer TafelSpeicher: alle Folien mit Schrift [[Folien-Element, Striche]] bzw. gemerkte Schrift vor die Folie legen
    alle: () => [...seiten].filter(([, l]) => l.length), markerFarbe,
    laden(f, liste) { seiten.set(f, liste.concat(seiten.get(f) || [])); if (f === folie()) malen(); },
    // Seite verschwindet (myNotes: Dokument geschlossen): Striche, Verlauf und Lineal vergessen
    entfernen(f) { seiten.delete(f); verlaeufe.delete(f); lineale.delete(f); if (f === folie()) malen(); }};

  /* Rahmen der aktuellen Folie (Wirt-Vertrag TafelFolien.basis, siehe tinte/README.md), umgerechnet in px der
     Zeichenflaechen: Ein Punkt [x, y] (relativ) liegt bei [x0 + x * w, y0 + y * h], eine Strichbreite b ist b * w px.
     Tafelbild: der Folienbereich; auf Blatt-Folien (scrollen nach unten, bis 3 x) um den Scrollversatz verschoben,
     damit die Schrift mit dem karierten Papier wandert. myNotes: die PDF-Seite. bl, bo: Ursprung in Client-px.
     cm: px je cm am Lineal (= ein Kaestchen); e: px je Einheit der DICKEN (LINEAL_CM Einheiten je cm). */
  const einheiten = () => LINEAL_CM * window.TafelFolien.cmBreite(folie());   // Einheiten der DICKEN auf Rahmenbreite
  function rahmen() {
    const b = window.TafelFolien.basis(folie()), r = bereich.getBoundingClientRect(), w = b.breite || 1;
    const cm = w / window.TafelFolien.cmBreite(folie());
    return {x0: b.links - r.left, y0: b.oben - r.top, w, h: b.hoehe || 1, bl: b.links, bo: b.oben, cm, e: cm / LINEAL_CM};
  }
  const pos = (e, R = rahmen()) => [(e.clientX - R.bl) / R.w, (e.clientY - R.bo) / R.h];
  /* Glaetten wie in Goodnotes, schon beim Schreiben (gespeichert wird, was man sieht; nichts aendert sich danach).
     Safari meldet den Pencil auf ein Raster von 1/devicePixelRatio Client-px (iPad: 0,5 px, gemessen an Strichen aus
     der NAS-Sicherung); hineingezoomt ist das eine sichtbare Treppe, dazu kleine Haken beim Aufsetzen und Abheben.
     Zwei Schritte je gemeldetem Punkt, in px des Rahmens (folgen dem Scrollen), unabhaengig von der Zahl der Punkte
     je Sekunde (Pencil 240 Hz, Maus 60 Hz, Tests):
     1. Totzone (Seil): Der Punkt q folgt der Stiftspitze erst, wenn sie weiter als r weg ist, und bleibt dann r hinter
        ihr. Zittern und Haken unter r verschwinden ganz.
     2. Glaettung ueber den Weg: f rueckt um den Anteil 1 - exp(-s / L) auf q zu (s: wie weit q gerade gerueckt ist),
        also ein gleitender Mittelwert ueber etwa L px Weg, nicht ueber eine Zeit.
     Gespeichert wird f (erst ab GLATT_SCHRITT Abstand zum letzten gespeicherten Punkt: Bruchteile eines Pixels sind
     nur Rauschen und machen winzige Wenden, siehe stueck); beim Absetzen kommt q als letzter Punkt dazu (das Ende ist bis auf r da, wo der Stift abhob).
     r und L gelten in px auf dem Bildschirm (hineingezoomt kleiner in Client-px), aber nie unter dem Raster des
     Pencils (GLATT_MIN_*). Mehr kostet es nicht: ein paar Rechenschritte je Punkt, gezeichnet wird wie bisher.
     Ausprobiert an echten Strichen (Test/Hallo/Welt, 2,8 x gezoomt und 1 x): kleineres L laesst die Treppe stehen,
     groesseres rundet bei kleiner Schrift Ecken (W, e) sichtbar ab und laesst den Strich der Spitze nachlaufen; ohne
     q am Ende fehlen Haekchen am Strichende (a, l). */
  const GLATT_R = 1, GLATT_L = 4, GLATT_MIN_R = .6, GLATT_MIN_L = 2.25;
  const GLATT_SCHRITT = .3;                                // gespeichert wird erst ab .3 px Bildschirm Abstand   // 11.12.: zuerst .75/2,5/.5/1,5, war zu schwach
  let glatt = null;                                        // {q, f, zuletzt: [x, y] px des Rahmens, r, L, schritt, bewegt}
  function glattAnfang(e, R) {
    const z = zoom(), p = [e.clientX - R.bl, e.clientY - R.bo];
    glatt = {q: p, f: p, r: Math.max(GLATT_R / z, GLATT_MIN_R), L: Math.max(GLATT_L / z, GLATT_MIN_L), bewegt: false,
      schritt: GLATT_SCHRITT / z, zuletzt: p};
  }
  function glaetten(e, R) {                                // -> naechster Punkt des Strichs (relativ) oder null
    const g = glatt, x = e.clientX - R.bl, y = e.clientY - R.bo, d = Math.hypot(x - g.q[0], y - g.q[1]);
    if (d <= g.r) return null;
    const k = 1 - g.r / d, sx = (x - g.q[0]) * k, sy = (y - g.q[1]) * k, a = 1 - Math.exp(-Math.hypot(sx, sy) / g.L);
    g.q = [g.q[0] + sx, g.q[1] + sy];
    g.f = [g.f[0] + a * (g.q[0] - g.f[0]), g.f[1] + a * (g.q[1] - g.f[1])];
    if (Math.hypot(g.f[0] - g.zuletzt[0], g.f[1] - g.zuletzt[1]) < g.schritt) return null;   // winziger Schritt: nichts Neues
    g.bewegt = true; g.zuletzt = g.f;
    return [g.f[0] / R.w, g.f[1] / R.h];
  }
  const glattEnde = R => [glatt.q[0] / R.w, glatt.q[1] / R.h];   // Stiftspitze bis auf r
  // Scrollen: Die Ebenen scrollen mit (streifenSetzen); neu gemalt wird nur, wenn der Streifen nicht mehr reicht, das
  // Lineal (deckt nur den sichtbaren Teil) wenn es nicht mehr reicht; die Auswahl-Leiste liegt im Folienbereich.
  document.addEventListener('scroll', e => {               // auch auf tmp-Folien (scroll steigt nicht auf: capture)
    if (e.target !== window.TafelFolien.scroller()) return;
    if (!streifenPasst()) { malen(); return; }
    if (linealLage() && !linealPasst()) linealMalen();
    leisteSetzen();
  }, true);
  const radius = R => DICKEN.radierer[dicke.radierer] * R.e;
  function radieren(e, R = rahmen(), weg = []) {   // der Weg seit der letzten Meldung (strich.zuletzt) wischt; -> weg
    const p = pos(e, R), vor = strich.zuletzt || p, r = radius(R);
    strich.zuletzt = p;
    const liste = striche(), rest = liste.filter(s => !beruehrt(s, vor, p, r + s.breite * R.w / 2, R) || !weg.push(s));
    if (rest.length !== liste.length) setzen(rest);
    return weg;
  }
  /* Gerade Linie wie in Goodnotes: Bleibt der Stift am Ende eines Strichs liegen (GERADE_MS, dabei hoechstens RUHE_PX
     bewegt), wird der Strich zur geraden Linie vom Anfang bis zur Stiftspitze. Nur wenn er ungefaehr gerade war
     (Abstand zur Verbindungslinie hoechstens 12 % ihrer Laenge, nie weiter als RUECK_MAX zurueck, also nicht hin und
     her) und nicht zu kurz:
     Handschrift mit Pausen bleibt, wie sie ist; nie wird eine Kurve daraus (Goodnotes macht Boegen). Danach zieht der
     Stift das Ende der Linie mit, bis er abgesetzt wird. Stift und Textmarker; Pencil und Maus.
     Einrasten (einrasten): Liegt ein Ende hoechstens ECKE_PX neben dem Ende einer anderen geraden Linie (Strich mit zwei
     Punkten, gleiche Art), geht es genau dorthin – Ecken von Figuren schliessen sich (der Anfang beim Begradigen, das
     Ende immer). Sonst waagrecht/senkrecht, wenn das Ende hoechstens RASTER_PX daneben liegt und hoechstens RASTER_GRAD:
     die Hand weicht in px ab, nicht in Grad – kurze Linien rasten bis 8 Grad ein, eine 300 px lange nur noch bis gut 2,
     leicht schraege Seiten eines Dreiecks bleiben schraeg. Beim Weiterziehen nur noch RASTER_PX_ZIEHEN; bis der Stift
     sich nach dem Begradigen mehr als RUHE_PX bewegt, bleibt das Ende, wie es eingerastet ist (kein Flackern).
     Bisher schiefgegangen: 8 Grad fuer jede Laenge – eine 5-8 Grad schraege Dreiecksseite war nicht zu zeichnen.
     Bisher schiefgegangen: 600 ms Ruhe. Auf dem iPad endet ein ruhender Pencil nach etwa 0,5 s oft mit pointercancel
     (iOS-Langdruck), dann wurde nie etwas gerade. Darum kuerzer, und ein pointercancel nach RUHE_MIN_MS Ruhe zaehlt
     wie abgewartet. Mit ?stift-diagnose in der Adresse zeigt ein Kaestchen unten links, wie der letzte Strich endete.
     Auch schiefgegangen: die Weglaenge (hoechstens 1,25-mal die Verbindungslinie) als Mass fuer hin und her. Der Pencil
     meldet Hunderte leicht verrauschte Punkte (1-2 px), das Rauschen summiert sich: sichtbar gerade Striche kamen auf
     1,3-1,75 (Diagnose vom iPad). Der groesste Rueckweg entlang der Linie summiert nichts, Rauschen bleibt bei ~10 px.
     Der Zustand (ruhe) liegt nicht am Strich: TafelSpeicher und Lasso kopieren Striche mit allen Feldern. */
  const GERADE_MS = 450, RUHE_MIN_MS = 200, RUHE_PX = 6, RASTER_GRAD = 8, RASTER_PX = 12, RASTER_PX_ZIEHEN = 6, ECKE_PX = 15;
  const RUECK_MAX = l => Math.max(20, .15 * l);              // erlaubter Rueckweg in px bei Linienlaenge l
  let ruhe = null;                                         // {pkt: wo der Stift zur Ruhe kam, seit, timer}
  let gerade = null;                                       // der Strich, der gerade zur Linie wurde (bis zum Absetzen)
  let geradeAb = null;                                     // wo der Stift beim Begradigen war (null: zieht schon)
  let rast = '';                                           // wie das Ende zuletzt einrastete (fuer die Diagnose)
  let pruefung = '';                                       // Ergebnis von begradigen (fuer die Diagnose)
  const diagnose = /[?&]stift-diagnose\b/.test(location.search) && document.body.appendChild(Object.assign(
    document.createElement('div'), {style: 'position:fixed;left:8px;bottom:8px;z-index:9999;pointer-events:none;' +
      'background:rgba(0,0,0,.78);color:#fff;font:12px/1.4 ui-monospace,monospace;padding:6px 8px;border-radius:6px;white-space:pre'}));
  /* Diagnose des Lassos (nur mit ?stift-diagnose): Das Kaestchen nennt die Fassung des Codes. Jedes Lasso wird
     aufgezeichnet: alle Meldungen des Stifts (mit den zusammengefassten), die Punkte des Lassos, welche Punkte jeweils
     zusammen gezeichnet wurden (lassoWeiter), wann die Schrift ganz neu gemalt wurde, die Groessen der Flaeche und je
     ein Bild der Schriftflaeche um das Lasso: beim Absetzen (stueckweise gemalt) und fertig (neu gemalt). "Diagnose
     sichern" gibt das letzte Lasso als Datei (iPad: Teilen-Menue). Anlass: Die zweifarbige Linie zerfiel auf dem iPad
     trotz dreier Fixes, Chromium und WebKit unter Linux zeigen es nicht (Dez. 2026). */
  const FASSUNG = 'tinte 2026-12-19 · Lasso: Muster selbst gerechnet, Punkte ab 3 px, doppelte Meldungen weg · Diagnose 2';
  let letztesProtokoll = null;
  const diagnoseKnopf = diagnose && document.body.appendChild(Object.assign(document.createElement('button'), {
    type: 'button', textContent: 'Diagnose sichern', hidden: true,
    style: 'position:fixed;left:8px;bottom:120px;z-index:9999;font:15px system-ui,sans-serif;padding:8px 12px;' +
      'border-radius:8px;border:0;background:#0f3d4a;color:#fff'}));
  if (diagnose) {
    diagnose.textContent = FASSUNG;
    diagnoseKnopf.addEventListener('click', async () => {
      if (!letztesProtokoll) return;
      const name = 'lasso-diagnose-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
      const datei = new File([JSON.stringify(letztesProtokoll)], name, {type: 'application/json'});
      if (navigator.canShare && navigator.canShare({files: [datei]})) {
        try { await navigator.share({files: [datei]}); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(datei), download: name});
      document.body.appendChild(a); a.click(); a.remove();
    });
  }
  function flaecheDaten() {
    const r = schriftFlaeche.getBoundingClientRect(), t = ctx.getTransform();
    return {BW, BH, ST, zr, breite: schriftFlaeche.width, hoehe: schriftFlaeche.height,
      rect: [r.left, r.top, r.width, r.height], transform: [t.a, t.b, t.c, t.d, t.e, t.f], lage: lage(),
      css: getComputedStyle(schriftFlaeche).transform, zoom: zoom(), dpr: window.devicePixelRatio,
      vv: vv ? [vv.scale, vv.offsetLeft, vv.offsetTop, vv.width, vv.height] : null};
  }
  function protokollStart(e) {
    if (!diagnose) return;
    protokoll = {fassung: FASSUNG, zeit: new Date().toISOString(), ua: navigator.userAgent, rahmen: rahmen(),
      flaeche: flaecheDaten(), meldungen: [], stuecke: [], malen: [], bilder: {}, doppelt: 0};
    meldungMerken(e);
  }
  function meldungMerken(e) {
    if (!protokoll) return;
    const l = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    protokoll.meldungen.push({typ: e.type, art: e.pointerType, t: e.timeStamp, x: e.clientX, y: e.clientY,
      c: l.map(c => [c.timeStamp, c.clientX, c.clientY])});
  }
  function schnappschuss(name) {             // Bild der Schriftflaeche um das Lasso (px der Flaeche)
    if (!protokoll || !lasso || !lasso.pfad.length) return;
    const Z = imStreifen(rahmen()), k = lassoPunkte(Z), rand = 12;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    k.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
    const X0 = Math.max(0, Math.floor((x0 - rand) * zr)), Y0 = Math.max(0, Math.floor((y0 - rand) * zr));
    const X1 = Math.min(schriftFlaeche.width, Math.ceil((x1 + rand) * zr)), Y1 = Math.min(schriftFlaeche.height, Math.ceil((y1 + rand) * zr));
    const w = Math.min(X1 - X0, 3000), h = Math.min(Y1 - Y0, 3000);
    const bild = {x: X0, y: Y0, w, h, flaeche: flaecheDaten(), pfad: lasso.pfad.slice(), auswahl: lasso.auswahl ? lasso.auswahl.length : null};
    if (w > 0 && h > 0) {
      const c = Object.assign(document.createElement('canvas'), {width: w, height: h});
      c.getContext('2d').drawImage(schriftFlaeche, X0, Y0, w, h, 0, 0, w, h);
      try { bild.png = c.toDataURL('image/png'); } catch (e) { bild.fehler = String(e); }
    }
    protokoll.bilder[name] = bild;
  }
  function protokollEnde(e) {
    if (!protokoll) return;
    meldungMerken(e);
    schnappschuss('fertig');
    letztesProtokoll = protokoll; protokoll = null;
    const p = letztesProtokoll, punkte = (p.bilder.gezogen || p.bilder.fertig || {pfad: []}).pfad.length;
    diagnose.textContent = `${FASSUNG}\nLasso: ${p.meldungen.length} Meldungen, ${punkte} Punkte, ` +
      `${p.stuecke.length} Stuecke, ${p.malen.length}x ganz neu gemalt, ${p.doppelt} doppelt`;
    diagnoseKnopf.hidden = false;
  }
  function ruhen(s) {                                      // nach jeder Bewegung des Strichs s
    const p = s.pkte[s.pkte.length - 1], R = rahmen();
    if (ruhe && Math.hypot((p[0] - ruhe.pkt[0]) * R.w, (p[1] - ruhe.pkt[1]) * R.h) <= RUHE_PX) return;   // zittert nur
    ruhig();
    ruhe = {pkt: p, seit: performance.now(), timer: setTimeout(() => { if (strich === s) begradigen(s); }, GERADE_MS)};
  }
  function ruhig() { if (ruhe) clearTimeout(ruhe.timer); ruhe = null; }
  function ecke(p, s, ausser) {                            // naechstes Ende einer anderen geraden Linie (oder null)
    let beste = null, d0 = ECKE_PX;
    const R = rahmen();
    striche().forEach(o => {
      if (o === s || o.bild || o.pkte.length !== 2 || !o.marker !== !s.marker) return;
      o.pkte.forEach(q => {
        const d = Math.hypot((q[0] - p[0]) * R.w, (q[1] - p[1]) * R.h);
        if (d <= d0 && !(ausser && q[0] === ausser[0] && q[1] === ausser[1])) { d0 = d; beste = q; }
      });
    });
    return beste && [beste[0], beste[1]];
  }
  function einrasten(s, a, e, px) {                        // Endpunkt e der Linie ab a: Ecke, waagrecht, senkrecht, frei
    const q = ecke(e, s, a);
    if (q) { rast = 'Ecke'; return q; }
    const R = rahmen(), dx = (e[0] - a[0]) * R.w, dy = (e[1] - a[1]) * R.h;
    const tol = Math.min(px, Math.hypot(dx, dy) * Math.sin(RASTER_GRAD * Math.PI / 180));
    if (Math.abs(dy) <= tol && Math.abs(dy) <= Math.abs(dx)) { rast = 'waagrecht'; return [e[0], a[1]]; }
    if (Math.abs(dx) <= tol) { rast = 'senkrecht'; return [a[0], e[1]]; }
    rast = 'frei'; return [e[0], e[1]];
  }
  function begradigen(s) {
    const R = rahmen(), p = s.pkte, a = p[0], e = s === strich && glatt && glatt.bewegt ? glattEnde(R) : p[p.length - 1];
    const lx = (e[0] - a[0]) * R.w, ly = (e[1] - a[1]) * R.h, l = Math.hypot(lx, ly);
    if (l < 30 * R.e) { pruefung = `zu kurz (${l.toFixed(0)} px)`; return; }   // Punkt oder kurzes Haekchen
    // Abstand quer zur Linie; Rueckweg: wie weit der Stift entlang der Linie hinter seinen weitesten Punkt zurueckging
    let abstand = 0, rueck = 0, weitest = 0;
    for (let i = 1; i < p.length; i++) {
      const dx = (p[i][0] - a[0]) * R.w, dy = (p[i][1] - a[1]) * R.h;
      abstand = Math.max(abstand, Math.abs(lx * dy - ly * dx) / l);
      const t = (lx * dx + ly * dy) / l;
      weitest = Math.max(weitest, t); rueck = Math.max(rueck, weitest - t);
    }
    pruefung = `Abstand ${(100 * abstand / l).toFixed(1)} % (max 12), zurück ${rueck.toFixed(0)} px (max ${RUECK_MAX(l).toFixed(0)})`;
    if (abstand > .12 * l || rueck > RUECK_MAX(l)) { pruefung = 'krumm: ' + pruefung; return; }
    pruefung = 'GERADE: ' + pruefung;
    gerade = s; geradeAb = e;
    const start = ecke(a, s);
    linieZiehen(s, e, RASTER_PX, start);
    if (start) rast = 'Anfang an Ecke, Ende ' + rast;
  }
  function linieZiehen(s, ende, px, start) {              // gerade Linie neu zeichnen, Ende bei ende (start: neuer Anfang)
    const a = start || s.pkte[0];
    linieSetzen(s, [a, einrasten(s, a, ende, px)]);
  }
  function linieSetzen(s, pkte) {                         // Strich s wird zur Linie pkte = [a, b]; nur das Noetige neu malen
    const alt = s.pkte;
    s.pkte = pkte;
    if (!s.marker) { liveZeigen(s, true); return; }        // Stift: auf die Live-Flaeche (einmal die Schrift ohne ihn)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    alt.concat(s.pkte).forEach(([x, y]) => {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    });
    const R = rahmen(), r = s.breite * R.w / 2 + 2;
    markerNeu(R.x0 + x0 * R.w - r, R.y0 + y0 * R.h - r, R.x0 + x1 * R.w + r, R.y0 + y1 * R.h + r, R);
  }
  /* Lineal wie in Goodnotes: ein durchscheinendes Band (laenger als die Folie), Strichskala an beiden Kanten (mm, 5 mm,
     cm), cm-Zahlen von der 0 in der Mitte aus, dort ein Kreis mit dem Winkel (ganzzahlig, 0-180 Grad, gegen den
     Uhrzeigersinn, kein Einrasten). Knopf in der Leiste schaltet es je Folie an/aus.
     Massstab: 1 cm = ein Kaestchen = LINEAL_CM Einheiten der DICKEN; wie viele cm der Rahmen breit ist, sagt der
     Wirt (cmBreite: Seiten und Blaetter quer 36 Kaestchen breit, hoch 26 - nicht die echte Groesse eines PDFs). Eine
     Strecke misst auf iPad, Beamer und im PDF gleich viel; beim Hineinzoomen waechst die Skala mit. Das Band bleibt auf
     dem Bildschirm LINEAL_PX dick (wie in Goodnotes), darum ist alles Uebrige in Bildschirm-px / zoom().
     Je Folie (Map am Folien-Element wie seiten): an/aus, Mitte (relativ zum Rahmen wie die Striche) und Winkel.
     Stift aus: unsichtbar und ohne Wirkung. Nicht im TafelSpeicher (dessen Format teilt sich mit offline.js) und nicht
     im PDF.
     Finger (iPad): Beginnt der erste Finger auf dem Band, gehoert die Geste dem Lineal (touchstart/touchmove mit
     preventDefault, im capture von document: der zweite Finger darf irgendwo landen). Ein Finger verschiebt, zwei
     drehen um ihre Mitte (Winkel aus der Verbindungslinie, keine Skalierung). Blatt-Scrollen und Blaettern lassen
     Gesten mit defaultPrevented in Ruhe. Finger daneben: alles wie bisher. Pencil und Maus verschieben es nie.
     Zeichnen: Setzen Stift oder Textmarker auf dem Band oder hoechstens LINEAL_FANG daneben an, laeuft der Strich an
     der naechsten Kante (aussen anliegend) und kann sie nicht mehr verlassen: eine gerade Linie mit zwei Punkten
     (Radierer, Lasso, Ecken und Speichern wie bei jeder geraden Linie) ueber alle Projektionen des Stifts auf die Kante.
     Projektionen summieren kein Rauschen. Radierer und Lasso arbeiten durch das Lineal hindurch.
     Zustand (linie, geste) nicht am Strich: TafelSpeicher und Lasso kopieren Striche mit allen Feldern. */
  const LINEAL_PX = 152,   /* doppelt so breit wie zuerst (76): mit dem Finger leichter zu fassen */
    LINEAL_FANG = 25, LINEAL_CM = 50;
  // Folien-Element -> {an, x, y, winkel (Grad), anker}. x, y: der Ankerpunkt (relativ wie die Striche): die Mitte der
  // Kante, an der zuletzt gezeichnet wurde (anker -1 oben / +1 unten bezogen auf n), vorher die Mitte des Bands (0).
  // Beim Zoomen wird das Band auf dem Bildschirm gleich dick, in der Folie also schmaler: Die Anker-Kante bleibt liegen,
  // die Linie, die man an ihr gezogen hat, liegt weiter an. Frueher blieb die Mitte liegen und beide Kanten rueckten
  // beim Hineinzoomen nach innen - das Lineal lag nicht mehr an der Linie (Bildschirmaufnahme vom iPad).
  const lineale = new Map();
  const lineal = () => lineale.get(folie());
  let linie = null;                                        // Strich am Lineal: {s, o: Kante (relativ), u, t0, t1, kante, winkel}
  let geste = null;                                        // Finger auf dem Lineal: {ids, basis}
  const grad = w => Math.round(((w % 180) + 180) % 180) % 180;
  function linealMitte(z) {                                // Mitte des Bands in px der Flaeche und halbe Dicke
    const a = z.winkel * Math.PI / 180, n = [Math.sin(a), Math.cos(a)], h = LINEAL_PX / 2 / zoom(), k = z.anker || 0;
    const R = rahmen();
    return {cx: R.x0 + z.x * R.w - n[0] * k * h, cy: R.y0 + z.y * R.h - n[1] * k * h, n, h};
  }
  function mitteSetzen(z, cx, cy) {                        // Mitte in px der Flaeche -> Ankerpunkt (Anker-Kante bleibt)
    const a = z.winkel * Math.PI / 180, n = [Math.sin(a), Math.cos(a)], h = LINEAL_PX / 2 / zoom(), k = z.anker || 0;
    const R = rahmen();
    z.x = (cx + n[0] * k * h - R.x0) / R.w; z.y = (cy + n[1] * k * h - R.y0) / R.h;
  }
  function linealLage() {                                  // sichtbares Lineal der Folie in px der Flaeche, sonst null
    const z = lineal();
    if (!an || !z || !z.an) return null;
    const a = z.winkel * Math.PI / 180, m = linealMitte(z);
    return {cx: m.cx, cy: m.cy, u: [Math.cos(a), -Math.sin(a)], n: m.n, h: m.h};
  }
  const quer = (g, x, y) => (x - g.cx) * g.n[0] + (y - g.cy) * g.n[1];
  // Sichtbarer Ausschnitt in Client-Koordinaten (wie getBoundingClientRect). Nicht vv.offsetLeft - r.left: Auf dem
  // iPad (Safari) passte das gezoomt nicht zusammen, die Linealflaeche lag um den Zoom-Versatz zu weit rechts unten und
  // das Lineal war nur noch in einem Rechteck zu sehen (Bildschirmaufnahme). pageLeft (Dokument) + Lage des Dokuments im
  // Client stimmt in beiden Modellen (Client relativ zum Layout- oder zum sichtbaren Viewport).
  function ausschnitt() {
    if (!vv) return {l: 0, t: 0, w: innerWidth, h: innerHeight};
    const d = document.documentElement.getBoundingClientRect();
    return {l: vv.pageLeft + d.left, t: vv.pageTop + d.top, w: vv.width, h: vv.height};
  }
  function linealSchalten() {
    const z = lineal();
    if (z) z.an = !z.an;
    else {                                                 // zuerst waagrecht in der Mitte des sichtbaren Ausschnitts
      const r = flaeche.getBoundingClientRect();
      const a = ausschnitt(), mx = a.l + a.w / 2, my = a.t + a.h / 2;
      const x = Math.min(W, Math.max(0, (mx - r.left) * W / (r.width || W))), y = Math.min(H, Math.max(0, (my - r.top) * H / (r.height || H)));
      const R = rahmen();
      lineale.set(folie(), {an: true, x: (x - R.x0) / R.w, y: (y - R.y0) / R.h, winkel: 0, anker: 0});
    }
    linealMalen();
  }
  // Die Linealflaeche deckt nur den sichtbaren Ausschnitt ab (beim Pinch-Zoom: visualViewport), dafuer in voller
  // Aufloesung (devicePixelRatio x Zoom): Zahlen und Striche bleiben auch stark gezoomt scharf. Frueher deckte sie die
  // ganze Folie ab; mit der Grenze von ~12 Mio. Pixeln hatte sie gezoomt nur ein Drittel der noetigen Aufloesung.
  function linealPasst() {                  // deckt die Linealflaeche beim Scrollen den sichtbaren Teil noch mit Rand ab?
    if (linealFlaeche.width <= 1) return false;
    const c = linealFlaeche.getBoundingClientRect(), z = schriftFlaeche.getBoundingClientRect();
    const b = bereich.getBoundingClientRect(), a = ausschnitt(), rand = a.h / 10;
    const oben = Math.max(b.top, a.t), unten = Math.min(b.bottom, a.t + a.h);
    return (c.top <= oben - rand || c.top <= z.top + 1) && (c.bottom >= unten + rand || c.bottom >= z.bottom - 1);
  }
  function linealMalen() {
    const g = linealLage(), c = lctx;
    if (!g) { if (linealFlaeche.width > 1) linealFlaeche.width = linealFlaeche.height = 1; return; }   // Speicher frei
    const r = bereich.getBoundingClientRect(), o = lage();
    // sichtbarer Teil der Folienflaeche in ihren px, mit 25 % Rand: beim Zoomen, Verschieben und Scrollen ist schon
    // etwas da, bevor neu gezeichnet wird (linealPasst); nie ueber den Streifen hinaus (er liegt mit ihm im Blatt)
    const a = ausschnitt(), mx = a.w / 4, my = a.h / 4;
    const x0 = Math.max(0, o.x, Math.floor(a.l - mx - r.left)), y0 = Math.max(o.y, Math.floor(a.t - my - r.top));
    const x1 = Math.min(W, o.x + BW, Math.ceil(a.l + a.w + mx - r.left)), y1 = Math.min(o.y + BH, Math.ceil(a.t + a.h + my - r.top));
    if (x1 - x0 < 1 || y1 - y0 < 1) { linealFlaeche.width = linealFlaeche.height = 1; return; }
    const fw = x1 - x0, fh = y1 - y0, rr = Math.min((window.devicePixelRatio || 1) * zoom(), Math.sqrt(12e6 / (fw * fh)));
    const bw = Math.round(fw * rr), bh = Math.round(fh * rr), st = linealFlaeche.style;
    // Lage im Blatt wie der Streifen (der liegt bei 0, ST und hier bei o)
    st.left = x0 - o.x + 'px'; st.top = y0 - o.y + ST + 'px'; st.width = fw + 'px'; st.height = fh + 'px';
    if (linealFlaeche.width !== bw || linealFlaeche.height !== bh) { linealFlaeche.width = bw; linealFlaeche.height = bh; }
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, bw, bh);
    const w = lineal().winkel, px = 1 / zoom(), h = g.h, cm = rahmen().cm, mm = cm / 10;
    let d = ((w % 180) + 180) % 180;                       // gezeichnet zwischen -90 und 90 Grad: Zahlen nie kopfueber
    if (d > 90) d -= 180;
    const b = d * Math.PI / 180, ux = Math.cos(b), uy = -Math.sin(b), sx = bw / fw, sy = bh / fh;
    c.setTransform(sx, 0, 0, sy, -x0 * sx, -y0 * sy); c.translate(g.cx, g.cy); c.rotate(-b);
    // sichtbarer Teil des (unendlich langen) Bands: die Ecken des Ausschnitts auf seine Laengsrichtung projiziert
    const t = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => (x - g.cx) * ux + (y - g.cy) * uy);
    const t0 = Math.min(...t) - 2, t1 = Math.max(...t) + 2;
    c.fillStyle = 'rgba(226, 228, 233, .6)'; c.fillRect(t0, -h, t1 - t0, 2 * h);
    c.lineWidth = Math.max(px, 1 / rr);                    // 1 Bildschirm-px, aber nie duenner als ein Pixel der Flaeche
    c.strokeStyle = 'rgba(40, 44, 52, .45)';
    c.beginPath(); c.moveTo(t0, -h + px / 2); c.lineTo(t1, -h + px / 2); c.moveTo(t0, h - px / 2); c.lineTo(t1, h - px / 2); c.stroke();
    c.strokeStyle = '#3a3f47'; c.beginPath();
    for (let i = Math.ceil(t0 / mm); i <= t1 / mm; i++) {  // mm kurz, 5 mm mittel, cm lang (mm nur, wenn sie nicht verschwimmen)
      const l = i % 10 === 0 ? 20 : i % 5 === 0 ? 13 : mm / px >= 3 ? 8 : 0;
      if (!l) continue;
      c.moveTo(i * mm, -h); c.lineTo(i * mm, -h + l * px); c.moveTo(i * mm, h); c.lineTo(i * mm, h - l * px);
    }
    c.stroke();
    c.fillStyle = '#2b3038'; c.font = `${13 * px}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let k = Math.ceil(t0 / cm); k <= t1 / cm; k++) c.fillText(String(Math.abs(k)), k * cm, -h + 31 * px);
    c.beginPath(); c.arc(0, 0, 19 * px, 0, 2 * Math.PI);  // Winkel im Kreis unter der 0
    c.fillStyle = 'rgba(255, 255, 255, .92)'; c.fill(); c.stroke();
    c.fillStyle = '#1b1f24'; c.font = `600 ${13 * px}px system-ui, sans-serif`; c.fillText(grad(w) + '°', 0, .5 * px);
  }
  // Zeichnen am Lineal: Kante (relativ, schon um die halbe Strichbreite nach aussen versetzt) und Projektionen darauf
  // (l.w, l.h: Rahmengroesse beim Ansetzen; u ist eine Richtung in px)
  const projektion = (l, p) => (p[0] - l.o[0]) * l.w * l.u[0] + (p[1] - l.o[1]) * l.h * l.u[1];
  const punktAuf = (l, t) => [l.o[0] + l.u[0] * t / l.w, l.o[1] + l.u[1] * t / l.h];
  function amLineal(g, s, p) {                             // setzt s im Fangbereich an? -> Zustand fuer linie, sonst null
    const R = rahmen(), q = quer(g, R.x0 + p[0] * R.w, R.y0 + p[1] * R.h);
    if (Math.abs(q) > g.h + LINEAL_FANG / zoom()) return null;
    const k = q < 0 ? -1 : 1, d = k * (g.h + s.breite * R.w / 2);
    const z = lineal();
    if (z.anker !== k) { z.anker = k; mitteSetzen(z, g.cx, g.cy); }   // diese Kante bleibt beim Zoomen liegen
    const l = {s, o: [(g.cx + g.n[0] * d - R.x0) / R.w, (g.cy + g.n[1] * d - R.y0) / R.h], w: R.w, h: R.h, u: g.u, kante: k,
      winkel: grad(lineal().winkel)};
    l.t0 = l.t1 = projektion(l, p);
    s.pkte = [punktAuf(l, l.t0)];
    return l;
  }
  // Finger verschieben und drehen das Lineal (siehe oben)
  const fingerPx = t => { const r = flaeche.getBoundingClientRect();
    return [(t.clientX - r.left) * W / (r.width || W), (t.clientY - r.top) * H / (r.height || H)]; };
  const fingerVon = (e, id) => [...e.touches].find(t => t.identifier === id);
  function gesteBasis(e) {                                 // Lage beim Aufsetzen/Abheben eines Fingers: neu bezogen
    const z = lineal(), m = linealMitte(z);
    geste.basis = {p: geste.ids.map(id => fingerPx(fingerVon(e, id))), cx: m.cx, cy: m.cy, winkel: z.winkel};
  }
  document.addEventListener('touchstart', e => {
    const neu = [...e.changedTouches].filter(t => t.touchType !== 'stylus');
    if (geste) {
      if (e.cancelable) e.preventDefault();
      if (geste.ids.length < 2 && neu.length) { geste.ids.push(neu[0].identifier); gesteBasis(e); }   // zweiter Finger: drehen
      return;
    }
    const g = linealLage();
    if (!g || !neu.length || e.target !== flaeche || [...e.touches].filter(t => t.touchType !== 'stylus').length !== 1) return;
    const [x, y] = fingerPx(neu[0]);
    if (Math.abs(quer(g, x, y)) > g.h) return;
    if (e.cancelable) e.preventDefault();
    geste = {ids: [neu[0].identifier]};
    gesteBasis(e);
  }, {capture: true, passive: false});
  document.addEventListener('touchmove', e => {
    if (!geste) return;
    if (e.cancelable) e.preventDefault();
    const z = lineal(), t = geste.ids.map(id => fingerVon(e, id));
    if (!z || !linealLage()) { geste = null; return; }
    if (t.some(f => !f)) return;
    const q = t.map(fingerPx), b = geste.basis;
    let cx = b.cx + q[0][0] - b.p[0][0], cy = b.cy + q[0][1] - b.p[0][1], w = b.winkel;
    if (q.length === 2) {                                  // um die Mitte der Finger drehen und mit ihr verschieben
      const m0 = [(b.p[0][0] + b.p[1][0]) / 2, (b.p[0][1] + b.p[1][1]) / 2], m = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2];
      const dw = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]) - Math.atan2(b.p[1][1] - b.p[0][1], b.p[1][0] - b.p[0][0]);
      const rx = b.cx - m0[0], ry = b.cy - m0[1], co = Math.cos(dw), si = Math.sin(dw);
      cx = m[0] + rx * co - ry * si; cy = m[1] + rx * si + ry * co;
      w = b.winkel - dw * 180 / Math.PI;                   // Bildschirm: y nach unten, Winkel gegen den Uhrzeigersinn
    }
    z.winkel = ((w % 360) + 360) % 360;
    mitteSetzen(z, Math.min(W, Math.max(0, cx)), Math.min(H, Math.max(0, cy)));
    linealMalen();
  }, {capture: true, passive: false});
  const gesteEnde = e => {
    if (!geste) return;
    const weg = new Set([...e.changedTouches].map(t => t.identifier));
    geste.ids = geste.ids.filter(id => !weg.has(id));
    if (!geste.ids.length || e.type === 'touchcancel' || !lineal()) { geste = null; return; }
    gesteBasis(e);                                         // von zwei auf einen Finger: weiter verschieben
  };
  document.addEventListener('touchend', gesteEnde, true);
  document.addEventListener('touchcancel', gesteEnde, true);
  // Maus (Rechner/Beamer): Alt + Mausrad dreht das Lineal um seine Mitte (eine Raste = 5 Grad, Trackpad feiner; Rad
  // nach unten = im Uhrzeigersinn). Vor dem Mausrad des Blatts (das sonst scrollt): Ereignis endet hier.
  flaeche.addEventListener('wheel', e => {
    if (!e.altKey || e.ctrlKey || !linealLage()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const d = e.deltaY || e.deltaX, px = e.deltaMode === 1 ? d * 40 : e.deltaMode === 2 ? d * 800 : d;
    const z = lineal(), m = linealMitte(z);
    const w = Math.sign(px) * Math.min(5, Math.abs(px) / 10);   // Raste: je Browser 60-120 px -> immer 5 Grad
    z.winkel = (((z.winkel - w) % 360) + 360) % 360;
    mitteSetzen(z, m.cx, m.cy);
    linealMalen();
  }, {passive: false});

  // Wie in Goodnotes: Nur Apple Pencil (pointerType "pen") und Maus schreiben, markieren und radieren. Finger schreiben
  // nie, sie navigieren: ein oder zwei Finger verschieben, zwei Finger zoomen (touch-action: pan-x pan-y pinch-zoom).
  const schreibt = e => e.pointerType !== 'touch';
  let stiftUnten = false;                                  // Pencil liegt auf (fuer Browser ohne Touch.touchType)
  let tipp = null;                                         // Finger liegt auf, solange eine Auswahl steht (Tipp = abwaehlen)
  // Aufgesetzt auf etwas Anklickbarem (link.js; Finger erledigt link.js selbst): Erst wenn sich der Stift mehr als
  // einen Tipp weit bewegt, beginnt der Strich (ab dem Aufsetzpunkt, mit jedem Werkzeug); hebt er vorher ab, klickt
  // das Abheben es an. Eine Lasso-Auswahl liegt obenauf: Wer in ihr aufsetzt, verschiebt sie.
  // wartet (oben): das pointerdown, solange es noch ein Klick werden kann
  flaeche.addEventListener('pointerdown', e => {
    if (!schreibt(e)) {                                    // Finger: Browser verschiebt/zoomt
      tipp = an && lasso && lasso.auswahl && !tipp ? {id: e.pointerId, x: e.clientX, y: e.clientY} : null;   // 2. Finger: kein Tipp
      return;
    }
    if (!an || e.button > 0) return;
    e.preventDefault();
    if (e.pointerType === 'pen') stiftUnten = true;
    flaeche.setPointerCapture(e.pointerId);
    flaeche.classList.remove('klickbar');
    if (!(werkzeug === 'lasso' && getroffen(pos(e))) && window.TafelLink && TafelLink.unter(e.clientX, e.clientY, false)) {
      wartet = e; return;
    }
    aufsetzen(e);
  });
  /* Safari auf dem iPad liefert manche pointermove-Meldung des Pencils zweimal (gleiche Zeit, gleiche Punkte); die
     zusammengefassten Punkte der zweiten Lieferung beginnen wieder bei den aelteren. Verarbeitet wird darum nur, was
     neuer ist als die zuletzt verarbeitete Meldung (spaeter, oder gleich spaet an anderer Stelle: Tests erzeugen
     synthetische Meldungen schneller, als WebKit die Zeit aufloest).
     Bisher schiefgegangen: alles verarbeitet. Das Lasso lief bei jeder doppelten Meldung zurueck und wieder vor, weisse
     und dunkle Stuecke seiner Linie lagen uebereinander (Lasso-Diagnose vom iPad, Dez. 2026: 126 von 271 Meldungen
     doppelt, 232 Kehrtwenden im Pfad); gemalte Striche bekamen dieselben Rueckspruenge. */
  let zuletzt = null;                                      // {t, x, y}: letzte verarbeitete Meldung des Strichs
  function frisch(c) {
    if (zuletzt && (c.timeStamp < zuletzt.t || (c.timeStamp === zuletzt.t && c.clientX === zuletzt.x && c.clientY === zuletzt.y)))
      return false;
    zuletzt = {t: c.timeStamp, x: c.clientX, y: c.clientY};
    return true;
  }
  function aufsetzen(e) {                                  // der Strich (Lasso, Radierer, ...) beginnt bei e
    zuletzt = {t: e.timeStamp, x: e.clientX, y: e.clientY};
    if (werkzeug === 'lasso') {
      const p = pos(e);
      if (getroffen(p)) { anfassen(p); return; }           // in der Auswahl: verschieben
      // sonst: alte Auswahl weg, neues Lasso; ein Tipp ohne Auswahl (und ohne gerade geschlossenes "Einfügen") zeigt "Einfügen"
      strich = {lasso: true, einfuegen: !(lasso && lasso.auswahl) && einfuegenWeg !== e};
      lasso = {pfad: [p], auswahl: null, laenge: 0};
      flaeche.classList.remove('verschiebbar');
      protokollStart(e);
      malen('stift'); return;
    }
    if (werkzeug === 'radierer') {          // ein Wischen = ein Schritt fuers Rueckgaengigmachen (siehe absetzen)
      strich = {radierer: true, vorher: striche().slice()};
      zeiger = pos(e); stellenMalen(radieren(e)); kreisSetzen(); return;
    }
    pruefung = '';
    const R0 = rahmen(), p0 = pos(e, R0), u = einheiten();
    glattAnfang(e, R0);
    strich = werkzeug === 'marker' ? {farbe, marker: true, breite: DICKEN.marker[dicke.marker] / u, pkte: [p0]}
      : {farbe, breite: DICKEN.stift[dicke.stift] / u, pkte: [p0]};
    const g = linealLage();
    linie = g && amLineal(g, strich, p0);                  // im Fangbereich: der Strich laeuft an der Kante
    merken(striche().slice());
    striche().push(strich);
    weiter(strich, 0);
  }
  flaeche.addEventListener('pointermove', e => {
    if (!schreibt(e)) return;
    if (wartet && wartet.pointerId === e.pointerId) {      // auf Anklickbarem aufgesetzt: Klick oder doch ein Strich?
      if (TafelLink.getippt(wartet, e)) return;
      const e0 = wartet; wartet = null; aufsetzen(e0);
    }
    // Maus ohne Strich: ueber Anklickbarem zeigt der Zeiger, dass ein Klick durchgeht
    if (an && e.pointerType === 'mouse' && !strich && !e.buttons && window.TafelLink)
      flaeche.classList.toggle('klickbar', Boolean(TafelLink.unter(e.clientX, e.clientY, false)));
    if (an && werkzeug === 'radierer') { zeiger = pos(e); if (!strich) { kreisSetzen(); return; } }
    if (an && werkzeug === 'lasso' && !strich && lasso && lasso.auswahl && e.pointerType === 'mouse')
      flaeche.classList.toggle('verschiebbar', getroffen(pos(e)));   // Maus: Zeiger zeigt, wo man anfassen kann
    if (!strich) return;
    if (strich.lasso) meldungMerken(e);
    const alle = e.getCoalescedEvents ? e.getCoalescedEvents() : [], liste = (alle.length ? alle : [e]).filter(frisch);
    if (!liste.length) { if (protokoll) protokoll.doppelt++; return; }   // dieselbe Meldung noch einmal (Safari)
    const R = rahmen();
    if (strich.verschieben) { verschieben(pos(e, R)); return; }
    if (strich.lasso) {
      const p = lasso.pfad, ab = p.length - 1;
      (liste.length ? liste : [e]).forEach(c => {
        const q = pos(c, R), [x, y] = p[p.length - 1];
        if (Math.hypot((q[0] - x) * R.w, (q[1] - y) * R.h) >= LASSO_SCHRITT_PX) p.push(q);
      });
      if (p.length - 1 > ab) lassoWeiter(ab);
      return;
    }
    if (strich.radierer) {                   // alle Meldungen wischen, dann einmal nur die Stellen neu malen
      const weg = [];
      (liste.length ? liste : [e]).forEach(c => radieren(c, R, weg));
      stellenMalen(weg); kreisSetzen(R); return;
    }
    if (linie && linie.s === strich) {       // am Lineal: alle Projektionen auf die Kante, die Linie reicht ueber alle
      (liste.length ? liste : [e]).forEach(c => {
        const t = projektion(linie, pos(c, R));
        linie.t0 = Math.min(linie.t0, t); linie.t1 = Math.max(linie.t1, t);
      });
      if (linie.t1 - linie.t0 >= .5) linieSetzen(strich, [punktAuf(linie, linie.t0), punktAuf(linie, linie.t1)]);
      return;
    }
    if (gerade === strich) {                 // gerade Linie: Stift zieht das Ende (erst, wenn er sich wirklich bewegt)
      const p = pos(e, R);
      if (geradeAb && Math.hypot((p[0] - geradeAb[0]) * R.w, (p[1] - geradeAb[1]) * R.h) <= RUHE_PX) return;
      geradeAb = null; linieZiehen(strich, p, RASTER_PX_ZIEHEN); return;
    }
    const ab = strich.pkte.length - 1;
    (liste.length ? liste : [e]).forEach(c => { const p = glaetten(c, R); if (p) strich.pkte.push(p); });
    weiter(strich, ab);
    ruhen(strich);
  });
  const absetzen = e => {
    if (!schreibt(e)) {                    // Finger-Tipp (kaum bewegt, nicht vom Browser uebernommen) ausserhalb: abwaehlen
      if (tipp && tipp.id === e.pointerId && e.type === 'pointerup' && !geste &&
          Math.hypot(e.clientX - tipp.x, e.clientY - tipp.y) < 12 && !getroffen(pos(e))) abwaehlen();
      if (tipp && tipp.id === e.pointerId) tipp = null;
      return;
    }
    if (e.pointerType === 'pen') stiftUnten = false;
    if (wartet && wartet.pointerId === e.pointerId) {      // auf Anklickbarem nur getippt: anklicken
      const el = e.type === 'pointerup' && TafelLink.getippt(wartet, e) && TafelLink.unter(e.clientX, e.clientY, false);
      wartet = null;
      if (el) TafelLink.klicken(el, e.clientX, e.clientY);
      if (e.pointerType !== 'mouse' && zeiger) { zeiger = null; kreisSetzen(); }
      return;
    }
    if (strich && strich.lasso) {            // setzt man vor dem Startpunkt ab, schliesst sich das Lasso von selbst
      const p = lasso.pfad, R = rahmen(), getippt = p.every(([x, y]) => Math.hypot((x - p[0][0]) * R.w, (y - p[0][1]) * R.h) < 8);
      const b = getippt && bildBei(p[0]);
      schnappschuss('gezogen');
      if (b) { lasso = {pfad: rechteck(b.pkte), auswahl: [b], laenge: 0}; malen('stift'); }   // Tipp auf ein Bild
      else {
        auswaehlen();
        if (getippt && strich.einfuegen && ablage) einfuegenZeigen(p[0]);
      }
      protokollEnde(e);
    }
    else if (strich && strich.verschieben) { if (strich.dx || strich.dy) merken(strich.vorher); }
    else if (strich && strich.radierer) { if (strich.vorher.length !== striche().length) merken(strich.vorher); }
    else if (strich && linie && linie.s === strich) {   // am Lineal: steht schon (kein Begradigen, kein Endstueck)
      if (diagnose) diagnose.textContent = `${e.type} (${e.pointerType}), Lineal: Kante ${linie.kante < 0 ? 'oben' : 'unten'}, ` +
        `${linie.winkel}°, ${Math.round(linie.t1 - linie.t0)} px lang`;
    }
    else if (strich) {
      const still = ruhe ? performance.now() - ruhe.seit : 0;
      // iOS bricht einen ruhenden Pencil ab (siehe oben): so gut wie abgewartet
      if (e.type === 'pointercancel' && gerade !== strich && still >= RUHE_MIN_MS) begradigen(strich);
      if (gerade !== strich) {               // Endstueck bis zum Endpunkt (geglaettet: dazu die Spitze, siehe glaetten)
        const ab = strich.pkte.length - 1;
        if (glatt && glatt.bewegt) strich.pkte.push(glattEnde(rahmen()));
        weiter(strich, ab, true);
      }
      if (diagnose) diagnose.textContent = `${e.type} (${e.pointerType}) nach ${still.toFixed(0)} ms Ruhe, ` +
        `${strich.pkte.length} Punkte\n${pruefung || 'nicht geprueft (Ruhe zu kurz)'}` + (gerade === strich ? `\nEnde: ${rast}` : '');
    }
    if (live && live === strich) festschreiben();          // weisser Stift, gerade Linie: auf die Schrift
    if (strich && !strich.lasso) geaendert();
    const verschoben = strich && strich.verschieben;
    strich = null; gerade = null; linie = null; glatt = null; ruhig();
    if (verschoben) leisteSetzen();          // nach dem Verschieben wieder da
    if (e.pointerType !== 'mouse' && zeiger) { zeiger = null; kreisSetzen(); } };
  flaeche.addEventListener('pointerup', absetzen);
  flaeche.addEventListener('pointerleave', e => {
    if (schreibt(e) && !strich) { zeiger = null; flaeche.classList.remove('klickbar'); kreisSetzen(); } });
  flaeche.addEventListener('pointercancel', absetzen);
  flaeche.addEventListener('contextmenu', e => { if (an) e.preventDefault(); });
  ['selectstart', 'dragstart'].forEach(t => flaeche.addEventListener(t, e => { if (an) e.preventDefault(); }));
  // Der Pencil loest nie eine Geste aus (Safari meldet ihn als Touch mit touchType "stylus"); Finger schon.
  const mitStift = e => stiftUnten || [...e.changedTouches].some(t => t.touchType === 'stylus');
  flaeche.addEventListener('touchstart', e => { if (an && e.cancelable && mitStift(e)) e.preventDefault(); }, {passive: false});
  flaeche.addEventListener('touchmove', e => { if (an && e.cancelable && mitStift(e)) e.preventDefault(); }, {passive: false});

  // Hineingezoomt (Pinch-Zoom): Die Werkzeuge (Stift samt Leiste, Laser, Vollbild) schweben oben rechts im sichtbaren
  // Ausschnitt und behalten ihre normale Groesse, damit man Stift, Farbe, Radierer und Laser auch beim Zoomen erreicht.
  /* Beim Zoomen zittert die Leiste auf dem iPad (bis 16 Bildschirm-Pixel je Bild): Safari zoomt in einem eigenen Prozess
     und zeigt das gezoomte Bild, bevor die Seite davon erfaehrt; jede Lage, die die Seite waehrend der Geste setzt, kommt
     ein Bild oder mehr zu spaet. CSS hat nichts, das am sichtbaren Ausschnitt haengt und nicht mitzoomt (sticky und fixed
     haengen am Layout). Versucht und auf dem iPad schlechter (Dez. 2026, Revert im git-Verlauf):
     (1) waehrend der Geste ausblenden: blinkt bei jeder Geste; (2) per CSS-Uebergang auf transform nachgleiten: zittert
     staerker (Uebergang und Safaris Nachfuehren gegeneinander, bis 50 px je Bild); (3) waehrend der Geste nicht anfassen,
     danach hingleiten: steht falsch, erscheint verspaetet. Ganz ruhig ginge es nur mit eigenem Zoom statt Safaris. */
  const gruppe = knopf.closest('.folien-werkzeuge');
  let aufloesungTimer = null, letzterZoom = 1;
  function schweben() {
    const z = zoom(), gross = z > 1.05;
    gruppe.classList.toggle('schwebt', gross);
    if (!gross) { gruppe.style.left = gruppe.style.top = gruppe.style.transform = ''; }
    else {
      const k = 1 / z;
      gruppe.style.transform = `scale(${k})`;
      gruppe.style.left = (vv.offsetLeft + vv.width - gruppe.offsetWidth * k - 10 * k) + 'px';
      gruppe.style.top = (vv.offsetTop + 10 * k) + 'px';
    }
    linealMalen();                           // das Band bleibt auf dem Bildschirm gleich dick
    leisteSetzen();                          // Auswahl-Leiste ebenso
    if (Math.abs(z - letzterZoom) > .2 || (z === 1) !== (letzterZoom === 1)) {   // schaerfer zeichnen, wenn fertig gezoomt
      clearTimeout(aufloesungTimer);
      aufloesungTimer = setTimeout(() => { letzterZoom = zoom(); groesse(); }, 200);
    }
  }
  if (vv) { vv.addEventListener('resize', schweben); vv.addEventListener('scroll', schweben); }
  window.TafelStift.zoom = zoom;

  knopf.addEventListener('click', () => schalten(!an));
  document.addEventListener('keydown', e => {
    if (an && (e.ctrlKey || e.metaKey) && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
      const k = e.key.toLowerCase();       // Strg/Cmd+Z, Strg/Cmd+Umschalt+Z, Strg+Y
      if (k === 'z' || k === 'y') { e.preventDefault(); (k === 'y' || e.shiftKey ? wiederholen : rueckgaengig)(); return; }
      if (k === 'x' && lasso && lasso.auswahl) { e.preventDefault(); ausschneiden(); return; }
      if (k === 'c' && lasso && lasso.auswahl) { e.preventDefault(); kopieren(); return; }
      if (k === 'v' && ablage) { e.preventDefault(); einfuegen(); return; }
    }
    if (e.ctrlKey || e.altKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 's' || e.key === 'S') schalten(!an);
    else if ((e.key === 'm' || e.key === 'M') && an) waehlen('marker');
    else if ((e.key === 'Delete' || e.key === 'Backspace') && an && lasso && lasso.auswahl) { e.preventDefault(); auswahlLoeschen(); }
    else if (e.key === 'Escape' && an) {     // erst das Farbfeld zu, dann die Auswahl weg, dann der Stift aus
      if (feldOffen) feldZu(); else if (einfuegenBei) einfuegenZu(); else if (lasso) abwaehlen(); else schalten(false);
    }
  });
  document.addEventListener('tafel-folie', () => { strich = null; lasso = null; linie = null; geste = null; wartet = null; einfuegenZu(); malen(); verlaufKnoepfe(); markieren(); });
  new ResizeObserver(groesse).observe(bereich);
  markieren();
  verlaufKnoepfe();
  groesse();
}());
