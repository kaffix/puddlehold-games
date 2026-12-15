# ChatGPT Raid sprite sheets (2026-11-02)

Refs: per template 4 frames (walk1, attack3, idle1, dead4) cut from the HerpDerp v5 sheets in sprites/sheets/herpderp/*.zip (6x nearest), because client/assets/herpderp/ does not exist in this folder.
Each sheet: 1536x1024, 8x5 grid (walk 8, attack 6, hit 2, idle 4, dead 4), transparent PNG straight from ChatGPT.

| file | quality | note |
|---|---|---|
| vizier.png | OK | clean 8/6/2/4/4, orb projectile in attack, extra feather on turban; frames slightly overlap cell borders |
| shogun.png | OK | clean layout, big slash arc in attack; demon mask, so no big round HerpDerp eyes |
| ninja.png | OK | clean layout, cute big eyes, stab with motion lines; hit frames have small "!" strokes |
| samurai.png | OK | clean layout, slash arc; katana mostly held one-handed, not two-handed |
| raider.png | OK | clean layout, scimitar slash arc, round-eyed HerpDerp look |
| scorpion.png | mediocre | figures and 8/6/2/4/4 layout good, but background is a semi-opaque light haze (alpha ~200), not transparent; needs keying. First prompt hit a false moderation block ("Schwanz"), reworded to "Giftstachel"; one fix request for transparency gave the same haze |
| knifer.png | OK | clean layout, thrown knife visible in attack frame 4; hit row has one extra spark blob |
| mummy.png | OK | clean layout, one eye in dark face slit, arms forward |
| palaceguard.png | mediocre | 2nd try (1st had two spears in attack frames 4-5); now fatter, frame 4 fine, but attack frame 5 still shows a second spear tip above the head |
| corsair.png | OK | clean layout, eye patch, striped shirt, sabre arc |
| ashigaru.png | OK | clean layout, jingasa hat, yari thrust |
| yumi.png | OK | clean layout, draw + arrow shot; bow is medium length, headband instead of hat |
| kitsune.png | OK | clean layout, three tails with white tips; ChatGPT added a fox mask + bell collar. Prompt used "Fuchsschweifen" instead of "Schwänzen" to avoid the moderation false positive |
| oni.png | OK | clean layout, overhead club smash; drawn at normal sheet scale (not extra large) |
| camel.png | OK | clean layout, grumpy camel + turban rider with scimitar; camel lunges in attack; mount fills the cell width |
| charmer.png | mediocre | layout 8/6/2/4/4 fine, but the basket floats next to him in every frame (also while walking), no snake, flute attack has no visible effect; big red clown nose |
| snake.png | OK | clean layout, cobra hood, bite with fangs; dead row has X eyes from the first frame |
| wraith.png | OK | clean layout, hooded sand ghost with glowing eyes and sand-whirl body; drawn opaque (not see-through) and holds a curved dagger (prompt's "same weapon" line) |
| croc.png | OK | clean layout, on all fours, big bite with teeth; cute rather than menacing |
| dervish.png | OK | clean layout, tall felt hat, golden glow hands in attack |
| kappa.png | OK | clean layout, shell, beak, water dish on head; ChatGPT added a trident as weapon |
| tengu.png | OK | clean layout, red face, beak, black wings, fan slash; wears a wide straw hat instead of a small monk cap |
| lanternghost.png | OK | clean layout, one big eye, long tongue lash attack, floats |
| monkhealer.png | mediocre | layout fine, ringed staff, small black cap, red clown nose; attack frame 3 shows a second staff (one raised, one still upright) |
| thief.png | OK | clean layout, hood + yellow scarf, swings the money bag |
| boss_corsair.png | OK | clean layout, tricorn with skull, blue coat, hand cannon with muzzle flash + smoke; peg leg only visible in some frames; not drawn larger than normal figures |
| boss_croc.png | OK | clean layout, crown + fur-trimmed cape, ChatGPT added a spiked club (overhead smash) |
| boss_djinn.png | OK | 2nd try: 1st had a hazy grey background; fix request gave the same sheet with clean transparency. Smoke-tail body, ponytail, gold bracers, blue orb attack |
| boss_lamp.png | OK | clean layout, golden genie rising from the oil lamp, moustache, coin throw; purple feathered turban looks a lot like the vizier's |
| boss_fireoni.png | OK | clean layout, cracked lava skin, flame hair, burning club with fire arc |
| boss_benkei.png | OK | clean layout, white head wrap, prayer beads, dark armour; naginata is rather short; hit frames touch each other |
| boss_kitsune.png | OK | clean layout, white fox, many tails (prompt "Fuchsschweifen"), gold ornaments, blue fox-fire wisps + fire blast attack |
| boss_moononi.png | OK | clean layout, blue-violet oni, crescent horn, silver spiked club; pose/build almost identical to oni.png (reads like a recolour), single crescent horn |

## Summary
- 33 of 33 figures saved (the brief says 35, but the list has 33 entries). No image limit hit.
- OK: 29. Mediocre: 4 (scorpion – hazy background; palaceguard – extra spear tip in attack frame 5; charmer – floating basket, no snake; monkhealer – double staff in attack frame 3). Failed: 0.
- Every sheet: 1536x1024, 8 columns x 5 rows, rows 8/6/2/4/4, facing right, no text or grid lines. All transparent except scorpion.
- Bosses came out at the same scale as normal figures (each sheet fills its cells); size them in code if they need to be bigger.
- Moderation: the word "Schwanz" triggered a false block once; use "Giftstachel"/"Fuchsschweif" instead.

## 2026-11-04
| totentaenzer.png | OK | Skelettschar summon: danse-macabre jester in a painted bone costume, skull mask, jester cap, bone club; 8/6/2/4/4 first try; mask slips off in hit/dead (brown-haired man below); small yellow marks in hit/idle/dead |
