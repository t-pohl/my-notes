// Einstieg von myNotes: Routen (Adresse nach dem #) -> Startseite oder Editor.
//   #/                      oberste Ebene
//   #/ordner/<id>           ein Ordner
//   #/einstellungen         die Einstellungen (Seite der Startansicht, Eintrag unten in der Seitenleiste)
//   #/dok/<id>[/<seite>]    ein Dokument im Editor (Seite ab 1; ohne: die zuletzt gezeigte)
// Die tinte-Skripte (index.html, defer) laufen nach den Modulen: Editor erst nach DOMContentLoaded.
import * as Start from './start.js';
import * as Editor from './editor.js';
import {beimNeuladen} from './offline.js';
import * as Geraetecode from './geraetecode.js';
import * as Sicherung from './sicherung.js';
import * as Eingang from './eingang.js';
import './bilder.js';                 // Ablage fuer tinte/bild.js
import {bilderAufraeumen} from './speicher.js';

const bereit = new Promise(ok => addEventListener('DOMContentLoaded', ok, {once: true}));

function route() {
  const teile = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  if (teile[0] === 'ordner' && teile[1]) return {art: 'ordner', id: teile[1]};
  if (teile[0] === 'einstellungen') return {art: 'einstellungen'};
  if (teile[0] === 'dok' && teile[1]) {
    const n = parseInt(teile[2], 10);
    return {art: 'dok', id: teile[1], seite: n > 0 ? n - 1 : undefined};
  }
  return {art: 'ordner', id: null};
}

let lauf = 0;
async function folgen() {
  const meine = ++lauf;
  await bereit;
  const r = route();
  if (r.art === 'dok') {
    if (await Editor.zeigen(r.id, r.seite) || meine !== lauf) return;
    history.replaceState(null, '', '#/');
    r.id = null;
    Start.melden('Dieses Dokument gibt es nicht mehr.', true);
  }
  await Editor.ausblenden();
  if (meine !== lauf) return;
  if (r.art === 'einstellungen') await Start.einstellungenZeigen();
  else await Start.zeigen(r.id);
}

// Tasten der Werkzeuge (S Stift, L Laser, M Textmarker) gelten nur im Editor
addEventListener('keydown', e => {
  if (!Editor.sichtbar() && /^[slm]$/i.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) e.stopImmediatePropagation();
}, true);

bereit.then(() => {
  Editor.start(ordner => { location.hash = Start.ordnerHref(ordner); });
  Geraetecode.start();
  Sicherung.start();
  Eingang.start();
});
// Bilder, die keine Notiz mehr braucht: nur beim Start (dann gibt es keinen Rueckgaengig-Verlauf, der sie zurueckholt)
bilderAufraeumen().catch(err => console.warn('myNotes: Bilder nicht aufgeraeumt', err));
beimNeuladen(() => Editor.sichern());
addEventListener('hashchange', () => { Start.melden(''); folgen(); });
addEventListener('pageshow', ev => { if (ev.persisted) folgen(); });
folgen().catch(err => Start.melden(`Die Ablage lässt sich nicht öffnen: ${err.message || err}`, true));
