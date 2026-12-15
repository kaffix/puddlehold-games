# Gaul-Klau

Horse-thief open-world game on Land I (Mumpitz). Draft and decisions:
`/mnt/project-files/entwuerfe/gaul-klau.md` (sections 16 mechanics, 17 build plan) and
`gaul-klau-grafik.md` (project files). Published at `/gaul/` (unlisted, `noindex`), no card on the
landing page yet.

## What the game holds

- Land I, 1536 × 1536 tiles (`js/world.js`, built from a seed in about 0.4 s): an island with
  beaches, a river with bridges, four lakes and noise forests; Burg (wall ring, gates, towers),
  Altstadt (cobbles, crooked lanes, squares), Marktflecken grid, tanners' quarter, harbour, eight
  villages with wells, fields and paddocks, three Hehler yards and three horse painters, dirt
  roads between them. Props and decals sit in 32-tile buckets (`eachNear`), so only the visible
  part is touched per frame.
- Rules in `js/sim.js` (no DOM, tested under node): walk, jump, climb outside stairs onto roofs,
  steal and ride horses in six coats (price by coat), wanted level 0–6 as pitchforks, guards on a
  flow field, hearts, leather vest, horseshoe lives, found weapons (slingshot, crossbow, rotten
  eggs), bread, painters (new coat, the watch loses the scent), whistle (H) for the last horse,
  jobs from notice boards (order a coat for a Hehler, fast ride to a village, egg toss on the
  watch) with a timer, 20 hidden golden horseshoes. People, guards and geese live only around
  the player.
- `js/main.js`: renderer with speed zoom, keyboard, mouse and touch input, HUD (top bar as in
  Lords and Siege, weapon, stamina, job with timer, hint, banner), map (M or the flag button,
  coloured from the mean colour of each texture and sprite), shared menu
  (`vendor/puddlehold-hud`).

## HerpDerp v6 and the deviation

Approved deviation (12.11.2026): straight top-down view like the early genre games, not
the Siege angle. Figures, horses and carts turn in 16 headings made once by
`scripts/cut-sheets.py`, not in 5 drawn directions. Kept from v6: pixel-exact zoom steps (one
art pixel = k device pixels), 30 Hz tick, walk frames by distance (`js/stride.js` from Siege),
pixel budget, hurt edge, `#atmosphere`, `ph.lang`, shared menu. Ground tiles are the Siege
`tex_*` files unchanged.

Camera: about 50 tiles across the longer side on PC (34 on phones), the bird's-eye height of
image 24 in the draft; in a gallop one zoom step further out where the screen allows it.

## Sprites (raw files)

ChatGPT sheets on magenta `#FF00FF`, painted with the original Siege sprites as the style
reference, strictly from above, in `art/raw/`:

| Sheet | Content |
|---|---|
| `figures_top.png` | horse (4 gallop frames), horse with rider, thief, guard with pitchfork, peasant (4 walk frames each), goose, ox |
| `props_top.png` | roofs (red tile, thatch, slate, dormer, two long ones), tower, market stalls, well, trough, trees, bush, flowers, barrel, crates, hay bale, fence, lantern, notice board, hay wagon, cart, coach |
| `hud_top.png` | pitchfork, coin, horse head, heart icons; puddles, wheel track, dung |

`python3 scripts/cut-sheets.py` (numpy, pillow, scipy) cuts them into `assets/sprites/<sheet>.png`
+ `.json`: blobs on the key colour, one scale per sheet, small palette, doubled with nearest
neighbour, figures and vehicles turned into 16 headings. Figures get a one art pixel ink outline
and a shadow down-right after the turn, so they read on cobbles. The thief's hood is recoloured
(plum) so he is our own figure. At zoom step 1 the 64 px ground tiles are drawn with a 2:1 box
filter instead of dropped pixels.

Small parts are pixel art from `python3 scripts/make-icons.py`, like the HUD icons of the phone
games: top bar and map icons (`assets/ui/tb_*.png`) and `assets/sprites/items_top` (pickups,
shots, splat, stair). `yard_top.png` holds the yard props strictly from above (stalls, well,
trough, barrel, crates, fence, lantern, board, woodpile, haystack and more); the oblique ones in
`props_top` are skipped. `houses_top.png` adds square and long roofs in four materials, an
L-shaped house, a dormer, a barn, a stable, a round tower, a courtyard house, a shed and a
windmill; towns build with tiles and slate, the country with thatch, shingles and timber. Horse coats are recoloured from the bay horse by `cut-sheets.py`.

## Run and test

```
cd games/gaul && python3 -m http.server 8000   # http://localhost:8000/?play=1 skips the title
node --test test/sim.test.mjs
```

Smoke test: `scripts/smoke.mjs gaul` (CI runs it via `scripts/build-game.sh gaul` and
`scripts/smoke-ci.sh gaul`).

## Not in yet

Sound and music, drivable carts, gangs, races and bets,
stud farm, ballad singer, multiplayer (see section 16 of the draft for the order).
