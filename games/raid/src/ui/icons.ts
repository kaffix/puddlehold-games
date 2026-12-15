// Pixel icons for the interface (public/assets/ui, made by scripts/ui-icons.py); they stand in
// for emoji, which the HerpDerp look does not use.

export type IconName =
  | "slot_head" | "slot_armor" | "slot_hands" | "slot_melee" | "slot_amulet" | "slot_ring" | "slot_ranged" | "slot_belt" | "slot_feet"
  | "lock" | "snd_on" | "snd_off" | "chat" | "map" | "bag" | "hand" | "skull" | "cloud" | "people" | "swords" | "scroll";

export function icoUrl(name: IconName): string {
  return `${import.meta.env.BASE_URL}assets/ui/ico_${name}.png`;
}

/** An inline pixel icon that scales with the font size. */
export function ico(name: IconName, cls = ""): HTMLImageElement {
  const i = document.createElement("img");
  i.src = icoUrl(name);
  i.alt = "";
  i.draggable = false;
  i.className = cls ? `ico ${cls}` : "ico";
  return i;
}
