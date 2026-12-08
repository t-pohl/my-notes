/* --- Bild einfuegen (TafelBild), in myNotes und den Tafelbildern: Knopf "Bild einfügen" in der Kopfzeile zwischen
       Laser und Plus, dazu im Plus-Menue (plus.js) der Eintrag "Bild als neue Seite".
       - Ein Tipp holt das Bild aus der Zwischenablage (iPad: Screenshot-Vorschau antippen -> Teilen -> Kopieren;
         iPadOS fragt dabei mit "Einsetzen"). Kein Bild darin (oder kein Zugriff): ein kleines Menue unter dem Knopf
         mit "Foto oder Datei wählen" (iPad: Fotomediathek - der neueste Screenshot steht vorn -, Kamera, Dateien).
         Eine Web-App kann die Fotos nicht selbst lesen, den letzten Screenshot also nicht ungefragt holen.
       - Auch: ein Bild auf die Seite ziehen (iPad: die Screenshot-Vorschau), Strg/Cmd+V mit einem Bild.
       - Aufs Blatt: mitten in den sichtbaren Teil der aktuellen Seite (oder an die Stelle, wo es abgelegt wurde).
         Als neue Seite: TafelFolien.einfuegen({format}) legt nach der aktuellen eine karierte Seite an (quer bei
         breiten Bildern, sonst hoch), das Bild fuellt sie mit 1 cm Rand. Danach Stift an, Lasso, das Bild
         ausgewaehlt: verschieben, an der Ecke groesser/kleiner ziehen, loeschen (TafelStift.bildEinfuegen).
       Grosse Bilder werden verkleinert (laengere Seite hoechstens MAX_PX), andere Formate als PNG/JPEG umgewandelt;
       id = SHA-256 der Bilddatei.
       Ablage: der Wirt setzt vorher TafelFolien.bildAblage = {speichern({id, typ, daten, breite, hoehe}) -> Promise,
       holen(id) -> Promise<{typ, daten, breite, hoehe} | undefined>} (myNotes: js/bilder.js, Tafelbild: folien/
       speicher.js); ohne nur im Speicher der Seite. Pixel fuer die Zeichenflaeche: TafelFolien.bild(id) ->
       dekodiertes Bild oder null (dann laedt es, TafelStift.malen() zeichnet danach neu); TafelBild.laden(id) ->
       Promise des Bilds (Export). Die letzten CACHE Bilder bleiben dekodiert. --- */
window.TafelBild = (function () {
  'use strict';
  const F = window.TafelFolien, laser = document.querySelector('.folien-laser');
  if (!F || !window.TafelStift || !laser) return null;
  const MAX_PX = 3000, CACHE = 12;
  const T = window.TafelStift, werkzeuge = laser.closest('.folien-werkzeuge');
  const speicher = new Map();                              // ohne Ablage des Wirts
  const ablage = F.bildAblage || {speichern: async ({id, ...b}) => { speicher.set(id, b); }, holen: async id => speicher.get(id)};
  const fertig = new Map();        // id -> dekodiertes Bild (Reihenfolge = zuletzt benutzt zuletzt)
  const laedt = new Map();         // id -> Promise
  // Nur, solange die Kopfzeile zu sehen ist (myNotes: nicht auf der Startseite) und es eine Seite gibt
  const bereit = () => !!F.folie() && werkzeuge.getClientRects().length > 0;

  async function sha256(daten) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
    return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
  }

  async function dekodieren(blob) {                        // Blob -> ImageBitmap, sonst <img>
    if (window.createImageBitmap) {
      try { return await createImageBitmap(blob); } catch (_) { /* unten mit <img> */ }
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { URL.revokeObjectURL(url); }
  }
  const masse = b => [b.width || b.naturalWidth, b.height || b.naturalHeight];

  function merken(id, bild) {
    fertig.delete(id);
    fertig.set(id, bild);
    while (fertig.size > CACHE) {
      const [alt, b] = fertig.entries().next().value;
      fertig.delete(alt);
      if (b.close) b.close();
    }
  }

  function laden(id) {                                     // -> Promise des dekodierten Bilds oder null
    if (fertig.has(id)) { const b = fertig.get(id); merken(id, b); return Promise.resolve(b); }
    if (!laedt.has(id)) {
      laedt.set(id, ablage.holen(id).then(async e => {
        if (!e) return null;
        const b = await dekodieren(new Blob([e.daten], {type: e.typ}));
        merken(id, b);
        return b;
      }).catch(err => { console.warn('Bild nicht geladen', err); return null; }).finally(() => laedt.delete(id)));
    }
    return laedt.get(id);
  }

  // Pixel eines Bilds fuer TafelStift (Wirt-Vertrag TafelFolien.bild)
  F.bild = id => {
    const b = fertig.get(id);
    if (b) { merken(id, b); return b; }
    if (!laedt.has(id)) laden(id).then(x => { if (x) T.malen(); });
    return null;
  };

  // Datei/Blob -> {id, typ, daten, breite, hoehe, bild}: PNG und JPEG bis MAX_PX bleiben, wie sie sind
  async function vorbereiten(blob) {
    let bild = await dekodieren(blob).catch(() => null);
    if (!bild) throw new Error('Das ist kein Bild, das sich öffnen lässt.');
    let [b, h] = masse(bild), typ = blob.type;
    if (!['image/png', 'image/jpeg'].includes(typ) || Math.max(b, h) > MAX_PX) {
      const k = Math.min(1, MAX_PX / Math.max(b, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(b * k)); c.height = Math.max(1, Math.round(h * k));
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bild, 0, 0, c.width, c.height);
      typ = typ === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      const neu = await new Promise(ok => c.toBlob(ok, typ, .9));
      c.width = c.height = 0;
      if (!neu) throw new Error('Das Bild lässt sich nicht umwandeln.');
      if (bild.close) bild.close();
      blob = neu;
      bild = await dekodieren(blob);
      [b, h] = masse(bild);
    }
    const daten = await blob.arrayBuffer();
    return {id: await sha256(daten), typ, daten, breite: b, hoehe: h, bild};
  }

  // Ein Bild auf die aktuelle Seite (bei: [clientX, clientY], wenn abgelegt) oder mit seite: true als neue Seite
  async function einfuegen(blob, bei = null, seite = false) {
    if (!bereit()) return false;
    try {
      const v = await vorbereiten(blob);
      await ablage.speichern({id: v.id, typ: v.typ, daten: v.daten, breite: v.breite, hoehe: v.hoehe});
      merken(v.id, v.bild);
      if (seite) {
        const vorher = F.anzahl();
        await F.einfuegen({format: v.breite > v.hoehe ? 'quer' : 'hoch'});
        if (F.anzahl() !== vorher + 1) return false;
      }
      return T.bildEinfuegen({id: v.id, breite: v.breite, hoehe: v.hoehe, bei, seite});
    } catch (err) {
      auf(seite, `Bild nicht eingefügt: ${err.message || err}`);
      return false;
    }
  }

  /* ------------------------------------------------------------ Knopf und Menue */
  const BILD_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="3" y="4.5" width="18" height="15" rx="2"/>' +
    '<circle cx="8.5" cy="9.5" r="1.7"/><path d="m4 18 5.5-5.5 3.5 3.5 2.5-2.5L20 18"/></g></svg>';
  const SEITE_SVG = '<svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><g fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><rect x="5.5" y="2" width="17" height="24" rx="1.5" ' +
    'fill="#fff"/><rect x="8.5" y="8" width="11" height="10" rx="1"/><path d="m9 17 3.2-3.2 2.3 2.3 1.5-1.5 3 3"/></g></svg>';
  const LEER = 'Kein Bild in der Zwischenablage.';

  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'folien-bild';
  knopf.title = 'Bild einfügen: aus der Zwischenablage (z. B. ein kopierter Screenshot), sonst Foto oder Datei wählen';
  knopf.setAttribute('aria-label', 'Bild einfügen');
  knopf.setAttribute('aria-haspopup', 'menu');
  knopf.setAttribute('aria-expanded', 'false');
  knopf.innerHTML = BILD_SVG;
  laser.after(knopf);
  const menue = document.createElement('div');
  menue.className = 'bild-menue';
  menue.hidden = true;
  menue.setAttribute('role', 'menu');
  menue.innerHTML = `<p class="bild-hinweis">${LEER}</p>` +
    `<label class="bild-waehlen" role="menuitem">${BILD_SVG}<span>Foto oder Datei wählen</span>` +
    '<input type="file" accept="image/*"></label>' +
    '<p class="bild-tipp">Screenshot: Vorschau antippen, Teilen, Kopieren – dann hier einfügen.</p>';
  werkzeuge.appendChild(menue);
  const eingabe = menue.querySelector('input'), hinweis = menue.querySelector('.bild-hinweis');
  let anker = knopf, alsSeite = false;

  // Bild aus der Zwischenablage (Blob) oder null: leer, nur Text, kein Zugriff, abgelehnt
  async function ausZwischenablage() {
    if (!navigator.clipboard || !navigator.clipboard.read) return null;
    try {
      for (const it of await navigator.clipboard.read()) {
        const typ = it.types.find(t => t.startsWith('image/'));
        if (typ) return await it.getType(typ);
      }
    } catch (_) { /* kein Zugriff oder abgelehnt */ }
    return null;
  }

  // Menue unter dem Bild-Knopf (aufs Blatt) oder unter dem Plus-Knopf (seite: als neue Seite)
  function auf(seite = false, text = LEER) {
    zu();
    alsSeite = seite;
    anker = (seite && document.querySelector('.folien-neu')) || knopf;
    hinweis.textContent = text;
    hinweis.classList.toggle('fehler', text !== LEER);
    menue.setAttribute('aria-label', seite ? 'Bild als neue Seite' : 'Bild einfügen');
    menue.hidden = false;
    menue.style.left = '0px';                // erst messen, wenn es Platz hat (der Hinweis bricht sonst schmal um)
    // rechtsbuendig unter dem Knopf, nie ueber den Fensterrand (Bildschirmkoordinaten: die Leiste kann schweben)
    const k = anker.getBoundingClientRect(), bezug = (menue.offsetParent || document.body).getBoundingClientRect();
    const z = bezug.width && menue.offsetParent ? menue.offsetParent.offsetWidth / bezug.width : 1;   // gezoomt
    const rechts = Math.min(k.right, innerWidth - 6);
    menue.style.left = (Math.max(6, rechts - menue.offsetWidth / z) - bezug.left) * z + 'px';
    menue.style.top = (k.bottom + 6 - bezug.top) * z + 'px';
    anker.setAttribute('aria-expanded', 'true');
    anker.classList.add('offen');
  }
  function zu() {
    if (menue.hidden) return;
    menue.hidden = true;
    anker.setAttribute('aria-expanded', 'false');
    anker.classList.remove('offen');
  }

  let laeuft = false;
  async function klick(seite = false) {
    if (!menue.hidden && alsSeite === seite) { zu(); return; }
    zu();
    if (laeuft || !bereit()) return;
    laeuft = true;
    try {
      const blob = await ausZwischenablage();
      if (blob) await einfuegen(blob, null, seite);
      else auf(seite);
    } finally { laeuft = false; }
  }
  knopf.addEventListener('click', () => { klick(false); });
  eingabe.addEventListener('change', () => {
    const datei = eingabe.files[0], seite = alsSeite;
    eingabe.value = '';                      // dasselbe Bild gleich noch einmal waehlbar
    zu();
    if (datei) einfuegen(datei, null, seite);
  });

  // Eintrag "Bild als neue Seite" im Plus-Menue (die Pfeiltasten dort finden ihn ueber role=menuitem)
  const pm = werkzeuge.querySelector('.plus-menue');
  if (pm) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'plus-bild';
    b.setAttribute('role', 'menuitem');
    b.innerHTML = `${SEITE_SVG}<span>Bild als neue Seite</span>`;
    pm.appendChild(b);
    b.addEventListener('click', () => {
      if (window.TafelPlus) window.TafelPlus.zu();
      klick(true);
    });
  }

  // Tipp daneben und Esc schliessen (capture: auch auf der Stift- oder Laser-Flaeche)
  document.addEventListener('pointerdown', e => {
    if (!menue.hidden && !menue.contains(e.target) && !anker.contains(e.target)) zu();
  }, true);
  document.addEventListener('keydown', e => {
    if (!menue.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const a = anker; zu(); a.focus(); }
  }, true);
  document.addEventListener('tafel-folie', zu);

  // Strg/Cmd+V mit einem Bild (Tastatur am iPad, Rechner); nicht in Eingabefeldern
  document.addEventListener('paste', e => {
    const z = e.target;
    if (!bereit() || (z instanceof Element && (/INPUT|TEXTAREA|SELECT/.test(z.tagName) || z.isContentEditable))) return;
    const datei = [...(e.clipboardData ? e.clipboardData.files : [])].find(f => f.type.startsWith('image/'));
    if (!datei) return;
    e.preventDefault();
    einfuegen(datei);
  });
  // Bild auf die Seite ziehen (iPad: Screenshot-Vorschau, Fotos; Rechner: Datei)
  const bereich = document.querySelector('main.folien');
  const mitBild = ev => bereit() && ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  if (bereich) {
    bereich.addEventListener('dragover', ev => { if (mitBild(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; } });
    bereich.addEventListener('drop', ev => {
      if (!mitBild(ev)) return;
      const datei = [...ev.dataTransfer.files].find(f => f.type.startsWith('image/'));
      if (!datei) return;
      ev.preventDefault();
      einfuegen(datei, [ev.clientX, ev.clientY]);
    });
  }

  return {einfuegen, laden, vorbereiten};
}());
