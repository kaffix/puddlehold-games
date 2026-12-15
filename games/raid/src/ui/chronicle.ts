// Camp tabs for the long game: the chronicle (foes met, titles, coat of arms, festivals), the
// retinue (one hired retainer) and the map table's weekly-trial card.

import type { App } from "../app";
import { h, img, fmtTime } from "./dom";
import { loadGroups, spriteUrl } from "../engine/assets";
import { crestImg, crestsReady, preloadCrests } from "../engine/crest";
import { t, tr, getLang } from "../i18n";
import { ENEMIES } from "../game/content/enemies";
import { ITEMS } from "../game/content/items";
import { WORLDS } from "../game/content/missions";
import { ENEMY_LORE } from "../game/content/lore";
import {
  CHARGES, CHRONICLE_ENEMIES, TINCTURES, chronicleTier, crestOf, earnedTitles, enemyWorld, kills, shownTitles, tiersOf,
} from "../game/chronicle";
import { activeFestivals, festivalEnd, hasKeepsake, nextFestival } from "../game/festivals";
import { FOLLOWERS, FOLLOWER_BY_ID, canHire, followerStats, hirePrice } from "../game/follower";
import { HARDSHIPS, weeklyState, weeklyTrial } from "../game/weekly";
import { isEquipped } from "../game/profile";
import type { ProfileData } from "../save/schema";
import { itemName, itemTile } from "./items";
import { play } from "../engine/audio";
import { ico } from "./icons";

const worldName = (w: number) => tr(WORLDS.find((x) => x.id === w)?.name ?? { de: "", en: "" });
const frameOf = (spriteBase: string, size: number) => spriteUrl(`${spriteBase}_idle1`, size) || spriteUrl(`${spriteBase}_idle`, size);

let chronWorld: 1 | 2 | 3 = 1;
let foesLoading = false;

// ---------- chronicle ----------

export function chronicleTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  const redraw = () => chronicleTab(app, p, body, commit);
  // Figures of the world's foes and the heraldic beasts load once, then the tab redraws.
  const groups = [...new Set(CHRONICLE_ENEMIES.filter((id) => enemyWorld(id) === chronWorld).map((id) => ENEMIES[id].sprite))];
  if (!foesLoading && !groups.every((g) => frameOf(g, 32))) {
    foesLoading = true;
    void loadGroups(groups).finally(() => { foesLoading = false; if (body.isConnected) redraw(); });
  }
  if (!crestsReady()) void preloadCrests().then(() => { if (body.isConnected) redraw(); });

  const tabs = h("div", { class: "row world-tabs" },
    ...([1, 2, 3] as const).map((w) => h("button", { class: `btn small ${w === chronWorld ? "active" : ""}`, onclick: () => { chronWorld = w; play("click"); redraw(); } }, worldName(w))),
  );
  const foes = CHRONICLE_ENEMIES.filter((id) => enemyWorld(id) === chronWorld).map((id) => foeCard(p, id));
  body.replaceChildren(
    h("div", { class: "chronicle" },
      h("div", { class: "stack chron-main" },
        h("div", { class: "gold mission-title" }, t("chr_bestiary")),
        h("div", { class: "muted" }, t("chr_bestiary_hint")),
        tabs,
        h("div", { class: "foes" }, foes),
      ),
      h("div", { class: "stack chron-side" },
        crestPanel(p, commit),
        titlePanel(p, commit),
        festivalPanel(p),
      ),
    ),
  );
}

function foeCard(p: ProfileData, id: string) {
  const d = ENEMIES[id];
  const n = kills(p, id);
  const tier = chronicleTier(p, id);
  const tiers = tiersOf(id);
  const seen = n > 0;
  const lore = ENEMY_LORE[id];
  const next = tiers.find((x) => x > n);
  return h("div", { class: `plaque foe ${seen ? "" : "unseen"}` },
    h("div", { class: "foe-pic" }, img(frameOf(d.sprite, 96), seen ? "" : "silhouette")),
    h("div", { class: "stack foe-text" },
      h("div", { class: "foe-name" }, seen ? tr(d.name) : "???"),
      h("div", { class: "foe-tier" }, [0, 1, 2].map((i) => h("span", { class: `pip ${i < tier ? "on" : ""}` }, "❖")),
        h("span", { class: "small" }, seen ? ` ${t("chr_kills", { n })}` : ` ${t("chr_unseen")}`)),
      seen && lore ? h("div", { class: "small" }, tr(lore.fact)) : null,
      seen && lore ? h("div", { class: "small quip" }, tr(lore.quip)) : null,
      seen ? h("div", { class: "small muted-ink" }, next ? t("chr_next", { n: next }) : `✓ ${t("chr_full")}`) : null,
    ),
  );
}

function crestPanel(p: ProfileData, commit: () => void) {
  const c = crestOf(p);
  const set = (field: number, charge: string) => { p.crest = { field, charge }; play("click"); commit(); };
  return h("div", { class: "plain stack crest-panel" },
    h("div", { class: "gold" }, t("chr_crest")),
    h("div", { class: "row" },
      crestImg(c, 120),
      h("div", { class: "stack grow" },
        h("div", { class: "small" }, t("chr_crest_hint")),
        h("div", { class: "muted" }, t("chr_field")),
        h("div", { class: "row wrap" }, TINCTURES.map((x, i) =>
          h("button", { class: `swatch ${i === c.field ? "sel" : ""}`, style: `background:${x.col}`, title: tr(x.name), onclick: () => set(i, c.charge) }))),
      ),
    ),
    h("div", { class: "muted" }, t("chr_charge")),
    h("div", { class: "row wrap charges" }, CHARGES.map((x) =>
      h("button", { class: `charge ${x.id === c.charge ? "sel" : ""}`, title: tr(x.name), onclick: () => set(c.field, x.id) },
        img(spriteUrl(x.frame, 48))))),
  );
}

function titlePanel(p: ProfileData, commit: () => void) {
  const earned = new Set(earnedTitles(p).map((x) => x.id));
  const shown = shownTitles(p);
  const pick = (id?: string) => { p.title = id; play("click"); commit(); };
  return h("div", { class: "plain stack" },
    h("div", { class: "gold" }, `${t("chr_titles")} (${earned.size}/${shown.length})`),
    h("div", { class: "titles" },
      h("button", { class: `title-pick ${!p.title ? "sel" : ""}`, onclick: () => pick(undefined) }, t("chr_title_none")),
      ...shown.map((x) => earned.has(x.id)
        ? h("button", { class: `title-pick ${p.title === x.id ? "sel" : ""}`, title: tr(x.how), onclick: () => pick(x.id) }, tr(x.name))
        : h("button", { class: "title-pick locked", disabled: true, title: `${t("chr_title_locked")}: ${tr(x.how)}` }, ico("lock"), ` ${tr(x.how)}`)),
    ),
  );
}

function festivalPanel(p: ProfileData) {
  const lang = getLang() === "en" ? "en" : "de";
  const now = activeFestivals();
  const rows = now.map((f) => h("div", { class: "stack" },
    h("div", null, `${t("chr_feast_now", { f: tr(f.name), w: worldName(f.world), d: festivalEnd(f, lang) })}`),
    h("div", { class: "small" }, tr(f.text)),
    h("div", { class: "small muted-ink" }, hasKeepsake(p, f) ? `✓ ${t("chr_keepsake_got")}` : t("chr_keepsake_open", { w: worldName(f.world) })),
  ));
  const nx = nextFestival();
  const date = lang === "de" ? `${nx.start.getDate()}.${nx.start.getMonth() + 1}.` : `${nx.start.getMonth() + 1}/${nx.start.getDate()}`;
  return h("div", { class: "plain stack" },
    h("div", { class: "gold" }, t("chr_feasts")),
    ...rows,
    h("div", { class: "small" }, t("chr_feast_next", { f: tr(nx.f.name), w: worldName(nx.f.world), d: date })),
  );
}

// ---------- retinue ----------

export function followerTab(app: App, p: ProfileData, body: HTMLElement, commit: () => void) {
  void app;
  const groups = FOLLOWERS.map((f) => f.sprite);
  if (!foesLoading && !groups.every((g) => frameOf(g, 32))) {
    foesLoading = true;
    void loadGroups(groups).finally(() => { foesLoading = false; if (body.isConnected) followerTab(app, p, body, commit); });
  }
  const mine = p.follower && FOLLOWER_BY_ID[p.follower.id];
  // Story companions show up here once they joined, so they can be taken along again.
  const cards = FOLLOWERS.filter((f) => !f.story || canHire(p, f)).map((f) => {
    const open = canHire(p, f);
    const price = hirePrice(p, f);
    const hired = mine?.id === f.id;
    return h("div", { class: `plaque foe follower ${hired ? "hired" : ""} ${open ? "" : "unseen"}` },
      h("div", { class: "foe-pic" }, img(frameOf(f.sprite, 96), open ? "" : "silhouette")),
      h("div", { class: "stack foe-text" },
        h("div", { class: "foe-name" }, tr(f.name)),
        h("div", { class: "small muted-ink" }, `${worldName(f.world)} · ${f.ranged ? t("fol_ranged") : t("fol_melee")}`),
        h("div", { class: "small" }, tr(f.about)),
        hired
          ? h("div", { class: "row" }, h("span", { class: "chip plaque" }, `✓ ${t("fol_yours")}`),
              h("button", { class: "btn small danger", onclick: () => { p.follower = undefined; play("click"); commit(); } }, t("fol_dismiss")))
          : !open
          ? h("div", { class: "small muted-ink" }, ico("lock"), ` ${t("fol_locked")}: ${worldName(f.world)}`)
          : h("button", {
              class: "btn small",
              disabled: p.currency.taler < price,
              onclick: () => {
                if (p.currency.taler < price) return play("thud");
                p.currency.taler -= price;
                p.follower = { id: f.id };
                play("coins_throw");
                commit();
              },
            }, `${t("fol_hire")} · ${price} ${coinWord()}`),
      ),
    );
  });
  body.replaceChildren(
    h("div", { class: "chronicle" },
      h("div", { class: "stack chron-main" },
        h("div", { class: "gold mission-title" }, ico("swords"), ` ${t("fol_title")}`),
        h("div", { class: "muted" }, t("fol_intro")),
        h("div", { class: "foes" }, cards),
      ),
      mine ? h("div", { class: "stack chron-side" }, retainerGear(p, commit)) : null,
    ),
  );
}

function coinWord() {
  return t("taler");
}

function retainerGear(p: ProfileData, commit: () => void) {
  const f = p.follower!;
  const def = FOLLOWER_BY_ID[f.id];
  const st = followerStats(p)!;
  const slotKind = def.ranged ? "ranged" : "melee";
  const pick = (kind: "weapon" | "armor", slot: string) => {
    const cur = f[kind];
    const curItem = cur ? p.inventory.find((i) => i.uid === cur) : undefined;
    const options = p.inventory.filter((i) => ITEMS[i.def]?.slot === slot && !isEquipped(p, i.uid) && i.uid !== f.weapon && i.uid !== f.armor)
      .sort((a, b) => b.power - a.power).slice(0, 12);
    return h("div", { class: "stack" },
      h("div", { class: "muted" }, `${kind === "weapon" ? t("fol_weapon") : t("fol_armor")}: ${curItem ? itemName(curItem) : t("fol_none")}`),
      curItem
        ? h("div", { class: "row" }, itemTile(p, curItem, true, () => undefined),
            h("button", { class: "btn small", onclick: () => { f[kind] = undefined; play("click"); commit(); } }, t("fol_take")))
        : null,
      options.length
        ? h("div", { class: "row wrap" }, options.map((it) => itemTile(p, it, false, () => { f[kind] = it.uid; play("click"); commit(); })))
        : null,
    );
  };
  return h("div", { class: "plain stack" },
    h("div", { class: "row" }, img(frameOf(def.sprite, 96)), h("div", { class: "stack" },
      h("div", { class: "gold" }, tr(def.name)),
      h("div", { class: "small" }, t("fol_stats", { h: st.hp, d: st.dmg.toFixed(1), r: Math.round(st.reduction * 100) })))),
    pick("weapon", slotKind),
    pick("armor", "armor"),
  );
}

// ---------- map table: weekly trial ----------

export function trialCard(app: App, p: ProfileData): HTMLElement | null {
  const tr0 = weeklyTrial(p);
  if (!tr0) return null;
  const st = weeklyState(p);
  const solo = !app.coop;
  return h("div", { class: "plain stack bounties trial" },
    h("div", { class: "gold" }, `${t("trial_title")} · ${tr0.week}`),
    h("div", null, tr(tr0.mission.name)),
    ...tr0.hardships.map((x) => h("div", { class: "small" }, `• ${tr(HARDSHIPS[x].name)}: ${tr(HARDSHIPS[x].desc)}`)),
    h("div", { class: "small muted" }, t("trial_hint")),
    st.best ? h("div", { class: "small" }, t("trial_time", { t: fmtTime(st.best) })) : null,
    st.passed ? h("div", { class: "small muted" }, t("trial_count", { n: st.passed })) : null,
    solo
      ? h("button", { class: `btn small ${st.done ? "" : "green"}`, onclick: () => void app.startMission(tr0.mission, 0, false, tr0.hardships) },
          st.done ? `✓ ${t("trial_done")} · ${t("trial_start")}` : t("trial_start"))
      : h("div", { class: "small muted" }, t("trial_solo")),
  );
}

export function festivalBanner(world: number): HTMLElement | null {
  const f = activeFestivals().find((x) => x.world === world);
  if (!f) return null;
  return h("div", { class: "plain feast-banner" }, t("feast_banner", { t: tr(f.text), d: festivalEnd(f, getLang() === "en" ? "en" : "de") }));
}
