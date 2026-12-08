// Bild einfuegen: Knopf, Menue, Zwischenablage, Ablegen und "Bild als neue Seite" stehen in tinte/bild.js
// (TafelBild, auch in den Tafelbildern). Hier nur die Ablage dafuer: Pixel einmal je Bild im Store "bilder"
// (SHA-256, speicher.js), in den Strichen nur die id. Als Modul laeuft es vor den tinte-Skripten (index.html).
import * as S from './speicher.js';
import './seiten.js';                 // stellt window.TafelFolien bereit

window.TafelFolien.bildAblage = {speichern: S.bildSpeichern, holen: S.bildHolen};
