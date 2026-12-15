// Co-op chat, as in Siege: Enter opens a line at the bottom left, new lines fade in above it
// for a few seconds, and the history shows while the chat is open. Only shown in a co-op game.

import { h, clear } from "./dom";
import { t } from "../i18n";
import { CHAT_MAX, type ChatLine } from "../net/coop";
import { reportFlag, hiddenChat } from "./report";
import { ico } from "./icons";

/** Name colours by place in the player list, dark enough to read on parchment. */
export const CHAT_COLORS = ["#b0451a", "#1f5fb0", "#2f7d2a", "#8a3fb0"];
const HISTORY = 60;
const FEED_LINES = 6;
const FEED_MS = 11000;

export class ChatBox {
  readonly el: HTMLElement;
  private feed = h("div", { class: "chat-feed" });
  private log = h("div", { class: "chat-log" });
  private input = h("input", { class: "chat-input", maxlength: String(CHAT_MAX), placeholder: t("chat_ph"), enterkeyhint: "send" }) as HTMLInputElement;
  private panel = h("div", { class: "chat-panel hidden" }, this.log, this.input);
  private lines: ChatLine[] = [];
  private available = false;

  constructor(private send: (text: string) => void) {
    const btn = h("button", { class: "btn small chat-btn", title: t("chat_open"), onclick: () => this.open() }, ico("chat"));
    this.el = h("div", { class: "chat hidden" }, this.feed, this.panel, btn);
    this.input.addEventListener("keydown", (e) => {
      // While typing, no game shortcut may fire.
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        const text = this.input.value.trim();
        if (text) this.send(text);
        this.close();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.close();
      }
    });
    // Leaving the field in any way hands the keyboard back to the game.
    this.input.addEventListener("blur", () => this.close());
    // Enter opens the chat when no other field or button has the keyboard.
    window.addEventListener("keydown", (e) => {
      if (e.code !== "Enter" && e.code !== "NumpadEnter") return;
      if (!this.available || this.isOpen()) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") return;
      e.preventDefault();
      this.open();
    });
  }

  /** Shown only while this browser is in a co-op game. */
  setAvailable(on: boolean) {
    if (on === this.available) return;
    this.available = on;
    this.el.classList.toggle("hidden", !on);
    if (!on) {
      this.close();
      this.lines = [];
      clear(this.feed);
      clear(this.log);
    }
  }

  isOpen() {
    return !this.panel.classList.contains("hidden");
  }

  open() {
    if (!this.available) return;
    this.panel.classList.remove("hidden");
    document.body.classList.add("chatting");
    this.renderLog();
    this.input.value = "";
    this.input.focus();
  }

  close() {
    if (!this.isOpen()) return;
    this.panel.classList.add("hidden");
    document.body.classList.remove("chatting");
    this.input.blur();
  }

  add(line: ChatLine) {
    if (hiddenChat(line)) return;
    this.lines.push(line);
    if (this.lines.length > HISTORY) this.lines.shift();
    const d = this.lineEl(line);
    this.feed.append(d);
    while (this.feed.children.length > FEED_LINES) this.feed.firstChild?.remove();
    setTimeout(() => d.remove(), FEED_MS);
    if (this.isOpen()) this.renderLog();
  }

  private lineEl(l: ChatLine, flag = false) {
    const color = CHAT_COLORS[l.slot] ?? CHAT_COLORS[0];
    const row = h("div", { class: l.mine ? "mine" : "" }, h("b", { style: `color:${color}` }, `${l.name}:`), " ", l.text);
    // Melden: only in the open history (the fading feed takes no clicks).
    if (flag) {
      const f = reportFlag(l, () => {
        this.lines = this.lines.filter((x) => !hiddenChat(x) && x !== l);
        if (this.isOpen()) this.renderLog();
      });
      if (f) row.append(f);
    }
    return row;
  }

  private renderLog() {
    clear(this.log);
    this.lines = this.lines.filter((l) => !hiddenChat(l));
    if (!this.lines.length) this.log.append(h("div", { class: "muted" }, t("chat_empty")));
    else for (const l of this.lines) this.log.append(this.lineEl(l, true));
    this.log.scrollTop = this.log.scrollHeight;
  }
}
