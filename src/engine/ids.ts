import { createHash, randomUUID } from "node:crypto";

/** Every engine id is prefixed so a stray id is recognizable in logs and the UI. */
export const ID_PREFIX = {
  document: "doc",
  event: "evt",
  run: "run",
  patient: "pat",
  concern: "con",
  order: "ord",
  appointment: "apt",
  result: "res",
  finding: "fnd",
  task: "task",
  barrier: "bar",
  conflict: "cfl",
  action: "act",
  question: "q",
  edge: "edge",
} as const;

export type IdKind = keyof typeof ID_PREFIX;

/** A fresh random id, e.g. `doc_3f9a1c2b7d4e`. */
export function newId(kind: IdKind): string {
  return `${ID_PREFIX[kind]}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/**
 * A deterministic id derived from its inputs. Used for facts extracted from a
 * document so that re-running a step yields the same ids (idempotent replays,
 * stable cache keys, stable golden labels).
 */
export function stableId(kind: IdKind, ...parts: (string | number)[]): string {
  const h = createHash("sha256").update(parts.join("␟")).digest("hex").slice(0, 16);
  return `${ID_PREFIX[kind]}_${h}`;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
