# Raw art sheets

Generated HerpDerp sheets (ChatGPT, magenta `#FF00FF` background), kept as the source for
`client/assets/herpderp`. Prompts: `art/sheets/AUDIT.md` in the Lords repo (items S2, S3).

Cut with `npm run sprites:sheets` (`scripts/sheet-import.py --all`; one sheet:
`python3 scripts/sheet-import.py chicken --preview /tmp/p.png`), then `npm run atlas`.

- `siege_props.png`: shop, cave, stonecircle, oak, pine (left to right), each scaled to the
  width of the sprite it replaced, anchored bottom centre.
- Unit sheets (`chicken`, `goose`, `battlechicken`, `angrygoose`, `blackknight`, `barbarossa`,
  `johann`): 6 rows x 12 frames: side idle1-4 walk1-8; attack1-6 hit1-2 dead1-4; then the
  `s`, `se`, `ne`, `n` views, each idle1-4 walk1-8. Scaled by painted area against a reference
  sprite (see `SHEETS` in the script). `<key>_idle` copies idle1, `_special1-4` copy attack1-4.
- `blackknight_p1.png` (no arms) and `blackknight_p2.png` (torso and helmet, hopping): the boss
  phases, cut to `blackKnight_<frame>_p1` / `_p2` (same names as the base plus the suffix, incl.
  `_idle` and `_special1-4`). They use the pixel scale of `blackknight.png` (`scale_of`), so the
  figure keeps its height in every phase. Small loose pieces over a figure (anger mark, steam)
  are attached to it.
- `oxram_diag.png`: `oxram_se_*` (row 1) and `oxram_ne_*` (row 2), idle1-4 walk1-8, scaled by
  painted height against `oxram_s_idle1`.

Figures are found as connected blobs on the key colour; touching neighbours are separated by
erosion, rows by the largest vertical gaps. A row with the wrong frame count aborts the cut.

## funnyderpy/ (not loaded)

An experimental second style, dropped 2026-10-22 (HerpDerp stays the only set; the game loads
only `client/assets/herpderp`). The sheets and the import stay for reference. Sheets of the
funnyderpy style (same magenta key, cleaner pixel grid), listed in
`../funnyderpy.json` and cut with `npm run sprites:funnyderpy` (`scripts/funnyderpy-import.py`)
into `client/assets/funnyderpy`, once per zoom step (`<key>.png` for zoom 2, `<key>@1.png`,
`<key>@0.5.png`). Layouts: `unit` (6 x 12 rows as above, the default for an unlisted sheet
named `<key>.png` or `<key>_*.png`), `diag` (se, ne rows), `views` (side, front, back idle:
`<key>_idle1`, `<key>_s_idle1`, `<key>_n_idle1`), `props` (objects left to right with
their keys) and `sideset` (a hero as `<key>-idle-walk.png`: idle 4 + walk 8 or more,
`<key>-attack-cast.png`: attack 6 + cast 6, `<key>-hit-dead.png`: hit 2 + stumble, dead 4;
every row scaled by its own body height, loose pieces joined to the nearest figure, a
missile beside the attack frames dropped) and `creepset` (the same with two files,
`<key>-idle-walk.png` and `<key>-attack-dead.png`: attack 6; hit 2 + stumble, dead 2 to 3). Sizes follow the HerpDerp sprite of the same key (height for units, width and
ground point for props), so both styles play identically.
