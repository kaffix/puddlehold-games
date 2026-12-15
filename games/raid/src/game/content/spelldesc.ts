// Player-facing spell texts: what a spell does (one or two sentences built from its
// archetype and parameters) and the numbers that change with each rank (see scaled()).

import { bowSkill, scaled, SPELLS, type Buff, type Element, type SpellDef } from "./spells";

type Lang = "de" | "en";

const EL: Record<Element, { de: string; en: string }> = {
  phys: { de: "", en: "" },
  fire: { de: "Feuer", en: "fire" },
  ice: { de: "Eis", en: "ice" },
  lightning: { de: "Blitz", en: "lightning" },
  holy: { de: "Heilig", en: "holy" },
  arcane: { de: "Arkan", en: "arcane" },
  poison: { de: "Gift", en: "poison" },
};

let lang: Lang = "de";
const pct = (v: number) => `${Math.round(v * 100)}${lang === "de" ? " %" : "%"}`;
const dec = (t: string) => (lang === "de" ? t.replace(".", ",") : t);
const num = (v: number) => dec(Number.isInteger(v) ? String(v) : v.toFixed(1));
const sec = (v: number) => `${dec(v.toFixed(1))} s`;

function elDmg(def: SpellDef, l: Lang): string {
  const e = def.el && def.el !== "phys" ? EL[def.el][l] : "";
  if (l === "en") return e ? `${e} damage` : "damage";
  return e ? `${e}schaden` : "Schaden";
}

function buffText(b: Buff, l: Lang): string[] {
  const de = l === "de";
  const out: string[] = [];
  const sign = (v: number) => (v >= 0 ? `+${pct(v)}` : `−${pct(-v)}`);
  if (b.dmg) out.push(de ? `${sign(b.dmg)} Schaden` : `${sign(b.dmg)} damage`);
  if (b.atkspd) out.push(de ? `${sign(b.atkspd)} Angriffstempo` : `${sign(b.atkspd)} attack speed`);
  if (b.speed) out.push(de ? `${sign(b.speed)} Lauftempo` : `${sign(b.speed)} move speed`);
  if (b.armor) out.push(de ? `${sign(b.armor)} Schadensschutz` : `${sign(b.armor)} damage reduction`);
  if (b.crit) out.push(b.crit >= 1 ? (de ? "jeder Treffer ist kritisch" : "every hit is a critical") : de ? `${sign(b.crit)} Chance auf kritische Treffer` : `${sign(b.crit)} critical chance`);
  if (b.leech) out.push(de ? `${pct(b.leech)} des Schadens als Leben zurück` : `${pct(b.leech)} of damage returned as life`);
  if (b.thorns) out.push(de ? `Angreifer bekommen ${pct(b.thorns)} ihres Schadens zurück` : `attackers take ${pct(b.thorns)} of their damage back`);
  if (b.regen) out.push(de ? `heilt ${pct(b.regen)} Leben pro Sekunde` : `heals ${pct(b.regen)} life per second`);
  if (b.loot) out.push(de ? `${sign(b.loot)} Beute` : `${sign(b.loot)} loot`);
  if (b.dodge) out.push(de ? `Ausweichrolle lädt ${pct(b.dodge)} schneller` : `dodge roll recharges ${pct(b.dodge)} faster`);
  if (b.invuln) out.push(de ? "unverwundbar" : "invulnerable");
  return out;
}

function list(parts: string[], l: Lang): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} ${l === "de" ? "und" : "and"} ${parts[parts.length - 1]}`;
}

/** Status effects on hit enemies, as short nouns ("Betäubung 1,2 s"). */
function effects(def: SpellDef, l: Lang): string[] {
  const de = l === "de";
  const out: string[] = [];
  if (def.stun) out.push(de ? `Betäubung ${num(def.stun)} s` : `stun ${num(def.stun)} s`);
  if (def.root) out.push(de ? "Festhalten" : "root");
  if (def.slow) out.push(de ? `Verlangsamung um ${pct(def.slow)}` : `${pct(def.slow)} slow`);
  if (def.knock) out.push(de ? "Rückstoß" : "knockback");
  if (def.confuse) out.push(de ? "Verwirrung (Gegner greifen einander an)" : "confusion (enemies attack each other)");
  if (def.frog) out.push(de ? "Verwandlung in Frösche" : "turned into frogs");
  if (def.fear && def.arch !== "buff") out.push(de ? "Furcht (Gegner fliehen)" : "fear (enemies flee)");
  if (def.weaken) out.push(de ? `Schwächung: ${pct(def.weaken)} weniger Schaden` : `weakness: ${pct(def.weaken)} less damage`);
  if (def.mark) out.push(de ? `Markierung: ${pct(def.mark)} mehr Schaden gegen sie` : `mark: they take ${pct(def.mark)} more damage`);
  if (def.el === "fire" && def.arch === "projectile") out.push(de ? "Brand" : "burning");
  if (def.el === "poison" && def.ticks) out.push(de ? "Vergiftung" : "poison");
  return out;
}

/** One or two sentences that say what the spell does, with no rank numbers. */
export function spellSummary(def: SpellDef, l: Lang): string {
  lang = l;
  const de = l === "de";
  const dmg = elDmg(def, l);
  const fx = effects(def, l);
  const fxS = fx.length ? (de ? ` Wirkung: ${list(fx, l)}.` : ` Effects: ${list(fx, l)}.`) : "";
  const over = def.ticks && def.ticks > 1;
  const buffs = def.buff ? buffText(def.buff, l) : [];
  let s = "";
  switch (def.arch) {
    case "strike":
      s = de
        ? `Schlägt in einem ${def.arc ?? 90}°-Bogen vor dir zu und macht ${dmg}${def.count && def.count > 1 ? `, ${def.count}-mal hintereinander` : ""}.`
        : `Strikes in a ${def.arc ?? 90}° arc in front of you for ${dmg}${def.count && def.count > 1 ? `, ${def.count} times in a row` : ""}.`;
      if (def.execute) s += de ? ` Gegner unter 30 % Leben bekommen ${pct(def.execute)} mehr Schaden.` : ` Enemies below 30% life take ${pct(def.execute)} more damage.`;
      if (def.heal) s += de ? " Heilt dich dabei." : " Heals you as well.";
      break;
    case "spin":
      s = over
        ? de ? `Du wirbelst ${def.ticks}-mal um dich und triffst alles in der Nähe mit ${dmg}.` : `You spin ${def.ticks} times, hitting everything nearby for ${dmg}.`
        : de ? `Ein Rundumschlag trifft alle Gegner um dich herum mit ${dmg}.` : `A full swing hits every enemy around you for ${dmg}.`;
      if (buffs.length) s += de ? ` Währenddessen: ${list(buffs, l)}.` : ` Meanwhile: ${list(buffs, l)}.`;
      break;
    case "leap":
      s = de ? `Du springst zum Zielpunkt und machst beim Landen ${dmg} im Umkreis. Im Sprung bist du kurz unverwundbar.` : `You leap to the target and deal ${dmg} around you on landing. You are briefly invulnerable mid-air.`;
      break;
    case "projectile": {
      const n = def.count ?? 1;
      const what = def.cat === "hunter" ? (de ? (n > 1 ? `${n} Pfeile` : "einen Pfeil, der") : n > 1 ? `${n} arrows` : "an arrow") : de ? (n > 1 ? `${n} Geschosse` : "ein Geschoss, das") : n > 1 ? `${n} projectiles` : "a projectile";
      s = def.delay
        ? de ? `Wirft ${what.replace(/, d(er|as)$/, "")} im Bogen zum Ziel, das nach ${num(def.delay)} s explodiert und ${dmg} macht.` : `Lobs ${what} at the target that explodes after ${num(def.delay)} s for ${dmg}.`
        : de ? (n > 1 ? `Schießt ${what}${def.spread ? " im Fächer" : ""}, die je ${dmg} machen.` : `Schießt ${what} ${dmg} macht.`) : `Fires ${what}${n > 1 && def.spread ? " in a fan" : ""} dealing ${dmg}.`;
      if (def.pierce && def.pierce >= 99) s += de ? " Fliegt durch alle Gegner hindurch." : " Passes through all enemies.";
      else if (def.pierce) s += de ? ` Durchschlägt ${def.pierce} Gegner.` : ` Pierces ${def.pierce} ${def.pierce > 1 ? "enemies" : "enemy"}.`;
      if (def.explode && !def.delay) s += de ? " Explodiert beim Aufprall." : " Explodes on impact.";
      if (def.split) s += de ? ` Zerplatzt beim Treffer in ${def.split} Splitter.` : ` Bursts into ${def.split} splinters on hit.`;
      if (def.el === "lightning" && def.ticks) s += de ? " Trifft unterwegs alles in der Nähe immer wieder." : " Keeps zapping everything nearby along the way.";
      if (def.heal) s += de ? " Heilt dich bei jedem Treffer ein wenig." : " Heals you a little on every hit.";
      break;
    }
    case "rain":
      s = over
        ? de ? `Lässt am Zielpunkt ${def.ticks} Treffer niedergehen, jeder macht ${dmg} im Umkreis.` : `Rains ${def.ticks} hits down on the target area, each dealing ${dmg}.`
        : de ? `Schlägt ${def.delay ? `nach ${num(def.delay)} s ` : ""}am Zielpunkt ein und macht ${dmg} im Umkreis.` : `Strikes the target area ${def.delay ? `after ${num(def.delay)} s ` : ""}for ${dmg}.`;
      break;
    case "nova":
      s = de ? `Eine Druckwelle um dich herum macht ${dmg} an allen Gegnern in der Nähe.` : `A blast around you deals ${dmg} to every nearby enemy.`;
      if (def.heal) s += de ? " Heilt dich dabei." : " Heals you as well.";
      if (def.buff?.leech) s += de ? " Je mehr Gegner getroffen werden, desto mehr Leben bekommst du zurück." : " The more enemies it hits, the more life you get back.";
      break;
    case "chain":
      if (bowSkill(def)) {
        s = de ? `Ein Pfeil trifft den Gegner beim Zielpunkt und prallt dann auf bis zu ${def.chain ?? 3} weitere ab. Jeder Treffer macht ${dmg}.` : `An arrow hits the enemy near the target, then ricochets to up to ${def.chain ?? 3} more. Each hit deals ${dmg}.`;
        break;
      }
      s = de ? `Ein Strahl trifft den Gegner beim Zielpunkt und springt dann auf bis zu ${def.chain ?? 3} weitere über. Jeder Treffer macht ${dmg}.` : `A bolt hits the enemy near the target, then jumps to up to ${def.chain ?? 3} more. Each hit deals ${dmg}.`;
      break;
    case "zone":
      s = def.dmg
        ? de ? `Erzeugt am Zielpunkt ein Feld, das jede halbe Sekunde ${dmg} an allen Gegnern darin macht.` : `Creates a field at the target that deals ${dmg} every half second to enemies inside.`
        : de ? "Erzeugt am Zielpunkt ein Feld." : "Creates a field at the target.";
      if (def.range === 0) s = s.replace(de ? "am Zielpunkt" : "at the target", de ? "um dich herum" : "around you");
      if (def.heal) s += de ? " Heilt dich, solange du darin stehst." : " Heals you while you stand in it.";
      if (def.buff?.armor) s += de ? ` Darin hast du ${pct(def.buff.armor)} Schadensschutz.` : ` Inside it you get ${pct(def.buff.armor)} damage reduction.`;
      break;
    case "buff":
      if (def.buff?.invuln && buffs.length === 1) return de ? "Du bist für kurze Zeit unverwundbar." : "You are invulnerable for a short time.";
      s = de ? `Stärkt dich: ${list(buffs, l)}.` : `Empowers you: ${list(buffs, l)}.`;
      if (def.fear) s += de ? " Gegner in der Nähe fliehen kurz." : " Nearby enemies flee for a moment.";
      break;
    case "heal":
      s = de ? "Heilt dich sofort und entfernt Brand, Gift, Verlangsamung und Festhalten." : "Heals you instantly and removes burning, poison, slow and root.";
      if (buffs.length) s += de ? ` Danach kurz: ${list(buffs, l)}.` : ` Afterwards, briefly: ${list(buffs, l)}.`;
      break;
    case "shield":
      s = de ? "Ein Schild fängt Schaden ab, bis er zerbricht oder die Zeit abläuft." : "A shield absorbs damage until it breaks or runs out.";
      if (buffs.length) s += de ? ` Solange er hält: ${list(buffs, l)}.` : ` While it lasts: ${list(buffs, l)}.`;
      if (def.radius && def.slow) s += de ? ` Gegner in der Nähe werden um ${pct(def.slow)} verlangsamt.` : ` Nearby enemies are slowed by ${pct(def.slow)}.`;
      return s;
      break;
    case "summon": {
      const sm = def.summon!;
      s = de
        ? `Ruft ${sm.n > 1 ? `${sm.n} Helfer` : "einen Helfer"}, ${sm.n > 1 ? "die" : "der"} an deiner Seite ${sm.dmg ? (sm.ranged ? "aus der Ferne " : "") + "kämpf" + (sm.n > 1 ? "en" : "t") : "die Gegner ablenk" + (sm.n > 1 ? "en" : "t")}.`
        : `Summons ${sm.n > 1 ? `${sm.n} helpers` : "a helper"} that ${sm.dmg ? (sm.ranged ? "fight at range" : "fight") : "distract enemies"} at your side.`;
      if (def.heal) s += de ? " Heilt dich dabei regelmäßig." : " Heals you regularly.";
      break;
    }
    case "totem":
      if (def.turret) s = de ? `Stellt einen Turm auf, der ${num(def.speed ?? 1)}-mal pro Sekunde auf Gegner schießt und je ${dmg} macht.` : `Places a turret that shoots ${num(def.speed ?? 1)} times per second for ${dmg} each.`;
      else if (def.heal) s = de ? "Stellt eine Quelle auf, die dich jede Sekunde heilt, solange du in der Nähe bist." : "Places a spring that heals you every second while you stay close.";
      else if (def.dmg) s = de ? `Ein Strahlenkranz um dich macht jede Sekunde ${dmg} an Gegnern in der Nähe.` : `A halo around you deals ${dmg} every second to nearby enemies.`;
      else s = de ? "Stellt eine Puppe auf, die Gegner in der Nähe auf sich zieht." : "Places a doll that draws nearby enemies to it.";
      break;
    case "debuff":
      s = def.range === 0
        ? de ? "Wirkt auf alle Gegner um dich herum." : "Affects every enemy around you."
        : de ? "Wirkt auf alle Gegner am Zielpunkt." : "Affects every enemy at the target area.";
      if (def.dmg) s += de ? ` Macht dazu ${dmg}.` : ` Also deals ${dmg}.`;
      break;
    case "dash":
      if (def.back && def.shoot) s = de ? `Du springst zurück und schießt dabei 3 Pfeile, die je ${dmg} machen.` : `You jump back and fire 3 arrows for ${dmg} each.`;
      else s = de ? `Du stürmst nach vorn${def.dmg ? ` und machst ${dmg} an allen Gegnern auf dem Weg` : ""}.` : `You rush forward${def.dmg ? `, dealing ${dmg} to every enemy in your path` : ""}.`;
      if (def.buff?.invuln) s += de ? " Dabei bist du unverwundbar." : " You are invulnerable while doing so.";
      break;
    case "blink":
      if (def.swap) s = de ? `Tauscht den Platz mit dem Gegner beim Zielpunkt und macht ${dmg} an ihm. Klappt nicht bei Bossen.` : `Swaps places with the enemy near the target and deals ${dmg} to it. Does not work on bosses.`;
      else s = de ? "Du teleportierst dich zum Zielpunkt." : "You teleport to the target.";
      if (buffs.length) s += de ? ` Danach kurz: ${list(buffs, l)}.` : ` Afterwards, briefly: ${list(buffs, l)}.`;
      break;
    case "trap":
      s = de ? `Legt eine Falle vor deine Füße. Wer hineintritt, bekommt ${dmg}.` : `Places a trap at your feet. Whoever steps in takes ${dmg}.`;
      break;
    case "pull":
      s = def.count === 1
        ? de ? `Zieht den Gegner beim Zielpunkt zu dir und macht ${dmg}.` : `Pulls the enemy near the target to you and deals ${dmg}.`
        : de ? `Zieht alle Gegner in der Nähe zu dir heran und macht ${dmg}.` : `Pulls every nearby enemy to you and deals ${dmg}.`;
      break;
    case "stealth":
      s = de ? "Du wirst unsichtbar und Gegner verlieren dich aus den Augen." : "You turn invisible and enemies lose track of you.";
      if (def.confuse) s += de ? " Gegner in der Nähe sind kurz verwirrt." : " Nearby enemies are briefly confused.";
      if (buffs.length) s += de ? ` Dazu: ${list(buffs, l)}.` : ` Also: ${list(buffs, l)}.`;
      return s;
    case "talent":
      return talentText(def, 1, l);
  }
  if (def.party) s += de ? " Wirkt auch auf Mitspieler in der Nähe." : " Also works on fellow heroes nearby.";
  const bowS = bowSkill(def)
    ? de
      ? " Kommt aus deinem Bogen: Ein stärkerer Bogen macht mehr Schaden, und seine Verzauberungen und legendäre Kraft wirken mit."
      : " Fired from your bow: a stronger bow deals more damage, and its enchantments and legendary power apply."
    : "";
  return s + fxS + bowS;
}

export interface SpellStat {
  label: string;
  now: string;
  next?: string; // set only when the value changes at the next rank
}

/**
 * Numbers at `rank` (1-5) and, if rank < 5, at rank + 1. `dmgMul` is the gear bonus
 * (statMultiplier of item power), so damage shown matches what the hero really deals.
 */
export function spellStats(def: SpellDef, rank: number, l: Lang, dmgMul = 1): SpellStat[] {
  lang = l;
  const de = l === "de";
  const a = scaled(def, rank);
  const b = rank < 5 ? scaled(def, rank + 1) : null;
  const out: SpellStat[] = [];
  const add = (label: string, f: (s: ReturnType<typeof scaled>) => string) => {
    const now = f(a);
    const next = b ? f(b) : undefined;
    out.push({ label, now, next: next !== now ? next : undefined });
  };
  if (def.dmg) {
    const lbl = def.arch === "zone" ? (de ? "Schaden pro ½ s" : "Damage per ½ s") : def.ticks && def.ticks > 1 && def.arch !== "projectile" ? (de ? "Schaden pro Treffer" : "Damage per hit") : de ? "Schaden" : "Damage";
    add(lbl, (s) => String(Math.round(s.dmg * dmgMul)));
  }
  if (def.heal && def.arch !== "projectile") add(def.arch === "totem" || def.arch === "summon" ? (de ? "Heilung pro s" : "Healing per s") : de ? "Heilung" : "Healing", (s) => `${pct(def.arch === "zone" ? s.heal / 2 : s.heal)} ${de ? "Leben" : "life"}`);
  if (def.shield) add(de ? "Schild" : "Shield", (s) => `${pct(s.shield)} ${de ? "Leben" : "life"}`);
  if (def.summon) {
    add(de ? "Leben des Helfers" : "Helper life", (s) => String(Math.round(s.summonHp)));
    if (def.summon.dmg) add(de ? "Schaden des Helfers" : "Helper damage", (s) => String(Math.round(s.summonDmg * dmgMul)));
  }
  if (def.dur) add(de ? "Dauer" : "Duration", (s) => sec(s.dur));
  add(de ? "Abklingzeit" : "Cooldown", (s) => sec(s.cd));
  if (def.radius && def.arch !== "pull" && def.arch !== "stealth" && def.arch !== "buff") out.push({ label: de ? "Wirkradius" : "Radius", now: `${num(def.radius)} ${de ? "Felder" : "tiles"}` });
  if (def.range && ["leap", "dash", "blink", "chain", "rain", "zone", "debuff", "projectile"].includes(def.arch)) out.push({ label: de ? "Reichweite" : "Range", now: `${num(def.range)} ${de ? "Felder" : "tiles"}` });
  return out;
}

/** Short note on what each rank improves for this spell. */
export function rankNote(def: SpellDef, l: Lang): string {
  const de = l === "de";
  const p: string[] = [];
  lang = l;
  if (def.arch === "talent") return de ? "Jeder Rang verstärkt das Talent um denselben Betrag." : "Each rank adds the same amount again.";
  if (def.dmg) p.push(de ? "+20 % Schaden" : "+20% damage");
  if (def.heal) p.push(de ? "+10 % Heilung" : "+10% healing");
  if (def.shield) p.push(de ? "+10 % Schild" : "+10% shield");
  if (def.summon) p.push(de ? "+15 % Leben und +20 % Schaden der Helfer" : "+15% helper life and +20% helper damage");
  if (def.dur) p.push(de ? "+10 % Dauer" : "+10% duration");
  p.push(de ? "−5 % Abklingzeit" : "−5% cooldown");
  return de ? `Jeder Rang: ${list(p, l)}.` : `Each rank: ${list(p, l)}.`;
}

/** What a talent does at `rank` (rank 0 shows the value of rank 1). */
export function talentText(def: SpellDef, rank: number, l: Lang): string {
  lang = l;
  const de = l === "de";
  const t = def.talent;
  if (!t) return "";
  const r = Math.max(1, rank);
  const v = pct(t.per * r);
  const per = pct(t.per);
  const each = de ? ` (${per} je Rang)` : ` (${per} per rank)`;
  switch (t.key) {
    case "meleeDmg": return (de ? `+${v} Nahkampfschaden.` : `+${v} melee damage.`) + each;
    case "armor": return (de ? `Du nimmst ${v} weniger Schaden.` : `You take ${v} less damage.`) + each;
    case "wrath": return (de ? `Nach jedem Treffer, den du einsteckst, machst du 4 s lang +${v} Schaden.` : `After every hit you take, you deal +${v} damage for 4 s.`) + each;
    case "crit": return (de ? `+${v} Chance auf kritische Treffer.` : `+${v} critical chance.`) + each;
    case "swift": return (de ? `+${v} Lauftempo, die Ausweichrolle lädt ${pct(t.per * r * 1.2)} schneller.` : `+${v} move speed, the dodge roll recharges ${pct(t.per * r * 1.2)} faster.`) + each;
    case "farDmg": return (de ? `+${v} Schaden gegen Gegner, die mehr als 6 Felder entfernt sind.` : `+${v} damage against enemies more than 6 tiles away.`) + each;
    case "spellDmg": return (de ? `Deine Fähigkeiten machen +${v} Schaden.` : `Your skills deal +${v} damage.`) + each;
    case "spellSkin": return (de ? `Du nimmst ${v} weniger Schaden und heilst ${pct(0.005 * r)} Leben pro Sekunde.` : `You take ${v} less damage and heal ${pct(0.005 * r)} life per second.`) + each;
    case "elemSwap": return (de ? `Eine Fähigkeit mit einem anderen Element als die letzte macht +${v} Schaden.` : `A skill of another element than the last one deals +${v} damage.`) + each;
    case "helpers": return (de ? `Deine Helfer haben +${v} Leben und Schaden.` : `Your helpers get +${v} life and damage.`) + each;
    case "boneArmor": return (de ? `Je lebendem Helfer nimmst du ${v} weniger Schaden, bis zu 4 Helfer.` : `You take ${v} less damage for each living helper, up to 4.`) + each;
    case "pack": return (de ? `Je lebendem Helfer machst du +${v} Schaden, bis zu 4 Helfer.` : `You deal +${v} damage for each living helper, up to 4.`) + each;
    case "healPower": return (de ? `Jede Heilung an dir wirkt ${v} stärker, auch Tränke.` : `Every heal on you is ${v} stronger, potions too.`) + each;
    case "blessing": return (de ? `Du und Mitspieler in 6 Feldern machen +${v} Schaden und nehmen ${v} weniger Schaden.` : `You and fellow heroes within 6 tiles deal +${v} damage and take ${v} less damage.`) + each;
    case "grace": return (de ? `Heilung über volles Leben wird zum Schild, bis ${v} deines Lebens.` : `Healing above full life becomes a shield, up to ${v} of your life.`) + each;
  }
  return "";
}

/** Synergy sources of a skill as text: "+5 % je Rang in Feuerball". */
export function synergyText(def: SpellDef, l: Lang): string[] {
  lang = l;
  const de = l === "de";
  const what = def.dmg || def.summon ? (de ? "Schaden" : "damage") : def.heal ? (de ? "Heilung" : "healing") : def.shield ? (de ? "Schild" : "shield") : de ? "Wirkung" : "effect";
  return def.syn.map((y) => {
    const n = SPELLS[y.from]?.name[l] ?? y.from;
    return de ? `+${pct(y.per)} ${what} je Rang in ${n}` : `+${pct(y.per)} ${what} per rank in ${n}`;
  });
}
