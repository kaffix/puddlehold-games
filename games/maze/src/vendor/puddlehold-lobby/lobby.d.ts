// Types for the shared Puddlehold lobby (lobby.js is plain JS, copied by `npm run lobby:import`).
// Maze's own file: the import script does not overwrite it.
type Lang = 'de' | 'en';
type Txt = { de: string; en: string };

export interface LobbyMode { id: string; name: Txt; desc: Txt; players: string; mp: boolean; max: number; tag?: Txt }
export interface LobbyGame { name: Txt; tagline: Txt; path: string; joinRunning: boolean; modes: LobbyMode[] }
export const LOBBY_VERSION: number;
export const GAMES: Record<string, LobbyGame>;

export type Handover =
  | { kind: 'join'; room: string; pw: string }
  | { kind: 'create'; mode: string; title: string; pw: string; max: number }
  | { kind: 'solo'; mode: string };

export function readHandover(game: string, loc?: Location, store?: Storage): Handover | null;
export function chronikApi(loc?: Location, fetchFn?: typeof fetch): Promise<string | null>;

export interface LobbyOptions {
  game: string;
  modes?: LobbyMode[];
  lang?: () => Lang;
  setLang?: (l: Lang) => void;
  music?: { on(): boolean; toggle(): void };
  name?: { get(): string; set(v: string): void };
  nameMax?: number;
  roomTitle?: () => string;
  api?: string | null | false | Promise<string | null>;
  onCreate(a: { mode: string; title: string; pw: string; max: number }): void;
  onJoin(a: { room: string; pw: string; mode: string }): void;
  onSolo(mode: string): void;
  extra?: (mode: string) => string;
  mpExtra?: () => string;
  /** Opens this step with this mode marked, for a game that remounts the lobby (back from its hero pick). */
  step?: 'solo' | 'mp';
  mode?: string;
  next?: (mode: string) => 'hero' | 'faction' | '';
  foot?: () => string;
}
export interface Lobby {
  update(): void;
  setOnline(n: number | null): void;
  setBusy(v: boolean): void;
  setTitle(v: string): void;
  toast(text: string): void;
  home(): void;
  askPassword(room: string, name?: string): void;
  refresh(): void;
  destroy(): void;
}
export function mountLobby(root: HTMLElement, opts: LobbyOptions): Lobby;
