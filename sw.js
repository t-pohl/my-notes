/* Offline-Modus der Sammlung: speichert alle Seiten aus offline.json auf dem Geraet.
 * Gemeinsame Datei aller Websiten (websiten-info, websiten-mathe). Quelle: Repo schule, websiten/gemeinsam/.
 * `websiten bauen` kopiert sie unveraendert in jede Site; nie im Site-Repo aendern (`websiten pruefen` meldet das).
 *
 * - Seiten kommen immer zuerst aus dem Speicher (sofort, egal wie das WLAN ist).
 * - Abgleich: offline.json am HTTP-Cache vorbei holen, geaenderte Dateien laden, SHA-256 nachrechnen,
 *   nur vollstaendige Dateien speichern, Veraltetes entfernen. Laeuft beim Aktivieren, bei Seitenaufrufen
 *   (hoechstens einmal pro Minute) und auf Bitte einer Seite ({typ: 'abgleichen'}).
 * - Meldungen an die Seiten: {typ: 'status', ...} und {typ: 'neue-version', url}.
 * offline.json erzeugt `websiten bauen`.
 */
'use strict';

const BASIS = new URL('./', self.registration.scope).href;
// Speicher je Site: alle Sites liegen auf derselben Domain (t-pohl.github.io) und teilen sich den Cache-Speicher;
// der Abgleich loescht, was nicht in der eigenen offline.json steht - mit gemeinsamem Namen loeschte jede Site die andere.
const SPEICHER = 'offline-' + (new URL(BASIS).pathname.split('/').filter(Boolean).join('-') || 'wurzel') + '-v1';
const LISTE = BASIS + 'offline.json';
const STAND = BASIS + '__offline-stand';
const PAUSE_MS = 60 * 1000;
const ZEITLIMIT_MS = 30 * 1000;
const GLEICHZEITIG = 2;

let laufend = null;
let letzterAbgleich = 0;
let letzterStatus = null;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim().then(() => abgleichen(true)));
});

self.addEventListener('message', event => {
  const d = event.data || {};
  if (d.typ === 'abgleichen') {
    event.waitUntil(abgleichen(Boolean(d.sofort)));
  } else if (d.typ === 'status?' && letzterStatus && event.source) {
    event.source.postMessage(letzterStatus);
  }
});

/* ---------------------------------------------------------------- Adressen */

/* Schluessel im Speicher: ohne ?... und #..., ".../index.html" wird zu ".../". */
function schluessel(url) {
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  if (u.pathname.endsWith('/index.html')) u.pathname = u.pathname.slice(0, -'index.html'.length);
  return u.href;
}

function zustaendig(url) {
  return url.startsWith(BASIS) && url !== LISTE && !url.startsWith(BASIS + 'sw.js');
}

/* ---------------------------------------------------------------- Ausliefern */

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const key = schluessel(req.url);
  if (!zustaendig(key)) return;
  const seite = req.mode === 'navigate';
  if (seite && Date.now() - letzterAbgleich > PAUSE_MS) event.waitUntil(abgleichen(false));
  event.respondWith(ausliefern(req, key, seite));
});

async function ausliefern(req, key, seite) {
  const cache = await caches.open(SPEICHER);
  const treffer = await cache.match(key);
  if (treffer) return treffer;
  // ".../seite" ohne Schraegstrich: wie GitHub Pages auf ".../seite/" umleiten (relative Links!)
  const letzter = new URL(key).pathname.split('/').pop();
  if (seite && letzter && !letzter.includes('.') && await cache.match(key + '/')) {
    return Response.redirect(key + '/', 301);
  }
  try {
    return await fetch(req);
  } catch (fehler) {
    if (seite) return await ersatzseite();
    return Response.error();
  }
}

/* Name der Sammlung (z. B. "Informatik") aus dem gespeicherten Manifest; so bleibt diese Datei fuer alle Sites gleich */
async function sammlungName() {
  try {
    const r = await caches.match(BASIS + 'manifest.webmanifest', {cacheName: SPEICHER});
    if (r) return (await r.json()).short_name || '';
  } catch (fehler) { /* ohne Manifest: kein Name */ }
  return '';
}

function ohneHtml(t) {
  return String(t).replace(/[&<>"]/g, z => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[z]);
}

async function ersatzseite() {
  const name = ohneHtml(await sammlungName());
  const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Noch nicht offline gespeichert</title>
<style>
body { font-family: 'Segoe UI', system-ui, sans-serif; background: #f7f8fa; color: #1a1a2e; margin: 0; }
header { background: #1b1f24; color: #fff; padding: .8rem 2rem; font-weight: 800; font-size: 1.35rem; }
header span { color: #4fe0dc; }
main { max-width: 40rem; margin: 3rem auto; padding: 0 1.5rem; line-height: 1.6; }
a { display: inline-block; margin-top: 1rem; background: #135e66; color: #fff; padding: .6rem 1.2rem;
    border-radius: 999px; text-decoration: none; font-weight: 700; }
</style></head>
<body><header>${name}<span>.</span></header>
<main><h1>Keine Verbindung</h1>
<p>Diese Seite ist auf diesem Gerät noch nicht offline gespeichert, und gerade gibt es kein Internet.</p>
<p>Sobald wieder Internet da ist, wird sie beim nächsten Öffnen der Startseite automatisch gespeichert.</p>
<a href="${BASIS}">Zur Startseite</a></main></body></html>`;
  return new Response(html, {status: 503, headers: {'Content-Type': 'text/html; charset=utf-8'}});
}

/* ---------------------------------------------------------------- Abgleich */

function abgleichen(sofort) {
  if (laufend) return laufend;
  if (!sofort && Date.now() - letzterAbgleich < PAUSE_MS) return Promise.resolve();
  letzterAbgleich = Date.now();
  laufend = abgleichDurchfuehren().catch(() => {}).finally(() => { laufend = null; });
  return laufend;
}

async function melden(nachricht) {
  if (nachricht.typ === 'status') letzterStatus = nachricht;
  const fenster = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  for (const f of fenster) f.postMessage(nachricht);
}

async function holen(url, optionen = {}) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), ZEITLIMIT_MS);
  try {
    const antwort = await fetch(url, Object.assign({signal: abbruch.signal}, optionen));
    if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    const daten = await antwort.arrayBuffer();
    return {antwort, daten};
  } finally {
    clearTimeout(uhr);
  }
}

async function sha(daten) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

async function gespeicherterHash(cache, key) {
  const r = await cache.match(key);
  return r ? r.headers.get('x-offline-hash') : null;
}

async function abgleichDurchfuehren() {
  const cache = await caches.open(SPEICHER);
  let liste;
  try {
    const {daten} = await holen(LISTE, {cache: 'no-store'});
    liste = JSON.parse(new TextDecoder().decode(daten));
  } catch (fehler) {
    await melden({typ: 'status', phase: 'ohne-netz'});
    return;
  }
  const eintraege = liste.dateien.map(e => Object.assign({key: schluessel(BASIS + e.url)}, e));
  const offen = [];
  for (const e of eintraege) {
    if (await gespeicherterHash(cache, e.key) !== e.hash) offen.push(e);
  }
  const gesamt = eintraege.length;
  let fertig = gesamt - offen.length;
  let fehler = 0;
  const geaendert = [];
  await melden({typ: 'status', phase: offen.length ? 'laedt' : 'fertig', fertig, gesamt});

  const warteschlange = offen.slice();
  async function arbeiter() {
    while (warteschlange.length) {
      const e = warteschlange.shift();
      try {
        const {antwort, daten} = await holen(BASIS + e.url, {cache: 'reload'});
        if (await sha(daten) !== e.hash) throw new Error('Hash passt nicht (unvollständig oder veraltet)');
        const alt = await gespeicherterHash(cache, e.key);
        await cache.put(e.key, new Response(daten, {headers: {
          'Content-Type': antwort.headers.get('Content-Type') || 'application/octet-stream',
          'x-offline-hash': e.hash,
        }}));
        if (alt) geaendert.push(e.key);
        fertig++;
      } catch (err) {
        fehler++;
      }
      await melden({typ: 'status', phase: 'laedt', fertig, gesamt});
    }
  }
  await Promise.all(Array.from({length: GLEICHZEITIG}, arbeiter));

  // Was nicht mehr in der Liste steht, entfernen
  const bekannt = new Set(eintraege.map(e => e.key));
  bekannt.add(LISTE);
  bekannt.add(STAND);
  for (const anfrage of await cache.keys()) {
    if (!bekannt.has(anfrage.url)) await cache.delete(anfrage);
  }

  const json = {'Content-Type': 'application/json'};
  await cache.put(LISTE, new Response(JSON.stringify(liste), {headers: json}));
  const stand = {zeit: Date.now(), version: liste.version, fertig, gesamt, fehler};
  await cache.put(STAND, new Response(JSON.stringify(stand), {headers: json}));

  for (const key of geaendert) await melden({typ: 'neue-version', url: key});
  await melden(Object.assign({typ: 'status', phase: fehler ? 'unvollstaendig' : 'fertig'}, stand));
}
