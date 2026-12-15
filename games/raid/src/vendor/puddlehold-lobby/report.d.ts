// Types for the shared "Melden" helper (report.js is copied from ledestru.github.io/lobby/).

export const REASONS: readonly ["insult", "threat", "spam", "other"];
export type Reason = (typeof REASONS)[number];
export function isMuted(name: string): boolean;
export function mute(name: string): void;
export function unmuteAll(): void;
export function flagHtml(attrs: string, lang: string): string;
export function flagButton(lang: string, onClick: (e: MouseEvent) => void): HTMLButtonElement;
export function reportToast(text: string): void;
export function askReport(o: { lang: string; name?: string; text?: string }): Promise<{ reason: Reason; mute: boolean } | null>;
export function sendReport(api: string | null | Promise<string | null>, body: Record<string, unknown>): Promise<boolean>;
export function reportLine(o: {
  api: string | null | Promise<string | null>;
  lang: string;
  id?: number;
  game?: string;
  name: string;
  text: string;
}): Promise<{ reason: Reason; mute: boolean } | null>;
