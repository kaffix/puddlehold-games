# Sultanate hero sheets (ChatGPT, HerpDerp v5)

Ten heroes, two images each. One fresh ChatGPT chat per image:

1. Upload the reference (`ref/ref_hero.png` for the unit sheet, `ref/ref_hero_extra.png` for the extra sheet).
2. Paste the block (UNIT or EXTRA), a blank line, then the hero's text from below.
3. Save the result as `raw/<key>.png` (unit sheet) or `raw/<key>_extra.png`, full resolution PNG.

Cut with `python3 scripts/hero-sheets.py --all` (one sheet: `python3 scripts/hero-sheets.py rostam --preview /tmp/p.png`), then `npm run atlas`.

Sources of the heroes: Shahnameh, One Thousand and One Nights and famous Arab and Persian scholars and rulers. Never Ottoman/Turkish (no fez, no janissary look).

## UNIT (unit sheet, reference `ref/ref_hero.png`)

```
The attached image is a sprite sheet of one game hero. Redraw this sheet with a NEW hero (described below) in exactly the same style: cartoony "HerpDerp" pixel art, chunky visible pixels, thick dark brown-black outline, big head, big round googly eyes, 3-tone cel shading, slightly grainy texture. Same size, proportions and camera angle as the reference figure.

Keep the exact grid of the reference: 6 rows of 12 frames, every cell shows the same pose and the same viewing direction as the reference cell, only the character changes.
Row 1: standing idle (4 frames), then walk cycle (8 frames), facing right.
Row 2: attack (6 frames), getting hit (2 frames, little stars), dying (4 frames, the last ones lying on the ground), facing right.
Row 3: facing the viewer (south): idle 4 + walk 8.
Row 4: facing down-right (south-east): idle 4 + walk 8.
Row 5: seen from behind, three-quarter up-right (north-east): idle 4 + walk 8.
Row 6: seen fully from behind (north): idle 4 + walk 8.

Flat solid magenta background (#FF00FF) everywhere. No shadows, no ground, no text, no labels, no grid lines, no frame borders. Figures must not touch or overlap each other. Keep weapon and props the same size in every frame.
Humor: good-natured slapstick like the reference (a vain bald emperor). Mock the job and the vanity, never a people or a religion; same face style as the reference, no ethnic caricature. Arabian / Persian legend look, not Ottoman (no fez).
```

## EXTRA (cast, portrait and effects, reference `ref/ref_hero_extra.png`)

```
The attached image shows extra sprites of one game hero: row 1 is a spell-casting animation (6 frames, facing right), row 2 starts with a square portrait. Draw the same for a NEW hero (described below) in exactly the same style: cartoony "HerpDerp" pixel art, chunky visible pixels, thick dark brown-black outline, big head, big round googly eyes, 3-tone cel shading. Same figure size as the reference.

Row 1: the cast animation, 6 frames, facing right, as described below.
Row 2, left to right: first the portrait (head and shoulders, three-quarter view, on a solid square of the colour given below, same framing as the reference portrait), then the effect objects listed below, each on its own, side by side, same pixel size as the hero.

Flat solid magenta background (#FF00FF) everywhere outside the portrait square. No shadows, no ground, no text, no labels, no grid lines. Nothing touches anything else. Good-natured slapstick, never mock a people or a religion, no ethnic caricature, Arabian / Persian legend look, not Ottoman.
```

## Heroes

| key | name | unit sheet | extra sheet |
|---|---|---|---|
| rostam | Rostam der Zu-Starke | raw/rostam.png | raw/rostam_extra.png |
| kaveh | Kaveh der Schmied | raw/kaveh.png | raw/kaveh_extra.png |
| sindbad | Sindbad der Seefahrer | raw/sindbad.png | raw/sindbad_extra.png |
| alibaba | Ali Baba | raw/alibaba.png | raw/alibaba_extra.png |
| antara | Antara der Reimschütze | raw/antara.png | raw/antara_extra.png |
| ibnsina | Ibn Sina der Leibarzt | raw/ibnsina.png | raw/ibnsina_extra.png |
| dschinn | Schwafelbart der Dschinn | raw/dschinn.png | raw/dschinn_extra.png |
| dschasari | Al-Dschasari der Tüftler | raw/dschasari.png | raw/dschasari_extra.png |
| harun | Kalif Harun der Unerkannte | raw/harun.png | raw/harun_extra.png |
| scheherazade | Scheherazade | raw/scheherazade.png | raw/scheherazade_extra.png |

### rostam
Hero: Rostam, a legendary Persian strongman who is far too strong for his own good. Huge barrel chest, tiny legs, enormous curled black moustache, leopard-skin cloak over a dark green tunic, round helmet with a small plume, carries a giant ox-headed mace over his shoulder. Proud, slightly dim grin. Attack: an overhead mace smash that makes him sink ankle-deep for a moment.
Extra: Cast: he lifts one leg high and stamps the ground, dust and cracks burst out (frames 3-5), last frame he is stuck to the knees and looks surprised. Portrait background: dark green. Effects: (1) his red-brown horse Rakhsh kicking backwards with both hind legs, side view; (2) a star-shaped ground crack with flying pebbles.

### kaveh
Hero: Kaveh, a furious Persian blacksmith who leads a revolt. Bald head, bushy black beard singed at the tips, soot-smudged face, huge forearms, a big leather apron, carries a heavy smithing hammer. Sleeves rolled up, always shouting. Attack: a wide hammer swing with sparks.
Extra: Cast: he rips off his leather apron and waves it above his head like a banner on a stick, shouting (frames 2-5), then puts it back on. Portrait background: orange. Effects: (1) his smithing hammer spinning in the air (thrown); (2) a black iron anvil falling, with speed lines; (3) the leather apron tied to a pole as a battle banner.

### sindbad
Hero: Sindbad, a sailor who suffers shipwreck on every voyage. Wet striped sailor shirt, baggy sky-blue trousers rolled up, red sash, a turban with a seagull feather, seaweed hanging from his shoulder, carries a small anchor on a rope as a weapon. Sea-sick green cheeks, cheerful. Attack: swings the anchor on the rope in an arc.
Extra: Cast: he rocks back and forth on sea legs, then cups his hands and yells, a splash of sea water bursts around him (frames 3-5). Portrait background: sea blue. Effects: (1) the anchor with a trailing rope, flying; (2) a curling sea wave with foam, wider than the hero; (3) the giant bird Roc, an enormous eagle-like bird with spread wings, seen from below and much bigger than the hero; (4) a big round boulder.

### alibaba
Hero: Ali Baba, a poor woodcutter turned sneaky thief who keeps forgetting the password to the robbers' cave. Skinny, big nose, patched brown waistcoat, faded red head cloth, baggy grey trousers, bare feet, a small bag of gold coins on his belt, a bent short sword. Shifty, nervous eyes. Attack: two quick sneaky stabs.
Extra: Cast: he scratches his head trying to remember, then shouts with a finger raised (frames 4-5) and a sparkle appears. Portrait background: sand yellow. Effects: (1) a big clay oil jar with a lid, a pair of eyes peeking out from under the lid; (2) a rock wall with an arched door opening, a little sparkle around it.

### antara
Hero: Antara, a proud Arabian poet-warrior archer who writes poems about himself. Tall and lean, dark indigo robe with a white head cloth and black cord ring, a long recurve bow, quiver full of arrows with little paper scrolls tied to them, a quill pen behind his ear. Chin up, dreamy self-admiring look. Attack: draws and shoots the bow, a scroll flutters from the arrow.
Extra: Cast: he unrolls a long scroll and recites dramatically with one hand on his heart, little musical notes and stars float up (frames 2-5). Portrait background: indigo. Effects: (1) an arrow with a small rolled paper scroll tied to it, flying right; (2) a camel standing side view (he jumps off it).

### ibnsina
Hero: Ibn Sina, a famous Persian physician who prescribes honey and bloodletting for everything. Short, round, long grey beard, round spectacles, white turban, long teal physician's robe, a pouch of herbs, holds a big honey jar in one hand and a huge thick book under his arm. Lecturing, know-it-all expression. Attack: smacks enemies with the thick book.
Extra: Cast: he opens the book, licks his finger, flips pages, then raises a honey dipper triumphantly while golden honey drops sparkle (frames 3-5). Portrait background: teal. Effects: (1) a clay honey jar with a wooden dipper, golden honey dripping; (2) the thick leather book flying, spinning; (3) a small glass leech jar.

### dschinn
Hero: Schwafelbart the genie, who grants every wish literally and wrongly. Blue skin, a huge curly black beard that never stops moving, golden arm cuffs, bare chest, a tiny ponytail, no legs: his lower body is a swirl of blue smoke coming out of a brass oil lamp that floats with him. Talks too much, smug grin. Attack: a puff of magic smoke with a finger snap.
Extra: Cast: he rubs his hands, crosses his arms and nods, a puff of pink and blue sparkly smoke explodes around him (frames 3-5). Portrait background: purple. Effects: (1) a confused small white goat (the cursed enemy); (2) a brass oil lamp alone on the ground with a thin smoke wisp; (3) a big round cloud of blue-pink smoke.

### dschasari
Hero: Al-Jazari, a brilliant Arab inventor whose machines do whatever they want. Thin, bushy eyebrows, magnifying monocle, brown turban with a pencil stuck in it, sand-coloured work robe with many pockets full of gears and screws, a big wrench in one hand. Attack: hits with the wrench, a gear pops off.
Extra: Cast: he winds a large brass key in the air, clockwork gears spin and steam puffs (frames 2-5). Portrait background: copper brown. Effects: (1) a small brass robot servant (automaton) with a turban, side view; (2) a gear-shaped snap trap on the ground, open; (3) the famous elephant clock: an elephant carrying a tall tower with a dome and a little figure on top, bigger than the hero; (4) a brass water pump nozzle spraying a jet of water.

### harun
Hero: Caliph Harun of Baghdad, who walks among the people in disguise and is recognised every time. Round and jolly, a ridiculously bad disguise: a plain brown beggar's cloak thrown over a gold-embroidered silk robe that still shows underneath, a fake beard hooked over his ears, a huge jewelled turban he forgot to take off. Carries a fat purse of gold. Attack: whacks with the heavy purse, coins fly.
Extra: Cast: he pulls the fake beard down, winks, and throws a fountain of gold coins in the air (frames 2-5). Portrait background: gold. Effects: (1) a fat leather purse of gold flying; (2) an open treasure chest overflowing with gold coins and jewels.

### scheherazade
Hero: Scheherazade, the storyteller who talks enemies to sleep and always stops at the most exciting part. Long black braid, big expressive eyes, a dark-red embroidered dress with long sleeves, a modest head scarf in gold, carries a thick open story book. Dramatic storyteller gestures. Attack: snaps the heavy book shut on the enemy.
Extra: Cast: she opens the book and tells a story with wide arm gestures, glowing letters and a tiny moon and stars rise from the pages (frames 2-5). Portrait background: deep red. Effects: (1) a small flying carpet with tassels, seen from the side, empty; (2) a floating "Zzz" sleep bubble made of little crescent moons, no letters; (3) an open book with glowing pages.

## Morast creeps

The Morast lane creeps (`palaceGuard`, `bazaarArcher`, `camelRam`) are the Sultanate units of Lords
(`or_footman`, `or_archer`, `or_siege`), copied with `python3 scripts/import-lords-creeps.py ../lords`.
