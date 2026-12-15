// Spell screen (camp tab and in-mission menu, key K), laid out like the Minecraft Dungeons
// inventory: one category at a time with large icons, a big detail card beside it and the
// equipped spells in a bar along the bottom.

import type { App } from "../app";
import { h, img } from "./dom";
import { spriteUrl } from "../engine/assets";
import { t, tr, getLang } from "../i18n";
import { CATEGORIES, MASTER_POINTS, ROW_LEVELS, SPELL_LIST, SPELLS, favouriteTree, treePoints, type Category, type SpellDef } from "../game/content/spells";
import { canLearn, learn, respec, setLoadout, setSpellMod } from "../game/profile";
import { MOD_RANK, spellMods } from "../game/content/spellmods";
import { SLOT_LEVELS, slotUnlocked } from "../game/progression";
import type { ProfileData } from "../save/schema";
import { play } from "../engine/audio";
import { ico } from "./icons";

export interface SpellCtx {
  app: App;
  p: ProfileData;
  body: HTMLElement;
  commit: () => void;
  sel: SpellDef | null;
  click: (id: string) => void;
  detail: (sel: SpellDef, rank: number) => (HTMLElement | null)[];
}

let curCatId: Category | null = null;
const de = () => getLang() === "de";
const catOf = (c: Category) => CATEGORIES.find((x) => x.id === c)!;
const inCat = (c: Category) => SPELL_LIST.filter((s) => s.cat === c);

function curCat(ctx: SpellCtx): Category {
  if (!curCatId) curCatId = ctx.sel?.cat ?? favouriteTree(ctx.p.look) ?? CATEGORIES[0].id;
  return curCatId;
}

function pips(rank: number) {
  return h("span", { class: "pips big" }, [0, 1, 2, 3, 4].map((i) => h("span", { class: `pip ${i < rank ? "on" : ""}` })));
}

/** Class switcher: one icon per tree with the points spent in it; the hero's favourite has a star. */
function catTabs(ctx: SpellCtx) {
  const cur = curCat(ctx);
  const fav = favouriteTree(ctx.p.look);
  return h("div", { class: "sb-cats" },
    CATEGORIES.map((c) =>
      h("button", {
        class: `sb-cat ${c.id === cur ? "on" : ""}`,
        title: `${tr(c)} · ${treePoints(ctx.p.skills, c.id)} ${de() ? "Punkte" : "points"}${c.id === fav ? (de() ? " · Lieblingsbaum deines Helden" : " · your hero's favourite") : ""}`,
        onclick: () => { curCatId = c.id; ctx.click(inCat(c.id)[0].id); play("click"); },
      }, img(spriteUrl(c.icon, 64)), h("span", { class: "cnt" }, String(treePoints(ctx.p.skills, c.id))), c.id === fav ? h("span", { class: "fav" }, "★") : null),
    ),
  );
}

type NodeState = "learned" | "open" | "locked";
function nodeState(p: ProfileData, s: SpellDef): NodeState {
  if (p.skills[s.id]) return "learned";
  const err = canLearn(p, s.id);
  return err === null || err === "points" ? "open" : "locked";
}

/** Board position of a field in percent (three columns, five rows from the bottom). */
const pos = (s: SpellDef) => ({ x: [18, 50, 82][s.col], y: 100 - (s.row * 20 + 10) });

/** The tree: rows with their level, lines to the parents, and the fields. */
function board(ctx: SpellCtx) {
  const { p } = ctx;
  const c = curCat(ctx);
  const nodes = inCat(c);
  const pts = treePoints(p.skills, c);
  const rows = [4, 3, 2, 1, 0].map((r) =>
    h("div", { class: `sb-row ${p.level < ROW_LEVELS[r] ? "shut" : ""}`, style: `top:${(4 - r) * 20}%` },
      h("i", { class: "lg" }, r === 4
        ? (de() ? `Meisterstück · Stufe ${ROW_LEVELS[r]} · ${MASTER_POINTS} Punkte` : `Masterpiece · level ${ROW_LEVELS[r]} · ${MASTER_POINTS} points`)
        : (de() ? `Stufe ${ROW_LEVELS[r]}` : `Level ${ROW_LEVELS[r]}`)),
      h("i", { class: "sh" }, String(ROW_LEVELS[r])),
    ),
  );
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "sb-lines");
  const line = (a: SpellDef, b: SpellDef, color: string, w: number, dash?: string) => {
    const l = document.createElementNS(NS, "line");
    const pa = pos(a);
    const pb = pos(b);
    for (const [k, v] of [["x1", pa.x], ["y1", pa.y], ["x2", pb.x], ["y2", pb.y]] as const) l.setAttribute(k, String(v));
    l.setAttribute("stroke", color);
    l.setAttribute("stroke-width", String(w));
    l.setAttribute("stroke-linecap", "round");
    l.setAttribute("vector-effect", "non-scaling-stroke");
    if (dash) l.setAttribute("stroke-dasharray", dash);
    svg.append(l);
  };
  for (const n of nodes) for (const pid of n.parents) {
    const par = SPELLS[pid];
    line(par, n, "#2b1a0e", 9);
    line(par, n, p.skills[pid] ? "#ffd43a" : "#b88a4a", 4);
  }
  if (ctx.sel?.cat === c) for (const y of ctx.sel.syn) line(SPELLS[y.from], ctx.sel, "#ffb52e", 4, "2 7");
  const fields = nodes.map((n) => {
    const st = nodeState(p, n);
    const rank = p.skills[n.id] ?? 0;
    const at = pos(n);
    const equipped = p.loadout.indexOf(n.id);
    let tag: HTMLElement;
    if (rank || st === "open") tag = h("span", { class: "rk" }, `${rank}/5`);
    else if (p.level < n.reqLevel) tag = h("span", { class: "lk" }, ico("lock"), ` ${n.reqLevel}`);
    else if (n.kind === "master") tag = h("span", { class: "lk" }, `${pts}/${MASTER_POINTS}`);
    else tag = h("span", { class: "lk" }, ico("lock"));
    return h("button", {
      class: `sb-node ${n.kind} ${st} ${n.id === ctx.sel?.id ? "sel" : ""}`,
      style: `left:${at.x}%;top:${at.y}%`,
      title: `${tr(n.name)} · ${rank}/5`,
      onclick: () => ctx.click(n.id),
    }, img(spriteUrl(n.icon, 96)), tag, equipped >= 0 ? h("span", { class: "eqk" }, String(equipped + 1)) : null);
  });
  const box = h("div", { class: "sb-board" }, ...rows);
  box.append(svg, ...fields);
  return box;
}

function loadout(ctx: SpellCtx) {
  const { p } = ctx;
  return h("div", { class: "loadout big" },
    p.loadout.map((id, i) => {
      if (!slotUnlocked(p.level, i)) {
        return h("div", { class: "lslot locked", title: t("slot_locked", { l: SLOT_LEVELS[i] }) },
          h("span", { class: "k" }, String(i + 1)), h("span", { class: "lk" }, ico("lock"), ` ${SLOT_LEVELS[i]}`));
      }
      return h("button", {
        class: "lslot",
        title: id ? tr(SPELLS[id].name) : "",
        onclick: () => {
          if (ctx.sel && p.skills[ctx.sel.id]) setLoadout(p, i, ctx.sel.id);
          else setLoadout(p, i, null);
          play("click");
          ctx.commit();
        },
      }, id ? img(spriteUrl(SPELLS[id].icon, 96)) : null, h("span", { class: "k" }, String(i + 1)));
    }),
  );
}

function learnBtn(ctx: SpellCtx, sel: SpellDef) {
  const { p, app } = ctx;
  const rank = p.skills[sel.id] ?? 0;
  const err = canLearn(p, sel.id);
  const d = de();
  const label = err === "max" ? (d ? "Höchster Rang" : "Max rank")
    : err === "level" ? t("req_level", { l: sel.reqLevel })
    : err === "parent" ? (d ? `Erst ${sel.parents.map((x) => tr(SPELLS[x].name)).join(d ? " oder " : " or ")} lernen` : `Learn ${sel.parents.map((x) => tr(SPELLS[x].name)).join(" or ")} first`)
    : err === "tree" ? (d ? `Braucht ${MASTER_POINTS} Punkte im Baum` : `Needs ${MASTER_POINTS} points in this tree`)
    : err === "master" ? (d ? "Du hast schon ein Meisterstück" : "You already have a masterpiece")
    : rank ? t("upgrade") : t("learn");
  return h("button", {
    class: "btn",
    disabled: !!err,
    onclick: () => { if (learn(p, sel.id)) { play("levelup"); void app.saveNow(); ctx.commit(); } },
  }, label);
}

function pointsRow(ctx: SpellCtx) {
  const { p, app } = ctx;
  return h("div", { class: "row" },
    h("span", { class: "chip plaque" }, t("skill_points", { n: p.skillPoints })),
    h("button", { class: "btn small", onclick: () => { respec(p); void app.saveNow(); ctx.commit(); } }, t("respec")),
  );
}

/** Detail plaque with a big icon, rank pips and the usual summary + stats. */
function detailCard(ctx: SpellCtx) {
  const sel = ctx.sel;
  if (!sel) {
    return h("div", { class: "plaque detail stack sb-detail" },
      h("div", { class: "spell-summary" }, de() ? "Wähle links einen Zauber, um zu sehen, was er macht." : "Pick a spell on the left to see what it does."));
  }
  const rank = ctx.p.skills[sel.id] ?? 0;
  const d = de();
  const kind = sel.kind === "talent" ? (d ? "Talent, wirkt immer" : "Talent, always active") : sel.kind === "master" ? (d ? "Meisterstück" : "Masterpiece") : d ? "Fähigkeit" : "Skill";
  return h("div", { class: "plaque detail stack sb-detail" },
    h("div", { class: "sb-head" },
      h("div", { class: `sb-medal ${sel.kind}` }, img(spriteUrl(sel.icon, 128))),
      h("div", { class: "stack sb-headtxt" },
        h("div", { class: "sb-name" }, tr(sel.name)),
        h("div", { class: "row sb-rank" }, pips(rank), h("span", null, `${t("rank", { r: rank })}`)),
        h("div", { class: "row sb-chips" }, h("span", { class: `sb-chip ${sel.kind}` }, kind)),
      ),
    ),
    ...ctx.detail(sel, rank),
    modPicker(ctx, sel, rank),
    h("div", { class: "row" }, learnBtn(ctx, sel)),
  );
}

/** Rank 5: pick one of two variants (changeable any time, like the free respec). */
function modPicker(ctx: SpellCtx, sel: SpellDef, rank: number) {
  const { p, app } = ctx;
  const cur = p.spellMods?.[sel.id];
  const mods = spellMods(sel);
  if (!mods) return null;
  return h("div", { class: "stack sb-mods" },
    h("div", { class: rank >= MOD_RANK ? "gold" : "spell-note" }, rank >= MOD_RANK
      ? (cur === undefined ? (de() ? "Rang 5: wähle eine Variante" : "Rank 5: pick a variant") : (de() ? "Variante" : "Variant"))
      : (de() ? "Auf Rang 5 wählst du eine Variante:" : "At rank 5 you pick a variant:")),
    h("div", { class: "row" }, mods.map((m, i) =>
      h("button", {
        class: `btn small sb-mod ${cur === i ? "on" : ""}`,
        disabled: rank < MOD_RANK,
        title: tr(m.desc),
        onclick: () => { if (setSpellMod(p, sel.id, i as 0 | 1)) { play("click"); void app.saveNow(); ctx.commit(); } },
      }, h("b", null, tr(m.name)), h("span", null, ` · ${tr(m.desc)}`)),
    )),
  );
}

function spellbook(ctx: SpellCtx) {
  const c = curCat(ctx);
  const talents = SPELL_LIST.filter((s) => s.kind === "talent" && ctx.p.skills[s.id]);
  return h("div", { class: "sb" },
    h("div", { class: "plain stack sb-left" },
      catTabs(ctx),
      h("div", { class: "row sb-treehead" }, h("span", { class: "gold sb-treename" }, tr(catOf(c))), h("span", { class: "muted" }, `${treePoints(ctx.p.skills, c)} ${de() ? "Punkte im Baum" : "points in this tree"}`)),
      board(ctx),
    ),
    detailCard(ctx),
    h("div", { class: "plain sb-bar" },
      h("span", { class: "gold" }, t("loadout")),
      loadout(ctx),
      talents.length ? h("div", { class: "sb-talents", title: de() ? "Talente wirken immer und brauchen keinen Platz" : "Talents always work and need no slot" },
        talents.map((s) => h("span", { class: "sb-tal", title: `${tr(s.name)} ${ctx.p.skills[s.id]}/5` }, img(spriteUrl(s.icon, 64))))) : null,
      pointsRow(ctx),
      h("span", { class: "spell-note" }, t("loadout_hint")),
    ),
  );
}

export function renderSpellbook(ctx: SpellCtx) {
  ctx.body.replaceChildren(spellbook(ctx));
}
