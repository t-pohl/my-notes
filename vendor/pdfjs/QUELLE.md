# pdf.js 6.5.438 (legacy-Build)

Zeigt in myNotes die importierten PDFs an (Seiten auf ein Canvas rendern, Vorschaubilder).
Hier abgelegt, weil die Web-App offline laufen muss und von keinem CDN abhaengen soll.

Unveraendert aus dem npm-Paket `pdfjs-dist@6.5.438`
(https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz, sha512 gegen die Registry geprueft
am 06.12.2026):

- `legacy/build/pdf.min.mjs`, `legacy/build/pdf.worker.min.mjs` (legacy: laeuft auch auf aelteren iPads)
- `cmaps/` (CJK-Schriften), `standard_fonts/` (nicht eingebettete Standardschriften), `iccs/` (Farbprofil)
- aus `wasm/`: JBIG2, OpenJPEG und QCMS samt `*_nowasm_fallback.js` und Lizenzen. Nicht uebernommen:
  `quickjs-eval.*` (fuehrt JavaScript in PDFs aus; myNotes schaltet das aus).

Lizenz: Apache-2.0, siehe `LICENSE` (Unterlizenzen in `wasm/LICENSE_*`, `standard_fonts/LICENSE_*`,
`iccs/LICENSE`).

Aktualisieren: dieselben Dateien einer neueren Version, dann die myNotes-Tests.
