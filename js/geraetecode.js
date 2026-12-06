// Einstellungen der Startseite: Geraete-Code fuer die Handschrift-Erkennung (TafelSchrift, tinte/schrift.js) und
// die NAS-Sicherung (sicherung.js). Derselbe Code wie im Export-Dialog und in den Tafelbildern (localStorage
// 'tafelbild-handschrift' des Origins; die Home-Bildschirm-App hat ihren eigenen Speicher). Der Code selbst wird nie
// angezeigt. Den Server fragt erst das Aufklappen, nicht jeder Besuch der Startseite.
import * as Sicherung from './sicherung.js';

const ZUSTAND = {ok: 'verbunden', bereit: 'Erkennung startet noch', aus: 'Server nicht erreichbar',
  falsch: 'Code gilt nicht mehr', keiner: 'nicht eingerichtet'};

// Einmal nach DOMContentLoaded (app.js): die tinte-Skripte laufen nach den Modulen
export function start() {
  const S = window.TafelSchrift, box = document.querySelector('.geraete-code');
  if (!S || !box) return;
  const $ = s => box.querySelector(s);
  const zustand = $('.code-zustand'), feld = $('.code-feld'), meldung = $('.code-meldung');
  const speichern = $('.code-speichern'), entfernen = $('.code-entfernen');
  const sicherung = $('.sicherung-stand'), sicherungFehler = $('.sicherung-fehler');
  const melden = text => { meldung.hidden = !text; meldung.textContent = text || ''; };
  function zeigen(z) {                                   // z: Zustand vom Server oder null (nur: eingerichtet?)
    zustand.textContent = ZUSTAND[z] || (S.eingerichtet() ? 'eingerichtet' : ZUSTAND.keiner);
    zustand.dataset.zustand = z || '';
    entfernen.hidden = !S.eingerichtet();
  }
  let lauf = 0;
  async function pruefen() {
    const meiner = ++lauf;
    zeigen(null);
    if (!S.eingerichtet()) return;
    zustand.textContent = 'prüfe …';
    const z = await S.pruefen();
    if (meiner === lauf) zeigen(z);
  }
  async function sicherungZeigen() {
    const u = await Sicherung.ueberblick();
    sicherung.hidden = !u.eingerichtet;
    sicherungFehler.hidden = !u.eingerichtet || !u.fehler;
    if (!u.eingerichtet) return;
    sicherung.textContent = [u.laeuft ? 'Sicherung aufs NAS läuft …'
      : u.offen ? `Sicherung aufs NAS: ${u.offen} ${u.offen === 1 ? 'Dokument' : 'Dokumente'} ausstehend`
        : 'Sicherung aufs NAS: alles gesichert', u.zuletzt && `zuletzt ${Sicherung.zeitText(u.zuletzt)}`]
      .filter(Boolean).join(' · ');
    sicherungFehler.textContent = u.fehler ? `Zuletzt ging etwas schief: ${u.fehler} Neuer Versuch folgt.` : '';
  }
  const sicherungAuffrischen = () => { if (box.open) sicherungZeigen().catch(() => {}); };
  document.addEventListener('mynotes-sicherung', sicherungAuffrischen);
  document.addEventListener('tafel-geraetecode', sicherungAuffrischen);
  box.addEventListener('toggle', () => { if (box.open) { pruefen(); sicherungZeigen().catch(() => {}); } });
  speichern.addEventListener('click', async () => {
    melden('');
    speichern.disabled = true; speichern.textContent = 'Prüfe …';
    try {
      const z = await S.setzen(feld.value);
      if (z === 'ungueltig' || z === 'falsch') { melden(S.MELDUNG[z]); return; }
      feld.value = '';
      lauf++;
      zeigen(z);
    } finally { speichern.disabled = false; speichern.textContent = 'Speichern'; }
  });
  entfernen.addEventListener('click', async () => { await S.setzen(null); melden(''); lauf++; zeigen('keiner'); });
  zeigen(null);
}
