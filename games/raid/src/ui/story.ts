// Story mode panels: the conversation box, the companion's orders (tactics) and the
// journeyman's book (quests, stamps, reputation). DOM only; the rules are in story/*.

import { h, img } from "./dom";
import { headUrl, sprite as getSprite, spriteUrl } from "../engine/assets";
import { play } from "../engine/audio";
import { tr, getLang } from "../i18n";
import type { ProfileData } from "../save/schema";
import { NPC_BY_ID, BERUFUNG_BY_ID, COMPANION_BY_ID, STAMPS } from "../story/act1";
import { FOLLOWER_BY_ID } from "../game/follower";
import { choicesAt, startNode } from "../story/dialogue";
import { factionName, questLog, storyOf } from "../story/state";
import { FACTIONS, TACTICS, type Choice, type Effect, type Tactic, type T } from "../story/types";

const L = (de: string, en: string): string => (getLang() === "de" ? de : en);

/** Where the head is not on top of the figure or not over its feet: [right of the feet, above
 *  the feet, side] in world px (assets.ts headUrl). */
const HEADS: Record<string, readonly [number, number, number]> = {
  titheCount: [0, 66, 36], // the hat with the feather takes the top
  treasurer: [3, 78, 36],
  smithmaster: [9, 80, 36],
};

/** Picture of a speaker: the painted portrait if there is one, else the head of the figure's
 *  front frame, else the sprite itself (the travel catapult). */
function face(sprite: string): string {
  const frame = [`${sprite}_s_idle1`, `${sprite}_idle1`, `${sprite}_idle`].find((k) => !!getSprite(k));
  const px = Math.round(96 * Math.min(3, window.devicePixelRatio || 1));
  return spriteUrl(`portrait_${sprite}`, px) || (frame ? headUrl(frame, px, HEADS[sprite]) : spriteUrl(sprite, px));
}

export interface TalkHooks {
  /** Applies effects of a line or an answer (rewards, flags, water). */
  effects(e: Effect[]): void;
  /** Answers that change the shared world are the host's (co-op guests see them greyed). */
  worldLocked: boolean;
  /** Such an answer was taken: node id and the answer's index in it. */
  decided?(node: string, i: number): void;
  end(): void;
}

/** Runs one conversation in a box at the bottom of the screen. Returns a closer. */
export function showTalk(root: HTMLElement, p: ProfileData, npcId: string, hooks: TalkHooks): () => void {
  const npc = NPC_BY_ID[npcId];
  const box = h("div", { class: "talk plaque" });
  root.append(box);
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    box.remove();
    window.removeEventListener("keydown", onKey, true);
    hooks.end();
  };
  let keys: (() => void)[] = [];
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    const n = /^(Digit|Numpad)([1-9])$/.exec(e.code);
    const go = n ? keys[+n[2] - 1] : e.code === "Space" || e.code === "Enter" || e.code === "KeyF" ? keys.length === 1 ? keys[0] : undefined : undefined;
    if (go) {
      e.preventDefault();
      e.stopPropagation();
      go();
    }
  };
  window.addEventListener("keydown", onKey, true);

  const show = (id: string | null) => {
    if (!id) return close();
    const node = npc.dialogue.nodes[id];
    if (!node) return close();
    if (node.effects?.length) hooks.effects(node.effects);
    const speaker = node.who === npc.id ? npc : NPC_BY_ID[node.who];
    const name = node.who === "me" ? p.name : speaker ? tr(speaker.name) : node.who;
    const pic = node.who === "me" ? face(p.look) : face(speaker?.sprite ?? npc.sprite);
    const shown = choicesAt(node, p);
    keys = [];
    const answer = (c: Choice) => () => {
      play("click");
      if (c.effects?.length) hooks.effects(c.effects);
      if (c.effects?.some((e) => "pegel" in e)) hooks.decided?.(id, node.choices?.indexOf(c) ?? -1);
      show(c.next);
    };
    const rows = shown.map(({ choice, ok }, i) => {
      const locked = hooks.worldLocked && choice.effects?.some((e) => "pegel" in e);
      const usable = ok && !locked;
      if (usable) keys.push(answer(choice));
      else keys.push(() => play("thud"));
      return h("button", { class: `btn small talk-choice ${usable ? "" : "off"}`, disabled: !usable, onclick: usable ? answer(choice) : undefined },
        h("kbd", null, String(i + 1)), " ", tr(choice.text), locked ? ` (${L("nur Gastgeber", "host only")})` : "");
    });
    if (!shown.length) {
      const next = node.next ?? null;
      const go = () => {
        play("click");
        show(next);
      };
      keys.push(go);
      rows.push(h("button", { class: "btn small talk-choice", onclick: go }, h("kbd", { class: "key-only" }, "F"), " ", next ? L("Weiter", "Continue") : L("Ende", "End")));
    }
    box.replaceChildren(
      h("div", { class: "talk-face" }, img(pic, "")),
      h("div", { class: "stack talk-body" },
        h("div", { class: "talk-name" }, name, speaker && node.who !== "me" ? h("span", { class: "small muted-ink" }, ` · ${tr(speaker.role)}`) : null),
        h("div", { class: "talk-text" }, tr(node.text)),
        h("div", { class: "stack talk-choices" }, rows),
      ),
      h("button", { class: "btn small talk-x", title: "Esc", onclick: close }, "×"),
    );
  };
  show(startNode(npc.dialogue, p));
  return close;
}

export interface TacticHooks {
  order(mode: "follow" | "hold" | "attack"): void;
  tactic(t: Tactic): void;
  close(): void;
  /** Alone the world waits while this is open. */
  paused: boolean;
}

const TACTIC_NAME: Record<Tactic, T> = {
  careful: { de: "Vorsichtig", en: "Careful" },
  balanced: { de: "Ausgewogen", en: "Balanced" },
  wild: { de: "Wild", en: "Wild" },
};

/** Orders for the companion (T). Alone the game waits meanwhile (tactical pause). */
export function showTactics(root: HTMLElement, p: ProfileData, hooks: TacticHooks): () => void {
  const s = storyOf(p);
  // Orders go to whoever walks along: the story companion or a hired retainer. Only the companion has a stance.
  const c = p.follower ? FOLLOWER_BY_ID[p.follower.id] ?? null : null;
  const stance = c && s.companion?.id === c.id ? s.companion : null;
  const box = h("div", { class: "tactics plaque" });
  root.append(box);
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    box.remove();
    window.removeEventListener("keydown", onKey, true);
    hooks.close();
  };
  const act = (fn: () => void) => () => {
    play("click");
    fn();
    close();
  };
  const orders: [string, string, () => void][] = [
    ["1", L("Folgen", "Follow"), act(() => hooks.order("follow"))],
    ["2", L("Hier halten", "Hold here"), act(() => hooks.order("hold"))],
    ["3", L("Angreifen: Ziel am Zeiger", "Attack: target at cursor"), act(() => hooks.order("attack"))],
  ];
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Escape" || e.code === "KeyT") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    const n = /^Digit([1-3])$/.exec(e.code);
    if (n) {
      e.preventDefault();
      e.stopPropagation();
      orders[+n[1] - 1][2]();
    }
  };
  window.addEventListener("keydown", onKey, true);
  const render = () => {
    const cur = stance?.tactic ?? "balanced";
    box.replaceChildren(...([
      h("div", { class: "gold" }, hooks.paused ? L("Taktikpause", "Tactical pause") : L("Befehle", "Orders"), c ? ` · ${tr(c.name)}` : ""),
      c ? null : h("div", { class: "small" }, L("Noch kein Weggefährte dabei.", "No companion with you yet.")),
      c ? h("div", { class: "stack" }, orders.map(([k, label, fn]) => h("button", { class: "btn small", onclick: fn }, h("kbd", null, k), " ", label))) : null,
      stance ? h("div", { class: "row tactic-row" },
        h("span", { class: "small" }, L("Haltung:", "Stance:")),
        TACTICS.map((tc) => h("button", { class: `btn small ${tc === cur ? "active" : ""}`, onclick: () => { hooks.tactic(tc); render(); } }, tr(TACTIC_NAME[tc])))) : null,
      h("button", { class: "btn small", onclick: close }, h("kbd", { class: "key-only" }, "T"), " ", L("Weiter", "Resume")),
    ] as (HTMLElement | null)[]).filter((x): x is HTMLElement => !!x));
  };
  render();
  return close;
}

/** The journeyman's book (J): calling, stamps, quests, reputation, companion. */
export function bookPanel(p: ProfileData, onClose: () => void): HTMLElement {
  const s = storyOf(p);
  const b = s.berufung ? BERUFUNG_BY_ID[s.berufung] : null;
  const quests = questLog(p);
  const c = s.companion ? COMPANION_BY_ID[s.companion.id] : null;
  return h("div", { class: "screen dim" },
    h("div", { class: "panel stack book" },
      h("div", { class: "row" }, h("div", { class: "gold mission-title grow" }, L("Wanderbuch", "Journeyman's Book")),
        h("button", { class: "btn small", onclick: onClose }, L("Schließen", "Close"), h("kbd", { class: "key-only" }, " J"))),
      h("div", null, h("b", null, L("Berufung: ", "Calling: ")), b ? `${tr(b.name)} · ${tr(b.about)}` : L("noch keine (frag Karl in der Herberge)", "none yet (ask Karl at the hostel)")),
      h("div", null, h("b", null, L("Stempel: ", "Stamps: ")), s.stamps.length ? s.stamps.map((x) => tr(STAMPS[x])).join(", ") : "–", ` (${s.stamps.length}/${Object.keys(STAMPS).length})`),
      h("div", { class: "gold" }, L("Aufträge", "Quests")),
      quests.length
        ? h("div", { class: "stack" }, quests.map((q) => h("div", { class: `plaque book-quest ${q.done ? "done" : ""}` },
            h("b", null, `${q.main ? "★ " : ""}${tr(q.name)}${q.done ? " ✓" : ""}`), h("div", { class: "small" }, tr(q.text)),
            ...q.goals.map((g) => h("div", { class: `book-goal ${g.ok ? "done" : ""}` },
              h("div", null, `${g.ok ? "✓" : "○"} ${tr(g.text)}`),
              g.ok ? null : h("div", { class: "small book-where" }, `${L("Wo: ", "Where: ")}${tr(g.where)}`))))))
        : h("div", { class: "small" }, L("Noch keine Aufträge.", "No quests yet.")),
      h("div", { class: "gold" }, L("Ruf", "Reputation")),
      h("div", { class: "row wrap" }, FACTIONS.map((f) => h("span", { class: "chip plaque" }, `${tr(factionName(f))}: ${s.rep[f] > 0 ? "+" : ""}${s.rep[f]}`))),
      c ? h("div", null, h("b", null, `${tr(c.name)}: `), L(`Treue ${s.companion!.loyalty}/100`, `Loyalty ${s.companion!.loyalty}/100`)) : null,
    ),
  );
}

export interface TravelRow {
  label: string;
  /** Greyed out with this reason when set. */
  off?: string;
  go: () => void;
}

/** The wayside shrine: where one can travel from here. Same box and keys as a conversation. */
export function showTravel(root: HTMLElement, title: string, text: string, rows: TravelRow[], end: () => void): () => void {
  const box = h("div", { class: "talk plaque" });
  root.append(box);
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    box.remove();
    window.removeEventListener("keydown", onKey, true);
    end();
  };
  const pick = (r: TravelRow) => () => {
    if (r.off) return play("thud");
    play("click");
    close();
    r.go();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    const n = /^(Digit|Numpad)([1-9])$/.exec(e.code);
    const r = n ? rows[+n[2] - 1] : undefined;
    if (r) {
      e.preventDefault();
      e.stopPropagation();
      pick(r)();
    }
  };
  window.addEventListener("keydown", onKey, true);
  box.append(
    h("div", { class: "talk-face" }, img(spriteUrl("wegkreuz", 96), "")),
    h("div", { class: "stack talk-body" },
      h("div", { class: "talk-name" }, title),
      h("div", { class: "talk-text" }, text),
      h("div", { class: "stack talk-choices" },
        rows.map((r, i) => h("button", { class: `btn small talk-choice ${r.off ? "off" : ""}`, disabled: !!r.off, onclick: pick(r) },
          h("kbd", null, String(i + 1)), " ", r.label, r.off ? ` (${r.off})` : ""))),
    ),
    h("button", { class: "btn small talk-x", title: "Esc", onclick: close }, "×"),
  );
  return close;
}
