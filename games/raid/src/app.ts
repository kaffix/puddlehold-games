// Application flow: title -> camp -> mission -> camp. Owns the profile and every save.

import { completeBounties } from "./game/bounties";
import { CATA_TRAVEL, Renderer } from "./engine/render";
import { Input } from "./engine/input";
import { SLOT_LEVELS } from "./game/progression";
import { MouseLock } from "./engine/mouselock";
import { World, HERO_LOOKS, idleInput, noSpells, type InputFrame, type WorldEvents, type CompleteSummary } from "./engine/world";
import { loadGroups, hasGroup, hasSprite } from "./engine/assets";
import { mechanicGroups } from "./engine/mechanics";
import { getAudioPrefs, initAudio, onAudioPrefs, play, setAmbience, setAudioPref, setMusic, setMusicLevel, toggleMute } from "./engine/audio";
import { MUSIC_BY_AREA, MUSIC_BY_MAP } from "./engine/music";
import { SaveService, sharedCopies, storeShared, type SaveStatus } from "./save/saveService";
import { FileMirror } from "./save/mirror";
import { CloudSync } from "./save/cloud";
import { storedSession, type Session } from "./net/account";
import type { ProfileData, ItemInstance, SharedStash } from "./save/schema";
import { addCurrency, addItem, addXp, completeMission, newProfile, newVisit, rollItem, settleShared } from "./game/profile";
import { mulberry32, seedOf } from "./game/rng";
import { MISSIONS, MISSION_BY_ID, type MissionDef } from "./game/content/missions";
import { ENEMIES, enemyGroups } from "./game/content/enemies";
import { SPELLS } from "./game/content/spells";
import { ITEMS } from "./game/content/items";
import { LAND_TEST, MAPS } from "./maps";
import { CAMP } from "./maps/camp";
import { ENEMY_CHARS } from "./engine/map";
import { Hud } from "./ui/hud";
import { h, clear, fmtTime } from "./ui/dom";
import { getLang, msg, setLang, t, tr } from "./i18n";
import { showTitle } from "./ui/title";
import { showCamp, smithTab, spellsTab, shopTab, refreshCamp } from "./ui/camp";
import { charTab, gearTab, stashTab } from "./ui/inventory";
import { CoopGuest, CoopHost, type ChatLine, type Coop, type HostOptions, type MissionStart } from "./net/coop";
import { ChatBox } from "./ui/chat";
import type { NetEvent } from "./net/snapshot";
import { coopCredit, receivedItem } from "./net/profile";
import { drawNameTags } from "./net/nametags";
import { normalizeRoom } from "./net/p2p";
import { ROOM_MODE } from "./net/rooms";
import { readHandover } from "./vendor/puddlehold-lobby/lobby.js";
import { mountMenu, mountSysButtons, readSeconds, type MenuHandle } from "./vendor/puddlehold-hud/menu.js";
import "./vendor/puddlehold-hud/menu.css";
import { LobbyNet } from "./net/lobby";
import { CHARGES, crestOf, heroTitle, newTitles, recordKill } from "./game/chronicle";
import { festivalIn, takeKeepsake } from "./game/festivals";
import { FOLLOWERS } from "./game/follower";
import { HARDSHIPS, passTrial, type Hardship } from "./game/weekly";
import { ENEMY_LORE } from "./game/content/lore";
import { setCoinWorld } from "./i18n";
import { crestImg } from "./engine/crest";
import { itemName } from "./ui/items";
import type { WorldOpts } from "./engine/extras";
import { apply as applyStory, advanceQuests, check as storyCheck, currentGoal, questLog, storyOf } from "./story/state";
import { goalSpot, heading, type Spot } from "./story/where";
import type { TrackedQuest } from "./ui/hud";
import { AREA_RULES, areaId } from "./story/areas";
import { STORY_LIVES, entryArea, pegelWires, postEffects, presentNpcs, rememberArea, sharedDecision, storyResume } from "./story/flow";
import { NPC_BY_ID, SHRINES, START_AREA, isShrine } from "./story/act1";
import { SHRINE_R, VILLAGE_SHRINE } from "./engine/story";
import type { Effect } from "./story/types";
import { bookPanel, showTactics, showTalk, showTravel, type TravelRow } from "./ui/story";
import { heroStats } from "./game/stats";
import { OutingTracker, createPresence } from "./net/chronik";

const SUMMON_GROUPS = ["goose", "cavetroll", "wolf", "totentaenzer", "chicken", "angryGoose", "hildegard", "oxram", "wyrm"];

/** m:ss for the pause menu (fmtTime only counts whole minutes). */
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

export type Mode = "title" | "camp" | "mission" | "pause" | "summary";

/** "shop" and "stash" open only from people in the village (story), they have no key. */
type MenuTab = "gear" | "char" | "spells" | "smith" | "shop" | "stash";
/** In-mission menu: tab id, label and its main key (see MENU_KEYS in input.ts). */
const MENU_TABS: { id: MenuTab; label: "tab_gear" | "tab_char" | "tab_spells" | "tab_smith"; key: string }[] = [
  { id: "gear", label: "tab_gear", key: "I" },
  { id: "char", label: "tab_char", key: "C" },
  { id: "spells", label: "tab_spells", key: "K" },
  { id: "smith", label: "tab_smith", key: "U" },
];

/** Numbers of the battle report beyond the mission summary. */
interface Report {
  routs: number;
  bestHit: number;
  elites: number;
  loot: ItemInstance | null;
  /** Keepsakes, trial prizes, new titles. */
  extras: string[];
}

/** One sentence of the chronicler, picked from what happened. */
export function chroniclerLine(name: string, success: boolean, s: CompleteSummary | null, r: Report | null): string {
  const k = s?.kills ?? 0;
  const vars = { n: name, k, r: r?.routs ?? 0, h: r?.bestHit ?? 0 };
  if (!success) return t("chron_failed", vars);
  if ((r?.routs ?? 0) >= 3) return t("chron_routs", vars);
  if ((s?.deaths ?? 0) === 0 && k >= 60) return t("chron_flawless", vars);
  if ((r?.bestHit ?? 0) >= 500) return t("chron_hit", vars);
  if ((s?.time ?? 0) < 240) return t("chron_fast", vars);
  if ((s?.deaths ?? 0) >= 2) return t("chron_stubborn", vars);
  return t("chron_plain", vars);
}

export class App {
  readonly renderer: Renderer;
  readonly input: Input;
  readonly root: HTMLElement;
  mode: Mode = "title";
  slot = -1;
  profile: ProfileData | null = null;
  world: World | null = null;
  backdrop: World | null = null;
  hud: Hud | null = null;
  private last = 0;
  private playAcc = 0;
  private autosaveAcc = 0;
  persistent = false;
  private screenEl: HTMLElement | null = null;
  readonly mirror: FileMirror;
  /** Cloud copy of the hero slots while a player is signed in. */
  readonly cloud: CloudSync;
  readonly mouseLock: MouseLock;
  private menuTab: MenuTab | null = null;
  /** Village service a conversation asked for, opened when the talk ends. */
  private pendingOpen: MenuTab | null = null;
  /** Camp: the next story area's sheets are loading in the background. */
  private prefetching = false;
  /** Guest: the person clicked last, talked to on arrival. */
  private talkTarget: string | null = null;
  private caveMsgT = -99;
  /** At the camp from a wayside shrine: merchant, smith and chest open, the hero is safe meanwhile. */
  /** Co-op game this browser hosts or has joined, if any. */
  coop: Coop | null = null;
  /** Co-op chat; hidden outside a co-op game. */
  /** Chat of the co-op game, else of the lobby channel; hidden on the title screen. */
  readonly chat = new ChatBox((text) => (this.coop ? this.coop.say(text) : this.lobby.say(text)));
  /** Lobby channel (Diablo 2 style): who is online, and their chat. Open while a hero is chosen. */
  readonly lobby = new LobbyNet({
    changed: () => this.lobbyView?.(),
    chat: (line) => {
      if (!this.coop) this.chat.add(line);
      this.lobbyView?.();
    },
  });
  /** Redraws the lobby window's chat and player list, while it is open. */
  lobbyView: (() => void) | null = null;
  private lobbyAcc = 0;
  /** Live counter and chronicle on puddlehold.com (off on every other host). */
  private outing = new OutingTracker(createPresence());
  private lastFrame = 0;
  private bgTicker: { stop(): void } | null = null;
  private musicAcc = 0;
  private bossSeen = 0;
  /** Weekly trial running right now (its hardships), and the best loot of this mission. */
  private trial: Hardship[] | null = null;
  private runLoot: ItemInstance | null = null;
  /** Co-op step chosen on the title screen or from an invite link; runs once a hero is chosen. */
  pendingCoop: PendingCoop | null = null;
  /** Opened with ?play=solo (lobby on puddlehold.com): the title screen goes straight to the hero. */
  pendingSolo = false;
  /** Shared Puddlehold pause menu and the system buttons of the running mission. */
  private menu: MenuHandle;
  private sys: { refresh(): void } | null = null;
  /** Story mode: open conversation, companion orders or book (each closes itself). */
  private talkClose: (() => void) | null = null;
  private tacticClose: (() => void) | null = null;
  private bookOpen = false;
  /** Name of the area part the hero stands in (story areas), to name a new part once. */
  private place: string | null = null;
  /** Last aim point in the world (orders in the tactical pause). */
  private aimAt = { x: 0, y: 0 };

  constructor(
    readonly canvas: HTMLCanvasElement,
    root: HTMLElement,
    readonly saves: SaveService,
  ) {
    this.root = root;
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.mouseLock = new MouseLock((locked, failed) => {
      this.hud?.setLock(locked);
      this.hud?.message(t(failed ? "mouse_lock_failed" : locked ? "mouse_locked" : "mouse_free"), failed ? "warn" : "good");
    });
    this.menu = this.mountGameMenu();
    onAudioPrefs(() => this.sys?.refresh());
    const ho = readLobbyLink();
    if (ho?.kind === "coop") this.pendingCoop = ho.coop;
    else if (ho?.kind === "solo") this.pendingSolo = true;
    document.body.append(this.chat.el);
    this.mirror = new FileMirror(saves.store);
    saves.mirror = this.mirror;
    this.cloud = new CloudSync(saves.store);
    this.cloud.onExpired = () => {
      this.saves.cloud = null;
      this.toast(t("acct_expired"), "warn", 8000);
      if (this.mode === "title") void showTitle(this);
    };
    this.input.onPause = () => this.togglePause();
    this.input.onMenu = (tab) => this.toggleMenu(tab);
    this.input.onMenuCycle = (dir) => this.cycleMenu(dir);
    this.input.onDeviceChange = (d) => {
      document.body.classList.toggle("touch", d === "touch");
      this.hud?.setDevice(d);
    };
    window.addEventListener("resize", () => this.renderer.resize());
    // The game camera keeps its fixed default zoom (set in resize); no wheel zoom.
    document.addEventListener("pointerdown", () => initAudio(), { once: false });
    document.addEventListener("keydown", () => initAudio(), { once: false });
    // Tab opens the explored map during a mission.
    window.addEventListener("keydown", (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.code !== "Tab" || e.repeat || tag === "INPUT" || tag === "TEXTAREA" || this.mode !== "mission" || !this.hud) return;
      e.preventDefault();
      this.hud.map.toggle();
    });
    // Story mode: T companion orders (tactical pause alone), J the journeyman's book.
    window.addEventListener("keydown", (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.repeat || tag === "INPUT" || tag === "TEXTAREA" || !this.world?.map.def.story || this.talkClose) return;
      if (e.code === "KeyT" && this.mode === "mission" && !this.tacticClose) {
        e.preventDefault();
        this.openTactics();
      } else if (e.code === "KeyJ" && (this.mode === "mission" || this.bookOpen)) {
        e.preventDefault();
        this.toggleBook();
      }
    });
    // M mutes everything, N the music alone (as the system buttons say), anywhere but in a text field.
    window.addEventListener("keydown", (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.repeat || tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "KeyM") this.toast(toggleMute() ? t("sound_off") : t("sound_on"));
      else if (e.code === "KeyN") {
        const on = getAudioPrefs().musicOn === false;
        setAudioPref("musicOn", on);
        this.sys?.refresh();
        this.toast(t(on ? "music_on" : "music_off"));
      }
    });

    saves.onStatus((s) => this.onSaveStatus(s));
    // Leaving the tab or closing it writes pending changes immediately, the area's chests and
    // levers included.
    const leave = () => {
      this.keepArea();
      this.scheduleSave();
      void this.flush();
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        if (this.mode === "mission") this.togglePause(true);
        leave();
      }
    });
    window.addEventListener("pagehide", leave);
    window.addEventListener("pagehide", () => this.outing.end(this.profile?.stats.kills ?? 0));
  }

  start() {
    this.makeBackdrop();
    if (LAND_TEST) this.toast(t("land_test"), "info", 6000);
    const s = storedSession();
    if (s) void this.signIn(s, false);
    this.toTitle();
    requestAnimationFrame((t0) => {
      this.last = t0;
      requestAnimationFrame((t) => this.frame(t));
    });
  }

  private makeBackdrop() {
    const dummy = newProfile("camp", this.profile?.look ?? "lancelot");
    if (this.profile) dummy.look = this.profile.look;
    const events = nullEvents();
    this.backdrop = new World(CAMP, MISSIONS[0], 0, dummy, events, null, 1);
    this.renderer.cam.x = this.backdrop.hero.x;
    this.renderer.cam.y = this.backdrop.hero.y;
  }

  // ---------- frame loop ----------

  /** Pixel cursors as in the other Puddlehold games: move, attack (enemy under the mouse), aim. */
  private updateCursor(w: World, x: number, y: number) {
    const aim = this.input.aiming();
    this.canvas.classList.toggle("targeting", aim);
    this.canvas.classList.toggle("enemy", !aim && w.hoverKind(x, y) === "attack");
    this.mouseLock.refresh();
  }

  private frame(now: number) {
    // Up to 0.1 s per frame is simulated in sub-steps (World.advance); slower machines slow down below 10 fps.
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.lastFrame = performance.now();
    const coop = this.coop;
    this.chat.setAvailable(this.mode !== "title" && (!!coop || this.lobby.online));
    // The shared system button opens the chat in a co-op mission: the chat box's own 💬 button steps aside there.
    document.body.classList.toggle("sys-chat", !!coop && (this.mode === "mission" || this.mode === "pause"));
    this.lobbyStatus(dt);
    // Co-op never pauses, so a paused co-op hero still counts as playing.
    const running = this.mode === "mission" || (!!coop && this.mode === "pause");
    this.outing.frame(dt, !!this.world, running, this.profile?.stats.kills ?? 0, !!coop);
    if ((this.mode === "mission" || this.mode === "pause") && this.world && coop) {
      // Co-op never pauses: the others keep playing. A paused player's hero just stands still.
      const w = this.world;
      const playing = this.mode === "mission";
      const inp = playing
        ? this.input.frame((x, y) => this.renderer.toWorldAim(x, y), w.hero, () => w.nearestEnemy(w.hero.x, w.hero.y, 9))
        : (this.input.frame((x, y) => this.renderer.toWorld(x, y), w.hero), idleInput(w.hero.x, w.hero.y));
      if (playing) this.aimAt = { x: inp.aimX, y: inp.aimY };
      if (playing) this.lookAt(w, inp);
      // Guests talk on their own browser: the host's world only knows where people stand.
      if (playing && coop.role === "guest" && w.map.def.story) {
        // Click on someone: the host walks our hero there, we open the talk on arrival.
        if (inp.click) this.talkTarget = w.story.npcAt(inp.aimX, inp.aimY)?.id ?? null;
        const near = w.story.npcNear(w.local.actor);
        if (inp.interact && near) this.startTalk(near);
        else if (this.talkTarget && near === this.talkTarget) {
          this.talkTarget = null;
          this.startTalk(near);
        }
      }
      this.stepCoop(w, coop, dt, inp);
      this.renderer.draw(w, dt);
      drawNameTags(this.canvas, this.renderer.cam, w, this.coopNames(w));
      if (playing) this.updateCursor(w, inp.aimX, inp.aimY);
      else this.menuGamepad();
      if (this.profile) this.hud?.update(w, this.profile, this.objectiveText(w));
      this.countPlaytime(dt);
    } else if (this.mode === "mission" && this.world) {
      const w = this.world;
      const inp = this.input.frame((x, y) => this.renderer.toWorldAim(x, y), w.hero, () => w.nearestEnemy(w.hero.x, w.hero.y, 9));
      this.aimAt = { x: inp.aimX, y: inp.aimY };
      this.lookAt(w, inp);
      w.advance(dt, inp);
      this.renderer.draw(w, dt);
      this.updateCursor(w, inp.aimX, inp.aimY);
      if (this.profile) this.hud?.update(w, this.profile, this.objectiveText(w));
      this.countPlaytime(dt);
    } else if (this.mode === "pause" && this.world) {
      this.input.frame((x, y) => this.renderer.toWorld(x, y), this.world.hero);
      this.renderer.draw(this.world, 0);
      this.menuGamepad();
    } else if (this.backdrop) {
      const b = this.backdrop;
      const idle = { mx: 0, my: 0, aimX: b.hero.x + 1, aimY: b.hero.y + 1, attack: false, shoot: false, dodge: false, potion: false, interact: false, grab: false, click: false, hold: false, spell: noSpells() };
      b.advance(dt, idle);
      this.renderer.draw(b, dt);
      this.menuGamepad();
    }
    const shown = this.mode === "mission" || this.mode === "pause" ? this.world : this.backdrop;
    if (shown) this.loadSummonSprites(shown);
    this.updateMusic(dt);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Helpers called with a spell the mission did not plan for (equipped mid-mission, cast at the
   *  camp, a guest's summons) would stay invisible: their sheets are fetched here on sight. */
  private summonLoads = new Set<string>();
  private loadSummonSprites(w: World) {
    for (const a of w.actors) {
      const g = a.sprite;
      if (a.kind !== "summon" || !SUMMON_GROUPS.includes(g) || hasGroup(g) || this.summonLoads.has(g)) continue;
      this.summonLoads.add(g);
      void loadGroups([g]).catch(() => undefined).finally(() => this.summonLoads.delete(g));
    }
  }

  /** Camp theme outside missions; in a mission the theme of its world or underground level; in a mission the march, busier in a fight, and the boss theme once the boss has noticed us. */
  private updateMusic(dt: number) {
    this.musicAcc += dt;
    if (this.musicAcc < 0.25) return;
    this.musicAcc = 0;
    const w = this.world;
    if (!w || (this.mode !== "mission" && this.mode !== "pause")) {
      this.bossSeen = 0;
      setMusic(this.mode === "summary" ? null : "camp");
      setAmbience(this.mode === "camp" ? "camp" : null);
      return;
    }
    const me = w.local.actor;
    const boss = w.bossId !== null ? w.actors.find((a) => a.id === w.bossId && !a.dead) : undefined;
    // Stays on for a while when the boss loses sight of everyone, so it does not flicker.
    if (boss?.aggro) this.bossSeen = performance.now();
    const [roam, bossTheme] = MUSIC_BY_AREA[w.mission.id] ?? MUSIC_BY_MAP[w.map.def.theme];
    setAmbience(w.map.def.theme);
    if (boss && performance.now() - this.bossSeen < 12000) return setMusic(bossTheme);
    let near = 0;
    for (const a of w.actors) if (a.kind === "enemy" && !a.dead && a.aggro && Math.hypot(a.x - me.x, a.y - me.y) < 10) near++;
    setMusicLevel(near >= 2 ? 1 : 0);
    setMusic(roam);
  }

  private countPlaytime(dt: number) {
    if (!this.profile) return;
    this.playAcc += dt;
    if (this.playAcc >= 1) {
      const whole = Math.floor(this.playAcc);
      this.profile.playtimeSec += whole;
      this.playAcc -= whole;
    }
    this.autosaveAcc += dt;
    if (this.autosaveAcc > 180) {
      this.autosaveAcc = 0;
      this.keepArea();
      this.scheduleSave();
    }
  }

  /** One co-op step: the host simulates and sends snapshots, a guest sends input and follows them. */
  private stepCoop(w: World, coop: Coop, dt: number, inp: InputFrame) {
    if (coop.role === "host") {
      w.advance(dt, inp);
      coop.afterUpdate(dt);
    } else if (coop.mirror?.w === w) {
      // Guests do not simulate: keep the aim for drawing the bow locally.
      const h = w.local.actor;
      const ax = inp.aimX - h.x;
      const ay = inp.aimY - h.y;
      const al = Math.hypot(ax, ay);
      if (al > 0.1) w.local.lastAim = { x: ax / al, y: ay / al };
      coop.input(inp, dt);
      coop.mirror.tick(dt);
    }
  }

  private coopNames(w: World): Map<number, string> {
    const names = new Map<number, string>();
    if (this.coop?.role === "host") {
      for (const s of w.slots) if (s !== w.local) names.set(s.actor.id, s.profile.name);
    } else if (this.coop?.mirror) {
      for (const [id, n] of this.coop.mirror.names) if (id !== w.local.actor.id) names.set(id, n);
    }
    return names;
  }

  /** Minimal gamepad support in menus: focus moves with the d-pad, A clicks. */
  private menuGamepad() {
    const m = this.input.menuButtons();
    if (this.mode === "pause" && this.menuTab) {
      if (m.lb || m.rb) return void this.cycleMenu(m.lb ? -1 : 1);
      if (m.back) return this.togglePause();
    }
    if (!(m.a || m.b || m.up || m.down || m.left || m.right || m.start)) return;
    // The shared menu sits in the body (position: fixed) and takes the pad alone while it is open.
    const focusables = this.menu.isOpen()
      ? [...this.menu.el.querySelectorAll<HTMLElement>("button, input")]
      : [...this.root.querySelectorAll<HTMLElement>("button:not(:disabled), .item, .mission:not(:disabled), .look")].filter((e) => e.offsetParent !== null);
    if (!focusables.length) return;
    const cur = document.activeElement as HTMLElement | null;
    let i = cur ? focusables.indexOf(cur) : -1;
    if (m.down || m.right) i = Math.min(focusables.length - 1, i + 1);
    if (m.up || m.left) i = Math.max(0, i - 1);
    if (i < 0) i = 0;
    focusables[i].tabIndex = 0;
    focusables[i].focus();
    if (m.a) focusables[i].click();
    if ((m.b || m.start) && this.mode === "pause") this.togglePause();
  }

  // ---------- screens ----------

  setScreen(el: HTMLElement | null) {
    if (el && this.menu.isOpen()) this.menu.close();
    this.screenEl?.remove();
    this.screenEl = el;
    if (el) this.root.append(el);
  }

  toTitle() {
    this.leaveCoop();
    this.lobby.stop();
    this.mode = "title";
    this.world = null;
    this.hud?.el.remove();
    this.hud = null;
    this.input.enabled = false;
    void showTitle(this);
  }

  async openProfile(slot: number) {
    await this.cloud.settled();
    const r = await this.saves.load(slot);
    if (!r) return false;
    this.slot = slot;
    this.profile = r.profile;
    // "One life" is gone: a hero once marked as fallen for good simply plays on.
    const oneLife = r.profile.hardcore || r.profile.fallen;
    delete r.profile.hardcore;
    delete r.profile.fallen;
    await this.settleShared();
    this.makeBackdrop();
    await this.ensureHeroGroup();
    this.toCamp();
    if (oneLife) void this.saveNow();
    if (r.source === "backup" && r.backupAt) this.toast(t("loaded_backup", { d: new Date(r.backupAt).toLocaleString() }), "warn");
    return true;
  }

  async createProfile(slot: number, name: string, look: string) {
    await this.cloud.settled();
    const p = newProfile(name, HERO_LOOKS.includes(look) ? look : "lancelot");
    this.slot = slot;
    this.profile = p;
    await this.settleShared();
    await this.saves.saveNow(slot, p, t("camp"));
    this.makeBackdrop();
    await this.ensureHeroGroup();
    this.toCamp();
  }

  /**
   * Joins the lobby channel (PeerJS) with this hero. Only when the player opens the lobby or a
   * co-op game, so a hero who plays alone never shows up there.
   */
  enterLobby() {
    if (this.profile) this.lobby.start(this.profile, this.coop ? "coop" : "camp");
  }

  /** Tells the lobby now and then what this hero is doing (and its level). */
  private lobbyStatus(dt: number) {
    // The lobby window shows the chat itself; elsewhere the small chat box is back.
    if (this.mode !== "camp" && this.lobbyView) {
      this.lobbyView = null;
      document.body.classList.remove("lobby-open");
    }
    this.lobbyAcc += dt;
    if (this.lobbyAcc < 1 || !this.profile || this.lobby.role === "off") return;
    this.lobbyAcc = 0;
    const busy = this.mode === "mission" || this.mode === "pause" || this.mode === "summary";
    this.lobby.update(this.profile, this.coop ? "coop" : busy ? "mission" : "camp");
  }

  private async ensureHeroGroup() {
    if (!this.profile) return;
    const missing = ["fx", ...heroGroups([this.profile.look])].filter((g) => !hasGroup(g));
    if (missing.length) await this.loadingScreen(missing);
  }

  toCamp(tab = "story") {
    this.mode = "camp";
    this.world = null;
    this.hud?.el.remove();
    this.hud = null;
    this.input.enabled = false;
    const pc = this.pendingCoop;
    this.pendingCoop = null;
    showCamp(this, pc ? "coop" : tab);
    if (pc && !this.coop) void (pc.kind === "join" ? this.joinCoop(pc.room, pc.pw) : this.hostCoop(pc));
    this.prefetchStory();
  }

  /**
   * In the camp the sheets of the area the story goes on in load in the background, one group
   * after the other, so setting out does not wait for them on a slow connection (act I: about
   * 4.5 MB). Not when the browser asks to save data.
   */
  private prefetchStory() {
    const p = this.profile;
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!p || saveData || this.prefetching) return;
    const area = entryArea(p, (a) => !!MISSION_BY_ID[`story.${a}`]);
    const m = MISSION_BY_ID[`story.${area}`];
    const def = m && MAPS[m.id];
    if (!def) return;
    const groups = this.missionGroups(m, p, []);
    for (const n of presentNpcs(p, area, (def.npcs ?? []).map((n) => n.id))) groups.add(n.sprite);
    const todo = [...groups].filter((g) => !hasGroup(g));
    this.prefetching = true;
    const next = () => {
      const g = todo.shift();
      // Another hero or the title screen ends it; setting out loads whatever is still missing.
      if (!g || this.profile !== p) return void (this.prefetching = false);
      void loadGroups([g]).catch(() => undefined).finally(next);
    };
    // The camp's own pictures first.
    setTimeout(next, 1500);
  }

  // ---------- missions ----------

  async startMission(m: MissionDef, difficulty: number, resume: boolean, trial: Hardship[] | null = null) {
    const p = this.profile;
    const def = MAPS[m.id];
    if (!p || !def || this.coop?.role === "guest") return;
    this.trial = trial && !this.coop ? trial : null;
    this.runLoot = null;
    setCoinWorld(m.world);
    const host = this.coop?.role === "host" ? this.coop : null;
    const groups = this.missionGroups(m, p, host ? host.players().map((x) => x.look) : []);
    const missing = [...groups].filter((g) => !hasGroup(g));
    if (missing.length) await this.loadingScreen(missing);

    const state = resume && p.missionState?.missionId === m.id ? p.missionState : null;
    const party = host ? 1 + host.guestCount() : 1;
    const opts: WorldOpts = { festival: festivalIn(m.world)?.id ?? null, hardships: this.trial ?? undefined };
    const w = new World(def, m, state?.difficulty ?? difficulty, p, this.worldEvents(), state, undefined, party, opts);
    this.world = w;
    if (!state) {
      p.missionState = w.missionState();
      await this.saves.saveNow(this.slot, p, tr(m.name));
    }
    host?.missionStarted(w, m, state);
    this.enterMission(w, p, m);
    if (this.trial) this.toast(`${this.trial.map((x) => `${tr(HARDSHIPS[x].name)}: ${tr(HARDSHIPS[x].desc)}`).join(" · ")}`, "warn", 9000);
  }

  /** Sprite groups a mission needs: effects, the heroes, its enemies and possible summons. */
  private missionGroups(m: MissionDef, p: ProfileData, looks: string[]): Set<string> {
    const def = MAPS[m.id];
    const groups = new Set<string>(["fx", ...heroGroups([p.look, ...looks])]);
    const chars = new Set(def.rows.join(""));
    const enemyIds = new Set<string>();
    for (const [ch, id] of Object.entries({ ...ENEMY_CHARS, ...(def.enemies ?? {}) })) if (chars.has(ch)) enemyIds.add(id);
    if (chars.has("B")) {
      const boss = ENEMIES[def.boss ?? "boss_reeve"];
      enemyIds.add(boss.id);
      if (boss.boss?.summon) enemyIds.add(boss.boss.summon);
    }
    // Summoners' creatures, wave enemies of defend banners and event figures.
    for (const id of [...enemyIds]) if (ENEMIES[id]?.summon) enemyIds.add(ENEMIES[id].summon!);
    for (const spec of Object.values(def.waves ?? {})) for (const part of spec.waves.join(" ").split(/\s+/)) if (ENEMIES[part.split("*")[0]]) enemyIds.add(part.split("*")[0]);
    for (const g of enemyGroups(enemyIds)) groups.add(g);
    for (const g of mechanicGroups(def.rows, def.theme)) groups.add(g);
    // Other players may call summons too.
    if (looks.length || p.loadout.some((id) => id && SPELLS[id]?.arch === "summon")) for (const g of SUMMON_GROUPS) groups.add(g);
    // Retainers (anyone's in co-op), the coat of arms beast, the siege engine, festival guests.
    for (const f of FOLLOWERS) if (looks.length || p.follower?.id === f.id) groups.add(f.sprite);
    const beast = CHARGES.find((c) => c.id === crestOf(p).charge);
    if (beast) groups.add(beast.group);
    if (m.act === 2 || def.story) groups.add("catapult"); // story areas: the travel catapults
    const fest = festivalIn(m.world);
    if (fest?.guests) for (const g of enemyGroups([fest.guests])) groups.add(g);
    return groups;
  }

  /** Guest: the host started a mission (or we joined one that runs). */
  async startGuestMission(s: MissionStart, looks: string[]) {
    const p = this.profile;
    const coop = this.coop;
    const m = MISSION_BY_ID[s.m];
    const def = MAPS[s.m];
    if (!p || !m || !def || coop?.role !== "guest") return;
    this.menuTab = null;
    const missing = [...this.missionGroups(m, p, looks)].filter((g) => !hasGroup(g));
    if (missing.length) await this.loadingScreen(missing);
    if (this.coop !== coop) return;
    // Same map, seed and resume state as the host, so objects line up; the host's snapshots do the rest.
    setCoinWorld(m.world);
    this.runLoot = null;
    this.trial = null;
    const area = areaId(m.id);
    const npcs = area ? presentNpcs(p, area, (def.npcs ?? []).map((n) => n.id)) : undefined;
    for (const g of (npcs ?? []).map((n) => n.sprite).filter((g) => !hasGroup(g))) await loadGroups([g]).catch(() => undefined);
    const w = new World(def, m, s.d, p, nullEvents(), s.resume, s.seed, s.party, { guest: true, festival: festivalIn(m.world)?.id ?? null, npcs });
    this.world = w;
    coop.ready(w);
    this.enterMission(w, p, m);
  }

  private enterMission(w: World, p: ProfileData, m: MissionDef) {
    this.place = null;
    this.renderer.cam.x = w.hero.x;
    this.renderer.cam.y = w.hero.y;
    this.setScreen(null);
    this.hud?.el.remove();
    this.hud = new Hud({
      lock: () => this.mouseLock.toggle(),
      inventory: () => this.toggleInventory(),
      touch: (b, on) => this.input.touch.press(b, on),
      slot: (b) => this.input.clickSlot(b),
      book: () => this.toggleBook(),
      orders: () => (this.tacticClose ? this.tacticClose() : this.openTactics()),
    });
    this.input.reset();
    this.hud.setLock(this.mouseLock.locked);
    this.sys = mountSysButtons(this.hud.el, {
      lang: getLang,
      chat: { show: () => !!this.coop, onClick: () => this.chat.open() },
      music: { on: () => getAudioPrefs().musicOn !== false, toggle: () => setAudioPref("musicOn", getAudioPrefs().musicOn === false) },
      sound: { on: () => !getAudioPrefs().muted, toggle: () => void toggleMute() },
      menu: { onClick: () => this.togglePause() },
    });
    this.hud.bind(p);
    this.hud.setDevice(this.input.device);
    this.root.append(this.hud.el);
    this.mode = "mission";
    this.input.enabled = true;
    // Story areas have no mission goal; their quest goal is shown on arrival instead.
    if (tr(m.goal)) this.hud.message(tr(m.goal), "info");
  }

  private objectiveText(w: World): string {
    const m = w.mission;
    const boss = w.bossId !== null && w.actors.some((a) => a.id === w.bossId && !a.dead);
    const extra = w.mech.statusLine();
    if (w.map.def.story) {
      const goal = this.profile ? currentGoal(this.profile) : null;
      const h = w.local.actor;
      const region = w.map.def.regions?.find((r) => h.x >= r.x0 && h.x < r.x1 && h.y >= r.y0 && h.y < r.y1);
      const place = tr(region?.name ?? m.name);
      // Walking from one part of a big area into another names the new part once.
      if (this.place !== null && this.place !== place) this.hud?.message(place, "info");
      this.place = place;
      const track = this.profile ? this.questTrack(w) : [];
      this.hud?.storyQuests(track);
      const next = track.flatMap((q) => q.goals).find((g) => !g.ok);
      if (next) return `${place}: ${tr(next.text)}${next.short ? `  ${next.short}` : ""}`;
      return `${place}${goal ? `: ${tr(goal)}` : ""}`;
    }
    if (w.map.def.land) return t("land_goal");
    return `${tr(m.name)}: ${boss ? tr(m.goal) : tr(m.goal)}${extra ? ` · ${extra.split(" · ").map(msg).join(" · ")}` : ""}`;
  }

  private worldEvents(): WorldEvents {
    const app = this;
    // Co-op host: events of another player's hero go to that player (pid), shared ones to all.
    const host = () => (app.coop?.role === "host" ? app.coop : null);
    return {
      loot(it, pid) {
        if (pid !== "local") return host()?.queue(pid, ["loot", it]);
        app.gotLoot(it);
      },
      currency(taler, splitter, pid) {
        if (pid !== "local") return host()?.queue(pid, ["cur", taler, splitter]);
        addCurrency(app.profile!, taler, splitter);
        app.scheduleSave();
      },
      xp(amount) {
        host()?.queueAll(["xp", amount]);
        app.gotXp(amount);
      },
      kill(e) {
        host()?.queueAll(["kill", e.def?.id ?? ""]);
        app.profile!.stats.kills++;
        if (e.def) app.bookKill(e.def.id);
      },
      checkpoint(state) {
        const w = app.world;
        const area = w && areaId(w.mission.id);
        // Story areas keep their state in the story, not in the mission slot.
        if (area && w) rememberArea(app.profile!, area, w);
        else app.profile!.missionState = state;
        void app.saveNow();
      },
      complete(s) {
        host()?.missionEnded(true, s);
        void app.finishMission(true, s);
      },
      failed() {
        host()?.missionEnded(false, null);
        void app.finishMission(false, null);
      },
      heroDied(lives, pid) {
        // Story areas: nobody runs out of lives, a fallen hero gets up at the last banner.
        if (app.world?.map.def.story) app.world.lives = STORY_LIVES;
        if (pid !== "local") return host()?.queue(pid, ["died", lives]);
        app.heroDied(lives);
      },
      bossKilled(e) {
        if (e.def) host()?.queueAll(["boss", e.def.id]);
        app.bossDown(e.def?.id);
      },
      message(text, kind, personal) {
        const w = app.world;
        const pid = w?.cur.pid ?? "local";
        if (personal && pid !== "local") return host()?.queue(pid, ["msg", text, kind ?? "info"]);
        if (!personal) host()?.queueAll(["msg", text, kind ?? "info"]);
        app.hud?.message(text, kind);
      },
      sound(name, x, y) {
        const w = app.world;
        // A sound without a place comes from the hero acting right now.
        const px = x ?? w?.hero.x;
        const py = y ?? w?.hero.y;
        if (px !== undefined && py !== undefined) host()?.queueAll(["snd", name, Math.round(px * 10) / 10, Math.round(py * 10) / 10]);
        app.playAt(name, x === undefined && w?.cur === w?.local ? undefined : px, x === undefined && w?.cur === w?.local ? undefined : py);
      },
      secret() {
        host()?.queueAll(["secret"]);
        app.profile!.stats.secrets++;
        app.titles();
      },
      talk(npc, pid) {
        if (pid === "local") app.startTalk(npc);
      },
      gate(to) {
        void app.changeArea(to);
      },
      postFreed(i) {
        host()?.queueAll(["post", i]);
        app.postFreed(i);
      },
      chest() {
        host()?.queueAll(["chest"]);
        app.chestOpened();
      },
      rout() {
        host()?.queueAll(["rout"]);
        app.routed();
      },
    };
  }

  /** Plays a sound, quieter the farther it is from this browser's hero. */
  private playAt(name: string, x?: number, y?: number) {
    const w = this.world;
    let v = 1;
    let pan = 0;
    if (w && x !== undefined && y !== undefined) {
      const dx = x - w.local.actor.x;
      const dy = y - w.local.actor.y;
      v = Math.max(0, 1 - Math.hypot(dx, dy) / 18);
      // Screen left/right is world x - y; as in Siege, at most 80 % to one side.
      pan = Math.max(-0.8, Math.min(0.8, (dx - dy) / 12));
    }
    if (v > 0.05) play(name, v, pan);
  }

  /** Enemy book: one more of that kind; a new page is announced. */
  private bookKill(id: string) {
    const p = this.profile!;
    const tier = recordKill(p, id);
    const d = ENEMIES[id];
    if (tier && d) this.hud?.message(t("chronicle_tier", { n: tr(d.name), t: tier, b: [2, 4, 6][tier - 1] }), "good");
    else if (p.chronicle?.[id] === 1 && d && ENEMY_LORE[id]) this.hud?.message(t("chronicle_new", { n: tr(d.name) }), "info");
    this.titles();
  }

  private gotLoot(raw: ItemInstance) {
    const p = this.profile!;
    const it = this.coop?.role === "guest" ? receivedItem(p, raw) : raw;
    if (!it) return;
    const rank = (x: ItemInstance) => ["common", "rare", "epic", "relic"].indexOf(x.rarity) * 1000 + x.power;
    if (!this.runLoot || rank(it) > rank(this.runLoot)) this.runLoot = it;
    if (!addItem(p, it)) this.hud?.message(t("bag_full"), "warn");
    this.hud?.loot(it);
    this.scheduleSave();
  }

  private gotXp(amount: number) {
    this.leveled(addXp(this.profile!, amount));
  }

  /** After XP was added: level-up effects, new slots, save. */
  private leveled(r: { levelsGained: number }) {
    const p = this.profile!;
    if (r.levelsGained > 0) {
      const w = this.world;
      if (w && this.coop?.role !== "guest") {
        w.withSlot(w.local, () => w.refreshHeroStats());
        w.local.actor.hp = w.local.actor.maxHp;
        w.addFx(w.local.actor.x, w.local.actor.y, "fx_levelup", 1, 1.4);
      }
      this.hud?.message(t("level_up", { l: p.level }), "good");
      const slot = SLOT_LEVELS.findIndex((l, i) => i > 0 && l > p.level - r.levelsGained && l <= p.level);
      if (slot > 0) this.hud?.message(t("slot_open", { n: slot + 1 }), "good");
      this.hud?.bind(p);
      play("levelup");
      this.coopProfileChanged();
      void this.saveNow();
    }
  }

  private heroDied(lives: number) {
    const p = this.profile!;
    p.stats.deaths++;
    this.outing.heroFell();
    if (this.world?.map.def.story) this.hud?.message(t("story_fell"), "warn");
    else if (lives > 0) this.hud?.message(t("hero_fell", { n: lives }), "warn");
    if (p.missionState && this.coop?.role !== "guest") p.missionState.lives = Math.max(1, lives);
    this.scheduleSave();
  }

  /** A camp of this area was freed: its story step counts for every hero who was there (once). */
  private postFreed(i: number) {
    const area = this.world && areaId(this.world.mission.id);
    const e = this.profile && area ? postEffects(this.profile, area, i) : null;
    if (!e) return;
    this.storyEffects(e);
    this.storyWin();
  }

  private bossDown(defId?: string) {
    this.outing.bossBeaten();
    const def = defId ? ENEMIES[defId] : undefined;
    if (def) this.hud?.message(t("boss_down", { n: tr(def.name) }), "good");
    const area = this.world && areaId(this.world.mission.id);
    const e = area ? AREA_RULES[area]?.boss : undefined;
    if (e) {
      this.storyEffects(e);
      this.storyWin();
    }
    void this.saveNow("boss");
  }

  /**
   * A boss beaten or a camp freed (what a won mission was in the old raid): the merchant has new
   * wares, packed supplies are used up, and a running festival hands out its keepsake.
   */
  private storyWin() {
    const p = this.profile;
    const w = this.world;
    if (!p) return;
    newVisit(p);
    if (w && this.coop?.role !== "guest") w.withSlot(w.local, () => w.refreshHeroStats());
    const fest = festivalIn(w?.mission.world ?? 1);
    if (fest && takeKeepsake(p, fest)) {
      const keep = rollItem(p, mulberry32((Date.now() ^ 0x7e57) >>> 0), w?.mission.tier ?? 1, 0, { rarity: "epic", def: fest.keepsake });
      if (addItem(p, keep)) this.hud?.message(t("feast_keepsake", { f: tr(fest.name), n: itemName(keep) }), "good");
      else this.hud?.message(t("bag_full"), "warn");
    }
    this.scheduleSave();
  }

  /** Guest: an event from the host for this browser's hero. */
  private netEvent(ev: NetEvent) {
    const p = this.profile;
    if (!p || this.mode === "summary") return;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    switch (ev[0]) {
      case "xp":
        return this.gotXp(Math.max(0, Math.min(100000, n(ev[1]))));
      case "cur":
        addCurrency(p, Math.max(0, Math.round(n(ev[1]))), Math.max(0, Math.round(n(ev[2]))));
        return this.scheduleSave();
      case "loot":
        return this.gotLoot(ev[1]);
      case "msg":
        if (typeof ev[1] === "string") this.hud?.message(ev[1].slice(0, 120), ev[2] === "warn" || ev[2] === "good" || ev[2] === "boss" ? ev[2] : "info");
        return;
      case "snd":
        if (typeof ev[1] === "string") this.playAt(ev[1], n(ev[2]), n(ev[3]));
        return;
      case "died":
        return this.heroDied(n(ev[1]));
      case "boss":
        return this.bossDown(typeof ev[1] === "string" ? ev[1] : undefined);
      case "post":
        return this.postFreed(n(ev[1]));
      case "choice":
        return this.hostDecided(String(ev[1]), String(ev[2]), n(ev[3]));
      case "kill":
        p.stats.kills++;
        if (typeof ev[1] === "string") this.bookKill(ev[1]);
        return;
      case "secret":
        p.stats.secrets++;
        return this.titles();
      case "chest":
        return this.chestOpened();
      case "rout":
        return this.routed();
    }
  }

  /** Titles earned since the last look are announced once (story deeds count at once). */
  private titles() {
    const p = this.profile;
    if (p) for (const x of newTitles(p)) this.hud?.message(t("title_new", { n: tr(x.name) }), "good");
  }

  private chestOpened() {
    const p = this.profile;
    if (!p) return;
    p.stats.chests++;
    // The opened chest goes into the save with its loot, so a closed tab cannot open it again.
    this.keepArea();
    this.titles();
    this.scheduleSave();
  }

  private routed() {
    const p = this.profile;
    if (!p) return;
    p.routs = (p.routs ?? 0) + 1;
    this.titles();
  }

  /** Story area (host or solo): what happened here so far goes into the next save. */
  private keepArea() {
    const w = this.world;
    const area = w && this.coop?.role !== "guest" ? areaId(w.mission.id) : null;
    if (area && w && this.profile) rememberArea(this.profile, area, w);
  }

  private async finishMission(success: boolean, s: CompleteSummary | null) {
    const p = this.profile!;
    const w = this.world!;
    const guest = this.coop?.role === "guest";
    this.input.enabled = false;
    let rewardXp = 0;
    let rewardTaler = 0;
    let rewardItem: ItemInstance | null = null;
    let unlocked = false;
    const extras: string[] = [];
    if (success && s) {
      const m = w.mission;
      rewardXp = Math.round(150 * (1 + m.tier * 0.3) * (1 + w.difficulty * 0.5) * (1 + s.sideGoals.length * 0.15));
      rewardTaler = Math.round(40 * (1 + m.tier * 0.5) * (1 + w.difficulty) * (1 + s.sideGoals.length * 0.2));
      const r = addXp(p, rewardXp);
      if (r.levelsGained) play("levelup");
      addCurrency(p, rewardTaler);
      w.dropItem(w.hero.x, w.hero.y, 1 + s.sideGoals.length * 0.3);
      const pk = w.pickups[w.pickups.length - 1];
      const it = pk?.item && guest ? receivedItem(p, pk.item) : pk?.item;
      if (it) {
        rewardItem = it;
        addItem(p, it);
      }
      // Side quests done for the first time each bring a chest: one rare-or-better item.
      const before = p.missions[m.id]?.sideGoals ?? [];
      for (const g of s.sideGoals.filter((x) => !before.includes(x)).slice(0, 3)) {
        const bonus = rollItem(p, mulberry32((Date.now() ^ g.length * 977) >>> 0), m.tier, w.difficulty, { rarity: "rare" });
        const got = guest ? receivedItem(p, bonus) : bonus;
        if (got) addItem(p, got);
        this.toast(`${t(`side_${g}` as "side_secret")}: ${t("side_bonus")}`, "good", 5000);
      }
      // Daily bounties: an epic item each (only for the player's own campaign).
      const credit = guest ? coopCredit(p, m.id, w.difficulty) : { ok: true, difficulty: w.difficulty };
      if (credit.ok) {
        for (const _ of completeBounties(p, m.id, credit.difficulty, s.sideGoals)) {
          const bonus = rollItem(p, mulberry32((Date.now() ^ 0x5bd1) >>> 0), m.tier, credit.difficulty, { rarity: "epic" });
          const got = guest ? receivedItem(p, bonus) : bonus;
          if (got) addItem(p, got);
          this.toast(t("bounty_done"), "good", 6000);
        }
      }
      if (!guest) unlocked = completeMission(p, m.id, w.difficulty, s.sideGoals);
      else {
        // A guest's own campaign only counts missions it has unlocked; its solo run stays.
        const c = coopCredit(p, m.id, w.difficulty);
        const keep = p.missionState?.missionId === m.id ? null : p.missionState;
        if (c.ok) unlocked = completeMission(p, m.id, c.difficulty, s.sideGoals);
        else this.toast(t("coop_no_credit"), "info", 7000);
        p.missionState = keep;
      }
      // Festival keepsake: the first win in the celebrating world brings this year's charm.
      const fest = festivalIn(m.world);
      if (fest && takeKeepsake(p, fest)) {
        const keep = rollItem(p, mulberry32((Date.now() ^ 0x7e57) >>> 0), m.tier, w.difficulty, { rarity: "epic", def: fest.keepsake });
        addItem(p, keep);
        extras.push(t("feast_keepsake", { f: tr(fest.name), n: itemName(keep) }));
      }
      // Weekly trial: a legendary-or-epic chest once a week, best time kept.
      if (this.trial) {
        const first = passTrial(p, s.time);
        if (first) {
          const got = rollItem(p, mulberry32((Date.now() ^ 0x3eef) >>> 0), m.tier, w.difficulty, { rarity: "epic" });
          addItem(p, got);
          addCurrency(p, 0, 2 + w.difficulty);
          extras.push(t("trial_prize", { n: itemName(got), s: 2 + w.difficulty }));
        }
        extras.push(t("trial_time", { t: fmtTime(p.weekly?.best ?? s.time) }));
      }
    } else if (!guest) {
      // Failed: the run is over, the mission starts fresh next time.
      p.missionState = null;
    }
    for (const x of newTitles(p)) extras.push(t("title_new", { n: tr(x.name) }));
    this.trial = null;
    await this.saveNow(success && w.mission.boss ? "boss" : undefined);
    this.mode = "summary";
    const report: Report = { routs: w.extra.routs, bestHit: w.extra.bestHit, elites: w.extra.elites, loot: this.runLoot, extras };
    this.showSummary(success, s, rewardXp, rewardTaler, rewardItem, unlocked ? p.maxDifficulty : -1, report);
  }

  /** Guest: the host's mission ended. */
  private guestEnd(ok: boolean, raw: unknown) {
    if (!this.world || (this.mode !== "mission" && this.mode !== "pause")) return;
    const r = (raw && typeof raw === "object" ? raw : {}) as Partial<CompleteSummary>;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
    const s: CompleteSummary | null = ok
      ? {
          sideGoals: Array.isArray(r.sideGoals) ? r.sideGoals.filter((g) => ["all_chests", "secret", "no_death", "rival", "scrap", "freed"].includes(g)) : [],
          kills: num(r.kills), chests: num(r.chests), time: num(r.time), deaths: num(r.deaths),
        }
      : null;
    void this.finishMission(ok, s);
  }

  private showSummary(success: boolean, s: CompleteSummary | null, xp: number, taler: number, item: ItemInstance | null, newDiff = -1, r: Report | null = null) {
    const p = this.profile!;
    const diffName = newDiff > 0 ? t(`diff_${newDiff}` as "diff_0") : "";
    const side = (s?.sideGoals ?? []).map((g) => h("div", null, "✓ ", t(`side_${g}` as "side_secret")));
    const title = heroTitle(p);
    const row = (k: string, v: string) => h("div", { class: "statline" }, h("span", null, k), h("span", null, v));
    const loot = r?.loot;
    // The battle report: a parchment the chronicler writes after every mission.
    const report = h("div", { class: "plaque report stack" },
      h("div", { class: "report-head" },
        crestImg(crestOf(p), 56),
        h("div", { class: "stack" },
          h("div", { class: "report-name" }, p.name),
          title ? h("div", { class: "muted-ink" }, tr(title.name)) : null,
        ),
      ),
      row(t("time"), fmtTime(s?.time ?? this.world?.time ?? 0)),
      row(t("kills"), String(s?.kills ?? this.world?.kills ?? 0)),
      row(t("report_elites"), String(r?.elites ?? 0)),
      row(t("report_routs"), String(r?.routs ?? 0)),
      row(t("report_hit"), String(r?.bestHit ?? 0)),
      row(t("report_loot"), loot ? `${itemName(loot)} (${loot.power})` : "–"),
      row(t("report_deaths"), String(s?.deaths ?? this.world?.deaths ?? 0)),
      h("div", { class: "report-line" }, chroniclerLine(p.name, success, s, r)),
    );
    const card = h("div", { class: "screen dim" },
      h("div", { class: "panel stack overlay-card" },
        h("div", { class: "big gold" }, success ? t("mission_complete") : t("mission_failed")),
        report,
        success
          ? h("div", { class: "stack" },
              ...side,
              h("div", { class: "gold" }, `${t("rewards")}: +${xp} XP · +${taler} ${t("taler")}`),
              item ? h("div", null, t("new_item", { n: `${ITEMS[item.def] ? tr(ITEMS[item.def].name) : item.def} (${item.power})` })) : null,
            )
          : h("div", null, t("failed_hint")),
        ...(r?.extras ?? []).map((x) => h("div", { class: "gold" }, x)),
        newDiff > 0
          ? h("div", { class: "plain stack new-run" },
              h("div", { class: "gold" }, t("new_run_title", { d: diffName })),
              h("div", null, t("new_run_text", { d: diffName })),
            )
          : null,
        h("button", { class: "btn", onclick: () => this.toCamp("story") }, t("to_camp")),
      ),
    );
    this.setScreen(card);
    this.hud?.el.remove();
    this.hud = null;
  }

  togglePause(force?: boolean) {
    // Esc, P, pad Start and the menu button close an open conversation, order box or book first,
    // the same way their own keys do; otherwise the world would run on behind them.
    const panel = this.menu.isOpen() ? null : (this.talkClose ?? this.tacticClose ?? (this.bookOpen ? () => this.toggleBook() : null));
    if (panel) {
      if (!force) panel();
      return;
    }
    if (this.mode === "mission") {
      this.menu.open();
    } else if (this.mode === "pause" && !force) {
      if (this.menu.isOpen()) {
        this.menu.close();
        return;
      }
      this.menuTab = null;
      this.setScreen(null);
      this.mode = "mission";
      this.input.enabled = true;
    }
  }

  /** I (B, C) / K / U open gear, spells or smith mid-mission; the game waits while it is open. */
  toggleInventory() {
    this.toggleMenu("gear");
  }

  /** Same key again closes; another menu key switches tabs. */
  toggleMenu(tab: MenuTab) {
    if (this.mode === "mission" && this.world && this.profile) {
      this.mode = "pause";
      this.input.enabled = false;
      this.showMenu(tab);
    } else if (this.mode === "pause" && this.menuTab) {
      if (tab === this.menuTab) this.togglePause();
      else this.showMenu(tab);
    }
  }

  /** Tab / LB / RB cycle the in-mission menu tabs. */
  cycleMenu(dir: 1 | -1): boolean {
    if (this.mode !== "pause" || !this.menuTab) return false;
    const i = MENU_TABS.findIndex((m) => m.id === this.menuTab);
    this.showMenu(MENU_TABS[(i + dir + MENU_TABS.length) % MENU_TABS.length].id);
    return true;
  }

  private showMenu(tab: MenuTab) {
    const p = this.profile!;
    play("click");
    this.menuTab = tab;
    const body = h("div", { class: "panel inv-overlay" });
    const key = MENU_TABS.find((m) => m.id === tab)?.key ?? "Esc";
    const close = h("button", { class: "btn small", onclick: () => this.togglePause() },
      t("resume"), h("span", { class: "key-only" }, ` (${key})`));
    const tabs = h("div", { class: "tabs grow" },
      MENU_TABS.map((m) => h("button", { class: `btn small ${m.id === tab ? "active" : ""}`, onclick: () => this.showMenu(m.id) },
        t(m.label), h("kbd", { class: "key-only" }, m.key))),
      tab === "shop" || tab === "stash" ? h("button", { class: "btn small active" }, t(tab === "shop" ? "tab_shop" : "tab_stash")) : null,
    );
    const card = h("div", { class: "screen dim" },
      h("div", { class: "stack inv-card" },
        h("div", { class: "row menu-head" }, tabs, close),
        body,
      ),
    );
    const commit = () => {
      const w = this.world;
      if (w && this.coop?.role !== "guest") w.withSlot(w.local, () => w.refreshHeroStats());
      this.hud?.bind(p);
      this.coopProfileChanged();
      this.scheduleSave();
      render();
    };
    const panel = { spells: spellsTab, smith: smithTab, char: charTab, shop: shopTab, stash: stashTab, gear: gearTab }[tab];
    const render = () => panel(this, p, body, commit);
    render();
    this.setScreen(card);
  }

  /** Alone the mission waits behind the menu; in co-op it runs on (see the frame loop). */
  private mountGameMenu(): MenuHandle {
    const group = () => !!this.coop?.role && (this.coop.role === "guest" || this.coop.guestCount() > 0);
    const kbd = (k: string, d: string): [string, string] => [k, d];
    return mountMenu(document.body, {
      lang: getLang,
      setLang: (l) => {
        setLang(l);
        this.menu.refresh();
        this.sys?.refresh();
      },
      group,
      title: () => "Lande unter",
      subtitle: () => (this.profile ? `${this.profile.name} · ${t("level")} ${this.profile.level}` : ""),
      stats: () => [
        [t("time"), clock(this.world?.time ?? 0)],
        [t("kills"), String(this.world?.kills ?? 0)],
        [t("report_deaths"), String(this.world?.deaths ?? 0)],
      ],
      audio: {
        master: { get: () => getAudioPrefs().master, set: (v) => this.setVolume("master", v) },
        music: { get: () => getAudioPrefs().music, set: (v) => this.setVolume("music", v) },
        sfx: { get: () => getAudioPrefs().sfx, set: (v) => this.setVolume("sfx", v) },
        muted: () => getAudioPrefs().muted,
        toggleMute: () => void toggleMute(),
      },
      // The keys of the device in use: a gamepad gets its buttons, keyboard and mouse the rest.
      keys: () => {
        const story = !!this.world?.map.def.story;
        const list: ([string, string] | null)[] = this.input.device === "gamepad" ? [
          kbd("A", t("k_attack")),
          kbd("RT", t("k_shoot")),
          kbd("B", t("k_dodge")),
          kbd("X", t("k_potion")),
          kbd("LB RB Y ◀ ▶", t("k_spells")),
          kbd("LT ▼", t("k_interact")),
          kbd("Back", t("tab_gear")),
          kbd("Start", t("k_pause")),
        ] : [
          kbd("LMB", t("k_attack")),
          kbd("Shift+LMB", t("k_attack_here")),
          kbd("WASD", t("k_move")),
          kbd("RMB", t("k_shoot")),
          kbd("Space", t("k_dodge")),
          kbd("E", t("k_potion")),
          kbd("1–5", t("k_spells")),
          kbd("F", t("k_interact")),
          kbd("I C K U", `${t("tab_gear")} · ${t("tab_char")} · ${t("tab_spells")} · ${t("tab_smith")}`),
          story ? kbd("J", t("k_book")) : null,
          story ? kbd("T", t("k_orders")) : null,
          kbd("Tab", t("k_map")),
          kbd("Esc", t("k_pause")),
          group() ? kbd("Enter", t("k_chat")) : null,
          kbd("M", t("k_mute")),
          kbd("N", t("k_music")),
        ];
        return list.filter((x): x is [string, string] => !!x);
      },
      touch: () => [kbd(t("tt_move_k"), t("tt_move")), kbd(t("tt_btn_k"), t("tt_btn")), kbd(t("tt_slot_k"), t("tt_slot")), kbd(t("tt_gear_k"), t("tt_gear"))],
      leave: () => {
        const role = group() ? (this.coop?.role === "host" ? "_host" : "_guest") : "";
        if (this.villageTrip()) return { label: t("home_village"), hint: t(!group() ? "home_village_hint_solo" : !this.world?.story.shrine(VILLAGE_SHRINE) ? "home_village_hint_all" : "home_village_hint") };
        if (this.world?.map.def.story) return { label: t("leave_game"), hint: t(`leave_game_hint${role}`) };
        return { label: t("leave_mission"), hint: t(`leave_hint${role}`) };
      },
      onLeave: () => (this.villageTrip() ? this.homeToVillage() : void this.leaveMission()),
      onOpen: () => {
        this.mode = "pause";
        this.input.enabled = false;
        void this.flush();
      },
      onClose: () => {
        if (this.mode !== "pause" || this.menuTab) return;
        this.mode = "mission";
        this.input.enabled = true;
      },
    });
  }

  // ---------- story mode (Lande unter) ----------

  /** Enters a story area; `from` is the area the party comes from (they arrive at its gate). */
  async enterArea(area: string, from: string | null) {
    const p = this.profile;
    const m = MISSION_BY_ID[`story.${area}`];
    const def = m && MAPS[m.id];
    if (!p || !m || !def || this.coop?.role === "guest") return;
    this.closeStoryPanels();
    const st = storyOf(p);
    const prev = this.world;
    st.area = area;
    this.trial = null;
    this.runLoot = null;
    setCoinWorld(m.world);
    const host = this.coop?.role === "host" ? this.coop : null;
    const npcs = presentNpcs(p, area, (def.npcs ?? []).map((n) => n.id));
    const groups = this.missionGroups(m, p, host ? host.players().map((x) => x.look) : []);
    for (const n of npcs) groups.add(n.sprite);
    const missing = [...groups].filter((g) => !hasGroup(g));
    if (missing.length) await this.loadingScreen(missing);
    const hp = prev ? prev.local.actor.hp : heroStats(p).maxHp;
    // From the camp the hero sets out with a fresh quiver (and the merchant's full one, if packed).
    const arrows = prev ? prev.local.arrows : 40 + heroStats(p).startArrows;
    const resume = storyResume(p, area, m.id, hp, arrows);
    const party = host ? 1 + host.guestCount() : 1;
    // One seed per area: trees, rocks and chance events stand in the same place on every visit.
    const w = new World(def, m, 0, p, this.worldEvents(), resume, seedOf(def.id), party, { npcs });
    w.lives = STORY_LIVES;
    const spot = from ? w.story.arrivalFrom(from) : null;
    if (spot) {
      w.checkpointPos = { ...spot };
      w.hero.x = spot.x;
      w.hero.y = spot.y;
    }
    this.world = w;
    host?.missionStarted(w, m, resume);
    this.enterMission(w, p, m);
    advanceQuests(p);
    const goal = currentGoal(p);
    if (goal) this.hud?.message(tr(goal), "info");
    await this.saves.saveNow(this.slot, p, tr(m.name));
  }

  /** The party stands on a gate: through it, if the story allows. */
  async changeArea(to: string) {
    const p = this.profile;
    const w = this.world;
    const area = w && areaId(w.mission.id);
    if (!p || !w || !area || this.coop?.role === "guest") return;
    const rule = AREA_RULES[area]?.gates?.[to];
    if (rule && !storyCheck(rule.if, p)) return this.hud?.message(tr(rule.closed), "warn");
    rememberArea(p, area, w);
    await this.enterArea(to, area);
  }

  /** Effects of a conversation, a boss or a freed post on this player's story. */
  storyEffects(effects: Effect[]) {
    const p = this.profile;
    const w = this.world;
    if (!p) return;
    const guest = this.coop?.role === "guest";
    const r = applyStory(effects, p, w?.mission.tier ?? 1);
    for (const o of r.outcomes) this.hud?.message(tr(o.text), o.kind);
    if (r.xp) this.leveled(r.xp);
    const area = w && areaId(w.mission.id);
    if (w && !guest) {
      // A new water level shows at once in the area it belongs to.
      for (const [a] of r.pegel) {
        if (a !== area) continue;
        const on = new Set(pegelWires(p, a));
        (w.map.def.wires ?? []).forEach((_, i) => {
          const was = w.solved.has(`wire:${i}`);
          if (on.has(i) !== was) w.fireWire(i, on.has(i));
        });
      }
      if (r.heal) w.local.actor.hp = w.local.actor.maxHp;
      if (r.recruited) w.withSlot(w.local, () => w.extra.ensureRetainer(w.local));
      if (area) {
        const here = new Set(presentNpcs(p, area, (w.map.def.npcs ?? []).map((n) => n.id)).map((n) => n.id));
        w.story.leave(new Set(w.story.npcs.map((n) => n.npc).filter((id) => !here.has(id))));
      }
      if (area) rememberArea(p, area, w);
    }
    if (r.recruited) this.coopProfileChanged();
    if (r.open) this.pendingOpen = r.open;
    this.hud?.bind(p);
    this.titles();
    this.scheduleSave();
  }

  /** Guest: the host took an answer that changes the land; this hero's story takes the same turn. */
  private hostDecided(npcId: string, nodeId: string, i: number) {
    const e = this.profile ? sharedDecision(this.profile, npcId, nodeId, i) : null;
    if (e) this.storyEffects(e);
  }

  /** Opens a conversation. Alone the world waits; in co-op the others play on. */
  startTalk(npcId: string) {
    const p = this.profile;
    if (!p || this.talkClose || !NPC_BY_ID[npcId] || this.mode !== "mission") return;
    if (isShrine(npcId)) return this.openShrine(npcId);
    this.tacticClose?.();
    const alone = !this.coop;
    if (alone) this.mode = "pause";
    this.input.enabled = false;
    this.input.reset();
    play("click");
    this.talkClose = showTalk(this.root, p, npcId, {
      effects: (e) => this.storyEffects(e),
      worldLocked: this.coop?.role === "guest",
      // The host's choices that change the land (water) hold for the whole party.
      decided: (node, i) => (this.coop?.role === "host" ? (this.coop as CoopHost).queueAll(["choice", npcId, node, i]) : undefined),
      end: () => {
        this.talkClose = null;
        if (this.mode === "pause" && !this.menuTab && !this.menu.isOpen() && !this.bookOpen) this.mode = "mission";
        if (this.mode === "mission") this.input.enabled = true;
        this.input.reset();
        // Merchant, smith or chest asked for in the talk.
        const open = this.pendingOpen;
        this.pendingOpen = null;
        if (open && this.mode === "mission") this.toggleMenu(open);
      },
    });
  }

  /** A wayside shrine: travel to another freed shrine with the party, or home to the camp. */
  private openShrine(id: string) {
    const p = this.profile;
    const w = this.world;
    const area = w && areaId(w.mission.id);
    if (!p || !w || !area) return;
    const L = (de: string, en: string) => (getLang() === "de" ? de : en);
    const guest = this.coop?.role === "guest";
    const known = (s: (typeof SHRINES)[number]) => s.post === null || w.solved.has(`post${s.post}`);
    const here = SHRINES.find((s) => s.id === id);
    const usable = !here || known(here);
    const rows: TravelRow[] = [];
    for (const s of SHRINES) {
      if (s.id === id || s.area !== area || !w.story.shrine(s.id)) continue;
      rows.push({
        label: tr(NPC_BY_ID[s.id].name),
        off: !usable ? L("hier erst das Lager befreien", "free the camp here first") : !known(s) ? L("Lager noch nicht befreit", "camp not freed yet") : guest ? L("nur Gastgeber", "host only") : undefined,
        go: () => this.shrineTravel(id, s.id),
      });
    }
    // The main signposts of other acts the hero has been to (Puddlehold's is the home row below).
    const been = storyOf(p).areas;
    for (const s of SHRINES) {
      if (s.area === area || s.post !== null || s.id === VILLAGE_SHRINE || !been[s.area]) continue;
      rows.push({
        label: `${tr(NPC_BY_ID[s.id].name)} (${tr(MISSION_BY_ID[`story.${s.area}`].name)})`,
        off: !usable ? L("hier erst das Lager befreien", "free the camp here first") : guest ? L("nur Gastgeber", "host only") : undefined,
        go: () => void this.areaTravel(id, s.area, s.id),
      });
    }
    if (id !== VILLAGE_SHRINE) rows.push({ label: L("Heim nach Puddlehold", "Home to Puddlehold"), go: () => (this.coop?.role === "guest" ? this.homeToVillage() : this.fling(id, () => this.homeToVillage(), true)) });
    if (w.story.friendAway(w.local.pid)) rows.push({ label: L("Zu den Gefährten", "To your companions"), go: () => this.toCompanions() });
    const alone = !this.coop;
    if (alone) this.mode = "pause";
    this.input.enabled = false;
    this.input.reset();
    play("click");
    this.talkClose = showTravel(this.root, tr(NPC_BY_ID[id].name),
      usable ? L("Der Katapultmeister spuckt in die Hände. Wohin soll es fliegen?", "The catapult master spits on his hands. Where shall we fly?")
        : L("Das Wurfseil ist gekappt. Befreie das Lager in der Nähe, dann fliegt hier wieder jemand.", "The throwing rope has been cut. Free the camp nearby and folk will fly from here again."),
      rows, () => {
        this.talkClose = null;
        if (this.mode === "pause" && !this.menuTab && !this.menu.isOpen() && !this.bookOpen) this.mode = "mission";
        if (this.mode === "mission") this.input.enabled = true;
        this.input.reset();
      });
  }

  /** A click on a story cave without an entrance: say that it is scenery. */
  private lookAt(w: World, inp: InputFrame) {
    if (!inp.click || !w.map.def.story || w.time - this.caveMsgT < 4) return;
    const cave = w.story.caveAt(inp.aimX, inp.aimY);
    if (!cave || cave.gate) return;
    this.caveMsgT = w.time;
    const L = (de: string, en: string) => (getLang() === "de" ? de : en);
    this.hud?.message(L("Nur ein Loch voller Knochen, hinein geht es hier nicht.", "Just a hole full of bones, there is no way in."), "info");
  }

  /** Open quests with their steps and where each lies from the hero; marks them on the map (Tab). */
  private questTrack(w: World): TrackedQuest[] {
    const area = areaId(w.mission.id) ?? "";
    const L = (de: string, en: string) => (getLang() === "de" ? de : en);
    const marks: Spot[] = [];
    const out = questLog(this.profile!).filter((q) => !q.done).map((q) => ({
      name: q.name, main: q.main, text: q.text,
      goals: q.goals.map((g) => {
        const spot = g.ok ? null : goalSpot(w.map.def, area, g.at);
        let short = "";
        let way = "";
        if (spot === "here") way = L("hier in diesem Gebiet", "here in this area");
        else if (spot) {
          marks.push(spot);
          const hd = heading(w.local.actor, spot);
          const near = hd.steps < 4;
          if (spot.via) {
            const to = MISSION_BY_ID[`story.${spot.via}`]?.name ?? { de: spot.via, en: spot.via };
            short = near ? L("· Durchgang hier", "· way through here") : `${hd.arrow} ${hd.steps}`;
            way = near ? L(`Erst weiter: Hier geht es nach ${to.de}.`, `First on: this way leads to ${to.en}.`)
              : L(`Erst weiter nach ${to.de}: ${hd.arrow} ${hd.dir.de}, ${hd.steps} Schritte.`, `First on to ${to.en}: ${hd.arrow} ${hd.dir.en}, ${hd.steps} steps.`);
          } else {
            short = near ? L("· hier", "· here") : `${hd.arrow} ${hd.steps}`;
            way = near ? L("Du bist da.", "You are there.") : L(`${hd.arrow} ${hd.dir.de}, ${hd.steps} Schritte`, `${hd.arrow} ${hd.dir.en}, ${hd.steps} steps`);
          }
        }
        return { text: g.text, where: g.where, ok: g.ok, short, way };
      }),
    }));
    if (this.hud) this.hud.map.marks = marks;
    return out;
  }

  /** In a story area away from Puddlehold, Esc brings the hero home to the village. */
  private villageTrip(): boolean {
    const w = this.world;
    if (!w?.map.def.story) return false;
    if (!w.story.shrine(VILLAGE_SHRINE)) return this.coop?.role !== "guest"; // a dungeon: the host or a solo hero leads out
    return !w.story.inVillage(w.local);
  }

  /** Home to the village shrine (merchant, smith, chest): alone in the open land, the whole party out of a dungeon. */
  private homeToVillage() {
    const w = this.world;
    if (!w) return;
    // Down in the open land nothing travels yet; the catapult would otherwise reload the area for everyone.
    if (w.story.shrine(VILLAGE_SHRINE) && w.local.actor.dead) return this.hud?.message(t("home_village_down"), "warn");
    const c = this.coop;
    if (c?.role === "guest") return c.go("village");
    if (w.story.goHome(w.local.pid)) {
      this.renderer.dropIn([w.local.actor]);
      return play("checkpoint");
    }
    const area = areaId(w.mission.id);
    const p = this.profile;
    if (!area || !p) return;
    rememberArea(p, area, w);
    void this.enterArea(START_AREA, null).then(() => {
      const nw = this.world;
      if (nw && nw !== w) {
        nw.story.travel(VILLAGE_SHRINE);
        this.renderer.dropIn(nw.slots.filter((x) => !x.actor.dead).map((x) => x.actor));
      }
    });
  }

  /** Alone to a companion who is up, e.g. back from shopping in the village. */
  private toCompanions() {
    const w = this.world;
    if (!w) return;
    const c = this.coop;
    if (c?.role === "guest") return c.go("friends");
    if (w.story.joinFriend(w.local.pid)) play("checkpoint");
  }

  /** The party travels from shrine `from` to shrine `to`; everyone who is up has to be there. */
  private shrineTravel(from: string, to: string) {
    const w = this.world;
    if (!w || this.coop?.role === "guest") return;
    const { there, alive } = w.story.atShrine(from);
    const L = (de: string, en: string) => (getLang() === "de" ? de : en);
    if (there < alive) return this.hud?.message(L(`Wartet am Reisekatapult aufeinander (${there}/${alive})`, `Gather at the travel catapult (${there}/${alive})`), "info");
    this.fling(from, () => {
      w.story.travel(to);
      this.renderer.dropIn(w.slots.filter((x) => !x.actor.dead).map((x) => x.actor));
      play("checkpoint");
      this.hud?.message(tr(NPC_BY_ID[to].name), "info");
    });
  }

  /** The party travels from signpost `from` to the main signpost `to` of another area. */
  private async areaTravel(from: string, area: string, to: string) {
    const w = this.world;
    const p = this.profile;
    const here = w && areaId(w.mission.id);
    if (!w || !p || !here || this.coop?.role === "guest") return;
    const { there, alive } = w.story.atShrine(from);
    const L = (de: string, en: string) => (getLang() === "de" ? de : en);
    if (there < alive) return this.hud?.message(L(`Wartet am Reisekatapult aufeinander (${there}/${alive})`, `Gather at the travel catapult (${there}/${alive})`), "info");
    await new Promise<void>((done) => this.fling(from, done));
    if (this.world !== w) return;
    rememberArea(p, here, w);
    await this.enterArea(area, null);
    const nw = this.world;
    if (nw && nw !== w) {
      nw.story.travel(to);
      this.renderer.dropIn(nw.slots.filter((x) => !x.actor.dead).map((x) => x.actor));
    }
  }

  /** The travel catapult at shrine `from` throws the heroes standing there (or only the local one);
   *  `go` runs once they are out of sight. Render only: co-op guests just see the heroes arrive. */
  private fling(from: string, go: () => void, alone = false) {
    const w = this.world;
    const s = w?.story.shrine(from);
    if (!w || !s) return go();
    const heroes = (alone ? [w.local] : w.slots)
      .filter((x) => !x.actor.dead && Math.hypot(x.actor.x - s.x, x.actor.y - s.y) <= SHRINE_R).map((x) => x.actor);
    if (!heroes.length) return go();
    for (const h of heroes) h.invulnT = Math.max(h.invulnT, CATA_TRAVEL + 1);
    this.renderer.launch(s.x, s.y, heroes);
    play("catapult");
    this.input.enabled = false;
    this.input.reset();
    window.setTimeout(() => {
      if (this.world === w) go();
      if (this.mode === "mission" && !this.talkClose) this.input.enabled = true;
      this.input.reset();
    }, CATA_TRAVEL * 1000);
  }

  /** Orders for the companion (T); alone the game waits meanwhile (tactical pause). */
  private openTactics() {
    const p = this.profile;
    const w = this.world;
    if (!p || !w) return;
    const alone = !this.coop;
    if (alone) this.mode = "pause";
    this.input.enabled = false;
    const aim = { ...this.aimAt };
    this.tacticClose = showTactics(this.root, p, {
      paused: alone,
      order: (mode) => {
        if (this.coop?.role === "guest") return this.hud?.message(t("story_orders_host"), "info");
        const at = mode === "hold" ? { x: w.local.actor.x, y: w.local.actor.y } : aim;
        if (!w.extra.giveOrder(w.local, mode, at.x, at.y)) this.hud?.message(t(mode === "attack" ? "story_no_target" : "story_no_companion"), "warn");
      },
      tactic: (tc) => {
        const c = storyOf(p).companion;
        if (c) c.tactic = tc;
        this.coopProfileChanged();
        this.scheduleSave();
      },
      close: () => {
        this.tacticClose = null;
        if (this.mode === "pause" && !this.menuTab && !this.menu.isOpen() && !this.talkClose && !this.bookOpen) this.mode = "mission";
        if (this.mode === "mission") this.input.enabled = true;
        this.input.reset();
      },
    });
  }

  /** The journeyman's book (J). */
  private toggleBook() {
    const p = this.profile;
    if (!p) return;
    if (this.bookOpen) {
      this.bookOpen = false;
      this.setScreen(null);
      if (this.mode === "pause" && !this.menuTab && !this.menu.isOpen()) this.mode = "mission";
      if (this.mode === "mission") this.input.enabled = true;
      return;
    }
    this.bookOpen = true;
    if (!this.coop) this.mode = "pause";
    this.input.enabled = false;
    play("click");
    this.setScreen(bookPanel(p, () => this.toggleBook()));
  }

  private closeStoryPanels() {
    this.talkClose?.();
    this.tacticClose?.();
    if (this.bookOpen) {
      this.bookOpen = false;
      this.setScreen(null);
    }
  }

  private setVolume(k: "master" | "music" | "sfx", v: number) {
    initAudio();
    setAudioPref(k, v);
    if (getAudioPrefs().muted) setAudioPref("muted", false);
  }

  private async leaveMission() {
    const w = this.world;
    const area = w && areaId(w.mission.id);
    if (area && w && this.profile && this.coop?.role !== "guest") rememberArea(this.profile, area, w);
    this.closeStoryPanels();
    const c = this.coop;
    if (c?.role === "host") c.missionAborted();
    if (c?.role === "guest") c.leaveMission();
    await this.flush();
    this.toCamp("story");
  }

  // ---------- co-op ----------

  private coopHooks() {
    return {
      changed: () => {
        if (this.mode === "camp") refreshCamp(this);
      },
      toast: (text: string, kind?: "info" | "warn" | "good") => this.toast(text, kind),
      start: (s: MissionStart, looks: string[]) => void this.startGuestMission(s, looks),
      event: (ev: NetEvent) => this.netEvent(ev),
      end: (ok: boolean, summary: unknown) => this.guestEnd(ok, summary),
      abort: (reason: string) => {
        const inMission = this.mode === "mission" || this.mode === "pause";
        if (reason !== "coop_aborted") {
          this.coop?.stop();
          this.coop = null;
          this.stopTicker();
        }
        this.toast(t(reason as "net_host_left"), "warn", 6000);
        if (inMission) void this.flush().then(() => this.toCamp("coop"));
        else if (this.mode === "camp") refreshCamp(this);
      },
      needLook: (look: string) => {
        const missing = heroGroups([look]).filter((g) => !hasGroup(g));
        if (missing.length) void loadGroups(missing).catch(() => undefined);
      },
      chat: (line: ChatLine) => this.chat.add(line),
    };
  }

  /** Opens a co-op game on this browser. */
  async hostCoop(o: HostOptions) {
    if (this.coop || !this.profile) return;
    const c = new CoopHost(() => this.profile!, this.coopHooks());
    this.coop = c;
    try {
      await c.start(o);
      this.startTicker();
    } catch {
      this.coop = null;
      this.toast(t("net_connect"), "warn");
    }
    if (this.mode === "camp") refreshCamp(this);
  }

  async joinCoop(room: string, pw = "") {
    if (this.coop || !this.profile) return;
    const c = new CoopGuest(this.coopHooks());
    this.coop = c;
    if (this.mode === "camp") refreshCamp(this);
    try {
      await c.join(room, this.profile, pw);
    } catch (e) {
      c.stop();
      if (this.coop === c) this.coop = null;
      const key = (e as Error).message;
      this.toast(t((key.startsWith("net_") ? key : "net_connect") as "net_connect"), "warn", 6000);
    }
    if (this.mode === "camp") refreshCamp(this);
  }

  leaveCoop() {
    const c = this.coop;
    if (!c) return;
    this.coop = null;
    c.stop();
    this.stopTicker();
    if (this.mode === "camp") refreshCamp(this);
  }

  /** Guest: new gear or level goes to the host, who keeps this hero's stats. */
  coopProfileChanged() {
    const c = this.coop;
    if (!c || !this.profile) return;
    if (c.role === "guest") c.profile(this.profile);
    else c.lobby();
  }

  // A hidden tab gets no animation frames, which would freeze the game for every guest.
  // Worker timers keep their rate, so the host steps the world from one while the tab is hidden.
  private startTicker() {
    if (this.bgTicker) return;
    let lastStep = performance.now();
    const step = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastStep) / 1000);
      lastStep = now;
      const c = this.coop;
      if (!c || c.role !== "host" || now - this.lastFrame < 200) return;
      const w = this.world;
      if (w && (this.mode === "mission" || this.mode === "pause")) {
        w.advance(dt, idleInput(w.local.actor.x, w.local.actor.y));
        c.afterUpdate(dt);
      } else c.afterUpdate(dt);
    };
    try {
      const src = "setInterval(() => postMessage(0), 1000 / 30);";
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      const worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = step;
      this.bgTicker = { stop: () => worker.terminate() };
    } catch {
      const id = window.setInterval(step, 1000 / 30);
      this.bgTicker = { stop: () => clearInterval(id) };
    }
  }

  private stopTicker() {
    this.bgTicker?.stop();
    this.bgTicker = null;
  }

  // ---------- saving ----------

  /** Picks the newest copy of the chest compartment all heroes share (see settleShared). */
  private async settleShared() {
    if (!this.profile) return;
    const copies: (SharedStash | undefined)[] = await sharedCopies(this.saves).catch(() => []);
    copies.push(this.profile.shared);
    const sh = settleShared(this.profile, copies);
    await storeShared(this.saves, sh).catch(() => undefined);
  }

  /** After a move into or out of the shared compartment: its own copy now, the hero's with the next save. */
  sharedChanged() {
    const sh = this.profile?.shared;
    if (sh) void storeShared(this.saves, sh).catch(() => undefined);
    void this.saveNow();
  }

  scheduleSave() {
    if (this.profile && this.slot >= 0) this.saves.schedule(this.slot, this.profile, this.locationName());
  }

  async saveNow(tag?: "boss") {
    if (!this.profile || this.slot < 0) return;
    try {
      await this.saves.saveNow(this.slot, this.profile, this.locationName(), tag);
    } catch {
      /* reported through onSaveStatus */
    }
  }

  async flush() {
    if (this.slot >= 0) await this.saves.flush(this.slot).catch(() => undefined);
    await this.cloud.flush(true).catch(() => undefined);
  }

  /**
   * Uses a session for cloud saves and brings the slots in line with the cloud. Only on the title
   * screen, so no open hero changes under the player's feet.
   */
  async signIn(s: Session, announce = true) {
    this.cloud.session = s;
    this.saves.cloud = this.cloud;
    try {
      const r = await this.cloud.sync();
      if (r.displaced) this.toast(t("acct_displaced"), "warn", 10000);
      else if (announce && r.downloaded) this.toast(t("acct_restored", { n: r.downloaded }), "good");
    } catch {
      /* offline or expired: the state shows on the title screen */
    }
    if (this.mode === "title") void showTitle(this);
  }

  /** Back to browser-only saves; the heroes stay in this browser and in the cloud. */
  async signOut() {
    await this.cloud.flush().catch(() => undefined);
    this.cloud.session = null;
    this.saves.cloud = null;
    this.cloud.state = "off";
  }

  private locationName(): string {
    const m = this.world?.mission ?? (this.profile?.missionState ? MISSION_BY_ID[this.profile.missionState.missionId] : null);
    return m ? tr(m.name) : t("camp");
  }

  private onSaveStatus(s: SaveStatus) {
    if (s.kind === "saved") {
      this.hud?.flashTorch();
    } else if (s.kind === "error") {
      this.toast(t("save_error", { m: s.message }), "warn", 8000);
    }
  }

  toast(text: string, kind: "info" | "warn" | "good" = "info", ms = 4000) {
    if (this.hud) {
      this.hud.message(text, kind, ms / 1000);
      return;
    }
    const el = h("div", { class: `toast plaque`, style: "z-index:60" }, text);
    this.root.append(el);
    setTimeout(() => el.remove(), Math.max(ms, readSeconds(text) * 1000));
  }

  async loadingScreen(groups: string[]) {
    const fill = h("div", { class: "fill xp", style: "width:0" });
    const el = h("div", { class: "loading", style: "z-index:80" }, h("div", { class: "big gold" }, t("loading")), h("div", { class: "bar" }, fill));
    this.root.append(el);
    try {
      await loadGroups(groups, (d, n) => (fill.style.width = `${(d / n) * 100}%`));
    } finally {
      el.remove();
    }
  }

  clearRoot() {
    clear(this.root);
    this.screenEl = null;
  }
}

export type PendingCoop = ({ kind: "host" } & HostOptions) | { kind: "join"; room: string; pw?: string };

/**
 * Reads a hand-over from an invite link or another Puddlehold lobby once (?room=CODE&join=1,
 * ?new=coop, ?play=solo; see vendor/puddlehold-lobby) and takes it out of the address, so a
 * reload does not repeat it.
 */
function readLobbyLink(): { kind: "coop"; coop: PendingCoop } | { kind: "solo" } | null {
  try {
    const ho = readHandover("raid");
    if (!ho) return null;
    const u = new URL(location.href);
    for (const k of ["room", "join", "new", "play"]) u.searchParams.delete(k);
    history.replaceState(null, "", u.href);
    if (ho.kind === "join") {
      const room = normalizeRoom(ho.room);
      return room ? { kind: "coop", coop: { kind: "join", room, pw: ho.pw } } : null;
    }
    if (ho.kind === "create") return ho.mode === ROOM_MODE ? { kind: "coop", coop: { kind: "host", listed: true, title: ho.title, pw: ho.pw, max: ho.max } } : null;
    return ho.mode === "solo" ? { kind: "solo" } : null;
  } catch {
    return null;
  }
}

function nullEvents(): WorldEvents {
  const noop = () => undefined;
  return { loot: noop, currency: noop, xp: noop, kill: noop, checkpoint: noop, complete: noop, failed: noop, heroDied: noop, bossKilled: noop, message: noop, sound: noop, secret: noop };
}

/** A hero's sprite groups: the figure and, where drawn, its empty-fist frames for the held weapon. */
function heroGroups(looks: string[]): string[] {
  return looks.flatMap((l) => (hasSprite(`${l}_gear_idle1`) ? [l, `${l}_gear`] : [l]));
}
