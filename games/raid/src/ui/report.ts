// "Melden" for Raid's chats (lobby channel and co-op mission), with the shared Puddlehold helper
// (src/vendor/puddlehold-lobby/report.js, the same dialog as in every Puddlehold chat). Both chats
// run peer to peer, so a report carries the line's name and text to the Chronik; the reported
// line disappears here at once, and a muted name stays hidden in every chat on this device.

import { flagButton, isMuted, reportLine } from "../vendor/puddlehold-lobby/report.js";
import { getLang } from "../i18n";
import { loadApi } from "../net/api";
import type { ChatLine } from "../net/coop";

const reported = new WeakSet<ChatLine>();

/** Lines not to show: reported here, or written by a muted name. Own lines always show. */
export function hiddenChat(l: ChatLine): boolean {
  return !l.mine && (reported.has(l) || isMuted(l.name));
}

/** ⚑ button for someone else's line; null for one's own. onDone redraws the chat. */
export function reportFlag(l: ChatLine, onDone: () => void): HTMLButtonElement | null {
  if (l.mine) return null;
  return flagButton(getLang(), () => {
    void reportLine({ api: loadApi(), lang: getLang(), game: "raid", name: l.name, text: l.text }).then((a) => {
      if (!a) return;
      reported.add(l);
      onDone();
    });
  });
}
