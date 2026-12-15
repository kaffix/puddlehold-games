# HerpDerp-Sprites

`sprites.webp` und `sprites.json` stammen aus dem HerpDerp-Satz von Feudal Siege (`ledestru/siege`, `client/assets/herpderp`, gleicher Rechteinhaber). Sie werden nicht von Hand bearbeitet, sondern erzeugt:

```bash
python3 scripts/herpderp-sprites.py            # source: ../siege/client/assets/herpderp
python3 scripts/herpderp-sprites.py /pfad/zu/herpderp   # or an explicit folder (--ss N, --format png|webp)
```

Laufende Figuren (Gegner, Held) bekommen zusätzlich die Richtungsansichten S, SE, NE und N aus Siege (`c_<art>_<ansicht>_<n>`, `h_<held>_<ansicht>_<n>`, beim Helden ist 0 das Stehbild). SW, NW und W zeigt `BoardScene` gespiegelt, fehlt eine Ansicht, nimmt sie die Seitenansicht.

Das Skript skaliert jedes Bild einmal (Lanczos) auf seine endgültige Größe auf dem Brett, mal `SS` (3), und packt alles in 4096 px breite Blätter (`sprites.webp`, ab 4096 px Höhe weiter in `sprites2.webp`; Frames dort tragen `p`) mit 224 Farben, gespeichert als verlustfreies WebP (2,6 und 0,9 MB, rund 13 % kleiner als PNG mit denselben Pixeln; `--format png` gibt es weiter). `SS` muss mit `textures.ts` übereinstimmen.

Bewusste Abweichung von HerpDerp v6 (Pixel in ganzen Vielfachen): Das Brett hat eine feste Größe (880×1200, auf dichten Bildschirmen 1,5- oder 2-fach) und wird mit Glättung auf das Fenster eingepasst (`Phaser.Scale.FIT`, `antialias`). Ganzzahlige Vielfache würden am Handy je nach Breite bis zu einem Drittel der Fläche leer lassen; die Bilder sind dafür beim Bau schon auf Brettgröße umgerechnet. Harte Kanten tragen Weg, Ufer und Sonderboden (Matsch, Eis, Geröll mit Pixelrand). Das Feuerball-Geschoss `tim_fireball` gibt es in Siege nicht mehr und liegt deshalb unter `art/herpderp-maze/`. `npm run check:sprites` prüft, dass jeder im Code genannte Frame im Atlas existiert. Zuordnung und Größen stehen oben im Skript:

| Irrgarten | HerpDerp |
|---|---|
| Bettler, Räuber, Händler, Soldat, Krieger, Ritter, Hauptmann | peasant, poacher, ablass, landsknecht, monk, raubritter, relicGuard |
| Rabe (fliegt) | rabe (eigener HerpDerp-v5-Satz in `art/herpderp-maze/`) |
| Steuereintreiber, Graf Gierig, König Hohlkopf | titheCount, papst, barbarossa |
| Zauberer, Ritter, Bannerträgerin (intern `amazone`), Kräuterfrau (intern `koch`) | nostradamus, lancelot, jeanne, hildegard |
| Bogen-, Katapult-, Netz-, Giftturm (Figur auf dem Sockel) | robin, catapult, barde, glyphosat |
| Tor, Burg (intakt / beschädigt / Ruine) | barracks, keep, keep_damaged, keep_ruin |
| Bäume, Felsen, Boden, Wasser, Weg | oak, oak2, pine, bush2, rock, boulder, tex_* |
| Geschosse (Wurfpfeil der Bannerträgerin = Pfeil) | proj_arrow, proj_orb, tim_fireball, proj_boulder, proj_vial, proj_note |
| Jäger (Wolf), Kohlenbecken, Fallgitter, Druckplatte, Erdstoß-Falle | wolf, brazier, fence, pad_shop, fx_slam |
| Keller: Säule, Geröll, Fässer, Kisten | pillar, boulder, barrels, crate |
| Turmsockel (Holz je Stufe umgefärbt) | pad_duel |
| Ufer, Palmen, Schilf | tex_edge_water_n/s/w/e, bush/bush2 (umgefärbt) |
| Effekte Ring, Giftwolke, Treffer; Blätter | fx_levelup, fx_corrosiveFog, fx_smash; proj_herb_0 |

Figuren, die Siege nicht hat, liegen als einzelne Frames mit `manifest.json` in `art/herpderp-maze/` (Rabe: Seite plus S/SE/NE/N) und gehen ebenso in den Atlas.

Status- und Markerbilder (Betäubungsstern `mark_star`, Giftblase `st_bubble` aus `pixel-sprites.py` in Siege; Heldenabzeichen und Rautenmarke `mk_badge`/`mk_diamond` aus `scripts/maze-sprites.py`) kommen aus demselben Atlas. `scripts/pixel-sprites.py` ist eine unveränderte Kopie der Siege-Datei.

Im Code gezeichnet sind nur noch Schnee-, Regen- und Staubpartikel (kein HerpDerp-Gegenstück), der Bodenschatten und die Nebel-Lichtmaske.
