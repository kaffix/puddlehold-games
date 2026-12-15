// Boot: open the save store first (so a broken asset never blocks access to saves),
// then load the shared sprite groups and hand over to the app.

import "./style.css";
import { App } from "./app";
import { SaveService } from "./save/saveService";
import { loadGroups } from "./engine/assets";
import { h } from "./ui/dom";
import { t } from "./i18n";

async function boot() {
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const root = document.getElementById("ui") as HTMLElement;

  const fill = h("div", { class: "fill xp", style: "width:0" });
  const loading = h("div", { class: "loading" }, h("div", { class: "big gold" }, t("loading")), h("div", { class: "bar" }, fill));
  root.append(loading);

  // Start the title-screen sheets right away so they download while the save store opens.
  // index.html already preloads them; this picks up those responses.
  const sheets = loadGroups(["world", "ui"], (d, n) => (fill.style.width = `${(d / n) * 100}%`));
  sheets.catch(() => undefined);

  let saves: SaveService;
  try {
    saves = await SaveService.open();
  } catch {
    loading.replaceChildren(h("div", { class: "panel stack", style: "max-width:560px" }, h("div", { class: "big gold" }, t("title")), h("div", null, t("no_storage"))));
    return;
  }
  const persistent = await SaveService.requestPersistence();

  try {
    await sheets;
  } catch (e) {
    loading.replaceChildren(h("div", { class: "panel stack", style: "max-width:560px" }, h("div", { class: "big gold" }, t("title")), h("div", null, t("load_failed")), h("button", { class: "btn", onclick: () => location.reload() }, t("retry"))));
    console.error(e);
    return;
  }
  loading.remove();
  // Effects are the largest sheet and only needed in camp and missions: fetch them while the
  // title screen is up. Camp and missions wait for them if they are not there yet.
  loadGroups(["fx"]).catch(() => undefined);

  const app = new App(canvas, root, saves);
  app.persistent = persistent;
  if (import.meta.env.DEV) {
    const { MISSION_BY_ID } = await import("./game/content/missions");
    Object.assign(window, { __app: app, __missions: MISSION_BY_ID });
  }
  app.start();
}

void boot();
