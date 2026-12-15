// Types for the shared Puddlehold lobby (lobby.js is copied from ledestru.github.io/lobby/).

export const LOBBY_VERSION: number;

export interface LobbyMode {
  id: string;
  name: { de: string; en: string };
  desc: { de: string; en: string };
  players: string;
  mp: boolean;
  max: number;
}

export const GAMES: Record<string, { name: { de: string; en: string }; path: string; joinRunning: boolean; modes: LobbyMode[] }>;

export type Handover =
  | { kind: "join"; room: string; pw: string }
  | { kind: "create"; mode: string; title: string; pw: string; max: number }
  | { kind: "solo"; mode: string };

export function readHandover(game: string, loc?: Location, store?: Storage): Handover | null;

export interface LobbyOpts {
  game: string;
  modes?: LobbyMode[];
  lang: () => string;
  setLang?: (l: "de" | "en") => void;
  music?: { on(): boolean; toggle(): void };
  name: { get(): string; set(v: string): void };
  nameMax?: number;
  roomTitle?: () => string;
  api?: string | null | Promise<string | null>;
  onCreate: (a: { mode: string; title: string; pw: string; max: number }) => void;
  onJoin: (a: { room: string; pw: string; mode?: string; name?: string }) => void;
  onSolo: (mode: string) => void;
  extra?: (mode: string) => string;
  mpExtra?: () => string;
  /** Opens this step with this mode marked, for a game that remounts the lobby (back from its hero pick). */
  step?: 'solo' | 'mp';
  mode?: string;
  next?: (mode: string) => 'hero' | 'faction' | '';
  foot?: () => string;
}

export interface LobbyHandle {
  update(): void;
  setOnline(n: number | null): void;
  setBusy(v: boolean): void;
  home(): void;
  askPassword(room: string, name?: string): void;
  refresh(): void;
  destroy(): void;
}

export function mountLobby(root: HTMLElement, opts: LobbyOpts): LobbyHandle;
