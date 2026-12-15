# HerpDerp sprite set

Cut from the "HerpDerp" sheets (cartoony doodle style, dark outlines, no ground shadows) with
`scripts/frame-cut.py <sheet-2x.png> <frames.json> <spec.json> client/assets/herpderp`.
Newer sheets (art/sheets/raw) are cut with `npm run sprites:sheets` (scripts/sheet-import.py).
It is the only sprite set; keys missing here are drawn procedurally (`npm run check` lists them).
The sprites are 2x; `npm run sprites:lod` (scripts/lod.py, build output) rasterises each one for
zoom 1 (`<key>@1.png`: hard alpha, 48-colour palette, inked silhouette) so the figures stay crisp
instead of being smoothed down by the browser; `npm run atlas` packs both into lossless WebP sheets.

## Interface (ui/)

The HerpDerp skin (`client/css/herpderp.css`) is flat brown with gold ornaments only in the
corners: `panel.png` is a 96 px 9-slice (36 px corners) drawn by `scripts/ui-panel.py`, used on
tall panels (menu, bottom bar, quest log); strip-shaped bars stay plain CSS. `parchment.png`
(plaques) and `slot.png` (8 px) come from the HUD sheet. Bars and buttons are pure CSS.
`fonts/Jersey10.ttf` and `fonts/Micro5.ttf` (OFL, licences next to them) are the skin's fonts; both are
grid-drawn, so the skin uses only their design sizes (56/3 px and 11 px) and never bold or italic.
