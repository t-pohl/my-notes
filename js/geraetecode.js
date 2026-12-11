// Einstellungen der Startseite: Geraete-Code fuer die Handschrift-Erkennung (TafelSchrift, tinte/schrift.js), die
// NAS-Sicherung (sicherung.js) und die Lieferungen von stundenVorbereiten (eingang.js: Schalter "empfangen"). Derselbe Code wie im Export-Dialog und in den Tafelbildern (localStorage
// 'tafelbild-handschrift' des Origins; die Home-Bildschirm-App hat ihren eigenen Speicher). Der Code selbst wird nie
// angezeigt. Den Server fragt erst das Aufklappen, nicht jeder Besuch der Startseite. "Vorbereitung syncen" (nur auf dem
// empfangenden Geraet) holt die Lieferungen sofort und zeigt darunter, was dabei herauskam.
import * as Sicherung from './sicherung.js';
import * as Eingang from './eingang.js';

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

  // Lieferungen von stundenVorbereiten: nur mit Code und einem NAS, das sie kennt
  const eingangWahl = $('.eingang-wahl'), eingangSchalter = $('.eingang-schalter'), eingangStand = $('.eingang-stand');
  const eingangKnoepfe = $('.eingang-knoepfe'), eingangJetzt = $('.eingang-jetzt'), eingangErgebnis = $('.eingang-ergebnis');
  let eingangFehler = '';
  const ergebnisZeigen = e => {                          // e: {text, fehler} von Eingang.jetzt() oder null
    eingangErgebnis.hidden = !e;
    eingangErgebnis.textContent = e ? e.text : '';
    eingangErgebnis.toggleAttribute('data-fehler', Boolean(e && e.fehler));
  };
  async function eingangZeigen(fragen = false) {
    const u = await Eingang.ueberblick({fragen});
    if (!u.eingerichtet) { eingangWahl.hidden = eingangStand.hidden = eingangKnoepfe.hidden = true; return; }
    if (fragen) eingangWahl.dataset.unterstuetzt = u.unterstuetzt === false ? 'nein' : 'ja';
    eingangWahl.hidden = eingangWahl.dataset.unterstuetzt === 'nein';
    eingangSchalter.checked = u.empfaenger === 'this';
    eingangKnoepfe.hidden = eingangWahl.hidden || u.empfaenger !== 'this';
    const ergebnisDa = !eingangErgebnis.hidden;          // ein frisches Ergebnis nennt den Fehler schon selbst
    const text = eingangFehler || (eingangWahl.hidden ? '' : [
      {this: 'Dieses Gerät empfängt die Lieferungen.', other: 'Ein anderes Gerät empfängt die Lieferungen; einschalten holt sie hierher.',
        none: 'Kein Gerät empfängt die Lieferungen.'}[u.empfaenger] || '',
      u.empfaenger === 'this' && u.zuletzt && `Zuletzt angekommen: ${Sicherung.zeitText(u.zuletzt)}.`,
      u.empfaenger === 'this' && u.fehler && !ergebnisDa && `Zuletzt ging etwas schief: ${u.fehler}`]
      .filter(Boolean).join(' '));
    eingangStand.hidden = !text;
    eingangStand.textContent = text;
    eingangStand.toggleAttribute('data-fehler',
      Boolean(eingangFehler || (u.empfaenger === 'this' && u.fehler && !ergebnisDa)));
  }
  const eingangAuffrischen = () => { if (box.open) eingangZeigen().catch(() => {}); };
  document.addEventListener('mynotes-eingang', eingangAuffrischen);
  document.addEventListener('tafel-geraetecode', () => { if (box.open) eingangZeigen(true).catch(() => {}); });
  eingangSchalter.addEventListener('change', async () => {
    eingangSchalter.disabled = true;
    try { eingangFehler = await Eingang.empfangen(eingangSchalter.checked); }
    finally { eingangSchalter.disabled = false; }
    ergebnisZeigen(null);
    await eingangZeigen();
  });
  eingangJetzt.addEventListener('click', async () => {
    eingangJetzt.disabled = true; eingangJetzt.textContent = 'Synce …';
    ergebnisZeigen(null);
    let e;
    try { e = await Eingang.jetzt(); }
    catch (err) { e = {text: String((err && err.message) || err), fehler: true}; }
    finally { eingangJetzt.disabled = false; eingangJetzt.textContent = 'Vorbereitung syncen'; }
    ergebnisZeigen(e);
    await eingangZeigen().catch(() => {});
  });

  box.addEventListener('toggle', () => {
    if (!box.open) return;
    pruefen();
    sicherungZeigen().catch(() => {});
    eingangFehler = '';
    ergebnisZeigen(null);
    eingangZeigen(true).catch(() => {});
  });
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
