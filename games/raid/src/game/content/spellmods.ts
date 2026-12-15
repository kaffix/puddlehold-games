// One choice per skill (like the runes in Diablo 3): at rank 5 the player picks one of two
// variants. A variant changes the skill's numbers and can even turn it into another archetype
// (Charge becomes a leap, Earthquake a crack running forward). Talents have no variant.

import type { SpellDef } from "./spells";

export const MOD_RANK = 5;

type Txt = { de: string; en: string };
export interface Mod {
  name: Txt;
  desc: Txt;
  apply: (d: SpellDef) => Partial<SpellDef>;
}

const T = (de: string, en: string): Txt => ({ de, en });
const pc = (f: number) => Math.round(Math.abs(f - 1) * 100);
const mod = (name: Txt, desc: Txt, apply: Mod["apply"]): Mod => ({ name, desc, apply });

const wide = (f = 1.4) => mod(T("Weit", "Wide"), T(`+${pc(f)} % Fläche`, `+${pc(f)}% area`), (d) => ({ radius: (d.radius ?? 2.5) * f }));
const far = (f = 1.4) => mod(T("Weit", "Far"), T(`+${pc(f)} % Reichweite`, `+${pc(f)}% range`), (d) => ({ range: (d.range ?? 7) * f }));
const quick = (f = 0.7) => mod(T("Flink", "Quick"), T(`-${pc(f)} % Abklingzeit`, `-${pc(f)}% cooldown`), (d) => ({ cd: d.cd * f }));
const lasting = (f = 1.5) => mod(T("Ausdauernd", "Lasting"), T(`+${pc(f)} % Dauer`, `+${pc(f)}% duration`), (d) => ({ dur: (d.dur ?? 4) * f, ticks: d.ticks ? Math.round(d.ticks * f) : d.ticks }));
const mighty = (f = 1.35, stun = 0) =>
  mod(T("Wuchtig", "Mighty"), T(`+${pc(f)} % Schaden${stun ? ", betäubt kurz" : ""}`, `+${pc(f)}% damage${stun ? ", short stun" : ""}`), (d) => ({ dmg: (d.dmg ?? 0) * f, stun: (d.stun ?? 0) + stun }));
const thick = (f = 1.4) => mod(T("Dick", "Thick"), T(`+${pc(f)} % Schild`, `+${pc(f)}% shield`), (d) => ({ shield: (d.shield ?? 0) * f }));
const tough = (f = 1.6) => mod(T("Zäh", "Tough"), T(`Helfer +${pc(f)} % Leben`, `Helpers +${pc(f)}% life`), (d) => ({ summon: { ...d.summon!, hp: d.summon!.hp * f } }));
const fan = (n: number, spread: number, f: number) =>
  mod(T("Fächer", "Fan"), T(`${n} Geschosse im Fächer, je ${pc(f)} % weniger Schaden`, `${n} missiles in a fan, ${pc(f)}% less damage each`), (d) => ({ count: n, spread, dmg: (d.dmg ?? 0) * f }));

const MODS: Record<string, [Mod, Mod]> = {
  // Warrior
  "spell.warrior.bash": [mod(T("Breit", "Broad"), T("trifft alle vor dir (180°)", "hits everything in front (180°)"), () => ({ arc: 180 })), mighty(1.35, 0.5)],
  "spell.warrior.whirl": [wide(1.35), mod(T("Wirbelwind", "Whirlwind"), T("3 s lang wirbeln und dabei laufen", "spin for 3 s while you move"), (d) => ({ ticks: 10, dur: 3, dmg: (d.dmg ?? 0) * 0.25, cd: d.cd * 1.5, buff: { speed: 0.25 } }))],
  "spell.warrior.iron_skin": [thick(), mod(T("Dornen", "Thorns"), T("Angreifer nehmen 80 % zurück", "attackers take 80% back"), () => ({ buff: { armor: 0.2, thorns: 0.8 } }))],
  "spell.warrior.warcry": [mod(T("Berserker", "Berserker"), T("+35 % Schaden statt Furcht", "+35% damage instead of fear"), () => ({ buff: { dmg: 0.35 }, fear: false })), lasting()],
  "spell.warrior.charge": [mod(T("Sprung", "Leap"), T("springt über die Gegner hinweg", "leaps over the enemies"), () => ({ arch: "leap", radius: 2.4 })), far()],
  "spell.warrior.quake": [mod(T("Erdspalter", "Earth Splitter"), T("ein Riss läuft gerade nach vorn", "a crack runs straight ahead"), () => ({ arch: "projectile", speed: 14, pierce: 99, range: 9 })), wide(1.35)],
  "spell.warrior.second_wind": [mod(T("Kreis", "Circle"), T("heilt auch Mitspieler nahe bei dir", "also heals fellow heroes nearby"), () => ({ party: true, radius: 5 })), quick()],
  "spell.warrior.death_blow": [mighty(), mod(T("Breit", "Broad"), T("trifft alle vor dir (160°)", "hits everything in front (160°)"), () => ({ arc: 160 }))],
  "spell.warrior.titan_slam": [mod(T("Bollwerk", "Bulwark"), T("statt Sprung: 8 s lang halber Schaden", "instead of the leap: half damage for 8 s"), () => ({ arch: "buff", buff: { armor: 0.5 }, dur: 8 })), quick()],
  // Hunter
  "spell.hunter.pierce_shot": [mod(T("Wind", "Wind"), T("stößt jeden Getroffenen zurück", "knocks back everything it hits"), () => ({ knock: 2 })), mod(T("Doppelt", "Double"), T("2 Pfeile nebeneinander", "2 arrows side by side"), () => ({ count: 2, spread: 8 }))],
  "spell.hunter.arrow_rain": [mod(T("Krähen", "Crows"), T("länger, Gegner fliehen", "lasts longer, enemies flee"), (d) => ({ dur: 4, ticks: 8, fear: true, dmg: (d.dmg ?? 0) * 0.85 })), wide()],
  "spell.hunter.smoke_bomb": [mod(T("Blendpulver", "Blinding Powder"), T("betäubt alle vor dir 2 s", "stuns everything in front for 2 s"), () => ({ arch: "strike", dmg: 6, range: 4, arc: 90, stun: 2 })), lasting()],
  "spell.hunter.bear_trap": [mod(T("Netz", "Net"), T("ein geworfenes Netz hält alle am Ziel fest", "a thrown net roots everyone at the target"), () => ({ arch: "debuff", radius: 2.8, range: 9 })), mod(T("Klinge", "Blade"), T("+50 % Schaden, hält nicht fest", "+50% damage, no root"), (d) => ({ dmg: (d.dmg ?? 0) * 1.5, root: false }))],
  "spell.hunter.evade_shot": [far(), mighty(1.5)],
  "spell.hunter.chain_arrow": [fan(5, 50, 1), mod(T("Sturm", "Storm"), T("wird zum Blitz, springt 7-mal", "turns into lightning, jumps 7 times"), () => ({ el: "lightning", chain: 7 }))],
  "spell.hunter.rapid_fire": [lasting(), quick()],
  "spell.hunter.snipe": [mod(T("Brand", "Fire"), T("explodiert in 3 Feldern", "explodes in 3 tiles"), () => ({ el: "fire", explode: 3 })), mod(T("Frost", "Frost"), T("verlangsamt alle Getroffenen", "slows everything it hits"), () => ({ el: "ice", slow: 0.5, dur: 3 }))],
  "spell.hunter.arrow_storm": [mod(T("Geschützturm", "Turret"), T("15 s eine Armbrust, die selbst schießt", "a crossbow that shoots on its own for 15 s"), () => ({ arch: "totem", turret: true, dmg: 10, dur: 15, speed: 1.4, range: 9 })), wide()],
  // Mage
  "spell.mage.fireball": [mod(T("Glut", "Ember"), T("langsamer, doppelte Explosion", "slower, twice the blast"), (d) => ({ speed: 10, explode: 4, dmg: (d.dmg ?? 0) * 1.2 })), fan(3, 30, 0.8)],
  "spell.mage.chain_lightning": [mod(T("Kugel", "Ball"), T("langsame Kugel, die ringsum Blitze schießt", "a slow ball that zaps everything around it"), () => ({ arch: "projectile", speed: 6, range: 12, ticks: 8, radius: 3 })), mod(T("Verzweigt", "Forking"), T("3 Sprünge mehr", "3 more jumps"), (d) => ({ chain: (d.chain ?? 3) + 3 }))],
  "spell.mage.frost_shield": [thick(), mod(T("Spiegel", "Mirror"), T("Angreifer nehmen ihren Schaden zurück", "attackers take their damage back"), () => ({ buff: { thorns: 1 } }))],
  "spell.mage.frost_nova": [mod(T("Eiswand", "Ice Wall"), T("eine Eiswand am Zielpunkt", "an ice wall at the target"), () => ({ arch: "zone", radius: 2.5, range: 8, dur: 6, slow: 0.8, dmg: 6 })), mod(T("Eisig", "Icy"), T("friert 1 s ganz ein", "freezes solid for 1 s"), () => ({ stun: 1 }))],
  "spell.mage.blink": [far(1.5), quick(0.6)],
  "spell.mage.meteor": [mod(T("Schneesturm", "Blizzard"), T("Eis statt Feuer, 5 s, verlangsamt", "ice instead of fire, 5 s, slows"), () => ({ el: "ice", ticks: 15, dur: 5, dmg: 6, slow: 0.5, delay: 0.35, stun: 0 })), mod(T("Gewitter", "Thunderstorm"), T("Blitze statt Feuer, 5 s", "lightning instead of fire, 5 s"), () => ({ el: "lightning", ticks: 10, dur: 5, dmg: 9, delay: 0.35, stun: 0 }))],
  "spell.mage.phoenix": [mighty(1.4), wide(1.35)],
  "spell.mage.ice_lance": [mod(T("Splitter", "Shards"), T("9 Splitter im Fächer", "9 shards in a fan"), (d) => ({ count: 9, spread: 70, dmg: (d.dmg ?? 0) * 0.35, pierce: 0 })), mod(T("Blitzschlag", "Lightning Bolt"), T("ein Blitz vom Himmel am Zielpunkt", "a bolt from the sky at the target"), (d) => ({ arch: "rain", el: "lightning", radius: 1.6, delay: 0.5, dmg: (d.dmg ?? 0) * 1.1 }))],
  "spell.mage.elemental_storm": [wide(), lasting()],
  // Summoner
  "spell.summoner.puddle_spirit": [mod(T("Wolf", "Wolf"), T("ein schneller Geisterwolf statt Geist", "a fast ghost wolf instead"), () => ({ summon: { kind: "wolf", n: 1, hp: 90, dmg: 14 } })), tough()],
  "spell.summoner.toad_rain": [wide(), mod(T("Klebrig", "Sticky"), T("verlangsamt um 40 %", "slows by 40%"), () => ({ slow: 0.4 }))],
  "spell.summoner.decoy": [mod(T("Spiegel", "Mirror"), T("zwei Doppelgänger", "two doppelgangers"), (d) => ({ summon: { ...d.summon!, n: 2 } })), tough()],
  "spell.summoner.confusion": [mod(T("Frösche", "Frogs"), T("Gegner werden 3 s zu Fröschen", "enemies turn into frogs for 3 s"), () => ({ frog: true, confuse: false, dur: 3 })), mod(T("Schwäche", "Weakness"), T("Gegner machen 6 s 30 % weniger Schaden", "enemies deal 30% less damage for 6 s"), () => ({ weaken: 0.3, confuse: false, dur: 6 }))],
  "spell.summoner.swap": [mod(T("Schattenhand", "Shadow Hand"), T("zieht Gegner zu dir statt Tausch", "pulls enemies to you instead"), () => ({ arch: "pull", radius: 5, dmg: 14, stun: 0.5, el: "arcane", swap: false })), quick(0.6)],
  "spell.summoner.skeleton_band": [mod(T("Kobolde", "Goblins"), T("vier flinke Kobolde", "four nimble goblins"), () => ({ summon: { kind: "goblin", n: 4, hp: 35, dmg: 7 } })), mod(T("Schwerter", "Swords"), T("drei fliegende Schwerter", "three flying swords"), () => ({ summon: { kind: "sword", n: 3, hp: 40, dmg: 11 } }))],
  "spell.summoner.soul_harvest": [mod(T("Gierig", "Greedy"), T("je getroffenem Gegner mehr Heilung", "more healing for every enemy hit"), () => ({ buff: { leech: 1 } })), wide(1.35)],
  "spell.summoner.armor_golem": [mod(T("Puppe", "Doll"), T("eine Puppe, die alle Schläge auf sich zieht", "a doll that draws every blow"), () => ({ arch: "totem", radius: 5, dur: 8, summon: undefined })), mod(T("Wuchtig", "Mighty"), T("Golem +40 % Schaden", "golem +40% damage"), (d) => ({ summon: { ...d.summon!, dmg: d.summon!.dmg * 1.4 } }))],
  "spell.summoner.wyrm_call": [mod(T("Großer Unfug", "Grand Folly"), T("statt Wurm: alle Gegner um dich verwirrt und Frösche", "instead of the wyrm: every enemy around you confused and turned into frogs"), () => ({ arch: "debuff", radius: 7, range: 0, confuse: true, frog: true, dur: 4, summon: undefined })), tough()],
  // Healer
  "spell.healer.holy_water": [fan(3, 30, 0.8), mod(T("Weit", "Wide"), T("größere Explosion", "bigger splash"), () => ({ explode: 3 }))],
  "spell.healer.light_nova": [wide(1.35), mod(T("Hell", "Bright"), T("Gegner sind kurz geblendet", "enemies are briefly blinded"), () => ({ stun: 0.8 }))],
  "spell.healer.faith_shield": [mod(T("Doppelt", "Shared"), T("schützt auch Mitspieler nahe bei dir", "also protects fellow heroes nearby"), () => ({ party: true })), thick()],
  "spell.healer.ban_circle": [mod(T("Barriere", "Barrier"), T("im Kreis +30 % Schadensschutz", "+30% damage reduction inside"), () => ({ buff: { armor: 0.3 } })), wide()],
  "spell.healer.pilgrim": [quick(0.6), lasting()],
  "spell.healer.judgement": [wide(), quick()],
  "spell.healer.heal_circle": [mod(T("Quelle", "Spring"), T("eine Quelle, die 10 s heilt", "a spring that heals for 10 s"), () => ({ arch: "totem", heal: 0.03, radius: 4, dur: 10 })), quick()],
  "spell.healer.righteous": [mod(T("Breit", "Broad"), T("trifft alle vor dir (200°)", "hits everything in front (200°)"), () => ({ arc: 200 })), mighty(1.35, 0.5)],
  "spell.healer.divine_aegis": [mod(T("Schutzengel", "Guardian Angel"), T("ein Engel kämpft 20 s mit dir", "an angel fights at your side for 20 s"), () => ({ arch: "summon", summon: { kind: "angel", n: 1, hp: 120, dmg: 10, ranged: true }, dur: 20, shield: undefined })), mod(T("Unverwundbar", "Invulnerable"), T("nur du, 3 s gar kein Schaden", "only you, no damage at all for 3 s"), () => ({ arch: "buff", buff: { invuln: true }, dur: 3, party: false, shield: undefined }))],
};

/** The two variants a skill offers at rank 5, or null for talents. */
export function spellMods(def: SpellDef): [Mod, Mod] | null {
  return MODS[def.id] ?? null;
}

/** The skill with its chosen variant applied (unchanged below rank 5 or without a choice). */
export function withMod(def: SpellDef, rank: number, mod: number | undefined): SpellDef {
  const mods = spellMods(def);
  if (!mods || rank < MOD_RANK || (mod !== 0 && mod !== 1)) return def;
  return { ...def, ...mods[mod].apply(def) };
}
