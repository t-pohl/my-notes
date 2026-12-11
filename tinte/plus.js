/* --- Plus-Knopf (TafelPlus): Ein Tipp oeffnet ein kleines Menue unter dem Knopf mit "Hochformat" und "Querformat"
       (darunter haengt bild.js "Bild als neue Seite" an);
       die Wahl fuegt nach der aktuellen Seite eine karierte Seite in diesem Format ein (TafelFolien.einfuegen({format})).
       Tafelbild: tmp-Folie (quer: Seiten so hoch wie der Folienbereich, hoch: A4 hoch ueber die Breite);
       myNotes: Plus-Seite A4 quer oder hoch. Schliesst bei einem Tipp daneben, mit Esc und nach der Wahl.
       Das Menue liegt in .folien-werkzeuge (schwebt gezoomt mit) und ueber der Laser-Flaeche. --- */
(function () {
  'use strict';
  const plus = document.querySelector('.folien-neu'), werkzeuge = plus && plus.closest('.folien-werkzeuge');
  if (!plus || !werkzeuge || !window.TafelFolien) return;
  const SEITE = (w, h) => `<svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><rect x="${14 - w / 2}" ` +
    `y="${14 - h / 2}" width="${w}" height="${h}" rx="1.5" fill="#fff" stroke="currentColor" stroke-width="1.8"/>` +
    `<path d="M${14 - w / 2} 14h${w}M14 ${14 - h / 2}v${h}" stroke="#9fb6c4" stroke-width="1"/></svg>`;
  const FORMATE = [['hoch', 'Hochformat', SEITE(17, 24)], ['quer', 'Querformat', SEITE(24, 17)]];
  const menue = document.createElement('div');
  menue.className = 'plus-menue'; menue.hidden = true;
  menue.setAttribute('role', 'menu'); menue.setAttribute('aria-label', plus.getAttribute('aria-label') || 'Neue Seite');
  menue.innerHTML = FORMATE.map(([f, name, bild]) =>
    `<button type="button" role="menuitem" data-format="${f}">${bild}<span>${name}</span></button>`).join('');
  werkzeuge.appendChild(menue);
  plus.setAttribute('aria-haspopup', 'menu');
  plus.setAttribute('aria-expanded', 'false');
  const knoepfe = () => [...menue.querySelectorAll('[role=menuitem]')];

  function auf(fokus) {
    menue.hidden = false;
    // unter dem Plus-Knopf, rechts buendig mit ihm (Lage in der Leiste: offsetLeft gilt auch gezoomt/schwebend)
    const rechts = plus.offsetLeft + plus.offsetWidth;
    menue.style.left = Math.max(0, rechts - menue.offsetWidth) + 'px';
    menue.style.top = plus.offsetTop + plus.offsetHeight + 6 + 'px';
    plus.setAttribute('aria-expanded', 'true');
    plus.classList.add('offen');
    if (fokus) knoepfe()[0].focus();
  }
  function zu(fokus) {
    if (menue.hidden) return;
    menue.hidden = true;
    plus.setAttribute('aria-expanded', 'false');
    plus.classList.remove('offen');
    if (fokus) plus.focus();
  }
  plus.addEventListener('click', e => (menue.hidden ? auf(e.detail === 0) : zu(false)));
  menue.addEventListener('click', e => {
    const k = e.target.closest('[data-format]');
    if (!k) return;
    zu(false);
    window.TafelFolien.einfuegen({format: k.dataset.format});
  });
  // Tipp daneben schliesst (capture: auch auf der Stift- oder Laser-Flaeche, die den Tipp sonst schluckt)
  document.addEventListener('pointerdown', e => {
    if (!menue.hidden && !menue.contains(e.target) && !plus.contains(e.target)) zu(false);
  }, true);
  document.addEventListener('keydown', e => {
    if (menue.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zu(true); return; }
    const k = knoepfe(), i = k.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      k[(i + (e.key === 'ArrowDown' ? 1 : k.length - 1)) % k.length].focus();
    }
  }, true);
  document.addEventListener('tafel-folie', () => zu(false));
  window.TafelPlus = {offen: () => !menue.hidden, auf: () => auf(false), zu: () => zu(false)};
}());
