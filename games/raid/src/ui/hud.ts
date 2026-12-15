// In-mission interface: health, potion, spell slots, arrows, objective, boss bar, feeds.

import { itemIconImg } from "../engine/icons";
import { h, img } from "./dom";
import { spriteUrl } from "../engine/assets";
import { SPELLS } from "../game/content/spells";
import { RARITY_COLORS, ITEMS } from "../game/content/items";
import type { World } from "../engine/world";
import type { ProfileData, ItemInstance } from "../save/schema";
import { t, tr, msg } from "../i18n";
import type { T } from "../story/types";
import { xpForLevel } from "../game/progression";
import type { Device } from "../engine/input";
import type { SpellButton, TouchButton } from "../engine/touch";
import { SLOT_LEVELS, slotUnlocked, SPELL_SLOTS } from "../game/progression";
import { FogMap } from "./fogmap";
import { ico } from "./icons";
import { readSeconds } from "../vendor/puddlehold-hud/menu.js";

/** Touch: whether the quest list under the objective is unfolded (kept from area to area). */
let questsOpen = false;

export interface HudActions {
  lock: () => void;
  inventory: () => void;
  /** Touch button pressed (`on`) or released. */
  touch: (b: TouchButton, on: boolean) => void;
  /** Spell or potion slot clicked with the mouse. */
  slot: (b: "potion" | SpellButton) => void;
  /** Story areas: journeyman's book (J) and companion orders (T), as buttons for touch and mouse. */
  book: () => void;
  orders: () => void;
}

/** Left mouse click on a HUD slot. Touch is handled by `holdable`, which suppresses these mouse events. */
function clickable(el: HTMLElement, fn: () => void) {
  el.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
}

/** Calls `fn(true)` while a finger rests on `el` and `fn(false)` when it lifts. Mouse clicks are ignored. */
function holdable(el: HTMLElement, fn: (on: boolean) => void) {
  let id: number | null = null;
  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || id !== null) return;
    e.preventDefault();
    id = e.pointerId;
    el.setPointerCapture?.(e.pointerId);
    el.classList.add("pressed");
    fn(true);
  });
  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null;
    el.classList.remove("pressed");
    fn(false);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("lostpointercapture", end);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

/** One open quest for the HUD tracker. */
export interface TrackedQuest {
  name: T;
  main: boolean;
  text: T;
  goals: { text: T; where: T; ok: boolean; short: string; way: string }[];
}

export class Hud {
  /** The explored map (Tab). */
  readonly map = new FogMap();
  private lockBtn = h("button", { class: "btn small lock-btn", title: t("lock_on"), onclick: () => this.act.lock() }, ico("lock"));
  readonly el: HTMLElement;
  private hpFill: HTMLElement;
  private shieldFill: HTMLElement;
  private hpText: HTMLElement;
  private xpFill: HTMLElement;
  private lvl: HTMLElement;
  private slots: { el: HTMLElement; cd: HTMLElement; cdt: HTMLElement; key: HTMLElement; id: string | null }[] = [];
  private potion: { el: HTMLElement; cd: HTMLElement; cdt: HTMLElement; key: HTMLElement };
  private arrows: HTMLElement;
  private taler: HTMLElement;
  private lives: HTMLElement;
  private livesChip!: HTMLElement;
  private storyBtns!: HTMLElement[];
  private objective: HTMLElement;
  private quests: HTMLElement;
  private goals!: HTMLElement;
  private questKey = "";
  private bossBar: HTMLElement;
  private bossFill: HTMLElement;
  private bossName: HTMLElement;
  private feed: HTMLElement;
  /** Boss lines: big under the boss bar with the speaker's name, each one until it has been read. */
  private bossSay: HTMLElement;
  private bossWho = "";
  private sayLeft = 0;
  private sayQueue: string[] = [];
  private lastSayT = 0;
  private lootFeed: HTMLElement;
  readonly torch: HTMLElement;
  private hint: HTMLElement;
  private hintKey = "";
  private device: Device = "keyboard";
  /** Red screen edge: flares when the hero is hurt and pulses below 30 % health (from Classic Raid). */
  private vignette = h("div", { class: "hurt-vignette" });
  private hurt = 0;
  private lastHp = -1;
  private lastHero = -1;
  private lastT = 0;

  constructor(private act: HudActions) {
    this.hpFill = h("div", { class: "fill hp" });
    this.shieldFill = h("div", { class: "fill shield" });
    this.hpText = h("span");
    this.xpFill = h("div", { class: "fill xp" });
    this.lvl = h("span");
    const mkSlot = (k: string) => {
      const cd = h("div", { class: "cd" });
      const cdt = h("div", { class: "cdt" });
      const key = h("div", { class: "k" }, k);
      const el = h("div", { class: "hud-slot" }, cd, cdt, key);
      return { el, cd, cdt, key };
    };
    this.potion = mkSlot("E");
    this.potion.el.prepend(img(spriteUrl("item_potHealth", 96)));
    holdable(this.potion.el, (on) => act.touch("potion", on));
    clickable(this.potion.el, () => act.slot("potion"));
    for (let i = 0; i < SPELL_SLOTS; i++) this.slots.push({ ...mkSlot(String(i + 1)), id: null });
    this.slots.forEach((s, i) => {
      const b = `spell${i + 1}` as SpellButton;
      holdable(s.el, (on) => act.touch(b, on));
      clickable(s.el, () => act.slot(b));
    });

    // Touch buttons; CSS shows them only while the game is played by touch.
    const tbtn = (b: TouchButton, cls: string, icon: string | HTMLElement, title: string) => {
      const el = h("button", { class: `tbtn ${cls}`, title, "aria-label": title }, icon);
      holdable(el, (on) => act.touch(b, on));
      return el;
    };
    const touchPad = h("div", { class: "touch-pad" },
      tbtn("attack", "big", img(spriteUrl("item_chainSword", 96)), t("k_attack")),
      tbtn("shoot", "", img(spriteUrl("proj_arrow_0", 64)), t("k_shoot")),
      tbtn("dodge", "", img(spriteUrl("icon_bannerCharge", 64)), t("k_dodge")),
      tbtn("interact", "", ico("hand"), t("k_interact")),
    );
    this.arrows = h("b");
    this.taler = h("b");
    this.lives = h("span");
    this.objective = h("div", { class: "plaque objective", onclick: () => this.toggleQuests() });
    this.quests = h("div", { class: "plaque quests", onclick: () => this.toggleQuests() });
    this.bossFill = h("div", { class: "fill hp" });
    this.bossName = h("div", { class: "gold" });
    this.bossBar = h("div", { class: "boss-bar", hidden: true }, this.bossName, h("div", { class: "bar" }, this.bossFill));
    this.feed = h("div", { class: "feed" });
    this.bossSay = h("div", { class: "boss-say plaque", hidden: true });
    this.lootFeed = h("div", { class: "loot-feed" });
    this.hint = h("div", { class: "interact-hint plaque", hidden: true });
    this.torch = h("span", { class: "save-torch chip plain" }, img(spriteUrl("campfire_2", 48)), t("saved"));

    const vitals = h("div", { class: "vitals" },
      h("div", { class: "row" }, this.lvl),
      h("div", { class: "bar" }, this.hpFill, this.shieldFill, this.hpText),
      h("div", { class: "bar thin" }, this.xpFill),
    );
    // Shared Puddlehold HUD grid (hud/README.md): numbers top centre, lists right below the system
    // buttons, messages left, own hero bottom.
    this.el = h("div", { class: "hud" },
      this.vignette,
      h("div", { class: "hud-status" },
        h("span", { class: "tb" }, t("taler"), this.taler),
        h("span", { class: "tb" }, t("arrows"), this.arrows),
        (this.livesChip = h("span", { class: "tb" }, this.lives)),
        this.torch,
      ),
      h("div", { class: "hud-right" },
        h("div", { class: "hud-btns" },
          this.lockBtn,
          h("button", { class: "btn small map-btn", title: t("map_btn"), "aria-label": t("map_btn"), onclick: () => this.map.toggle() }, ico("map")),
          h("button", { class: "btn small touch-only", title: t("tab_gear"), onclick: () => this.act.inventory() }, ico("bag")),
          ...(this.storyBtns = [
            h("button", { class: "btn small", title: t("story_book_btn"), "aria-label": t("story_book_btn"), onclick: () => this.act.book() }, ico("scroll")),
            h("button", { class: "btn small", title: t("story_orders_btn"), "aria-label": t("story_orders_btn"), onclick: () => this.act.orders() }, ico("people")),
          ]),
        ),
        (this.goals = h("div", { class: "stack hud-goals" }, this.objective, this.quests)),
      ),
      this.bossBar,
      this.bossSay,
      h("div", { class: "hud-bottom panel" }, vitals, this.potion.el, ...this.slots.map((s) => s.el)),
      this.feed,
      this.lootFeed,
      this.hint,
      touchPad,
      this.map.el,
      h("div", { class: "rotate-hint plaque" }, t("rotate_hint")),
    );
  }

  /** Touch: the quest list is folded away; a tap on the objective opens it, on either closes it. */
  private toggleQuests() {
    if (this.device !== "touch" || !this.goals.classList.contains("has-quests")) return;
    questsOpen = !questsOpen;
    this.showQuests();
  }

  /** Open only while there are quests, so an area without any keeps its messages in place. */
  private showQuests() {
    this.el.classList.toggle("quests-open", questsOpen && this.goals.classList.contains("has-quests"));
  }

  setLock(on: boolean) {
    this.lockBtn.classList.toggle("on", on);
    this.lockBtn.title = t(on ? "lock_off" : "lock_on");
  }

  setDevice(d: Device) {
    this.device = d;
    const pad = d === "gamepad";
    this.potion.key.textContent = pad ? "X" : "E";
    ["LB", "RB", "Y", "◀", "▶"].forEach((k, i) => (this.slots[i].key.textContent = pad ? k : String(i + 1)));
  }

  bind(p: ProfileData) {
    p.loadout.forEach((id, i) => {
      const s = this.slots[i];
      s.id = id;
      s.el.querySelector("img")?.remove();
      const open = slotUnlocked(p.level, i);
      s.el.classList.toggle("empty", !id);
      s.el.classList.toggle("locked", !open);
      s.el.querySelector(".lk")?.remove();
      if (!open) s.el.append(h("div", { class: "lk" }, ico("lock"), String(SLOT_LEVELS[i])));
      if (id && SPELLS[id]) s.el.prepend(img(spriteUrl(SPELLS[id].icon, 96)));
      s.el.title = !open ? t("slot_locked", { l: SLOT_LEVELS[i] }) : id && SPELLS[id] ? tr(SPELLS[id].name) : "";
    });
    this.setDevice(this.device);
  }

  update(w: World, p: ProfileData, objective: string) {
    const hero = w.hero;
    this.map.update(w);
    this.updateVignette(w);
    const hpf = Math.max(0, hero.hp / hero.maxHp);
    this.hpFill.style.width = `${hpf * 100}%`;
    this.shieldFill.style.width = `${Math.min(1, hero.shield / hero.maxHp) * 100}%`;
    this.hpText.textContent = `${Math.ceil(Math.max(0, hero.hp))} / ${hero.maxHp}`;
    const x0 = xpForLevel(p.level);
    const x1 = xpForLevel(p.level + 1);
    this.xpFill.style.width = `${Math.min(1, (p.xp - x0) / Math.max(1, x1 - x0)) * 100}%`;
    this.lvl.textContent = `${t("level")} ${p.level}`;
    this.taler.textContent = String(p.currency.taler);
    this.arrows.textContent = String(w.arrows);
    this.lives.textContent = t("lives", { n: w.lives });
    // Story areas: lives never run out (no count shown), book and orders get buttons.
    const story = !!w.map.def.story;
    this.livesChip.style.display = story ? "none" : "";
    for (const b of this.storyBtns) b.style.display = story ? "" : "none";
    if (this.objective.textContent !== objective) this.objective.textContent = objective;
    // Story areas show their quest tracker instead of mission side goals (storyQuests).
    const qs = story ? [] : w.sideQuests();
    if (!story) {
      this.quests.style.display = qs.length ? "" : "none";
      this.goals.classList.toggle("has-quests", qs.length > 0);
      this.showQuests();
    }
    const qkey = qs.map((q) => `${q.done ? 1 : 0}${tr(q.text)}`).join("|");
    if (!story && qkey !== this.questKey) {
      this.questKey = qkey;
      this.quests.replaceChildren(
        h("div", { class: "gold" }, t("side_quests")),
        ...qs.map((q) => h("div", { class: q.done ? "q done" : "q" }, `${q.done ? "✓" : "○"} ${tr(q.text)}`)),
      );
    }
    const cd = (s: { cd: HTMLElement; cdt: HTMLElement }, left: number, total: number) => {
      s.cd.style.height = left > 0 ? `${(left / Math.max(0.01, total)) * 100}%` : "0";
      s.cdt.textContent = left > 0.05 ? (left < 10 ? left.toFixed(1) : String(Math.ceil(left))) : "";
    };
    cd(this.potion, w.potionCd, w.stats.potionCooldown);
    this.slots.forEach((s, i) => {
      const id = s.id;
      const total = id && SPELLS[id] ? SPELLS[id].cd : 1;
      cd(s, w.cooldowns[i], total);
    });
    const hint = w.interactHint();
    const label = this.device === "touch" ? "✋" : this.device === "gamepad" ? "LT" : hint === "lift" || hint === "drop" || hint === "talk" ? "F" : t("click_key");
    const key = hint ? `${label}|${hint}` : "";
    if (key !== this.hintKey) {
      this.hintKey = key;
      this.hint.hidden = !hint;
      if (hint) this.hint.replaceChildren(h("kbd", null, label), " ", t(`hint_${hint}` as "hint_lever"), hint === "talk" && this.device === "keyboard" ? t("hint_or_click") : "");
    }
    const boss = w.bossId !== null ? w.actors.find((a) => a.id === w.bossId) : undefined;
    const showBoss = !!boss && !boss.dead && boss.aggro;
    this.bossBar.hidden = !showBoss;
    // Small screens: the boss bar takes the place of the objective.
    this.el.classList.toggle("boss-on", showBoss);
    if (showBoss && boss) {
      this.bossFill.style.width = `${(boss.hp / boss.maxHp) * 100}%`;
      this.bossName.textContent = boss.def ? tr(boss.def.name) : "";
    }
    // Remember who speaks: the death line comes when the bar is already gone.
    if (boss?.def) this.bossWho = tr(boss.def.name);
    this.tickBossSay();
  }

  /** Story quest tracker: the open quests, each step with its way there. */
  storyQuests(qs: TrackedQuest[]) {
    const key = JSON.stringify(qs.map((q) => [tr(q.name), q.goals.map((g) => [g.ok, tr(g.text), g.way])]));
    if (key === this.questKey) return;
    this.questKey = key;
    this.quests.style.display = qs.length ? "" : "none";
    this.goals.classList.toggle("has-quests", qs.length > 0);
    this.showQuests();
    this.quests.replaceChildren(...qs.flatMap((q) => [
      h("div", { class: "gold" }, `${q.main ? "★ " : ""}${tr(q.name)}`),
      ...(q.goals.length
        ? q.goals.map((g) => h("div", { class: g.ok ? "q done" : "q" }, `${g.ok ? "✓" : "○"} ${tr(g.text)}`,
            g.ok ? null : h("div", { class: "q-way" }, g.way ? `${g.way} · ${tr(g.where)}` : tr(g.where))))
        : [h("div", { class: "q" }, tr(q.text))]),
    ]));
  }

  private updateVignette(w: World) {
    const hero = w.hero;
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, now - (this.lastT || now)));
    this.lastT = now;
    // A new hero (respawn, other mission) starts without a flash.
    if (hero.id !== this.lastHero || hero.dead) {
      this.lastHero = hero.id;
      this.lastHp = hero.hp;
      this.hurt = 0;
    }
    const lost = this.lastHp - hero.hp;
    this.lastHp = hero.hp;
    if (lost > 0.5) this.hurt = Math.min(1, Math.max(this.hurt, 0.45 + (lost / hero.maxHp) * 5));
    this.hurt = Math.max(0, this.hurt - dt * 1.2);
    const frac = hero.hp / hero.maxHp;
    const low = !hero.dead && frac < 0.3 ? ((0.3 - frac) / 0.3) * 0.35 + 0.2 + 0.12 * Math.sin(now * 5) : 0;
    const a = Math.min(0.85, Math.max(this.hurt * 0.8, low));
    this.vignette.style.opacity = a > 0.01 ? a.toFixed(3) : "0";
  }

  /** A feed line stays its reading time (hud/README.md), at least `minSec`. */
  message(text: string, kind: "info" | "warn" | "good" | "boss" = "info", minSec = 0) {
    if (kind === "boss") return this.say(text);
    const line = msg(text);
    const sec = readSeconds(line, Math.max(3.5, minSec));
    const d = h("div", { class: kind, style: `animation-duration:${sec}s` }, line);
    this.feed.append(d);
    setTimeout(() => d.remove(), sec * 1000);
    while (this.feed.children.length > 4) this.feed.firstChild?.remove();
  }

  /** A boss line waits until the one before has been read; the same line twice only stays longer. */
  private say(text: string) {
    const line = msg(text);
    if (!this.bossSay.hidden && this.bossSay.dataset.line === line) {
      this.sayLeft = Math.max(this.sayLeft, readSeconds(line, 4));
      return;
    }
    if (this.sayQueue.includes(line)) return;
    this.sayQueue.push(line);
    if (this.sayQueue.length > 2) this.sayQueue.shift();
    if (this.bossSay.hidden) this.nextSay();
  }

  private nextSay() {
    const line = this.sayQueue.shift();
    if (line === undefined) {
      this.bossSay.hidden = true;
      return;
    }
    this.bossSay.dataset.line = line;
    this.bossSay.replaceChildren(...(this.bossWho ? [h("div", { class: "who" }, this.bossWho)] : []), h("div", { class: "line" }, `„${line}“`));
    this.bossSay.hidden = false;
    this.sayLeft = readSeconds(line, 4);
  }

  /** Counts on the game clock, so the line waits while the menu pauses the game. */
  private tickBossSay() {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, now - (this.lastSayT || now)));
    this.lastSayT = now;
    if (this.bossSay.hidden) return;
    this.sayLeft -= dt;
    if (this.sayLeft <= 0) this.nextSay();
  }

  loot(it: ItemInstance) {
    const def = ITEMS[it.def];
    const d = h("div", { class: "plaque", style: `border-color:${RARITY_COLORS[it.rarity]}` },
      itemIconImg(it.def, it.rarity, 64),
      h("span", { style: `color:${it.rarity === "common" ? "#2b1a0e" : RARITY_COLORS[it.rarity]};text-shadow:${it.rarity === "common" ? "none" : "1px 1px 0 #2b1a0e"}` }, def ? `${tr(def.name)} (${it.power})` : it.def),
    );
    this.lootFeed.append(d);
    setTimeout(() => d.remove(), 4000);
    while (this.lootFeed.children.length > 5) this.lootFeed.firstChild?.remove();
  }

  flashTorch() {
    this.torch.classList.add("on");
    clearTimeout((this.torch as HTMLElement & { _t?: number })._t);
    (this.torch as HTMLElement & { _t?: number })._t = window.setTimeout(() => this.torch.classList.remove("on"), 1600);
  }
}
