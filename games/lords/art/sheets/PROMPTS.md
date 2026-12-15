# Faction sprite sheets (ChatGPT)

Source prompts for the Sultanate and Shogunate HerpDerp sheets. One fresh ChatGPT chat per sheet:
upload `ref/<ref>.png`, paste the STYLE block (units) or the BUILDINGS block, a blank line, then the
sheet's prompt. Save the generated image as `raw/<key>.png` (PNG, full resolution).

## STYLE (all units)

```
The attached image is a sprite sheet of one game character. Redraw this sheet with a NEW character (described below) in exactly the same style: cartoony "HerpDerp" pixel art, chunky visible pixels, thick dark brown-black outline, big head, big round googly eyes, 3-tone cel shading, slightly grainy texture. Same size, proportions and camera angle as the reference figure.

Keep the exact grid of the reference: same number of rows and columns, every cell shows the same pose and the same viewing direction as the reference cell, only the character changes.
Row 1: standing idle (4 frames), then walk cycle (8 frames), facing right.
Row 2: attack (6 frames), getting hit (2 frames), dying (4 frames, the last ones lying on the ground), facing right.
Row 3: facing the viewer (south): idle 4 + walk 8.
Row 4: facing down-right (south-east): idle 4 + walk 8.
Row 5: seen from behind, three-quarter up-right (north-east): idle 4 + walk 8.
Row 6: seen fully from behind (north): idle 4 + walk 8.

Flat solid magenta background (#FF00FF) everywhere. No shadows, no ground, no text, no labels, no grid lines, no frame borders. Figures must not touch or overlap each other. Keep weapon and props the same size in every frame.
Humor: good-natured satire like the reference (a drunk monk, a puffed-up mercenary). Mock the job and the vanity, never a people or a religion; same face style as the reference, no ethnic caricature.
```

## BUILDINGS (building sheets)

```
The attached image shows five buildings of one faction of an isometric strategy game. Draw five NEW buildings in exactly the same style, isometric angle and relative size, from left to right in the same order: main hall (4x4 tiles), farm house (2x2), barracks (3x3), workshop (3x3), watch tower (2x2). Cartoony "HerpDerp" pixel art, chunky pixels, thick dark outline, 3-tone cel shading, light from the top left. Flat solid magenta background (#FF00FF), no ground plate, no shadows, no text, buildings not touching. A little good-natured humor in the details.
```

## Sheets

| key | ref | block |
|---|---|---|
| or_worker | ref_peasant | STYLE |
| or_footman | ref_landsknecht | STYLE |
| or_archer | ref_poacher | STYLE |
| or_healer | ref_monk | STYLE |
| or_knight | ref_raubritter | STYLE |
| or_siege | ref_catapult | STYLE |
| jp_worker | ref_peasant | STYLE |
| jp_footman | ref_landsknecht | STYLE |
| jp_archer | ref_poacher | STYLE |
| jp_healer | ref_monk | STYLE |
| jp_knight | ref_raubritter | STYLE |
| jp_siege | ref_catapult | STYLE |
| or_buildings | ref_buildings | BUILDINGS |
| jp_buildings | ref_buildings | BUILDINGS |

### or_worker
Character: a chubby bazaar porter. Red fez with a black tassel, sleeveless striped vest over a cream shirt, baggy sand-coloured trousers, curled-toe slippers. Carries a short hoe instead of a pitchfork. A rolled-up carpet, far too big for him, is strapped to his back and wobbles when he walks. Attack: he swings the hoe. Palette: sand, cream, red, turquoise accents.

### or_footman
Character: a vain palace guard. Gigantic waxed handlebar moustache, oversized white turban with a red jewel and a small plume, green-and-gold puffy vest, enormous baggy trousers. A scimitar that is slightly too big for him. Chest pushed out, smug face. Attack: a wild, theatrical scimitar swing.

### or_archer
Character: a bazaar archer. Sand-coloured head cloth with a dark cord ring, turquoise tunic, short curved recurve bow, quiver with green-fletched arrows. A cheeky green parrot sits on his shoulder (instead of the rabbit) and squawks during the attack. Attack: draw and shoot the bow.

### or_healer
Character: a portly miracle-oil salesman (a quack). Long striped teal robe, small white turban, rosy cheeks, salesman grin. Holds a brass oil lamp (genie-lamp shape) and a bottle with a pink heart label. Attack row: he rubs the lamp and a puff of pink smoke comes out. Satire of a quack doctor, not a religious figure.

### or_knight
Character: a pompous heavy cavalry officer on foot. Gilded scale armour that is a bit too tight over his belly, pointed helmet wrapped in a turban with a gigantic white ostrich feather, round green shield with a gold crescent, curved sword. Pouting, self-important face. Attack: a heavy sword strike.

### or_siege
Character: a battering ram instead of the catapult. A wooden ram with a bronze ram-head tip under a green-and-white striped canvas roof on wheels, pulled by a grumpy, stubborn camel with half-closed eyes. Attack: the ram thrusts forward, the camel looks bored. Rows: side view, then facing the viewer (south), then seen from behind (north), like the reference.

### jp_worker
Character: an exhausted rice farmer doing overtime. Wide conical straw hat, patched indigo work clothes, straw sandals, dark bags under his big eyes, clean-shaven with a small tired mouth (no beard, nothing in or in front of his mouth). Carries a short hoe. A rice ball (onigiri) hangs in a little cloth bundle on his belt. Attack: a tired hoe swing.

(Redo 2026-10-21: the first sheet had the onigiri in his mouth, which read as a misplaced white beard.)

### jp_footman
Character: a nervous ashigaru foot soldier. A flat conical iron war hat (jingasa) that is far too big and keeps slipping over his eyes, red-lacquered chest armour, black trousers, a katana. Sweat drops, worried face. Attack: an over-eager katana slash.

### jp_archer
Character: a samurai archer with an absurdly long yumi bow, taller than himself, that he struggles to handle. Black lacquered hat, indigo kimono with tied-back sleeves, quiver on the back. A white crane stands on his shoulder or next to him (instead of the rabbit) and watches him judgingly. Attack: draw and shoot the long bow.

### jp_healer
Character: a fussy tea master. Plain grey-green robe, tiny top-knot, round belly, very serious face. Holds an oversized teapot and a tiny tea cup. Attack row: he whisks matcha furiously in a bowl, green splashes. Satire of ceremony and fuss, not a religious figure.

### jp_knight
Character: a samurai general on foot in full black-and-red lacquered armour. A gigantic golden crescent crest on his helmet, so big that he wobbles under it. Red moustache face mask, katana, small banner (sashimono) with a red circle on his back. Attack: a dramatic katana strike.

### jp_siege
Character: a small bronze cannon on a wooden two-wheeled cart instead of the catapult, pushed by a tiny ashigaru in a far too big helmet. Attack: recoil with a big puff of white smoke and a spark at the muzzle, the soldier covers his ears. Rows: side view, then facing the viewer (south), then seen from behind (north), like the reference.

### or_buildings
Faction: a desert sultanate. Sandstone walls, turquoise tiles, golden onion domes, green banners with a gold crescent. Hall: a palace with domes and a far too large golden main dome. Farm: a mud-brick house with a date palm and a sleeping camel. Barracks: a walled courtyard with crossed scimitars over the gate. Workshop: a busy bazaar workshop with a striped awning and stacked carpets. Tower: a slim minaret-style watch tower without religious symbols, a lookout with a parasol on top.

### jp_buildings
Faction: a feudal Japanese shogunate. White plaster, black timber, curved grey tile roofs, red-lacquer details, white banners with a red circle. Hall: a castle keep (tenshu) with three roof tiers and golden fish on the ridge. Farm: a thatched farmhouse with a small rice paddy. Barracks: a dojo with a training dummy and a gate with a red circle. Workshop: a smithy with a forge, katanas on a rack and a cannon barrel. Tower: a wooden watch tower with a bell and a bored guard.

## Gold mine (ref_goldmine, own chat, no STYLE block)

Upload `ref/ref_goldmine.png`, paste the text below, save the result as `raw/goldmine.png`.

```
The attached image shows, from left to right: a barracks (only the STYLE reference), then a gold mine, then the same gold mine exhausted. Draw two NEW sprites for an isometric strategy game, side by side, in exactly the style of the barracks: cartoony "HerpDerp" pixel art, chunky visible pixels, thick dark brown-black outline, 3-tone cel shading, light from the top left, same isometric angle.
Left: a gold mine on a 3x3 tile footprint: a rocky hill of grey boulders with a wooden mine entrance (timber frame, dark tunnel), gold veins and shiny nuggets in the rocks, a mine cart full of gold on short rails, a small pile of gold nuggets, a pickaxe leaning on the frame. A little good-natured humor (e.g. a "Danger" sign that is crooked, a lantern).
Right: the same mine exhausted and collapsed: the timber frame broken and caved in, boulders tumbled into the entrance, no gold left, the empty cart tipped over, dust and a few loose stones.
Both sprites the same size as each other, about as wide as the barracks. Flat solid magenta background (#FF00FF), no ground plate, no shadows, no text except the sign, the two sprites not touching.
```

## Construction stages and ruins (ref_sites_<faction>, own chat each, no STYLE block)

Three sheets: `sites_kingdom`, `sites_sultanate`, `sites_shogunate`. Upload `ref/ref_sites_<faction>.png`
(the five finished buildings of that faction), paste the shared text and the faction line, save as `raw/sites_<faction>.png`.

```
The attached image shows the five finished buildings of one faction of an isometric strategy game, left to right: main hall, farm house, barracks, workshop, watch tower. Draw a NEW sprite sheet for exactly these five buildings, in exactly their style (cartoony "HerpDerp" pixel art, chunky visible pixels, thick dark brown-black outline, 3-tone cel shading, light from the top left, same isometric angle and the same footprint size as each finished building).
Grid: 5 columns (one per building, same order as the reference) and 5 rows:
Row 1: building site: the footprint marked on bare earth with wooden stakes and string, a few planks and stones lying around.
Row 2: foundation: the stone or timber base of the building laid out, low, with a little scaffolding.
Row 3: walls half built, surrounded by wooden scaffolding, a ladder, a bucket.
Row 4: almost finished: walls complete, roof half covered, scaffolding on one side.
Row 5: ruin: the same building destroyed, walls broken and blackened, roof collapsed, rubble, a little smoke.
Every stage must be clearly the same building as the reference (same materials, colours and shape). Flat solid magenta background (#FF00FF), no ground plate beyond the earth patch of the site, no shadows, no text, sprites not touching.
```

- sites_kingdom: `Faction: medieval kingdom (stone castle, timber-frame houses, blue roofs and banners).`
- sites_sultanate: `Faction: desert sultanate (sandstone, turquoise tiles, golden onion domes, green banners with a gold crescent).`
- sites_shogunate: `Faction: feudal Japanese shogunate (white plaster, black timber, curved grey tile roofs, white banners with a red circle).`

## Worker tools (own chat each, no STYLE block)

Upload the worker's own sheet as reference: `ref_peasant` (Kingdom), `raw/or_worker.png`,
`raw/jp_worker.png`. Save as `raw/<sprite>_tools.png` (`peasant_tools`, `or_worker_tools`,
`jp_worker_tools`). `scripts/sheet-import.py --all` cuts them into `<sprite>_chop1-6`,
`_mine1-6`, `_build1-6`.

```
The attached image is the sprite sheet of one game character. Draw a NEW sprite sheet with exactly this character: same face, clothes, colours, proportions, size and style (cartoony "HerpDerp" pixel art, chunky pixels, thick dark outline, big googly eyes, 3-tone cel shading). Everything he carries on his body stays; only the tool in his hands changes.

3 rows of 6 frames, side view, facing right:
Row 1: chopping wood with a small hand axe, a full overhead swing from raised to struck.
Row 2: mining with a pickaxe, a full overhead swing from raised to struck into the ground.
Row 3: building with a small hammer, slightly bent forward, hammering down in front of him.
Each tool is small and clearly readable, the same size in every frame of its row.

Flat solid magenta background (#FF00FF) everywhere. No shadows, no ground, no wood, rock or nails, no text, no labels, no grid lines. Figures must not touch or overlap each other.
```
