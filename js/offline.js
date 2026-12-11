// Offline-Modus von myNotes: meldet den Service Worker an (sw.js, Kopie aus websiten/gemeinsam), zeigt in den
// Einstellungen, was offline bereit ist, und bittet um dauerhaften Speicher (persist).
// Eigene kleine Fassung statt websiten/gemeinsam/offline.js: dort gehoeren Uebersichts-Kacheln, Tafelbild-Notizen und
// der Knopf "zur Uebersicht" (wuerde von /my-notes/ aus auf die nackte Domain springen) dazu.
// oberkante() ist eine Kopie aus websiten/gemeinsam/offline.js (ein Test vergleicht beide Funktionstexte).
const BASIS = new URL('../', import.meta.url).href;
// Cache-Name wie in sw.js: aus dem Pfad (/my-notes/ -> offline-my-notes-v1), eigener Speicher je Site derselben Domain
const SPEICHER = 'offline-' + (new URL(BASIS).pathname.split('/').filter(Boolean).join('-') || 'wurzel') + '-v1';
const LISTE = BASIS + 'offline.json', STAND = BASIS + '__offline-stand';
const app = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const statusZeile = document.querySelector('.offline-status');
const vorNeuladen = [];
let versionBeimStart = null, pilleGezeigt = false;

// Vor "Neu laden" (neue Version) aufrufen, z. B. Notizen sofort speichern; fn darf ein Promise liefern
export function beimNeuladen(fn) { vorNeuladen.push(fn); }

async function neuLaden() {
  for (const fn of vorNeuladen) { try { await fn(); } catch (e) { /* trotzdem neu laden */ } }
  location.reload();
}

if (app) oberkante();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

async function lesen(key) {
  const r = await caches.match(key, {cacheName: SPEICHER});
  return r ? r.json() : null;
}

function zeigeStatus(text, knopf) {
  if (!statusZeile) return;
  statusZeile.hidden = false;
  statusZeile.textContent = text;
  if (knopf) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'offline-aktualisieren';
    b.textContent = 'App-Dateien aktualisieren';
    b.addEventListener('click', () => {
      zeigeStatus('Offline-Speicher wird abgeglichen …');
      anWorker({typ: 'abgleichen', sofort: true});
    });
    statusZeile.append(' ', b);
  }
}

function anWorker(nachricht) {
  navigator.serviceWorker.ready.then(reg => { if (reg.active) reg.active.postMessage(nachricht); });
}

function uhrzeit(ms) {
  const d = new Date(ms), zwei = n => String(n).padStart(2, '0');
  return `${zwei(d.getDate())}.${zwei(d.getMonth() + 1)}., ${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
}

const schluessel = url => {
  const u = new URL(url, location.href);
  u.search = ''; u.hash = '';
  if (u.pathname.endsWith('/index.html')) u.pathname = u.pathname.slice(0, -'index.html'.length);
  return u.href;
};

async function statusAnzeigen(meldung) {
  if (meldung && meldung.phase === 'laedt') {
    zeigeStatus(`Offline-Speicher wird geladen … ${meldung.fertig}/${meldung.gesamt} Dateien`);
    return;
  }
  let liste, stand;
  try { [liste, stand] = await Promise.all([lesen(LISTE), lesen(STAND)]); } catch (e) { return; }
  if (!liste) {
    zeigeStatus(navigator.serviceWorker.controller || navigator.onLine === false
      ? 'Noch nicht offline gespeichert.' : 'Offline-Speicher wird eingerichtet …', true);
    return;
  }
  if (versionBeimStart === null) versionBeimStart = liste.version;
  else if (liste.version !== versionBeimStart) neueVersion();
  const cache = await caches.open(SPEICHER);
  const ok = await Promise.all(liste.dateien.map(async e => {
    const r = await cache.match(schluessel(BASIS + e.url));
    return Boolean(r && r.headers.get('x-offline-hash') === e.hash);
  }));
  const bereit = ok.filter(Boolean).length, mb = liste.dateien.reduce((s, e) => s + e.bytes, 0) / 1e6;
  let text = bereit === ok.length
    ? `✓ Offline bereit · ${mb.toLocaleString('de-DE', {maximumFractionDigits: 1})} MB`
    : `⚠ Offline erst ${bereit}/${ok.length} Dateien gespeichert`;
  if (stand) text += ` · Stand ${uhrzeit(stand.zeit)}`;
  if (meldung && meldung.phase === 'ohne-netz') text += ' · gerade kein Internet';
  zeigeStatus(text, true);
}

// Neue Fassung der App gespeichert: Hinweis mit "Neu laden" (nicht von selbst - im Editor wird vielleicht geschrieben)
function neueVersion() {
  if (pilleGezeigt) return;
  pilleGezeigt = true;
  const pille = document.createElement('div');
  pille.className = 'offline-pille';
  pille.setAttribute('role', 'status');
  pille.innerHTML = '<span>Neue Version</span><button type="button" class="offline-pille-laden">Neu laden</button>' +
    '<button type="button" class="offline-pille-zu" aria-label="Hinweis schließen">✕</button>';
  pille.querySelector('.offline-pille-laden').addEventListener('click', neuLaden);
  pille.querySelector('.offline-pille-zu').addEventListener('click', () => pille.remove());
  document.body.appendChild(pille);
}

if (!('serviceWorker' in navigator) || !('caches' in window)) {
  zeigeStatus('Offline-Modus: Dieser Browser unterstützt das nicht (oder die Seite ist nicht über HTTPS geöffnet).');
} else {
  navigator.serviceWorker.register(BASIS + 'sw.js', {scope: BASIS}).catch(() => {
    zeigeStatus('Offline-Modus konnte nicht eingerichtet werden.');
  });
  navigator.serviceWorker.addEventListener('message', event => {
    const d = event.data || {};
    if (d.typ === 'status') statusAnzeigen(d);
  });
  navigator.serviceWorker.startMessages();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') anWorker({typ: 'abgleichen'});
  });
  statusAnzeigen(null);
  anWorker({typ: 'abgleichen'});
  anWorker({typ: 'status?'});
}

// Dauerhafter Speicher und Belegung, fuer die Einstellungen. -> {dauerhaft: bool | null, belegt, frei} (Bytes)
export async function speicherStand() {
  const s = navigator.storage || {};
  const [dauerhaft, schaetzung] = await Promise.all([
    s.persisted ? s.persisted().catch(() => null) : null,
    s.estimate ? s.estimate().catch(() => null) : null]);
  return {dauerhaft, belegt: schaetzung ? schaetzung.usage : null, frei: schaetzung ? schaetzung.quota : null};
}

// Dauerhaften Speicher erbitten (nach dem ersten Import; Safari entscheidet nach eigenen Regeln). -> bool
export async function dauerhaftErbitten() {
  try { return navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; }
  catch (e) { return false; }
}

// iOS 26 legt in Home-Bildschirm-Apps einen Unschaerfe-Streifen ueber die Oberkante (siehe websiten/gemeinsam/offline.js)
function oberkante() {
  const deckend = el => {
    for (; el && el.nodeType === 1; el = el.parentElement) {
      const c = getComputedStyle(el).backgroundColor, m = c.match(/^rgba?\((.*)\)$/);
      const t = m ? m[1].split(/[\s,/]+/).filter(Boolean).map(Number) : null;
      if (t ? t.length < 4 || t[3] >= .75 : c !== 'transparent') return c;
    }
    return null;
  };
  const farbe = deckend(document.elementFromPoint(innerWidth / 2, 2)) || deckend(document.body)
    || deckend(document.documentElement) || '#f7f8fa';
  const streifen = document.createElement('div');
  streifen.className = 'app-oberkante';
  streifen.setAttribute('aria-hidden', 'true');
  streifen.style.cssText = 'position: fixed; top: 0; left: 0; right: 0; height: 11px; z-index: 2147483001; ' +
    `pointer-events: none; background-color: ${farbe}; background-clip: text; -webkit-background-clip: text; color: transparent;`;
  document.body.prepend(streifen);
}
