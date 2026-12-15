// Sound settings: a mute switch and sliders for overall, music and effects volume.

import { getAudioPrefs, initAudio, onAudioPrefs, setAudioPref, type AudioPrefs } from "../engine/audio";
import { t } from "../i18n";
import { h } from "./dom";
import { ico } from "./icons";

/** The full set of controls, for the sound popover. */
export function soundControls(): HTMLElement {
  const p = getAudioPrefs();
  const mute = h("button", { class: "btn small", onclick: () => setAudioPref("muted", !getAudioPrefs().muted) });
  const slider = (k: "master" | "music" | "sfx", label: string) => {
    const s = h("input", { type: "range", min: "0", max: "100", value: String(Math.round(p[k] * 100)) });
    s.addEventListener("input", () => {
      initAudio();
      setAudioPref(k, Number(s.value) / 100);
      if (getAudioPrefs().muted) setAudioPref("muted", false);
    });
    // Arrow keys move the slider, not the hero.
    s.addEventListener("keydown", (e) => e.stopPropagation());
    return [h("span", null, t(label as "vol_music")), s];
  };
  const box = h("div", { class: "sound-controls" },
    slider("master", "vol_master"), slider("music", "vol_music"), slider("sfx", "vol_sfx"),
    h("span", null), mute,
  );
  const paint = (q: AudioPrefs) => {
    mute.replaceChildren(ico(q.muted ? "snd_off" : "snd_on"), ` ${q.muted ? t("sound_on") : t("sound_off")}`);
    box.classList.toggle("muted-all", q.muted);
  };
  paint(p);
  const off = onAudioPrefs(() => {
    if (!box.isConnected) return off();
    paint(getAudioPrefs());
  });
  return box;
}

/** A small speaker button that opens the controls in a popover (camp and title screen). */
export function soundButton(up = false): HTMLElement {
  const wrap = h("div", { class: "sound-pop-wrap" });
  let pop: HTMLElement | null = null;
  const btn = h("button", {
    class: "btn small", title: `${t("sound")} (M)`,
    onclick: () => {
      if (pop) {
        pop.remove();
        pop = null;
        return;
      }
      pop = h("div", { class: `plain sound-pop ${up ? "up" : ""}` }, soundControls());
      wrap.append(pop);
    },
  });
  const paint = () => btn.replaceChildren(ico(getAudioPrefs().muted ? "snd_off" : "snd_on"));
  paint();
  const off = onAudioPrefs(() => {
    if (!wrap.isConnected) return off();
    paint();
  });
  wrap.append(btn);
  return wrap;
}
