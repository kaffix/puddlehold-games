# Audit art sheets (L11, L12, S2, S3)

Same workflow as PROMPTS.md: one fresh ChatGPT chat per sheet, upload the listed images, paste the
text, save the result as `raw/<key>.png` (full-resolution PNG). `look_*.png` show the current
in-game sprite; they are the character/style source, the `ref_*`/`raw/*` sheet gives the grid.

Common rules for every sheet (append to each prompt):

```
Cartoony "HerpDerp" pixel art exactly like the reference: chunky visible pixels, THICK dark brown-black outline (3-4 px), big round googly eyes on characters, 3-tone cel shading, light from the top left, slightly grainy texture. Flat solid magenta background (#FF00FF) everywhere. No shadows, no ground plate, no text, no labels, no grid lines. Objects must not touch or overlap.
```

## Buildings and props

### kd_buildings (L11 + S2) — upload `raw/or_buildings.png` and `ref/look_kingdom.png`
Five buildings of the Christian Kingdom, drawn in the style, isometric angle and relative size of the first image (thick outlines like there, NOT the thin clean lines of the second image), left to right: main hall = a small stone castle with blue cone roofs (4x4 tiles), farm house with red tile roof (2x2), barracks with red roof and timber frame (3x3), workshop = carpenter's shed with a big saw, beams and a half-built cart (3x3), watch tower = round stone tower with wooden hoarding and a blue cone roof (2x2). Every building carries at least one red or blue banner with a gold LATIN cross (long lower arm, crossbar high). Good-natured humor in the details.

### kd_keep_states (S2) — upload `raw/kd_buildings.png` (the sheet above)
The castle (main hall, leftmost building of the attached sheet) three times, left to right: intact, damaged (holes in walls, a broken roof, smoke-free), ruin (collapsed towers, rubble). Same size and angle for all three.

### siege_props (S2) — upload `raw/or_buildings.png` and `ref/look_siege_env.png`
Redraw the objects of the second image in the thick-outline style of the first image, same order, left to right: village shop with striped awning and coin sign, cave entrance in grey rocks with bones, stone circle with a round altar stone, broad oak tree, pine tree. Keep their shapes and colours, only change line weight, shading and texture to match the first image.

## Units (6-row grid like PROMPTS.md STYLE)

For these sheets paste the STYLE block from PROMPTS.md, then the character text.

### kd_siege_diag (L12) — upload `ref/ref_catapult.png`
Instead of the full grid draw only TWO rows of the SAME catapult with the same green-hat gunner: row 1 facing down-right (south-east): idle 4 + walk 8; row 2 seen from behind, three-quarter up-right (north-east): idle 4 + walk 8. Same size as the reference.

### oxram_diag (S3) — upload `ref/ref_catapult.png` and `ref/look_oxram_catapult.png`
Same two-row layout as kd_siege_diag, but the vehicle is the ox-drawn battering ram from the second image (first three figures there).

### chicken (S3) — upload `ref/ref_peasant.png` and `ref/look_chicken_goose.png`
Character: the plain farmyard chicken (first figure of the second image). Full 6-row grid. Attack row: pecking.

### goose (S3) — upload `ref/ref_peasant.png` and `ref/look_chicken_goose.png`
Character: the plain grey-white goose (second figure). Full 6-row grid. Attack row: hissing with wings spread.

### battlechicken (S2) — upload `ref/ref_peasant.png` and `ref/look_chicken_goose.png`
Character: the battle chicken (third figure), redrawn with thick outlines. Full 6-row grid. Attack: flying kick.

### angrygoose (S2) — upload `ref/ref_peasant.png` and `ref/look_chicken_goose.png`
Character: the angry goose (fourth figure), redrawn with thick outlines. Full 6-row grid. Attack: neck lunge.

### blackknight (S2) — upload `ref/ref_raubritter.png` and `ref/look_blackknight.png`
Character: the Black Knight from the second image, redrawn with thick outlines: black plate armour, closed helmet with a tattered black plume, huge two-handed sword, a dented shield with a skull. Full 6-row grid.

### barbarossa (S3) — upload `ref/ref_raubritter.png` and `ref/look_bosses.png`
Character: Emperor Barbarossa, clearly different from the first figure (Karl, red king with orb): huge flaming RED BEARD reaching his belly, crusader chain mail with a white surcoat and black eagle, small crown on a helmet, broadsword. Big, burly silhouette. Full 6-row grid.

### johann (S3) — upload `ref/ref_raubritter.png` and `ref/look_bosses.png`
Character: King John "Lackland", clearly different from Karl: skinny and tall, sulky face, oversized crown slipping over his eyes, purple robe with empty, turned-out pockets, clutching a torn scroll (Magna Carta). Full 6-row grid.

### castle_guards (S4 follow-up) — upload `ref/ref_landsknecht.png` and `ref/look_siege_heroes.png`
Five castle guards of the Kingdom, one row each, idle 4 + attack 6, facing right: spearman in blue-white tabard, swordsman with round shield, three crossbow/longbow archers (young, old, chubby). Plus, in a sixth row, a planted war banner (blue with gold Latin cross) waving in 4 frames.

## Redo round 2026-10-22 (owner's review)

Same rules as above: fresh chat per sheet, STYLE block from PROMPTS.md for the 6-row grids, then the
character text, then the common rules block. Save as `raw/<key>.png`.

### barbarossa (redo, replaces raw/barbarossa.png) — upload `ref/ref_raubritter.png` and `raw/barbarossa.png`
Character: the SAME emperor as in the second image (crusader chain mail, white surcoat with black eagle, crown on the helmet, broadsword, burly silhouette, same size) but CLEAN-SHAVEN: no beard at all, a big bare round chin, visibly smooth. That is the joke: he is "Barbarossa the Beardless". Keep him red-haired: bushy red eyebrows and a few red curls under the helmet, and a tiny red stubble shadow on the upper lip at most. Full 6-row grid, exactly 12 figures per row.

### angrygoose (redo, replaces raw/angrygoose.png) — upload `ref/ref_peasant.png` and `ref/look_chicken_goose.png`
Character: the ANGRY goose (fourth figure of the second image), but make the anger unmistakable in every frame: thick furrowed black eyebrows slanted inward, red flushed cheeks, wide open orange beak with a pink tongue, wings raised and spread, neck stretched forward, little steam puffs over the head, feathers ruffled on the back. Clearly different from a calm goose even at thumbnail size. No tools, no pitchfork. Full 6-row grid, exactly 12 figures per row. Attack: neck lunge and bite.

### blackknight_p1 (new) — upload `raw/blackknight.png`
The attached sheet shows the Black Knight. Redraw the ENTIRE sheet with the same grid, same poses, same views, same size, same style, with ONE change: he has lost BOTH ARMS. No sword, no shield; at each shoulder a flat round stump with a small red mark, the rest of the armour unchanged. He still walks on his legs. The attack row: he head-butts and kicks instead of swinging a sword. The dying row: he falls over as a legless torso at the end. Exactly 12 figures per row, 6 rows.

### blackknight_p2 (new) — upload `raw/blackknight.png`
The attached sheet shows the Black Knight. Redraw the ENTIRE sheet with the same grid, same poses, same views, same size and style, with ONE change: he has lost BOTH ARMS AND BOTH LEGS. Only the helmet and armoured torso remain, with flat round stumps at shoulders and hips. In the idle frames the torso rocks on the ground; in the walk frames it hops or scoots forward with small motion puffs; in the attack row it lunges and head-butts with the helmet; in the hit frames it wobbles; in the dying frames it tips over and lies still. Keep the figure the same height as in the reference so the rows align. Exactly 12 figures per row, 6 rows.
