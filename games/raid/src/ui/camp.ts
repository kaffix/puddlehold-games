// Siege camp: Lande unter story, gear, merchant, smith, spell tutor, backups.

import type { App } from "../app";
import { h, img } from "./dom";
import { hasGroup, loadGroups, spriteUrl } from "../engine/assets";
import { t, tr, getLang, setCoinWorld } from "../i18n";
import { MISSIONS, MISSION_BY_ID, type WorldId } from "../game/content/missions";
import { entryArea } from "../story/flow";
import { currentGoal } from "../story/state";
import { CAMPAIGN, CAMPAIGN_ACTS, actState, currentRealm, roman, type CampaignRealm } from "../story/campaign";
import { slotUnlocked } from "../game/progression";
import { ENCHANTS } from "../game/content/items";
import { L, itemLines, itemName, itemTile, rarityLabel, rarityName, slotName as slotNameOf, versusWorn } from "./items";
import { charTab, gearTab, stashTab, selectItem } from "./inventory";
import { CATEGORIES, SPELL_LIST, SPELLS, type SpellDef } from "../game/content/spells";
import { ATTR_NOTICE, SPELLBOOK_NOTICE } from "../save/migrate";
import { rankNote, spellStats, spellSummary, synergyText, talentText } from "../game/content/spelldesc";
import { INVENTORY_LIMIT, isEquipped, itemByUid, nextMission, setLoadout } from "../game/profile";
import {
  GAMBLE_ODDS, SUPPLIES, ascend, ascendCost, buyItem, buyShard, buySupply, empower, empowerCost, finishEnchantChoice, frontier, frontierPower,
  GAMBLE_SLOTS, gamblePrice, hasSupply, openMysteryChest, purchased, reforge, reforgeCost, reforgeTarget, restock, restockPrice, shardPrice, shardsLeft,
  shopOffers, startEnchantChoice, supplyPrice, type Cost, type Offer, type SupplyDef,
} from "../game/economy";
import type { Slot } from "../game/content/items";
import { heroStats, spellGearMul } from "../game/stats";
import { itemIconImg } from "../engine/icons";
import { mulberry32 } from "../game/rng";
import type { ProfileData } from "../save/schema";
import { renderSaves } from "./saves";
import { legalLine } from "./title";
import { chronicleTab, followerTab } from "./chronicle";
import { TITLE_BY_ID, heroTitle, parseCrest } from "../game/chronicle";
import { crestImg, preloadCrests } from "../engine/crest";
import { renderSpellbook } from "./spellbook";
import { play } from "../engine/audio";
import { soundButton } from "./sound";
import { MAX_PLAYERS, type CoopPlayer } from "../net/coop";
import { fetchRooms, type OpenRoom } from "../net/rooms";
import { CHAT_MAX } from "../net/coop";
import { CHAT_COLORS } from "./chat";
import { reportFlag, hiddenChat } from "./report";
import type { LobbyPlayer } from "../net/lobby";
import { ico } from "./icons";


let selWorld: WorldId | 0 = 0;
let selItem: string | null = null;
// Manual double-click: every click re-renders the tiles, so the browser's dblclick never fires.
let lastClick = { uid: "", at: 0 };
let selSpell: string | null = null;
let curTab = "story";

/** Redraws the camp tab that is open (co-op changes: someone joined, left, levelled up). */
export function refreshCamp(app: App) {
  if (app.mode !== "camp" || !app.profile) return;
  // Do not throw away what the player is typing.
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active.closest(".camp")) return;
  showCamp(app, curTab);
}

export function showCamp(app: App, tab: string) {
  const p = app.profile!;
  curTab = tab;
  // Coins are named after the realm on the map table (thaler, akçe, mon).
  setCoinWorld(selWorld || (MISSIONS.find((x) => x.id === (p.missionState?.missionId ?? nextMission(p, 0)))?.world ?? 1));
  if (p.campaignFlags.includes(SPELLBOOK_NOTICE)) {
    // Shown once after the spellbook became class trees: every point came back.
    p.campaignFlags = p.campaignFlags.filter((f) => f !== SPELLBOOK_NOTICE);
    app.toast(t("spellbook_rebound"), "good", 10000);
    void app.saveNow();
  }
  if (p.campaignFlags.includes(ATTR_NOTICE)) {
    p.campaignFlags = p.campaignFlags.filter((f) => f !== ATTR_NOTICE);
    app.toast(t("attrs_arrived"), "good", 12000);
    void app.saveNow();
  }
  const body = h("div", { class: "panel camp-body" });
  const tabs: [string, string][] = [
    ["story", t("tab_story")],
    ["gear", t("tab_gear")],
    ["char", t("tab_char")],
    ["stash", t("tab_stash")],
    ["shop", t("tab_shop")],
    ["smith", t("tab_smith")],
    ["spells", t("tab_spells")],
    ["follower", t("tab_follower")],
    ["chronicle", t("tab_chronicle")],
    ["coop", t("coop_tab")],
    ["saves", t("tab_saves")],
  ];
  const coins = h("span", { class: "coins" },
    img(spriteUrl("proj_coin_0", 32), "coin-ico"), String(p.currency.taler),
    img(spriteUrl("relic_kronkorken", 32), "coin-ico"), String(p.currency.splitter),
  );
  const top = h("div", { class: "plain camp-top" },
    img(spriteUrl(`portrait_${p.look}`, 64), "coin-ico"),
    h("span", { class: "gold" }, p.name),
    heroTitle(p) ? h("span", { class: "hero-title" }, tr(heroTitle(p)!.name)) : null,
    h("span", null, `${t("level")} ${p.level}`),
    p.skillPoints > 0 ? h("span", { class: "chip plaque" }, t("skill_points", { n: p.skillPoints })) : null,
    coins,
    app.coop ? h("span", { class: "chip plaque coop-chip" }, t("coop_chip", { n: app.coop.players().length || 1 })) : null,
    h("span", { class: "spacer" }),
    h("div", { class: "tabs" },
      tabs.map(([id, label]) => h("button", { class: `btn small ${id === tab ? "active" : ""}`, onclick: () => { play("click"); showCamp(app, id); } }, label)),
    ),
    soundButton(),
    h("button", { class: "btn small", onclick: async () => { app.leaveCoop(); await app.flush(); app.profile = null; app.slot = -1; app.toTitle(); } }, t("to_title")),
  );
  const screen = h("div", { class: "camp" }, top, body);
  app.setScreen(screen);
  app.lobbyView = null;
  document.body.classList.toggle("lobby-open", false);
  const rerender = () => showCamp(app, tab);
  const commit = () => {
    app.scheduleSave();
    rerender();
  };
  switch (tab) {
    case "gear":
      return gearTab(app, p, body, commit);
    case "char":
      return charTab(app, p, body, commit);
    case "stash":
      return stashTab(app, p, body, commit);
    case "shop":
      return shopTab(app, p, body, commit);
    case "smith":
      return smithTab(app, p, body, commit);
    case "spells":
      return spellsTab(app, p, body, commit);
    case "follower":
      return followerTab(app, p, body, commit);
    case "chronicle":
      return chronicleTab(app, p, body, commit);
    case "saves":
      return void renderSaves(app, app.slot, body, () => showCamp(app, "saves"));
    case "coop":
      // The lobby (PeerJS) connects only here, never just for choosing a hero.
      app.enterLobby();
      return coopTab(app, body);
    default:
      return storyTab(app, p, body);
  }
}

// ---------- story mode ----------

let shownRealm: CampaignRealm["id"] | null = null;

function storyTab(app: App, p: ProfileData, body: HTMLElement) {
  // Set out at least once: an area remembered (looking at this page alone creates the story state).
  const started = Object.keys(p.story?.areas ?? {}).length > 0;
  const id = entryArea(p, (a) => !!MISSION_BY_ID[`story.${a}`]);
  const area = MISSION_BY_ID[`story.${id}`];
  const guest = app.coop?.role === "guest";
  const goal = currentGoal(p);
  const realm = CAMPAIGN.find((r) => r.id === shownRealm) ?? currentRealm(p);
  // Boss portraits need their sprite sheets; load them once, then draw the page again.
  const missing = realm.acts.map((a) => a.bossSprite).filter((g): g is string => !!g && !hasGroup(g));
  if (missing.length) void loadGroups(missing).then(() => body.isConnected && storyTab(app, p, body)).catch(() => undefined);
  const enter = (to: string) => { play("click"); void app.enterArea(to, null); };
  const beaten = CAMPAIGN_ACTS.filter((a) => actState(p, a) === "done").length;
  const tabs = CAMPAIGN.map((r) => {
    const n = r.acts.filter((a) => actState(p, a) === "done").length;
    return h("button", {
      class: `btn small realm-tab ${r === realm ? "active" : ""}`,
      onclick: () => { play("click"); shownRealm = r.id; storyTab(app, p, body); },
    }, `${tr(r.name)} `, h("span", { class: "realm-count" }, `${n}/5`));
  });
  const cards = realm.acts.map((a) => {
    const state = actState(p, a);
    const pic = a.bossSprite && state !== "locked" ? bossFace(a.bossSprite) : "";
    const go = !guest && a.area && (state === "done" || state === "now") ? () => enter(a.area!) : null;
    return h(go ? "button" : "div", { class: `act-card act-${state}`, onclick: go ?? undefined, title: go ? t("story_act_enter") : "" },
      h("div", { class: "act-scene", style: `background-image:url(${campaignArt(`act${a.n}`)})` },
        h("span", { class: "act-no" }, t("story_act_n", { n: roman(a.n) })),
        h("span", { class: "act-tag" }, t(`story_act_${state}` as "story_act_done"))),
      h("div", { class: "act-body" },
        h("div", { class: "act-face" }, pic ? img(pic, tr(a.boss)) : ico(state === "soon" ? "scroll" : "lock")),
        h("div", { class: "act-text" },
          h("div", { class: "act-name" }, tr(a.name)),
          h("div", { class: "act-boss" }, ico("skull"), ` ${tr(a.boss)}`))),
    );
  });
  body.replaceChildren(
    h("div", { class: "stack story-card" },
      h("div", { class: "gold mission-title" }, ico("swords"), ` ${t("story_title")}`),
      h("div", { class: "plain" }, t("story_intro")),
      h("div", { class: "row realm-tabs" }, ...tabs, h("span", { class: "muted grow realm-total" }, t("story_progress", { n: beaten, of: CAMPAIGN_ACTS.length }))),
      h("div", { class: `realm-head realm-${realm.id}` },
        h("div", { class: "realm-pic", style: `background-image:url(${campaignArt(`realm_${realm.id}`)})` }),
        h("div", { class: "plaque realm-plate" },
          h("div", { class: "realm-name" }, tr(realm.name)),
          h("div", { class: "realm-pips" }, ...realm.acts.map((a) => h("span", { class: `pip act-${actState(p, a)}` }))),
          h("div", { class: "realm-text" }, tr(realm.text)),
          h("div", { class: "realm-acts" }, t("story_realm_acts", { n: realm.acts.filter((a) => actState(p, a) === "done").length })))),
      h("div", { class: "act-grid" }, ...cards),
      goal ? h("div", { class: "plaque story-goal" }, `★ ${tr(goal)}`) : null,
      guest
        ? h("div", { class: "plain" }, t("story_guest_wait"))
        : h("button", { class: "btn", onclick: () => enter(id) }, started ? t("story_continue", { a: tr(area.name) }) : t("story_start")),
      h("div", { class: "small muted key-only" }, t("story_controls")),
      h("div", { class: "small muted touch-only" }, t("story_controls_touch")),
      h("div", { class: "small muted" }, t("story_meet")),
      // Imprint and privacy policy are reachable from the camp too, not only from the title screen.
      legalLine(),
    ),
  );
}

/** Realm vistas and act pictures, rendered with the game's own tiles (tools/genvista.py, scripts/campaign-art.cjs). */
function campaignArt(key: string): string {
  return `${import.meta.env.BASE_URL}assets/campaign/${key}.webp`;
}

/** Boss portrait from its sheet (idle frame facing the viewer). */
function bossFace(sprite: string): string {
  return spriteUrl(`portrait_${sprite}`, 96) || spriteUrl(`${sprite}_s_idle1`, 96) || spriteUrl(`${sprite}_idle1`, 96);
}

// ---------- co-op ----------

let roomCache: { at: number; rooms: OpenRoom[] | null } | null = null;

/**
 * Lobby, as in Diablo 2: the channel's chat on the left, who is online on the right, and
 * below them the games to open or join.
 */
function lobbyPanel(app: App): HTMLElement {
  const net = app.lobby;
  const head = h("div", { class: "gold lobby-head" });
  const log = h("div", { class: "lobby-log" });
  const input = h("input", { type: "text", class: "grow", maxlength: String(CHAT_MAX), placeholder: t("chat_ph"), enterkeyhint: "send" }) as HTMLInputElement;
  const send = () => {
    const text = input.value.trim();
    if (!text || !net.online) return;
    net.say(text);
    input.value = "";
    input.focus();
  };
  input.addEventListener("keydown", (e) => {
    // While typing, no game shortcut may fire.
    e.stopPropagation();
    if (e.key === "Enter") send();
  });
  const people = h("div", { class: "lobby-people" });
  const count = h("div", { class: "gold lobby-head" });
  const statusLabel = (p: LobbyPlayer) => t(`lobby_st_${p.status}` as "lobby_st_camp");
  const update = () => {
    if (!log.isConnected) return;
    head.replaceChildren(ico("chat"), ` ${net.online ? t("lobby_channel", { n: net.channel }) : t(net.role === "joining" ? "lobby_joining" : "lobby_offline")}`);
    const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
    log.replaceChildren(
      ...(net.history.length
        ? net.history.filter((l) => !hiddenChat(l)).map((l) => h("div", { class: l.mine ? "mine" : "" }, h("b", { style: `color:${CHAT_COLORS[l.slot] ?? CHAT_COLORS[0]}` }, `${l.name}:`), " ", l.text, reportFlag(l, update)))
        : [h("div", { class: "muted-ink" }, t(net.online ? "lobby_quiet" : "chat_empty"))]),
    );
    if (atEnd) log.scrollTop = log.scrollHeight;
    input.disabled = !net.online;
    const list = net.online ? net.players() : [];
    count.replaceChildren(ico("people"), ` ${t("lobby_online", { n: list.length })}`);
    people.replaceChildren(
      ...list.map((p, i) =>
        h("div", { class: "plain row lobby-player" },
          img(spriteUrl(`portrait_${p.look}`, 48), "coin-ico"),
          p.crest && parseCrest(p.crest) ? crestImg(parseCrest(p.crest)!, 40) : null,
          h("div", { class: "grow lobby-who" },
            h("span", { class: "gold" }, p.name, i === 0 ? ` (${t("coop_you")})` : ""),
            p.title && TITLE_BY_ID[p.title] ? h("span", { class: "small hero-title" }, tr(TITLE_BY_ID[p.title].name)) : null,
            h("span", { class: "small" }, `${t("level")} ${p.level} · `, h("span", { class: `lobby-st st-${p.status}` }, statusLabel(p))),
          ),
        )),
    );
    if (!list.length) people.append(h("div", { class: "muted" }, t(net.role === "joining" ? "lobby_joining" : "lobby_offline")));
  };
  app.lobbyView = update;
  document.body.classList.add("lobby-open");
  const el = h("div", { class: "lobby" },
    h("div", { class: "plain stack lobby-chat" }, head, log, h("div", { class: "row" }, input, h("button", { class: "btn small", onclick: send }, t("lobby_send")))),
    h("div", { class: "plain stack lobby-side" }, count, people, h("div", { class: "small muted" }, t("lobby_note"))),
  );
  queueMicrotask(update);
  void preloadCrests().then(() => update());
  return el;
}

function coopTab(app: App, body: HTMLElement) {
  const c = app.coop;
  if (!c || (c.role === "guest" && !c.pid)) {
    const connecting = !!c;
    const code = h("input", { type: "text", maxlength: 12, inputmode: "numeric", placeholder: t("coop_code_ph"), autocomplete: "off" }) as HTMLInputElement;
    const pw = h("input", { type: "password", maxlength: 24, placeholder: t("coop_pw_ph"), autocomplete: "off" }) as HTMLInputElement;
    const listed = h("input", { type: "checkbox", checked: true }) as HTMLInputElement;
    const join = () => {
      const v = code.value.replace(/\s+/g, "");
      if (!v) return code.focus();
      play("click");
      void app.joinCoop(v, pw.value);
    };
    // A locked game from the list: its code goes into the field, the password is asked there.
    const pick = (r: OpenRoom) => {
      if (!r.lock) return void app.joinCoop(r.room);
      code.value = r.room;
      pw.focus();
    };
    pw.addEventListener("keydown", (e) => {
      if (e.key === "Enter") join();
    });
    code.addEventListener("keydown", (e) => {
      if (e.key === "Enter") join();
    });
    const list = h("div", { class: "stack coop-rooms" }, h("div", { class: "muted" }, "…"));
    body.replaceChildren(
      lobbyPanel(app),
      h("div", { class: "stack coop" },
        h("div", { class: "gold mission-title" }, ico("swords"), ` ${t("lobby_games")}`),
        h("div", null, t("coop_intro")),
        h("div", { class: "muted" }, t("coop_free_note")),
        connecting
          ? h("div", { class: "plain" }, t("coop_connecting"))
          : h("div", { class: "row coop-actions" },
              h("div", { class: "plain stack grow" },
                h("button", { class: "btn green", onclick: () => { play("click"); void app.hostCoop({ listed: listed.checked }); } }, t("coop_host")),
                h("label", { class: "muted row" }, listed, t("coop_public")),
              ),
              h("div", { class: "plain stack grow" },
                code,
                pw,
                h("button", { class: "btn", onclick: join }, t("coop_join")),
              ),
            ),
        connecting ? null : h("div", { class: "gold" }, t("coop_open_rooms")),
        connecting ? null : list,
        legalLine(),
      ),
    );
    if (!connecting) void showRooms(list, pick);
    return;
  }
  const players = c.players();
  const link = `${location.origin}${location.pathname}?room=${c.room}&join=1`;
  body.replaceChildren(
    h("div", { class: "stack coop" },
      h("div", { class: "gold mission-title" }, t("coop_title")),
      h("div", { class: "row" },
        h("span", { class: "chip plaque coop-code" }, t("coop_room", { c: c.room })),
        c.role === "host"
          ? h("button", { class: "btn small", onclick: () => {
              void navigator.clipboard?.writeText(link).then(() => app.toast(t("coop_copied"), "good"), () => app.toast(link, "info", 10000));
            } }, t("coop_invite"))
          : null,
      ),
      h("div", null, c.role === "host" ? t("coop_host_hint") : t("coop_guest_hint")),
      h("div", { class: "gold" }, t("coop_players", { n: players.length, m: c.role === "host" ? c.net.max : MAX_PLAYERS })),
      h("div", { class: "stack coop-players" }, players.map((x) => playerRow(app, x))),
      h("div", { class: "row" },
        c.role === "host" ? h("button", { class: "btn", onclick: () => showCamp(app, "story") }, t("tab_story")) : null,
        h("button", { class: "btn danger", onclick: () => { play("click"); app.leaveCoop(); } }, c.role === "host" ? t("coop_close") : t("coop_leave")),
      ),
    ),
  );
}

function playerRow(app: App, x: CoopPlayer) {
  const me = app.coop?.role === "host" ? x.host : x.pid === (app.coop?.role === "guest" ? app.coop.pid : "");
  return h("div", { class: "plain row coop-player" },
    img(spriteUrl(`portrait_${x.look}`, 48), "coin-ico"),
    h("span", { class: "gold grow" }, x.name, me ? ` (${t("coop_you")})` : ""),
    h("span", null, `${t("level")} ${x.level}`),
    x.host ? h("span", { class: "chip plaque" }, t("coop_host_tag")) : null,
    x.inMission ? h("span", { class: "muted" }, t("coop_in_mission")) : null,
  );
}

/** Fills el with the open co-op games (camp co-op tab). */
export async function showRooms(el: HTMLElement, onJoin: (r: OpenRoom) => void) {
  if (!roomCache || Date.now() - roomCache.at > 8000) roomCache = { at: Date.now(), rooms: await fetchRooms() };
  const rooms = roomCache.rooms ?? [];
  if (!el.isConnected) return;
  el.replaceChildren(
    ...(rooms.length
      ? rooms.map((r) =>
          h("div", { class: "plain row" },
            h("span", { class: "gold grow" }, r.lock ? ico("lock") : null, `${r.lock ? " " : ""}${r.name ?? r.room}`),
            h("span", null, `${r.n} / ${r.max}`),
            r.run ? h("span", { class: "muted" }, t("coop_in_mission")) : null,
            h("button", { class: "btn small", disabled: r.n >= r.max, onclick: () => onJoin(r) }, t("coop_join")),
          ))
      : [h("div", { class: "muted" }, t("coop_no_rooms"))]),
  );
}

// ---------- items ----------

// ---------- merchant ----------

const slotName = (sl: Slot) => slotNameOf(sl);

/** Where the wares are made for: the hardest story area so far (old heroes: the next mission). */
function frontierName(p: ProfileData): string {
  const f = frontier(p);
  if (f.area) return tr(MISSION_BY_ID[`story.${f.area}`].name);
  const m = MISSIONS.find((x) => x.tier === f.tier);
  return `${m ? tr(m.name) : ""} · ${t(`diff_${f.difficulty}` as "diff_0")}`;
}

let lastChest: string | null = null;

function priceButton(p: ProfileData, price: number, label: string, onBuy: () => boolean, extra?: { disabled?: boolean; done?: string; shards?: number }) {
  const shards = extra?.shards ?? 0;
  const poor = p.currency.taler < price || p.currency.splitter < shards;
  const cost = costText({ taler: price, splitter: shards });
  return h("button", {
    class: "btn small",
    disabled: !!extra?.disabled || !!extra?.done || poor,
    onclick: () => void onBuy(),
  }, extra?.done ?? (poor ? `${cost} · ${t("not_enough")}` : `${label} · ${cost}`));
}

export function shopTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  const sold = purchased(p);
  const offers = shopOffers(p);
  const done = (ok: boolean, sound = "coin") => {
    if (ok) {
      play(sound);
      void app.saveNow();
      commit();
    }
    return ok;
  };
  const bagFull = p.inventory.length >= INVENTORY_LIMIT;
  const tag = (o: Offer) =>
    o.kind === "deal" ? h("span", { class: "chip deal" }, L("Tagesangebot −20 %", "Daily deal −20%"))
    : o.kind === "shelf" ? h("span", { class: "chip" }, slotName(o.key as Slot))
    : h("span", { class: "chip" }, L("Freie Ware", "Open stock"));
  const offerCard = (o: Offer) => {
    const it = o.item;
    const isSold = sold.includes(o.key);
    return h("div", { class: `plaque offer o-${o.kind} ${isSold ? "sold" : ""}` },
      h("div", { class: "row" }, tag(o), h("span", { class: "spacer" }), versusWorn(p, it)),
      h("div", { class: "row" },
        h("div", { class: `item ${it.rarity} mini` }, itemIconImg(it.def, it.rarity, 96), h("i", { class: "gem" })),
        h("div", { class: "grow" }, h("div", { class: `r-${it.rarity}` }, itemName(it)), h("div", null, `${rarityName(it)} · ${t("power")} ${it.power}`)),
      ),
      ...itemLines(it),
      h("span", { class: "spacer" }),
      priceButton(p, o.price, t("buy"), () => done(buyItem(p, o.key)), { done: isSold ? t("sold") : undefined, disabled: bagFull }),
    );
  };
  const chestItem = lastChest ? itemByUid(p, lastChest) : undefined;
  const gamble = gamblePrice(p);
  const chest = h("div", { class: "plaque offer chest-card" },
    h("div", { class: "row" }, img(spriteUrl("chest", 96), "big-ico"),
      h("div", { class: "grow" },
        h("div", { class: "r-epic" }, L("Geheimnisvolle Truhe", "Mystery Chest")),
        h("div", null, L(`Mindestens Selten · ${Math.round(GAMBLE_ODDS.epic * 100)} % Episch · ${Math.round(GAMBLE_ODDS.relic * 100)} % Legendär`, `At least rare · ${Math.round(GAMBLE_ODDS.epic * 100)}% epic · ${Math.round(GAMBLE_ODDS.relic * 100)}% legendary`)),
        h("div", { class: "r-common" }, L("Jede weitere Truhe kostet mehr, bis zum nächsten Endgegner oder Lager.", "Each further chest costs more until the next boss or camp.")),
      ),
    ),
    h("div", { class: "chest-buttons" },
      GAMBLE_SLOTS.map((slot) => priceButton(p, gamble, slotName(slot), () => {
        const it = openMysteryChest(p, slot);
        if (it) lastChest = it.uid;
        return done(!!it, it?.rarity === "relic" || it?.rarity === "epic" ? "chest" : "loot");
      }, { disabled: bagFull })),
    ),
    chestItem
      ? h("div", { class: "row chest-result" },
          itemTile(p, chestItem, false, () => { selectItem(chestItem.uid); showCamp(app, "gear"); }),
          h("div", { class: "grow" }, h("div", { class: `r-${chestItem.rarity}` }, itemName(chestItem)), h("div", null, `${rarityName(chestItem)} · ${t("power")} ${chestItem.power} · `, versusWorn(p, chestItem))),
        )
      : null,
  );
  const supplyCard = (sd: SupplyDef) => {
    const owned = hasSupply(p, sd.id);
    return h("div", { class: `plaque offer supply ${owned ? "sold" : ""}` },
      h("div", { class: "row" }, img(spriteUrl(sd.icon, 64), "mid-ico"), h("div", { class: "grow" }, h("div", { class: "r-rare" }, tr(sd.name)), h("div", null, tr(sd.desc)))),
      priceButton(p, supplyPrice(p, sd.id), t("buy"), () => done(buySupply(p, sd.id), "buff"), { done: owned ? L("Eingepackt", "Packed") : undefined }),
    );
  };
  const shards = shardsLeft(p);
  const shardCard = h("div", { class: "plaque offer supply" },
    h("div", { class: "row" }, img(spriteUrl("relic_kronkorken", 64), "mid-ico"),
      h("div", { class: "grow" }, h("div", { class: "r-epic" }, L("Mumpitz-Splitter", "Mumpitz Shard")), h("div", null, L(`Für den Schmied · noch ${shards} bis zum nächsten Endgegner oder Lager`, `For the smith · ${shards} left until the next boss or camp`))),
    ),
    priceButton(p, shardPrice(p), t("buy"), () => done(buyShard(p), "gem"), { done: shards <= 0 ? L("Ausverkauft", "Sold out") : undefined }),
  );
  body.replaceChildren(
    h("div", { class: "stack shop" },
      h("div", { class: "row shop-head" },
        h("div", { class: "grow" }, h("div", { class: "gold" }, L("Ware für deinen Weg", "Wares for your road")),
          h("div", { class: "muted" }, L(`So stark wie die Beute in ${frontierName(p)} · ${t("power")} ${frontierPower(p)}`, `As strong as the loot in ${frontierName(p)} · ${t("power")} ${frontierPower(p)}`))),
        bagFull ? h("span", { class: "chip down" }, L("Tasche voll", "Bag full")) : null,
        priceButton(p, restockPrice(p), L("Neue Ware", "Restock"), () => done(restock(p))),
      ),
      h("div", { class: "shop-grid wares" }, offers.map(offerCard)),
      h("div", { class: "gold" }, L("Truhe und Vorräte", "Chest and supplies")),
      h("div", { class: "shop-grid supplies" }, chest, ...SUPPLIES.map(supplyCard), shardCard),
      p.supplies?.length ? h("div", { class: "muted" }, L(`Eingepackt bis zum nächsten Endgegner oder Lager: ${p.supplies.map((id) => tr(SUPPLIES.find((x) => x.id === id)!.name)).join(", ")}`, `Packed until the next boss or camp: ${p.supplies.map((id) => tr(SUPPLIES.find((x) => x.id === id)!.name)).join(", ")}`)) : null,
    ),
  );
}

// ---------- smith ----------

let forgedUid: string | null = null;

function costText(c: Cost) {
  const shards = c.splitter === 1 ? L("1 Splitter", "1 shard") : L(`${c.splitter} Splitter`, `${c.splitter} shards`);
  if (!c.taler) return shards;
  return c.splitter ? `${c.taler} T + ${shards}` : t("price", { p: c.taler });
}

function smithButton(p: ProfileData, label: string, cost: Cost | null, why: string, run: () => boolean) {
  const poor = !!cost && (p.currency.taler < cost.taler || p.currency.splitter < cost.splitter);
  return h("button", { class: "btn small", disabled: !cost || poor, onclick: () => void run() },
    !cost ? why : poor ? `${costText(cost)} · ${t("not_enough")}` : `${label} · ${costText(cost)}`);
}

export function smithTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  const items = [...p.inventory].sort((a, b) => Number(isEquipped(p, b.uid)) - Number(isEquipped(p, a.uid)) || b.power - a.power);
  const pending = p.enchantChoice ?? null;
  if (pending && itemByUid(p, pending.uid)) selItem = pending.uid;
  const sel = items.find((i) => i.uid === selItem) ?? items[0];
  const did = (ok: boolean) => {
    if (ok) {
      forgedUid = sel?.uid ?? null;
      play("anvil");
      void app.saveNow();
      commit();
      // The shine plays once; later redraws show the item normally.
      setTimeout(() => { forgedUid = null; }, 900);
    }
    return ok;
  };
  let detail: HTMLElement | null = null;
  if (sel) {
    const target = reforgeTarget(p, sel);
    const rc = reforgeCost(p, sel);
    const ac = ascendCost(p, sel);
    const nextRarity = sel.rarity === "common" ? "rare" : sel.rarity === "rare" ? "epic" : null;
    const choice = pending && pending.uid === sel.uid ? pending : null;
    detail = h("div", { class: `plaque detail stack smith-detail ${forgedUid === sel.uid ? "forged" : ""}` },
      h("div", { class: "row" },
        h("div", { class: `item ${sel.rarity} mini ${forgedUid === sel.uid ? "forged" : ""}` }, itemIconImg(sel.def, sel.rarity, 96), h("i", { class: "gem" }), h("i", { class: "sparks" })),
        h("div", { class: "grow" },
          h("div", { class: `name r-${sel.rarity}` }, itemName(sel)),
          h("div", null, h("span", { class: `rtag ${sel.rarity}` }, rarityName(sel)), ` · ${t("power")} ${sel.power}`, isEquipped(p, sel.uid) ? ` · ${t("equipped")}` : ""),
        ),
      ),
      h("div", { class: "smith-step" },
        h("div", { class: "smith-h" }, L("Nachschmieden", "Reforge")),
        h("div", { class: "r-common" }, rc
          ? L(`Stufe ${sel.power} → ${target}, so stark wie die Beute in ${frontierName(p)}.`, `Power ${sel.power} → ${target}, as strong as the loot in ${frontierName(p)}.`)
          : L(`Schon so stark wie die Beute in ${frontierName(p)}.`, `Already as strong as the loot in ${frontierName(p)}.`)),
        smithButton(p, L("Nachschmieden", "Reforge"), rc, L("Aktuell", "Up to date"), () => did(reforge(p, sel.uid))),
      ),
      h("div", { class: "smith-step" },
        h("div", { class: "smith-h" }, L("Seltenheit erhöhen", "Raise rarity")),
        h("div", { class: "r-common" }, nextRarity
          ? L(`${rarityName(sel)} → ${rarityLabel(nextRarity)}: ein Verzauberungsplatz mehr und +3 Stufen.`, `${rarityName(sel)} → ${rarityLabel(nextRarity)}: one more enchantment slot and +3 power.`)
          : L("Höher geht es beim Schmied nicht.", "The smith cannot go higher.")),
        smithButton(p, L("Aufwerten", "Upgrade"), ac, L("Höchste Stufe", "Highest rarity"), () => did(ascend(p, sel.uid, mulberry32((Math.random() * 2 ** 32) >>> 0)))),
      ),
      h("div", { class: "smith-h" }, L("Verzauberungen", "Enchantments")),
      sel.enchants.length ? null : h("div", { class: "r-common" }, L("Keine Verzauberung. Seltenheit erhöhen gibt einen Platz.", "No enchantment. Raising the rarity adds a slot.")),
      ...sel.enchants.map((e, i) => {
        const ed = ENCHANTS[e.id];
        const ec = empowerCost(p, sel, i);
        return h("div", { class: "smith-ench" },
          h("div", { class: "r-rare" }, `${tr(ed.name)} ${"I".repeat(e.level)}: ${tr(ed.desc(e.level))}`),
          h("div", { class: "row" },
            smithButton(p, L(`Auf ${"I".repeat(e.level + 1)}`, `To ${"I".repeat(e.level + 1)}`), ec, L("Höchste Stufe", "Max level"), () => did(empower(p, sel.uid, i))),
            smithButton(p, L("Tauschen", "Swap"), choice ? null : { taler: 0, splitter: 1 }, L("Wähle unten", "Pick below"),
              () => did(startEnchantChoice(p, sel.uid, i, mulberry32((Math.random() * 2 ** 32) >>> 0)))),
          ),
          choice && choice.index === i
            ? h("div", { class: "choice" },
                h("div", { class: "muted ink" }, L("Wähle eine neue Verzauberung oder behalte die alte:", "Pick a new enchantment or keep the old one:")),
                ...choice.options.map((o, k) =>
                  h("button", { class: "plaque choice-opt", onclick: () => did(finishEnchantChoice(p, k)) },
                    h("span", { class: "r-rare" }, `${tr(ENCHANTS[o.id].name)} ${"I".repeat(o.level)}`), `: ${tr(ENCHANTS[o.id].desc(o.level))}`)),
                h("button", { class: "btn small", onclick: () => { finishEnchantChoice(p, -1); play("click"); void app.saveNow(); commit(); } }, L(`${tr(ed.name)} ${"I".repeat(e.level)} behalten`, `Keep ${tr(ed.name)} ${"I".repeat(e.level)}`)),
              )
            : null,
        );
      }),
    );
  }
  body.replaceChildren(
    h("div", { class: "inv-wrap smith" },
      h("div", { class: "stack" }, h("div", { class: "muted" }, t("smith_hint")), detail),
      h("div", { class: "stack" },
        h("div", { class: "gold" }, `${t("inventory")} (${items.length})`),
        h("div", { class: "inv-grid" }, items.map((it) => itemTile(p, it, it.uid === sel?.uid, () => { if (!p.enchantChoice) { selItem = it.uid; commit(); } }))),
      ),
    ),
  );
}

// ---------- spells ----------

function spellDetail(p: ProfileData, sel: SpellDef, rank: number): (HTMLElement | null)[] {
  const l = getLang();
  const de = l === "de";
  const shown = Math.max(1, rank);
  const stats = spellStats(sel, shown, l, spellGearMul(heroStats(p), sel));
  const showNext = rank > 0 && rank < 5;
  const cat = CATEGORIES.find((c) => c.id === sel.cat);
  const meta = h("div", { class: "spell-meta" }, `${cat ? tr(cat) : ""} · ${t("req_level", { l: sel.reqLevel })}`);
  if (sel.kind === "talent") {
    return [
      meta,
      h("div", { class: "spell-summary" }, talentText(sel, shown, l)),
      h("div", { class: "spell-note" }, rank >= 5 ? (de ? "Höchster Rang erreicht." : "Maximum rank reached.") : rankNote(sel, l)),
    ];
  }
  const syn = synergyText(sel, l);
  const head = h("tr", null,
    h("th", null, ""),
    h("th", null, rank ? (de ? `Rang ${rank}` : `Rank ${rank}`) : de ? "Rang 1" : "Rank 1"),
    showNext ? h("th", { class: "up" }, de ? `Rang ${rank + 1}` : `Rank ${rank + 1}`) : null,
  );
  const rows = stats.map((s) =>
    h("tr", null,
      h("td", null, s.label),
      h("td", null, s.now),
      showNext ? h("td", { class: s.next ? "up" : "same" }, s.next ? `▲ ${s.next}` : "–") : null,
    ),
  );
  return [
    meta,
    h("div", { class: "spell-summary" }, spellSummary(sel, l)),
    h("table", { class: "spell-stats" }, h("thead", null, head), h("tbody", null, rows)),
    syn.length ? h("div", { class: "spell-note sb-syn" }, syn.join(" ")) : null,
    h("div", { class: "spell-note" },
      rank >= 5 ? (de ? "Höchster Rang erreicht." : "Maximum rank reached.") : rankNote(sel, l),
      " ",
      de ? "Schaden steigt auch mit der Macht deiner Ausrüstung." : "Damage also grows with your gear's power.",
    ),
  ];
}

let nextSpellSlot = 0;

/** Click selects a spell; a double-click on a learned one puts it into a free slot (or the next one in turn). */
function spellClick(p: ProfileData, id: string, commit: () => void) {
  const now = performance.now();
  const double = lastClick.uid === id && now - lastClick.at < 400;
  lastClick = double ? { uid: "", at: 0 } : { uid: id, at: now };
  selSpell = id;
  if (double && p.skills[id] && SPELLS[id]?.kind !== "talent" && !p.loadout.includes(id)) {
    const open = p.loadout.map((_, i) => i).filter((i) => slotUnlocked(p.level, i));
    let slot = open.find((i) => p.loadout[i] === null) ?? -1;
    if (slot < 0) {
      slot = open[nextSpellSlot % open.length];
      nextSpellSlot = (nextSpellSlot + 1) % open.length;
    }
    setLoadout(p, slot, id);
    play("click");
  }
  commit();
}

export function spellsTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  if (!selSpell) selSpell = p.loadout.find((x) => x) ?? SPELL_LIST[0].id;
  const sel = SPELLS[selSpell] ?? null;
  renderSpellbook({ app, p, body, commit, sel, click: (id) => spellClick(p, id, commit), detail: (s, r) => spellDetail(p, s, r) });
}
