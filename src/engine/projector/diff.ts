/**
 * Version comparison (PURE): what changed between two asOf points, and which
 * events caused it. Powers "inspect an earlier version" and "What changed?".
 */
import type { CaseEvent, CaseState } from "@/shared/types";

export interface Change {
  collection: keyof CaseState;
  id: string;
  kind: "added" | "changed" | "removed";
  label: string;
  fields?: string[];
  causedBy: string[]; // event ids
}

const COLLECTIONS: (keyof CaseState)[] = [
  "documents",
  "concerns",
  "orders",
  "appointments",
  "results",
  "findings",
  "tasks",
  "barriers",
  "conflicts",
  "actions",
  "questions",
  "edges",
];

function labelOf(x: Record<string, unknown>): string {
  return String(x.title ?? x.label ?? x.description ?? x.what ?? x.question ?? x.summary ?? x.kind ?? x.id).slice(0, 140);
}

/** Fields that change with time alone (not with knowledge) are ignored. */
const VOLATILE = new Set(["whyInList", "due"]);

export function diffStates(before: CaseState, after: CaseState, eventsBetween: CaseEvent[]): Change[] {
  const changes: Change[] = [];
  for (const col of COLLECTIONS) {
    const a = new Map((before[col] as { id: string }[]).map((x) => [x.id, x as unknown as Record<string, unknown>]));
    const b = new Map((after[col] as { id: string }[]).map((x) => [x.id, x as unknown as Record<string, unknown>]));
    const caused = (id: string) => eventsBetween.filter((e) => JSON.stringify(e.payload).includes(id)).map((e) => e.id);
    for (const [id, x] of b) {
      const prev = a.get(id);
      if (!prev) changes.push({ collection: col, id, kind: "added", label: labelOf(x), causedBy: caused(id) });
      else {
        const fields = Object.keys({ ...prev, ...x }).filter((k) => !VOLATILE.has(k) && JSON.stringify(prev[k]) !== JSON.stringify(x[k]));
        if (fields.length) changes.push({ collection: col, id, kind: "changed", label: labelOf(x), fields, causedBy: caused(id) });
      }
    }
    for (const [id, x] of a) if (!b.has(id)) changes.push({ collection: col, id, kind: "removed", label: labelOf(x), causedBy: caused(id) });
  }
  // Due-state changes are meaningful even though they are time-driven.
  for (const t of after.tasks) {
    const p = before.tasks.find((x) => x.id === t.id);
    if (p && p.due.state !== t.due.state)
      changes.push({ collection: "tasks", id: t.id, kind: "changed", label: `${t.title}: ${p.due.state} -> ${t.due.state}`, fields: ["due.state"], causedBy: [] });
  }
  return changes;
}
