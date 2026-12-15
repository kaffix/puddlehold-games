// Types for the shared Puddlehold game menu (menu.js is copied from ledestru.github.io/hud/).

export const HUD_VERSION: number;

/** Seconds an in-game message stays: 2 s + 13 letters a second, at most 12 s, at least `min`. */
export function readSeconds(text: string, min?: number): number;

interface Vol {
  get(): number;
  set(v: number): void;
}

/** Key label per button (null = no hint). Keys left out keep the default (M, N, Enter, Esc); touch screens never show hints. */
export interface Hints {
  mute?: string | null;
  music?: string | null;
  chat?: string | null;
  menu?: string | null;
}

export interface MenuOpts {
  lang: () => string;
  setLang?: (l: "de" | "en") => void;
  group?: () => boolean;
  title?: () => string;
  subtitle?: () => string;
  stats?: () => [string, string | number][];
  audio?: {
    master?: Vol;
    music?: Vol;
    sfx?: Vol;
    muted?: () => boolean;
    toggleMute?: () => void;
    /** Row "Vibration: an/aus" in the Ton tab, only when can() is true */
    vibrate?: { can(): boolean; on(): boolean; toggle(): void };
  };
  keys?: () => [string, string][];
  touch?: () => [string, string][];
  leave?: () => { label: string; hint?: string };
  onLeave?: () => void;
  legal?: false | { href?: string; onClick?: () => void };
  onOpen?: () => void;
  onClose?: () => void;
  hints?: Hints;
  /** @deprecated ignored: the menu no longer links the high score lists */
  scores?: boolean;
  /** true adds a fixed "Alle Spiele" link to puddlehold.com (same tab) */
  allGames?: boolean;
}

export interface MenuHandle {
  el: HTMLElement;
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  refresh(): void;
  destroy(): void;
}

export function mountMenu(host: HTMLElement, opts: MenuOpts): MenuHandle;

export interface SysOpts {
  lang: () => string;
  chat?: { show?: () => boolean; onClick: () => void };
  music?: { on(): boolean; toggle(): void };
  sound?: { on(): boolean; toggle(): void };
  menu: { onClick: () => void };
  hints?: Hints;
  /** true also shows the music button on touch screens (default false) */
  touchMusic?: boolean;
}

export function mountSysButtons(host: HTMLElement, opts: SysOpts): { el: HTMLElement; refresh(): void };
