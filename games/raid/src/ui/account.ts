// Account strip on the title screen and the sign-up / sign-in / recovery dialogs.
// Name and password only, no e-mail. Forgetting the password without the recovery code means the
// cloud copy is gone; the dialogs say so plainly.

import type { App } from "../app";
import { h, fmtDate } from "./dom";
import { t } from "../i18n";
import {
  AccountError,
  MIN_PASSWORD,
  NAME_RE,
  accountsAvailable,
  deleteAccount,
  login,
  logout,
  recover,
  register,
  storeSession,
  type Session,
} from "../net/account";
import { showTitle } from "./title";
import type { CloudState } from "../save/cloud";
import { ico } from "./icons";

/** Strip above the hero slots: sign in, or who is signed in and whether the heroes are up. */
export function accountStrip(app: App): HTMLElement {
  const el = h("div", { class: "plain row account-strip" });
  void accountsAvailable().then((ok) => {
    if (!ok) {
      el.remove();
      return;
    }
    const s = app.cloud.session;
    if (!s) {
      el.append(
        h("span", { class: "cloud-icon" }, ico("cloud")),
        h("span", { class: "grow" }, t("acct_pitch")),
        h("button", { class: "btn small green", onclick: () => loginDialog(app) }, t("acct_login")),
        h("button", { class: "btn small", onclick: () => registerDialog(app) }, t("acct_register")),
      );
      return;
    }
    const state = h("span", { class: "muted" });
    const paint = (st: CloudState) => {
      state.textContent = stateText(app, st);
      state.className = st === "offline" || st === "expired" ? "warn-text" : "muted";
    };
    paint(app.cloud.state);
    const off = app.cloud.onState(paint);
    // Stop listening once the title screen is gone.
    const watch = new MutationObserver(() => {
      if (!el.isConnected) {
        off();
        watch.disconnect();
      }
    });
    watch.observe(document.body, { childList: true, subtree: true });
    el.append(
      h("span", { class: "cloud-icon" }, ico("cloud")),
      h("span", { class: "grow" }, t("acct_signed_in", { n: s.name }), " · ", state),
      h("button", { class: "btn small", onclick: () => void signOut(app) }, t("acct_logout")),
      h("button", { class: "btn small danger", onclick: () => deleteDialog(app, s) }, t("acct_delete")),
    );
  });
  return el;
}

function stateText(app: App, st: CloudState): string {
  switch (st) {
    case "syncing":
      return t("acct_st_syncing");
    case "pending":
      return t("acct_st_pending");
    case "offline":
      return t("acct_st_offline");
    case "expired":
      return t("acct_expired");
    case "synced":
      return t("acct_st_synced", { d: fmtDate(app.cloud.lastSync || Date.now()) });
    default:
      return "";
  }
}

async function signOut(app: App) {
  const s = app.cloud.session;
  await app.signOut();
  storeSession(null);
  if (s) await logout(s);
  void showTitle(app);
}

function errorText(e: unknown): string {
  if (!(e instanceof AccountError)) return t("acct_err_server");
  switch (e.code) {
    case "name":
      return t("acct_err_name");
    case "taken":
      return t("acct_err_taken");
    case "auth":
      return t("acct_err_auth");
    case "locked":
      return t("acct_err_locked", { m: Math.max(1, Math.ceil(Number(e.info.wait ?? 900) / 60)) });
    case "busy":
      return t("acct_err_busy");
    case "offline":
      return t("acct_err_offline");
    default:
      return t("acct_err_server");
  }
}

// ---------- dialogs ----------

function dialog(app: App, title: string, ...body: (Node | null)[]) {
  const box = h("div", { class: "screen dim", style: "z-index:50" }, h("div", { class: "panel stack overlay-card account-dialog" }, h("div", { class: "big gold" }, title), ...body));
  app.root.append(box);
  return () => box.remove();
}

function field(label: string, input: HTMLInputElement) {
  return h("label", { class: "stack account-field" }, h("span", null, label), input);
}

const nameInput = (value = "") => h("input", { type: "text", maxlength: 16, autocomplete: "username", autocapitalize: "off", spellcheck: "false", value }) as HTMLInputElement;
const pwInput = (fresh: boolean) => h("input", { type: "password", maxlength: 128, autocomplete: fresh ? "new-password" : "current-password" }) as HTMLInputElement;

/** Runs a form action with a busy button and an error line; PBKDF2 takes a moment. */
function submitter(btn: HTMLButtonElement, err: HTMLElement, fn: () => Promise<void>) {
  return async (e?: Event) => {
    e?.preventDefault();
    if (btn.disabled) return;
    err.textContent = "";
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "…";
    try {
      await fn();
    } catch (x) {
      err.textContent = x instanceof Error && !(x instanceof AccountError) && x.message.startsWith("!") ? x.message.slice(1) : errorText(x);
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  };
}

/** A check failing in the browser, shown as is. */
const local = (msg: string) => new Error(`!${msg}`);

function checkName(n: string) {
  if (!NAME_RE.test(n.normalize("NFKC"))) throw local(t("acct_err_name"));
}

function checkPasswords(a: string, b: string) {
  if (a.length < MIN_PASSWORD) throw local(t("acct_err_short", { n: MIN_PASSWORD }));
  if (a !== b) throw local(t("acct_err_repeat"));
}

export function registerDialog(app: App) {
  const name = nameInput();
  const pw = pwInput(true);
  const pw2 = pwInput(true);
  const err = h("div", { class: "warn-text" });
  const btn = h("button", { class: "btn green", type: "submit" }, t("acct_register")) as HTMLButtonElement;
  const form = h("form", { class: "stack" },
    h("div", { class: "muted" }, t("acct_register_intro")),
    field(t("acct_name"), name),
    field(t("acct_password"), pw),
    field(t("acct_password2"), pw2),
    h("div", { class: "plain account-warn" }, t("acct_no_reset")),
    h("a", { class: "muted", href: "https://puddlehold.com/datenschutz.html#konto", target: "_blank", rel: "noopener" }, t("acct_privacy")),
    err,
    h("div", { class: "row" }, btn, h("button", { class: "btn small", type: "button", onclick: () => close() }, t("cancel"))),
  );
  form.addEventListener("submit", submitter(btn, err, async () => {
    checkName(name.value);
    checkPasswords(pw.value, pw2.value);
    const r = await register(name.value.normalize("NFKC"), pw.value);
    close();
    showRecovery(app, r.recovery, () => void useSession(app, r.session));
  }));
  const close = dialog(app, t("acct_register"), form);
  setTimeout(() => name.focus(), 50);
}

export function loginDialog(app: App, presetName = "") {
  const name = nameInput(presetName);
  const pw = pwInput(false);
  const err = h("div", { class: "warn-text" });
  const btn = h("button", { class: "btn green", type: "submit" }, t("acct_login")) as HTMLButtonElement;
  const form = h("form", { class: "stack" },
    h("div", { class: "muted" }, t("acct_login_intro")),
    field(t("acct_name"), name),
    field(t("acct_password"), pw),
    err,
    h("div", { class: "row" },
      btn,
      h("button", { class: "btn small", type: "button", onclick: () => close() }, t("cancel")),
      h("button", { class: "btn small", type: "button", onclick: () => { close(); recoverDialog(app, name.value); } }, t("acct_forgot")),
    ),
  );
  form.addEventListener("submit", submitter(btn, err, async () => {
    checkName(name.value);
    const s = await login(name.value.normalize("NFKC"), pw.value);
    close();
    await useSession(app, s);
  }));
  const close = dialog(app, t("acct_login"), form);
  setTimeout(() => (presetName ? pw : name).focus(), 50);
}

function recoverDialog(app: App, presetName = "") {
  const name = nameInput(presetName);
  const code = h("input", { type: "text", maxlength: 24, autocomplete: "off", autocapitalize: "characters", spellcheck: "false", placeholder: "XXXX-XXXX-XXXX-XXXX" }) as HTMLInputElement;
  const pw = pwInput(true);
  const pw2 = pwInput(true);
  const err = h("div", { class: "warn-text" });
  const btn = h("button", { class: "btn green", type: "submit" }, t("acct_recover_go")) as HTMLButtonElement;
  const form = h("form", { class: "stack" },
    h("div", { class: "muted" }, t("acct_recover_intro")),
    field(t("acct_name"), name),
    field(t("acct_code"), code),
    field(t("acct_new_password"), pw),
    field(t("acct_password2"), pw2),
    err,
    h("div", { class: "row" }, btn, h("button", { class: "btn small", type: "button", onclick: () => close() }, t("cancel"))),
  );
  form.addEventListener("submit", submitter(btn, err, async () => {
    checkName(name.value);
    checkPasswords(pw.value, pw2.value);
    const r = await recover(name.value.normalize("NFKC"), code.value, pw.value);
    close();
    showRecovery(app, r.recovery, () => void useSession(app, r.session));
  }));
  const close = dialog(app, t("acct_recover"), form);
  setTimeout(() => (presetName ? code : name).focus(), 50);
}

/** Shows a new recovery code once; going on needs the "written down" tick. */
function showRecovery(app: App, code: string, next: () => void) {
  const tick = h("input", { type: "checkbox" }) as HTMLInputElement;
  const go = h("button", { class: "btn green", disabled: true, onclick: () => { close(); next(); } }, t("acct_continue")) as HTMLButtonElement;
  tick.addEventListener("change", () => (go.disabled = !tick.checked));
  const copied = h("span", { class: "muted" });
  const close = dialog(app, t("acct_code_title"),
    h("div", null, t("acct_code_intro")),
    h("div", { class: "recovery-code" }, code),
    h("div", { class: "row" },
      h("button", {
        class: "btn small",
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(code);
            copied.textContent = t("acct_copied");
          } catch {
            copied.textContent = "";
          }
        },
      }, t("acct_copy")),
      copied,
    ),
    h("label", { class: "row" }, tick, t("acct_code_tick")),
    h("div", { class: "row" }, go),
  );
}

async function useSession(app: App, s: Session) {
  storeSession(s);
  await app.signIn(s);
}

function deleteDialog(app: App, s: Session) {
  const pw = pwInput(false);
  const err = h("div", { class: "warn-text" });
  const btn = h("button", { class: "btn danger", type: "submit" }, t("acct_delete_go")) as HTMLButtonElement;
  const form = h("form", { class: "stack" },
    h("div", null, t("acct_delete_intro")),
    field(t("acct_password"), pw),
    err,
    h("div", { class: "row" }, btn, h("button", { class: "btn small", type: "button", onclick: () => close() }, t("cancel"))),
  );
  form.addEventListener("submit", submitter(btn, err, async () => {
    await deleteAccount(s, pw.value);
    close();
    await app.signOut();
    storeSession(null);
    app.toast(t("acct_deleted"), "good");
    void showTitle(app);
  }));
  const close = dialog(app, t("acct_delete"), form);
  setTimeout(() => pw.focus(), 50);
}
