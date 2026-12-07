/* --- Handschrift-Erkennung (TafelSchrift; Hintergrund: tafelbild_via_claude/ocr/PLAN.md). Nur mit Einrichtungs-Code
       (Export-Dialog, TafelDialog: "Handschrift erkennen: einrichten"; Code = Adresse des NAS + Schluessel, von der Seite
       /ocr/ der Schul-Website), sonst schickt das Tafelbild nie etwas - die Tafelbilder sind oeffentlich, auch Schueler
       schreiben darin. Gespeichert im localStorage (gilt fuer alle Tafelbilder der Site; die Home-Bildschirm-App auf dem
       iPad hat einen eigenen Speicher und wird dort eingerichtet).
       - Zeilen: die Striche einer Folie (ohne Textmarker) wie tafelbild_via_claude/ocr/messen.py gruppiert - in
         Zeitfolge, ein Strich gehoert zur Zeile, deren Mittelband er trifft und die hoechstens 2,5 Buchstabenhoehen
         entfernt ist; Punkte, Umlaute und Querstriche (auch ein T-Balken vor dem Stamm) zur Zeile darunter.
       - Erkannt wird beim Schreiben: Ruht die Schrift 2 s (die zuletzt beschriebene Zeile 6 s), beim Stift-Aus und beim
         Folienwechsel geht jede unbekannte Zeile als PNG ans NAS - schwarz auf weiss, einheitlich gross, nur die Tinte.
         Hoechstens eine Anfrage gleichzeitig, keine waehrend eines Strichs. Nicht erreichbar: 1 min Pause, ohne Meldung.
       - Ergebnis je Zeile unter dem Fingerabdruck ihrer Form (relativ zur Zeile: Verschieben mit dem Lasso behaelt ihn,
         Radieren oder Dazuschreiben nicht); TafelSpeicher merkt es mit der Schrift (Ablauf, "Notizen loeschen").
       - Export: Fehlendes hoechstens 3 s lang nachholen, dann ohne; der Text liegt unsichtbar ueber der Zeile, wortweise,
         wenn die Zahl der Woerter zu den Luecken der Schrift passt. --- */
window.TafelSchrift = (function () {
  'use strict';
  const F = window.TafelFolien, S = window.TafelStift, X = window.TafelDialog;
  const bereich = document.querySelector('main.folien');
  if (!F || !S || !bereich) return null;
  const SPEICHER = 'tafelbild-handschrift', RUHE = 2000, RUHE_AKTIV = 6000, PAUSE = 60000;
  const JE_ANFRAGE = 6, WARTEN = 30000, EXPORT_WARTEN = 3000;
  // WORT: Luecke zwischen Woertern ab 0,7 Buchstabenhoehen (Druckschrift: Buchstaben stehen einzeln; auf den Testdaten
  // passt so in 12 von 16 Zeilen die Zahl der Stuecke zur Zahl der Woerter, sonst eine Box fuer die ganze Zeile)
  const WORT = .7, LUECKE = 2.5, KLEIN = .4, BAND_PX = 40, STRICH_PX = 3.5, RAND_PX = 12, MAX_B = 3800, MAX_H = 560;

  /* --- Zeilen bilden (wie messen.py; Masse in px, W x H = Folienbereich) --- */
  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const ueberlapp = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  function strich(s, i, W, H) {
    const p = s.pkte.map(([x, y]) => [x * W, y * H]);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    p.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    return {s, i, p, x0, x1, y0, y1, h: y1 - y0, w: x1 - x0, cy: (y0 + y1) / 2};
  }
  class Zeile {
    constructor(st) { this.st = [st]; this.b = null; }
    dazu(st) { this.st.push(st); this.b = null; }
    get x0() { return Math.min(...this.st.map(s => s.x0)); }
    get x1() { return Math.max(...this.st.map(s => s.x1)); }
    get y0() { return Math.min(...this.st.map(s => s.y0)); }
    get y1() { return Math.max(...this.st.map(s => s.y1)); }
    band() {                                             // Mittelband: Median der Ober-/Unterkanten der hohen Striche
      if (!this.b) {
        const mh = Math.max(...this.st.map(s => s.h)), hohe = this.st.filter(s => s.h >= .45 * mh);
        const o = median(hohe.map(s => s.y0)), u = median(hohe.map(s => s.y1));
        this.b = [o, u, Math.max(u - o, 1)];
      }
      return this.b;
    }
  }
  const luecke = (a, b) => Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
  function passt(z, s) {                                 // Abstandsmass Strich -> Zeile, oder null
    const [o, u, lh] = z.band(), klein = s.h < KLEIN * lh, skala = klein ? lh : Math.max(lh, s.h), l = luecke(z, s);
    if (l > (klein ? .8 : LUECKE) * skala) return null;
    if (klein) { if (!(o - .9 * lh <= s.cy && s.cy <= u + .5 * lh)) return null; }
    else if (ueberlapp(o, u, s.y0, s.y1) < .4 * Math.min(lh, Math.max(s.h, 1))) return null;
    return l / skala + Math.abs(s.cy - (o + u) / 2) / lh;
  }
  function gehoertZu(gross, klein) {
    const [o, u, l] = gross.band(), cy = (klein.y0 + klein.y1) / 2;
    return o - .9 * l <= cy && cy <= u + .5 * l && luecke(gross, klein) < .8 * l;
  }
  function gleicheZeile(a, b) {
    const [oa, ua, la] = a.band(), [ob, ub, lb] = b.band();
    return luecke(a, b) <= LUECKE * Math.max(la, lb) && ueberlapp(oa, ua, ob, ub) >= .5 * Math.min(la, lb);
  }
  function zeilen(liste, W, H) {                          // Striche (folien.js-Format) -> Zeilen in Lesereihenfolge
    const zs = [];
    let letzte = -1;
    liste.forEach((roh, i) => {
      if (roh.marker || roh.bild || !roh.pkte.length) return;   // Textmarker und Bilder sind keine Schrift
      const s = strich(roh, i, W, H);
      let best = null;
      zs.forEach((z, k) => {
        const d = passt(z, s);
        if (d !== null && (best === null || d - (k === letzte ? .5 : 0) < best[0])) best = [d - (k === letzte ? .5 : 0), k];
      });
      if (best) { zs[best[1]].dazu(s); letzte = best[1]; } else { zs.push(new Zeile(s)); letzte = zs.length - 1; }
    });
    for (let geaendert = true; geaendert;) {             // Nachgetragenes und getrennt Begonnenes zusammenlegen
      geaendert = false;
      aussen: for (let a = 0; a < zs.length; a++) for (let b = 0; b < zs.length; b++) {
        if (a === b) continue;
        const la = zs[a].band()[2], lb = zs[b].band()[2];
        let ok;
        if (lb < KLEIN * la) ok = gehoertZu(zs[a], zs[b]);
        else if (la < KLEIN * lb) continue;
        else ok = gleicheZeile(zs[a], zs[b]);
        if (ok) {
          zs[a].st = zs[a].st.concat(zs[b].st).sort((p, q) => p.i - q.i); zs[a].b = null;
          zs.splice(b, 1); geaendert = true; break aussen;
        }
      }
    }
    const mitte = z => { const [o, u] = z.band(); return (o + u) / 2; };
    zs.sort((a, b) => mitte(a) - mitte(b) || a.x0 - b.x0);
    const out = [];
    for (const z of zs) {                                // gleiche Hoehe (Mittelbaender decken sich): links zuerst
      if (out.length) {
        const v = out[out.length - 1], [o1, u1, l1] = v.band(), [o2, u2, l2] = z.band();
        if (ueberlapp(o1, u1, o2, u2) > .5 * Math.min(l1, l2) && z.x0 < v.x0) { out.splice(out.length - 1, 0, z); continue; }
      }
      out.push(z);
    }
    return out;
  }
  function fingerabdruck(z) {                            // Form relativ zur Zeile (FNV-1a ueber gerundete Punkte)
    let h = 0x811c9dc5;
    const x0 = Math.min(...z.st.map(s => Math.min(...s.s.pkte.map(p => p[0])))),
      y0 = Math.min(...z.st.map(s => Math.min(...s.s.pkte.map(p => p[1]))));
    const dazu = n => { h ^= n & 0xffff; h = Math.imul(h, 16777619); h ^= n >>> 16; h = Math.imul(h, 16777619); };
    z.st.forEach(s => {
      dazu(Math.round(s.s.breite * 1e5)); dazu(s.s.pkte.length);
      s.s.pkte.forEach(([x, y]) => { dazu(Math.round((x - x0) * 2000)); dazu(Math.round((y - y0) * 2000)); });
    });
    return (h >>> 0).toString(36) + z.st.length.toString(36);
  }

  /* --- Zeile als Bild: schwarz auf weiss, Mittelband 40 px, Strich 3,5 px --- */
  function rendern(z) {
    let f = BAND_PX / z.band()[2];
    const bw = z.x1 - z.x0, bh = z.y1 - z.y0;
    f = Math.min(f, (MAX_B - 2 * RAND_PX) / Math.max(bw, 1), (MAX_H - 2 * RAND_PX) / Math.max(bh, 1));
    const c = document.createElement('canvas');
    c.width = Math.ceil(bw * f + 2 * RAND_PX); c.height = Math.ceil(bh * f + 2 * RAND_PX);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = ctx.fillStyle = '#000'; ctx.lineWidth = STRICH_PX; ctx.lineCap = ctx.lineJoin = 'round';
    const P = ([x, y]) => [(x - z.x0) * f + RAND_PX, (y - z.y0) * f + RAND_PX];
    z.st.forEach(s => {
      const p = s.p.map(P);
      if (p.length === 1 || (s.w * f < 1 && s.h * f < 1)) {
        ctx.beginPath(); ctx.arc(p[0][0], p[0][1], STRICH_PX / 2, 0, 2 * Math.PI); ctx.fill(); return;
      }
      ctx.beginPath(); ctx.moveTo(...p[0]); p.slice(1).forEach(q => ctx.lineTo(...q)); ctx.stroke();
    });
    return c.toDataURL('image/png').split(',')[1];
  }

  /* --- Einrichtungs-Code --- */
  function lesen(text) {                                 // "https://host/api/ocr#SCHLUESSEL" -> {basis, schluessel} | null
    try {
      const u = new URL(String(text).trim()), k = decodeURIComponent(u.hash.slice(1));
      const ok = u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname));
      return ok && /^[\w-]{20,}$/.test(k) ? {basis: u.origin + u.pathname.replace(/\/+$/, ''), schluessel: k} : null;
    } catch (_) { return null; }
  }
  let code = null;
  try { code = JSON.parse(localStorage.getItem(SPEICHER) || 'null'); } catch (_) { code = null; }
  if (code && !(code.basis && code.schluessel)) code = null;

  async function anfrage(pfad, body, signal) {           // -> {status, daten}; wirft bei Netzfehler/Abbruch
    const r = await fetch(code.basis + pfad, {method: body ? 'POST' : 'GET', signal, cache: 'no-store', credentials: 'omit',
      headers: Object.assign({Authorization: 'Bearer ' + code.schluessel}, body ? {'Content-Type': 'application/json'} : {}),
      body: body ? JSON.stringify(body) : undefined});
    let daten = null;
    try { daten = await r.json(); } catch (_) { /* leer */ }
    return {status: r.status, daten, warten: Number(r.headers.get('Retry-After')) || 0};
  }
  const mitFrist = (ms, aussen) => {                     // AbortSignal nach ms (oder wenn aussen abbricht)
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    if (aussen) aussen.addEventListener('abort', () => c.abort());
    return {signal: c.signal, fertig: () => clearTimeout(t)};
  };

  /* --- Ergebnisse --- */
  const ergebnisse = new Map();                          // Folien-Element -> Map(Fingerabdruck -> Text)
  const unterwegs = new Set();
  const groesse = f => { const b = F.basis(f); return [b.breite || 1, b.hoehe || 1]; };   // Rahmen der Striche
  const strichListe = f => new Map(S.alle()).get(f) || [];
  function fehlend(f, ohneAktive) {                      // [{f, z, fp}] der Zeilen ohne Ergebnis
    const liste = strichListe(f), bekannt = ergebnisse.get(f) || new Map();
    const [W, H] = groesse(f), out = [];
    const letzter = liste.length - 1;
    for (const z of zeilen(liste, W, H)) {
      const fp = fingerabdruck(z);
      if (bekannt.has(fp) || unterwegs.has(fp)) continue;
      if (ohneAktive && z.st.some(s => s.i === letzter)) continue;
      out.push({f, z, fp});
    }
    return out;
  }
  function merken(f, fp, text) {
    if (!ergebnisse.has(f)) ergebnisse.set(f, new Map());
    ergebnisse.get(f).set(fp, String(text || ''));
  }
  const gemerkt = () => document.dispatchEvent(new Event('tafel-ocr'));   // TafelSpeicher speichert dann

  async function senden(stuecke, signal) {               // -> true, wenn beantwortet; Zustand je Antwort
    stuecke.forEach(t => unterwegs.add(t.fp));
    try {
      const zeilen_ = [];
      for (const t of stuecke) {
        zeilen_.push({id: t.fp, png: rendern(t.z)});
        await new Promise(ok => setTimeout(ok, 0));      // Bilder nacheinander, der Stift bleibt fluessig
      }
      const a = await anfrage('/lines', {lines: zeilen_}, signal);
      if (a.daten && Array.isArray(a.daten.lines)) {
        const von = new Map(stuecke.map(t => [t.fp, t.f]));
        a.daten.lines.forEach(l => { if (von.has(l.id)) merken(von.get(l.id), l.id, l.text); });
        if (a.daten.lines.length) gemerkt();
      }
      if (a.status === 200) { nas = 'ok'; return true; }
      if (a.status === 401) nas = 'falsch';
      else { nas = 'aus'; pauseBis = Date.now() + (a.status === 429 ? Math.max(a.warten, 1) * 1000 : PAUSE); }
      return false;
    } catch (_) {
      if (!signal || !signal.aborted || nas !== 'ok') { nas = 'aus'; pauseBis = Date.now() + PAUSE; }
      return false;
    } finally { stuecke.forEach(t => unterwegs.delete(t.fp)); }
  }

  /* --- Im Hintergrund beim Schreiben --- */
  let nas = 'unbekannt', pauseBis = 0, laeuft = false, uhr = null, letzterStrich = 0, unten = false;
  const planen = ms => { clearTimeout(uhr); uhr = code ? setTimeout(lauf, Math.max(0, ms)) : null; };
  async function lauf() {
    uhr = null;
    if (!code || nas === 'falsch' || laeuft || document.hidden) return;
    const jetzt = Date.now();
    if (jetzt < pauseBis) { planen(pauseBis - jetzt); return; }
    if (unten || (S.an() && jetzt - letzterStrich < RUHE)) { planen(RUHE - (jetzt - letzterStrich) + 50); return; }
    if (navigator.onLine === false) { planen(PAUSE); return; }
    const aktiv = F.folie(), ruhig = jetzt - letzterStrich >= RUHE_AKTIV || !S.an();
    let offen = fehlend(aktiv, !ruhig);
    for (const [f] of S.alle()) if (f !== aktiv && offen.length < JE_ANFRAGE) offen = offen.concat(fehlend(f, false));
    if (!offen.length) { if (!ruhig) planen(RUHE_AKTIV - (jetzt - letzterStrich) + 50); return; }
    laeuft = true;
    const frist = mitFrist(WARTEN);
    const ok = await senden(offen.slice(0, JE_ANFRAGE), frist.signal);
    frist.fertig(); laeuft = false;
    if (ok) planen(0);                                   // weiter, bis nichts mehr fehlt
    else if (nas !== 'falsch') planen(pauseBis - Date.now());
  }
  document.addEventListener('tafel-schrift', () => { letzterStrich = Date.now(); planen(RUHE); });
  document.addEventListener('tafel-folie', () => planen(0));
  new MutationObserver(() => { if (!S.an()) planen(0); }).observe(document.body, {attributes: true, attributeFilter: ['class']});
  // Waehrend ein Stift/eine Maus aufliegt, nichts rendern oder schicken
  addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') unten = true; }, true);
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, e => { if (e.pointerType !== 'touch') unten = false; }, true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) planen(RUHE); });
  addEventListener('online', () => { pauseBis = 0; planen(RUHE); });

  /* --- Export --- */
  async function nachholen(liste, melden) {             // Fehlendes der Folien parallel, insgesamt hoechstens 3 s
    if (!code || nas === 'falsch' || navigator.onLine === false) return;
    const offen = liste.flatMap(f => fehlend(f, false));
    if (!offen.length) return;
    if (melden) melden(`Handschrift wird erkannt … (${offen.length} Zeile${offen.length === 1 ? '' : 'n'})`);
    const frist = mitFrist(EXPORT_WARTEN);
    const teile = [];
    for (let i = 0; i < offen.length; i += JE_ANFRAGE) teile.push(senden(offen.slice(i, i + JE_ANFRAGE), frist.signal));
    await Promise.race([Promise.allSettled(teile), new Promise(ok => frist.signal.addEventListener('abort', ok))]);
    frist.fertig();
    planen(RUHE);                                        // was nicht fertig wurde, holt der Hintergrund nach
  }
  // Unsichtbarer Text fuer den Export: {s, x, y, w, h} in px des Rahmens, also relativ mal W x H (TafelFolien.basis;
  // Tafelbild-Blaetter: Inhaltskoordinaten wie textSammeln in TafelExport)
  function texte(f, W, H) {
    const bekannt = ergebnisse.get(f), out = [];
    if (!bekannt) return out;
    for (const z of zeilen(strichListe(f), W, H)) {
      const text = (bekannt.get(fingerabdruck(z)) || '').trim();
      if (!text) continue;
      const woerter = text.split(/\s+/), lh = z.band()[2];
      const gross = z.st.filter(s => s.h >= KLEIN * lh).sort((a, b) => a.x0 - b.x0), stuecke = [];
      gross.forEach(s => {
        const l = stuecke[stuecke.length - 1];
        if (l && s.x0 <= l[1] + WORT * lh) l[1] = Math.max(l[1], s.x1); else stuecke.push([s.x0, s.x1]);
      });
      const y = z.y0, h = Math.max(z.y1 - z.y0, 1);
      if (stuecke.length === woerter.length && woerter.length > 1)
        woerter.forEach((s, i) => out.push({s, x: stuecke[i][0], y, w: Math.max(stuecke[i][1] - stuecke[i][0], 1), h}));
      else out.push({s: text, x: z.x0, y, w: Math.max(z.x1 - z.x0, 1), h});
    }
    return out;
  }

  /* --- Speichern mit der Schrift (TafelSpeicher): nur Ergebnisse der jetzigen Zeilen --- */
  function sichern(f) {
    const bekannt = ergebnisse.get(f);
    if (!bekannt || !bekannt.size) return undefined;
    const [W, H] = groesse(f), fps = new Set(zeilen(strichListe(f), W, H).map(fingerabdruck));
    const liste = [...bekannt].filter(([fp]) => fps.has(fp));
    return liste.length ? liste : undefined;
  }
  function laden(f, liste) {
    if (Array.isArray(liste)) liste.forEach(([fp, text]) => merken(f, fp, text));
  }

  /* --- Im Export-Dialog: Zeile unter den Knoepfen, Einrichten --- */
  const e = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const ZUSTAND = {ok: 'verbunden', aus: 'Server nicht erreichbar', falsch: 'Code gilt nicht mehr', bereit: 'Erkennung startet noch'};
  function zeile() {
    if (!code) return '<button type="button" class="schrift-einrichten">Handschrift erkennen: einrichten</button>';
    return '<p class="schrift-zeile">Handschrift-Erkennung: <span class="schrift-zustand">prüfe …</span> ' +
      '<button type="button" class="schrift-einrichten">ändern</button></p>';
  }
  async function pruefen(c = code) {                     // -> 'ok' | 'bereit' (Modell laedt) | 'aus' | 'falsch'
    const alt = code; code = c;
    const frist = mitFrist(5000);
    try {
      const a = await anfrage('/status', null, frist.signal);
      return a.status === 200 ? (a.daten && a.daten.ready === false ? 'bereit' : 'ok') : a.status === 401 ? 'falsch' : 'aus';
    } catch (_) { return 'aus'; } finally { frist.fertig(); code = alt; }
  }
  const dialog = document.querySelector('.export-dialog');
  async function zustandZeigen() {
    const el = dialog && dialog.querySelector('.schrift-zustand');
    if (!el) return;
    const z = await pruefen();
    if (z === 'ok' || z === 'falsch') nas = z;
    if (z === 'ok') pauseBis = 0;
    el.textContent = ZUSTAND[z]; el.dataset.zustand = z;
  }
  function einrichten(meldung = '') {
    X.zeigeDialog('<p class="schrift-hilfe">Einrichtungs-Code von der Seite <em>Handschrift-Erkennung</em> der ' +
      'Schul-Website einfügen. Danach werden ruhende Zeilen deiner Stiftschrift dort erkannt und unsichtbar ins PDF ' +
      'gelegt.</p><textarea class="schrift-code" rows="3" aria-label="Einrichtungs-Code" autocapitalize="off" ' +
      'autocomplete="off" spellcheck="false"></textarea>' +
      `<p class="schrift-meldung"${meldung ? '' : ' hidden'}>${e(meldung)}</p>` +
      '<div class="schrift-knoepfe"><button type="button" class="schrift-speichern export-weiter">Speichern</button>' +
      (code ? '<button type="button" class="schrift-entfernen">Entfernen</button>' : '') +
      '<button type="button" class="schrift-zurueck">Zurück</button></div>');
    const t = dialog.querySelector('.schrift-code'); if (t) t.focus({preventScroll: true});
  }
  if (dialog && X) {
    new MutationObserver(() => { if (dialog.querySelector('.schrift-zustand:not([data-zustand])')) zustandZeigen(); })
      .observe(dialog, {childList: true, subtree: true});
    dialog.addEventListener('click', async ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.classList.contains('schrift-einrichten')) einrichten();
      else if (b.classList.contains('schrift-zurueck')) X.wahl();
      else if (b.classList.contains('schrift-entfernen')) { await setzen(null); X.wahl(); } else if (b.classList.contains('schrift-speichern')) {
        const text = dialog.querySelector('.schrift-code').value;
        if (!lesen(text)) { einrichten(MELDUNG.ungueltig); return; }
        b.disabled = true; b.textContent = 'Prüfe …';
        const z = await setzen(text);
        if (z === 'falsch') { einrichten(MELDUNG.falsch); return; }
        X.wahl();
      }
    });
  }
  planen(RUHE);

  /* --- Einrichten von aussen (myNotes: Einstellungen der Startseite) --- */
  const MELDUNG = {ungueltig: 'Das ist kein Einrichtungs-Code (er beginnt mit https:// und endet mit # und dem Schlüssel).',
    falsch: 'Dieser Code gilt nicht (mehr). Auf der Seite Handschrift-Erkennung den aktuellen kopieren.'};
  // Code pruefen und speichern (null: entfernen). -> 'ok' | 'bereit' | 'aus' (gespeichert; der Server kann spaeter
  // erreichbar sein), 'falsch' | 'ungueltig' (nicht gespeichert), 'entfernt'. Ereignis 'tafel-geraetecode', wenn
  // sich der Code geaendert hat (myNotes: die Sicherung nutzt denselben Code)
  const gewechselt = () => document.dispatchEvent(new CustomEvent('tafel-geraetecode'));
  async function setzen(text) {
    if (text === null) {
      code = null; nas = 'unbekannt'; clearTimeout(uhr);
      try { localStorage.removeItem(SPEICHER); } catch (_) { /* privater Modus */ }
      gewechselt();
      return 'entfernt';
    }
    const neu = lesen(text);
    if (!neu) return 'ungueltig';
    const z = await pruefen(neu);
    if (z === 'falsch') return z;
    code = neu; nas = z === 'ok' ? 'ok' : 'unbekannt'; pauseBis = 0;
    try { localStorage.setItem(SPEICHER, JSON.stringify(code)); } catch (_) { /* privater Modus: nur fuer diese Sitzung */ }
    planen(RUHE);
    gewechselt();
    return z;
  }

  return {zeilen, fingerabdruck, rendern, lesen, nachholen, texte, sichern, laden, zeile, setzen, MELDUNG,
    pruefen: () => (code ? pruefen() : Promise.resolve('keiner')),
    eingerichtet: () => Boolean(code), zustand: () => nas, ergebnisse: f => [...(ergebnisse.get(f) || [])],
    zugang: () => (code ? {basis: code.basis, schluessel: code.schluessel} : null)};   // fuer andere Dienste des NAS
}());
