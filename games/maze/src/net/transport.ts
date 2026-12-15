/* Transport-Schnittstelle fuer den Mehrspieler (Raum mit Presence). */

export interface PeerInfo {
  peer: string;
  isMe: boolean;
  sameTab: boolean;
  kind: string;
  guest: boolean;
  by: string | null;
  presence: Readonly<Record<string, unknown>>;
  updatedAt: number;
}
export interface PeersEvent {
  peers: readonly PeerInfo[];
  joined: string[];
  left: string[];
  updated: string[];
}
export type PresencePatch = Record<string, unknown>;

export interface Room {
  /** Eigene Presence mergen; null-Werte loeschen Schluessel. Lehnt bei > 4096 Zeichen ab. */
  setPresence(p: PresencePatch): Promise<void>;
  peers(): readonly PeerInfo[];
  /** Liefert die Abmeldefunktion. */
  onPeers(cb: (ev: PeersEvent) => void): () => void;
  connected(): boolean;
  leave(): Promise<void>;
}
export interface Transport {
  connect(code: string): Promise<Room>;
}
