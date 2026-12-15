// Walking a conversation: where it starts, which answers show, and a check of the whole graph.

import type { ProfileData } from "../save/schema";
import type { Choice, Dialogue, NpcDef, Node } from "./types";
import { check } from "./state";

export function startNode(d: Dialogue, p: ProfileData): string {
  return (d.starts.find((s) => check(s.if, p)) ?? d.starts[d.starts.length - 1]).node;
}

export interface ShownChoice {
  choice: Choice;
  /** False: shown greyed out (a check the hero does not pass). */
  ok: boolean;
}

/** Answers the hero sees at a node: hidden ones left out, failed checks greyed. */
export function choicesAt(n: Node, p: ProfileData): ShownChoice[] {
  return (n.choices ?? []).filter((c) => check(c.if, p)).map((c) => ({ choice: c, ok: check(c.check, p) }));
}

/**
 * Problems in a conversation: unknown targets, unreachable nodes, empty texts and nodes where
 * every answer can be greyed out at once (a dead end). Used by the content test.
 */
export function lintDialogue(npc: NpcDef): string[] {
  const d = npc.dialogue;
  const bad: string[] = [];
  const ids = new Set(Object.keys(d.nodes));
  const seen = new Set<string>();
  const todo = d.starts.map((s) => s.node);
  for (const s of d.starts) if (!ids.has(s.node)) bad.push(`${npc.id}: start ${s.node} missing`);
  if (d.starts[d.starts.length - 1]?.if) bad.push(`${npc.id}: last start must have no condition`);
  while (todo.length) {
    const id = todo.pop()!;
    if (seen.has(id) || !ids.has(id)) continue;
    seen.add(id);
    const n = d.nodes[id];
    const next = [n.next, ...(n.choices ?? []).map((c) => c.next)].filter((x): x is string => typeof x === "string");
    for (const x of next) {
      if (!ids.has(x)) bad.push(`${npc.id}.${id}: next ${x} missing`);
      todo.push(x);
    }
    for (const txt of [n.text, ...(n.choices ?? []).map((c) => c.text)]) if (!txt.de.trim() || !txt.en.trim()) bad.push(`${npc.id}.${id}: empty text`);
    if (n.choices && n.choices.length && n.choices.every((c) => c.check || c.if)) bad.push(`${npc.id}.${id}: every answer can be closed`);
    if (n.choices && n.next !== undefined) bad.push(`${npc.id}.${id}: both choices and next`);
  }
  for (const id of ids) if (!seen.has(id)) bad.push(`${npc.id}.${id}: unreachable`);
  return bad;
}
