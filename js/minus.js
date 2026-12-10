// Minus-Knopf von myNotes (nur hier, nicht in den Tafelbildern): rechts neben Plus, vor dem Export-Knopf. Ein Tipp
// oeffnet darunter eine Rueckfrage "Seite 3 von 7 löschen?" mit "Abbrechen" und "Löschen"; erst "Löschen" nimmt die
// aktuelle Seite samt ihren Notizen aus dem Dokument (editor.js). Die einzige Seite eines Dokuments laesst sich nicht
// loeschen (Knopf grau). Schliesst bei einem Tipp daneben, mit Esc, bei jedem Seitenwechsel und nach der Wahl.
// Liegt wie das Plus-Menue (tinte/plus.js) in .folien-werkzeuge (schwebt gezoomt mit), Aussehen in app.css.
// Erst nach DOMContentLoaded einrichten: tinte/dialog.js setzt den Export-Knopf direkt hinter Plus, Minus kommt
// danach dazwischen.
const TITEL = 'Diese Seite löschen', NUR_EINE = 'Die einzige Seite lässt sich nicht löschen';

// loeschen(): die aktuelle Seite loeschen (nach "Löschen"). -> {zu}: Rueckfrage schliessen (Editor ausgeblendet)
export function einrichten(loeschen) {
  const plus = document.querySelector('.folien-neu'), werkzeuge = plus && plus.closest('.folien-werkzeuge');
  const F = window.TafelFolien;
  if (!plus || !werkzeuge || !F) return {zu() {}};
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'folien-minus';
  knopf.setAttribute('aria-label', TITEL);
  knopf.setAttribute('aria-haspopup', 'dialog');
  knopf.setAttribute('aria-expanded', 'false');
  knopf.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 12h14" fill="none" ' +
    'stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  plus.after(knopf);

  const menue = document.createElement('div');
  menue.className = 'minus-menue';
  menue.hidden = true;
  menue.setAttribute('role', 'alertdialog');
  menue.setAttribute('aria-label', 'Seite löschen');
  menue.innerHTML = '<p class="minus-frage"></p><p class="minus-hinweis">Mit allen Notizen darauf. ' +
    'Rückgängig geht nicht.</p><div class="minus-knoepfe"><button type="button" class="minus-abbrechen">Abbrechen</button>' +
    '<button type="button" class="minus-loeschen">Löschen</button></div>';
  werkzeuge.appendChild(menue);
  const frage = menue.querySelector('.minus-frage');

  // Grau, solange das Dokument nur eine Seite hat
  function abgleichen() {
    const eine = F.anzahl() < 2;
    knopf.disabled = eine;
    knopf.title = eine ? NUR_EINE : TITEL;
  }

  function auf(fokus) {
    if (F.anzahl() < 2) return;
    frage.textContent = `Seite ${F.aktuell() + 1} von ${F.anzahl()} löschen?`;
    menue.hidden = false;
    // unter dem Minus-Knopf, rechts buendig mit ihm, nie links aus der Leiste (offsetLeft gilt auch gezoomt/schwebend)
    const rechts = knopf.offsetLeft + knopf.offsetWidth;
    menue.style.left = Math.max(0, rechts - menue.offsetWidth) + 'px';
    menue.style.top = knopf.offsetTop + knopf.offsetHeight + 6 + 'px';
    knopf.setAttribute('aria-expanded', 'true');
    knopf.classList.add('offen');
    if (fokus) menue.querySelector('.minus-abbrechen').focus();
  }
  function zu(fokus) {
    if (menue.hidden) return;
    menue.hidden = true;
    knopf.setAttribute('aria-expanded', 'false');
    knopf.classList.remove('offen');
    if (fokus) knopf.focus();
  }

  knopf.addEventListener('click', e => {
    if (!menue.hidden) { zu(false); return; }
    if (window.TafelPlus) window.TafelPlus.zu();
    auf(e.detail === 0);
  });
  menue.addEventListener('click', e => {
    if (e.target.closest('.minus-abbrechen')) zu(e.detail === 0);
    else if (e.target.closest('.minus-loeschen')) { zu(false); loeschen(); }
  });
  // Tipp daneben schliesst (capture: auch auf der Stift-Flaeche, die den Tipp sonst schluckt)
  document.addEventListener('pointerdown', e => {
    if (!menue.hidden && !menue.contains(e.target) && !knopf.contains(e.target)) zu(false);
  }, true);
  document.addEventListener('keydown', e => {
    if (menue.hidden || e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    zu(true);
  }, true);
  // Seitenwechsel (auch nach Plus und nach dem Loeschen): Rueckfrage zu, grau oder nicht
  document.addEventListener('tafel-folie', () => { zu(false); abgleichen(); });
  abgleichen();
  return {zu: () => zu(false)};
}
