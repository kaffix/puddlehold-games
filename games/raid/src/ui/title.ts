// Title screen: the shared Puddlehold lobby (two doors, one question per step; draft A,
// 07.12.2026). Raid needs a hero for everything, so after "alone" or a room the hero step shows
// the three slots; a room choice is kept on the app until a hero is picked, then the camp opens
// on the co-op tab and runs it.

import type { App } from "../app";
import { h, img, fmtTime, fmtDate, confirmBox } from "./dom";
import { spriteUrl, hasGroup } from "../engine/assets";
import { NEW_HERO_LOOKS } from "../engine/world";
import { normalizeRoom } from "../net/p2p";
import { ROOM_MODE, randomRoomName } from "../net/rooms";
import { loadApi } from "../net/api";
import { t, getLang, setLang } from "../i18n";
import { showSaves } from "./saves";
import { mountLobby, type LobbyHandle } from "../vendor/puddlehold-lobby/lobby.js";
import "../vendor/puddlehold-lobby/lobby.css";
import { play as sfx } from "../engine/audio";
import { soundButton } from "./sound";
import { accountStrip } from "./account";
import type { PendingCoop } from "../app";
import type { SaveMeta } from "../save/schema";

const SLOTS = 3;
const NAME_KEY = "raid.lobbyName";
/** The lobby on the title screen; replaced on every redraw so its polling never runs twice. */
let lobbyUi: LobbyHandle | null = null;
/** The hero step is on screen: after a lobby choice, and while its saves dialogs come back to it. */
let heroStep = false;
/** The lobby step "back" returns to (the hero step was reached from this door). */
let backTo: "solo" | "mp" = "solo";
/** Set by "back": the next lobby mount opens that step instead of the two doors. */
let reopen: "solo" | "mp" | null = null;

export async function showTitle(app: App) {
  const all = await app.saves.listProfiles();
  // Heroes this build cannot open (e.g. saved by an older build with another key) stay
  // visible but never take part in solo or co-op, which would only land on the backups.
  const broken = new Set<number>();
  for (const i of all.keys()) if (!(await app.saves.readable(i))) broken.add(i);
  const metas = new Map([...all].filter(([i]) => !broken.has(i)));
  // Opened with ?play=solo: one hero plays at once, otherwise the slots ask.
  if (app.pendingSolo) {
    app.pendingSolo = false;
    if (metas.size === 1) return openSlot(app, [...metas.keys()][0]);
    heroStep = true;
    backTo = "solo";
  }
  const pc = app.pendingCoop;
  if (pc) heroStep = true;
  if (!heroStep) {
    // Welcome screen: the logo over the camp, then the lobby with its two doors.
    const lobbyEl = h("div", { class: "title-lobby" });
    app.setScreen(h("div", { class: "screen title-screen" }, titleLogo(), lobbyEl));
    mountTitleLobby(app, lobbyEl, metas);
    return;
  }
  const slots = [];
  for (let i = 0; i < SLOTS; i++) {
    const m = metas.get(i);
    const bad = all.get(i);
    if (!m && bad) {
      slots.push(
        h("div", { class: "plain slot-card filled" },
          h("div", { class: "meta" },
            h("div", { class: "gold" }, bad.name),
            h("div", null, `${t("level")} ${bad.level}`),
            h("div", { class: "muted" }, t("slot_unreadable")),
          ),
          h("div", { class: "row", style: "justify-content:center" },
            h("button", {
              class: "btn",
              onclick: async () => {
                if (await confirmBox(app.root, t("delete_confirm"), t("yes"), t("no"))) {
                  await app.saves.deleteProfile(i);
                  newHero(app, i);
                }
              },
            }, t("slot_replace")),
            h("button", { class: "btn small", onclick: () => showSaves(app, i, () => showTitle(app)) }, t("backups")),
          ),
        ),
      );
    } else if (m) {
      slots.push(
        h("div", { class: "plain slot-card filled" },
          h("div", { class: "slot-portrait" }, img(spriteUrl(`portrait_${m.look ?? "lancelot"}`, 128) || spriteUrl("portrait_lancelot", 128))),
          h("div", { class: "meta" },
            h("div", { class: "gold" }, m.name),
            h("div", null, `${t("level")} ${m.level}`),
            h("div", { class: "muted" }, `${t("playtime")}: ${fmtTime(m.playtimeSec)}`),
            h("div", { class: "muted" }, m.location),
            h("div", { class: "muted" }, `${t("saved")}: ${fmtDate(m.savedAt)}`),
          ),
          h("div", { class: "row", style: "justify-content:center" },
            h("button", { class: `btn ${pc ? "green" : ""}`, onclick: () => openSlot(app, i) }, pc ? t("coop_pick_this") : t("play")),
            h("button", { class: "btn small", onclick: () => showSaves(app, i, () => showTitle(app)) }, t("backups")),
            h("button", {
              class: "btn small danger",
              onclick: async () => {
                if (await confirmBox(app.root, t("delete_confirm"), t("yes"), t("no"))) {
                  await app.saves.deleteProfile(i);
                  void showTitle(app);
                }
              },
            }, "✕"),
          ),
        ),
      );
    } else {
      slots.push(
        h("div", { class: "plain slot-card" },
          h("div", { class: "muted slot-empty" }, t("slot_empty")),
          h("div", { class: "row", style: "justify-content:center" },
            h("button", { class: "btn", onclick: () => newHero(app, i) }, t("new_hero")),
            h("button", { class: "btn small", onclick: () => showSaves(app, i, () => showTitle(app)) }, t("backups")),
          ),
        ),
      );
    }
  }
  // Hero step: the same place in every Puddlehold game, back bottom left like in the lobby.
  const screen = h("div", { class: "screen title-screen" },
    titleLogo(),
    h("div", { class: "panel stack title-panel" },
      pc ? pendingBanner(app, pc, metas.size > 0) : null,
      h("div", { class: "row title-head" }, h("div", { class: "gold section-title grow" }, t("heroes_title")), accountStrip(app)),
      !pc && !metas.size ? h("div", null, t("hero_first")) : null,
      h("div", { class: "slots" }, slots),
      app.persistent ? null : h("div", { class: "muted" }, t("install_hint")),
      h("div", { class: "row" },
        h("button", { class: "btn back", onclick: () => backToLobby(app) }, t("step_back")),
        h("div", { class: "grow" }),
        soundButton(true),
      ),
      legalLine(),
    ),
  );
  app.setScreen(screen);
}

function titleLogo(): HTMLElement {
  return h("div", { class: "title-logo" },
    h("div", { class: "title-name" }, t("title")),
    h("div", { class: "plaque title-sub" }, t("subtitle")),
  );
}

/** Back from the hero step to the lobby step it came from; a room choice is dropped. */
function backToLobby(app: App) {
  sfx("click");
  app.pendingCoop = null;
  heroStep = false;
  reopen = backTo;
  void showTitle(app);
}

function mountTitleLobby(app: App, el: HTMLElement, metas: Map<number, SaveMeta>) {
  lobbyUi?.destroy();
  lobbyUi = mountLobby(el, {
    game: "raid",
    lang: getLang,
    setLang: (l) => { setLang(l); void showTitle(app); },
    name: { get: () => lobbyName(metas), set: (v) => saveLobbyName(v) },
    roomTitle: () => randomRoomTitle(),
    api: loadApi(),
    onCreate: ({ mode, title, pw, max }) => {
      if (mode === ROOM_MODE) chooseCoop(app, { kind: "host", listed: true, title, pw, max }, metas);
    },
    onJoin: ({ room, pw }) => {
      const r = normalizeRoom(room);
      if (r) chooseCoop(app, { kind: "join", room: r, pw }, metas);
    },
    onSolo: () => pickForSolo(app, metas),
    next: () => "hero",
    ...(reopen ? { step: reopen } : {}),
    // Imprint and privacy policy must be reachable from the first screen, not only from the in-game menu.
    foot: () => legalLinks(getLang()),
  });
  reopen = null;
  // Leaving the title screen (hero opened) stops the lobby's room and chat polling.
  const handle = lobbyUi;
  const watch = new MutationObserver(() => {
    if (el.isConnected) return;
    watch.disconnect();
    handle.destroy();
    if (lobbyUi === handle) lobbyUi = null;
  });
  watch.observe(app.root, { childList: true });
}

/** The same links as a line of their own (camp: story page and lobby). */
export function legalLine(): HTMLElement {
  const el = h("div", { class: "small muted legal-line" });
  el.innerHTML = legalLinks(getLang());
  return el;
}

function legalLinks(lang: string): string {
  const en = lang === "en";
  const a = (href: string, text: string) => `<a href="https://puddlehold.com/${href}" target="_blank" rel="noopener">${text}</a>`;
  return `<span class="title-legal">${a("impressum.html", en ? "Imprint" : "Impressum")} · ${a("datenschutz.html", en ? "Privacy" : "Datenschutz")} · ${a("chatregeln.html", en ? "Chat rules" : "Chat-Regeln")}</span>`;
}

/** Chat name: the one typed in the lobby, else the hero saved last. */
function lobbyName(metas: Map<number, SaveMeta>): string {
  try {
    const v = localStorage.getItem(NAME_KEY);
    if (v) return v;
  } catch {
    /* storage may be unavailable */
  }
  return [...metas.values()].sort((a, b) => b.savedAt - a.savedAt)[0]?.name ?? "";
}

function saveLobbyName(v: string) {
  try {
    localStorage.setItem(NAME_KEY, v.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 20));
  } catch {
    /* storage may be unavailable */
  }
}

function randomRoomTitle(): string {
  return randomRoomName(getLang());
}

/** Campaign alone: one hero plays at once, otherwise the hero slots ask. */
function pickForSolo(app: App, metas: Map<number, unknown>) {
  sfx("click");
  app.pendingCoop = null;
  backTo = "solo";
  if (metas.size === 1) return openSlot(app, [...metas.keys()][0]);
  heroStep = true;
  void showTitle(app);
}

function openSlot(app: App, slot: number) {
  void app.openProfile(slot).then((ok) => {
    // leaving the game later starts at the lobby again
    if (ok) { heroStep = false; return; }
    app.toast(t("slot_unreadable"), "warn", 6000);
    showSaves(app, slot, () => showTitle(app));
  });
}

function pendingBanner(app: App, pc: PendingCoop, hasHero: boolean) {
  const what = pc.kind === "host" ? t("coop_pick_host") : t("coop_pick_join", { c: pc.room });
  return h("div", { class: "plain row coop-banner" },
    h("span", { class: "grow" }, hasHero ? what : `${what} ${t("coop_pick_first")}`),
    h("button", { class: "btn small", onclick: () => backToLobby(app) }, t("cancel")),
  );
}

/** Keeps the co-op choice until a hero is picked; with a single hero it goes straight on. */
function chooseCoop(app: App, pc: PendingCoop, metas: Map<number, unknown>) {
  sfx("click");
  app.pendingCoop = pc;
  backTo = "mp";
  if (metas.size === 1) return openSlot(app, [...metas.keys()][0]);
  heroStep = true;
  void showTitle(app);
}

function newHero(app: App, slot: number) {
  let look = "lancelot";
  const input = h("input", { type: "text", maxlength: 20, value: "", placeholder: t("name") }) as HTMLInputElement;
  const grid = h("div", { class: "looks" });
  const paint = () => {
    grid.replaceChildren(
      ...NEW_HERO_LOOKS.map((l) =>
        h("button", { class: `look ${l === look ? "sel" : ""}`, onclick: () => { look = l; paint(); } },
          img(spriteUrl(`portrait_${l}`, 96) || spriteUrl("portrait_lancelot", 96)),
        ),
      ),
    );
  };
  paint();
  const screen = h("div", { class: "screen" },
    h("div", { class: "panel stack", style: "width:min(620px,100%)" },
      h("div", { class: "big gold" }, t("new_hero")),
      input,
      h("div", null, t("choose_look")),
      grid,
      h("div", { class: "row" },
        h("button", {
          class: "btn",
          onclick: () => {
            if (!hasGroup(look)) { /* loaded on create */ }
            heroStep = false;
            void app.createProfile(slot, input.value || t("default_hero"), look);
          },
        }, t("create")),
        h("button", { class: "btn small", onclick: () => void showTitle(app) }, t("cancel")),
      ),
    ),
  );
  app.setScreen(screen);
  setTimeout(() => input.focus(), 50);
}
