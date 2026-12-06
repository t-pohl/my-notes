/* --- Export-Dialog (TafelDialog): Knopf rechts neben Plus (von hier eingesetzt, damit veroeffentlichte Tafelbilder ihn
       schon durch das Austauschen der Skripte bekommen), Dialog darunter, Schleier ueber den Seiten waehrend des
       Erstellens, Weitergabe der fertigen Datei. Was es zu exportieren gibt, meldet der Wirt an (anmelden):
       knoepfe() -> [[umfang, Beschriftung als HTML]] (Tafelbild: "Alle Folien", "Nur diese Folie") und
       erstellen(umfang) -> File. Danach "Teilen ..." (iPad: Teilen-Menue mit "In Dateien sichern", Nextcloud,
       AirDrop ...), am Rechner "Speichern ..." (Speicherort waehlen) oder Herunterladen. Zwei Tipps, weil Safari das
       Teilen-Menue nur direkt nach einem Tipp oeffnet - das Erzeugen dauert zu lange dafuer.
       TafelSchrift haengt seine Zeile an die Wahl und richtet sich im Dialog ein (zeigeDialog, wahl). --- */
window.TafelDialog = (function () {
  'use strict';
  const plus = document.querySelector('.folien-neu'), bereich = document.querySelector('main.folien');
  if (!plus || !bereich) return null;
  const knopf = document.createElement('button');
  knopf.type = 'button'; knopf.className = 'folien-export';
  knopf.title = 'Als PDF exportieren (mit Stiftschrift)'; knopf.setAttribute('aria-label', 'Als PDF exportieren');
  knopf.setAttribute('aria-haspopup', 'dialog'); knopf.setAttribute('aria-expanded', 'false');
  knopf.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" ' +
    'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v11"/><path d="m7.5 8 4.5-4.5L16.5 8"/>' +
    '<path d="M8.5 11H6.5a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-6a1.5 1.5 0 0 0-1.5-1.5h-2"/></g></svg>';
  plus.after(knopf);
  const dialog = document.createElement('div');
  dialog.className = 'export-dialog'; dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-label', 'PDF exportieren');
  dialog.hidden = true;
  document.body.appendChild(dialog);
  const schleier = document.createElement('div');
  schleier.className = 'export-schleier'; schleier.hidden = true;
  document.body.appendChild(schleier);
  let laeuft = false, ergebnis = null, auftrag = null;

  const ZU = '<button type="button" class="export-zu" aria-label="Schließen" title="Schließen">✕</button>';
  function zeigeDialog(html) {
    dialog.innerHTML = '<div class="export-kopf"><strong>PDF exportieren</strong>' + ZU + '</div>' + html;
    dialog.hidden = false; knopf.setAttribute('aria-expanded', 'true');
    lage();
    const k = dialog.querySelector('.export-start, .export-weiter'); if (k) k.focus({preventScroll: true});
  }
  // Hineingezoomt (Pinch-Zoom): position: fixed haengt am Layout-Ausschnitt, der Dialog waere mitvergroessert und
  // halb draussen. Darum wie die schwebenden Werkzeuge (TafelStift, schweben): in normaler Groesse oben rechts im
  // sichtbaren Ausschnitt, gleich unter den Werkzeugen, und beim Verschieben/Zoomen mit.
  const vv = window.visualViewport;
  function lage() {
    if (dialog.hidden) return;
    const z = vv && vv.scale > 1.05 ? vv.scale : 1;
    if (z === 1) { dialog.style.left = dialog.style.top = dialog.style.right = dialog.style.transform = ''; return; }
    const k = 1 / z, gruppe = knopf.closest('.folien-werkzeuge');
    const unter = vv.offsetTop + (10 + (gruppe ? gruppe.offsetHeight : 40) + 8) * k;
    Object.assign(dialog.style, {right: 'auto', transform: `scale(${k})`, top: unter + 'px',
      left: (vv.offsetLeft + vv.width - (dialog.offsetWidth + 10) * k) + 'px'});
  }
  if (vv) { vv.addEventListener('resize', lage); vv.addEventListener('scroll', lage); }
  function wahl() {
    if (!auftrag) return;
    zeigeDialog(auftrag.knoepfe().map(([umfang, html]) =>
      `<button type="button" class="export-start" data-umfang="${umfang}">${html}</button>`).join('') +
      (window.TafelSchrift ? `<div class="export-schrift">${window.TafelSchrift.zeile()}</div>` : ''));
  }
  function schliessen() {
    if (laeuft) return;
    dialog.hidden = true; knopf.setAttribute('aria-expanded', 'false'); ergebnis = null;
  }
  const e = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  // Beschriftung passend zu weitergeben (gleiche Reihenfolge)
  const weg = datei => (window.showSaveFilePicker ? 'Speichern …'
    : navigator.canShare && navigator.canShare({files: [datei]}) ? 'Teilen …' : 'Herunterladen');
  // Schleier ueber dem Bereich der Seiten mit einer Meldung (der Wirt zeigt darunter Seite fuer Seite); null: weg
  function verdecken(text) {
    if (text === null) { schleier.hidden = true; return; }
    if (schleier.hidden) {
      const r = bereich.getBoundingClientRect();
      Object.assign(schleier.style, {left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px'});
      schleier.hidden = false;
    }
    schleier.textContent = text;
  }

  knopf.addEventListener('click', () => { if (laeuft) return; if (dialog.hidden) wahl(); else schliessen(); });
  dialog.addEventListener('click', async ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.classList.contains('export-zu')) schliessen();
    else if (b.classList.contains('export-start') && auftrag) {
      laeuft = true;
      try {
        ergebnis = await auftrag.erstellen(b.dataset.umfang);
        const text = weg(ergebnis);
        zeigeDialog(`<p class="export-datei">${e(ergebnis.name)} · ${(ergebnis.size / 1e6).toLocaleString('de-DE', {maximumFractionDigits: 1})} MB</p>` +
          `<button type="button" class="export-weiter">${text}</button>`);
      } catch (err) {
        console.error('PDF-Export fehlgeschlagen', err);
        zeigeDialog(`<p class="export-fehler">Export fehlgeschlagen: ${e(err && err.message || err)}</p>`);
      } finally { laeuft = false; schleier.hidden = true; }
    } else if (b.classList.contains('export-weiter') && ergebnis) {
      try { if (await weitergeben(ergebnis)) schliessen(); }
      catch (err) { if (err && err.name !== 'AbortError') zeigeDialog(`<p class="export-fehler">${e(err.message || err)}</p>`); }
    }
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !dialog.hidden) { ev.stopPropagation(); schliessen(); } }, true);

  // Rechner (Chrome/Edge): Speicherort waehlen; iPad/iPhone: Teilen-Menue; sonst herunterladen. -> true = erledigt
  async function weitergeben(datei) {
    if (window.showSaveFilePicker) {
      const h = await window.showSaveFilePicker({suggestedName: datei.name, types: [{description: 'PDF', accept: {'application/pdf': ['.pdf']}}]});
      const w = await h.createWritable(); await w.write(datei); await w.close();
      return true;
    }
    if (navigator.canShare && navigator.canShare({files: [datei]})) {
      // nur die Datei: ein title kaeme bei Nextcloud & Co. als zweite Datei an ("Shared item 2.txt" mit dem Titel)
      await navigator.share({files: [datei]});
      return true;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(datei); a.download = datei.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return true;
  }

  return {anmelden: a => { auftrag = a; }, zeigeDialog, wahl, schliessen, offen: () => !dialog.hidden, verdecken,
    weitergeben, dialog, e};
}());
