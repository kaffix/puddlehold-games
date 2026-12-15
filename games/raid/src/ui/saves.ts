// Backups panel: automatic copies, .sav export/import, save code, automatic backup file.

import type { App } from "../app";
import { h, fmtDate, fmtTime } from "./dom";
import { t } from "../i18n";
import { bytesToCode, codeToBytes, SaveFormatError } from "../save/format";
import { ProfileDecodeError } from "../save/saveService";
import { FileMirror, downloadBytes, pickFile, saveFileName } from "../save/mirror";
import type { BackupKind } from "../save/store";

/** Full-screen variant for the title screen. */
export function showSaves(app: App, slot: number, back: () => void) {
  const body = h("div", { class: "stack" });
  const screen = h("div", { class: "screen" },
    h("div", { class: "panel stack", style: "width:min(760px,100%);max-height:100%;overflow:auto" },
      h("div", { class: "row" }, h("div", { class: "big gold grow" }, t("saves_title")), h("button", { class: "btn small", onclick: back }, t("back"))),
      body,
    ),
  );
  app.setScreen(screen);
  void renderSaves(app, slot, body, back);
}

export async function renderSaves(app: App, slot: number, el: HTMLElement, onChange?: () => void) {
  const refresh = () => void renderSaves(app, slot, el, onChange);
  const errorText = (e: unknown) => {
    if (e instanceof ProfileDecodeError) return e.reason === "tampered" ? t("import_tampered") : e.reason === "newer" ? t("import_newer") : e.reason === "implausible" ? t("import_tampered") : t("import_bad");
    if (e instanceof SaveFormatError) return t("import_bad");
    return t("import_bad");
  };
  const doImport = async (bytes: Uint8Array | null) => {
    if (!bytes) return;
    try {
      const p = await app.saves.importBytes(slot, bytes);
      if (app.slot === slot) app.profile = p;
      app.toast(t("import_ok", { n: p.name, l: p.level }), "good");
      onChange?.();
      refresh();
    } catch (e) {
      app.toast(errorText(e), "warn", 6000);
    }
  };

  const main = await app.saves.store.readSlot(slot);
  const backups = await app.saves.listBackups(slot);
  const parts: HTMLElement[] = [h("div", null, t("saves_intro"))];
  parts.push(h("div", { class: app.persistent ? "up" : "muted" }, app.persistent ? t("persist_ok") : t("persist_no")));

  // File export / import.
  parts.push(
    h("div", { class: "row" },
      h("button", {
        class: "btn",
        disabled: !main,
        onclick: async () => {
          const bytes = await app.saves.exportBytes(slot);
          if (bytes && main) {
            downloadBytes(bytes, saveFileName(main.meta.name));
            await app.saves.store.setKv(`export-at:${slot}`, Date.now());
            refresh();
          }
        },
      }, t("export_file")),
      h("button", { class: "btn", onclick: async () => doImport(await pickFile()) }, t("import_file")),
    ),
  );

  // Automatic mirror file.
  if (FileMirror.supported()) {
    const handle = await app.mirror.handle(slot);
    if (handle) {
      const needs = await app.mirror.needsPermission(slot);
      parts.push(
        h("div", { class: "row" },
          h("span", { class: "up grow" }, t("mirror_active", { f: handle.name })),
          needs ? h("button", { class: "btn small", onclick: async () => { await app.mirror.regrant(slot); refresh(); } }, "↻") : null,
          h("button", { class: "btn small", onclick: async () => { await app.mirror.disable(slot); refresh(); } }, t("mirror_off")),
        ),
      );
    } else {
      parts.push(
        h("button", {
          class: "btn blue",
          disabled: !main,
          onclick: async () => {
            try {
              await app.mirror.setup(slot, saveFileName(main?.meta.name ?? "held"));
              const bytes = await app.saves.exportBytes(slot);
              if (bytes) await app.mirror.write(slot, bytes);
            } catch {
              /* picker cancelled */
            }
            refresh();
          },
        }, t("mirror_on")),
      );
    }
  } else {
    parts.push(h("div", { class: "muted" }, t("mirror_unsupported")));
  }

  // Save code.
  const codeBox = h("textarea", { rows: 6, readonly: true, hidden: true }) as HTMLTextAreaElement;
  const pasteBox = h("textarea", { rows: 4, placeholder: "MUMPITZ1:…" }) as HTMLTextAreaElement;
  parts.push(
    h("div", { class: "stack plain", style: "padding:10px 12px" },
      h("div", { class: "muted" }, t("code_hint")),
      h("div", { class: "row" },
        h("button", {
          class: "btn small",
          disabled: !main,
          onclick: async () => {
            const bytes = await app.saves.exportBytes(slot);
            if (!bytes) return;
            codeBox.value = bytesToCode(bytes);
            codeBox.hidden = false;
            codeBox.select();
          },
        }, t("code_show")),
        h("button", {
          class: "btn small",
          disabled: !main,
          onclick: async () => {
            const bytes = await app.saves.exportBytes(slot);
            if (!bytes) return;
            codeBox.value = bytesToCode(bytes);
            codeBox.hidden = false;
            try {
              await navigator.clipboard.writeText(codeBox.value);
              app.toast(t("code_copied"), "good");
            } catch {
              codeBox.select();
            }
          },
        }, t("code_copy")),
      ),
      codeBox,
      pasteBox,
      h("button", {
        class: "btn small",
        onclick: async () => {
          try {
            await doImport(codeToBytes(pasteBox.value));
          } catch (e) {
            app.toast(errorText(e), "warn", 6000);
          }
        },
      }, t("code_paste")),
    ),
  );

  // Automatic copies.
  const kindName = (k: BackupKind) => t(`kind_${k}` as "kind_auto");
  parts.push(h("div", { class: "gold" }, t("backup_list")));
  parts.push(
    h("div", { class: "backups" },
      backups.length === 0 ? h("div", { class: "muted" }, "–") : null,
      ...backups.map((b) =>
        h("div", { class: "plaque backup" },
          h("div", { class: "grow" },
            h("div", null, `${b.meta.name} · ${t("level")} ${b.meta.level} · ${fmtTime(b.meta.playtimeSec)}`),
            h("div", { style: "opacity:.75" }, `${kindName(b.kind)} · ${fmtDate(b.createdAt)} · ${b.meta.location}`),
          ),
          h("button", {
            class: "btn small",
            onclick: async () => {
              try {
                const p = await app.saves.restoreBackup(slot, b.id!);
                if (app.slot === slot) app.profile = p;
                app.toast(t("restored"), "good");
                onChange?.();
                refresh();
              } catch (e) {
                app.toast(errorText(e), "warn");
              }
            },
          }, t("restore")),
        ),
      ),
    ),
  );
  el.replaceChildren(...parts);
}
