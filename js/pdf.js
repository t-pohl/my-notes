// pdf.js (vendor/pdfjs, legacy-Build fuer aeltere iPads) mit allem, was es nachlaedt, aus dem eigenen Ordner:
// Worker, cMaps (asiatische Schriften), Standardschriften, wasm (JPEG 2000, JBIG2, Farbprofile), ICC-Profile.
// Keine Skripte aus dem PDF (isEvalSupported: false), keine XFA-Formulare.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';

const V = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs';
const OPTIONEN = {cMapUrl: V + 'cmaps/', cMapPacked: true, standardFontDataUrl: V + 'standard_fonts/', wasmUrl: V + 'wasm/',
  iccUrl: V + 'iccs/', isEvalSupported: false, enableXfa: false};

// PDF oeffnen (bytes: Uint8Array; pdf.js uebernimmt sie in den Worker, darum eine Kopie). -> Ladeaufgabe:
// .promise liefert das Dokument, .destroy() gibt alles frei. Mit Oeffnen-Passwort: .promise scheitert mit
// PasswordException (ohne onPassword fragt pdf.js nicht nach).
export const oeffnen = bytes => pdfjs.getDocument({data: bytes.slice(), ...OPTIONEN});

export {pdfjs};
