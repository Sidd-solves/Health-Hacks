/**
 * Shared step plumbing: the per-step definition shape, citation building and
 * the post-check accumulator. Post-checks turn model JSON into contract facts;
 * anything that cannot be cited exactly is rejected (kept for audit, routed to
 * review, never displayed as fact).
 */
import { z } from "zod";
import type { Citation, Confidence, Document, UncertaintySource } from "@/shared/types";
import type { CaseExtras } from "../../projector/project";
import type { CaseState } from "@/shared/types";
import type { Facts, ReviewQueueItem } from "../../events/payloads";
import { locateQuote } from "../citations";

export interface StepInput {
  patientId: string;
  trigger: string;
  /** The document(s) this step reads (already confirmed). */
  documents: Document[];
  /** The case as known right before this step. */
  state: CaseState;
  extras: CaseExtras;
}

export interface StepOutcome {
  runId: string;
  model: string;
  facts: Facts;
  rejected: { reason: string; item: unknown }[];
  reviewQueue: ReviewQueueItem[];
  issues: { documentId: string; issue: Document["issues"][number] }[];
  /** Step-specific structured data for the orchestrator / rules (not displayed directly). */
  signals?: Record<string, unknown>;
}

/** Model-facing confidence (kept deliberately simple for structured outputs). */
export const ModelConfidence = z.object({
  level: z.enum(["high", "medium", "low"]),
  uncertainty: z.array(
    z.enum([
      "poor_readability",
      "missing_source_info",
      "ambiguous_language",
      "conflicting_records",
      "uncertain_match",
      "unclear_timing",
      "incomplete_extraction",
      "model_uncertain",
    ]),
  ),
  would_resolve: z.string().nullable(),
});
export type ModelConfidence = z.infer<typeof ModelConfidence>;

export function toConfidence(m: ModelConfidence | undefined, extra: UncertaintySource[] = []): Confidence {
  const sources = [...new Set([...(m?.uncertainty ?? []), ...extra])];
  let level = m?.level ?? "medium";
  // Any added deterministic uncertainty caps confidence at medium.
  if (extra.length && level === "high") level = "medium";
  const c: Confidence = { level, sources };
  if (m?.would_resolve) c.wouldResolve = m.would_resolve;
  return c;
}

export const EmbeddedInstructions = z.array(z.object({ quote: z.string() }));

/** Collects accepted facts, rejections and review items while post-checking. */
export class PostCheck {
  facts: Facts = {};
  rejected: { reason: string; item: unknown }[] = [];
  reviewQueue: ReviewQueueItem[] = [];
  issues: { documentId: string; issue: Document["issues"][number] }[] = [];
  private docs: Map<string, Document>;

  constructor(documents: Document[]) {
    this.docs = new Map(documents.map((d) => [d.id, d]));
  }

  /** Cite a verbatim quote in a specific document (or the first document that contains it). */
  cite(
    quote: string | null | undefined,
    documentId?: string,
    opts: { exactOnly?: boolean; within?: { start: number; end: number }; hint?: number } = {},
  ): Citation | null {
    if (!quote) return null;
    const candidates = documentId ? [this.docs.get(documentId)].filter(Boolean) : [...this.docs.values()];
    for (const d of candidates as Document[]) {
      // Prefer the occurrence inside the expected span (e.g. the recommendation's own sentence).
      if (opts.within) {
        const s = Math.max(0, opts.within.start);
        const e = Math.min(d.text.length, opts.within.end);
        const inner = locateQuote(d.id, d.text.slice(s, e), quote, { exactOnly: opts.exactOnly });
        if (inner) {
          const c = inner.citation;
          return { documentId: d.id, start: c.start + s, end: c.end + s, quote: d.text.slice(c.start + s, c.end + s) };
        }
      }
      const l = locateQuote(d.id, d.text, quote, { exactOnly: opts.exactOnly, hint: opts.hint ?? opts.within?.start });
      if (l) return l.citation;
    }
    return null;
  }

  reject(reason: string, item: unknown, review?: Omit<ReviewQueueItem, "reason">) {
    this.rejected.push({ reason, item });
    if (review) this.reviewQueue.push({ ...review, reason });
  }

  review(item: ReviewQueueItem) {
    this.reviewQueue.push(item);
  }

  issue(documentId: string, issue: Document["issues"][number]) {
    if (!this.issues.some((i) => i.documentId === documentId && i.issue.kind === issue.kind && i.issue.message === issue.message))
      this.issues.push({ documentId, issue });
  }

  add<K extends keyof Facts>(key: K, item: NonNullable<Facts[K]>[number]) {
    const arr = (this.facts[key] ?? []) as unknown[];
    arr.push(item);
    (this.facts as Record<string, unknown[]>)[key] = arr;
  }

  embedded(documentId: string, items: { quote: string }[] | undefined) {
    for (const it of items ?? []) {
      const c = this.cite(it.quote, documentId);
      this.issue(documentId, {
        kind: "embedded_instructions_ignored",
        message: `Text that looks like instructions to software was found and ignored${c ? `: "${c.quote.slice(0, 120)}"` : ""}.`,
      });
    }
  }
}

export function docById(state: CaseState, id: string) {
  return state.documents.find((d) => d.id === id);
}

/** Compact, citation-free description of open tasks for prompts. */
export function describeOpenTasks(state: CaseState): string {
  const open = state.tasks.filter((t) => !["verified", "declined", "replaced"].includes(t.outcome));
  if (!open.length) return "(no open tasks)";
  return open
    .map((t) => {
      const f = t.recommendationOf ? state.findings.find((x) => x.id === t.recommendationOf) : undefined;
      const order = t.orderId ? state.orders.find((o) => o.id === t.orderId) : undefined;
      const src = f?.recommendation ? `recommendation: "${f.recommendation.text}" (finding: ${f.description}${f.location ? `, ${f.location}` : ""})` : order ? `ordered: ${order.label}` : "";
      return `- task_id=${t.id} kind=${t.kind} title="${t.title}" ${src}`;
    })
    .join("\n");
}
