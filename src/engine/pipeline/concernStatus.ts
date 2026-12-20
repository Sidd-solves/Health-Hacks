/**
 * Concern status: the CareThread rulebook, then an AI judge for the borderline cases.
 *
 * The rulebook (in priority order) reads the concern's own problem block in the note:
 *   R1 unclear        secondhand or unseen ("details unknown", "was told", outside report not available)
 *   R2 not_pursued    ruled out / resolved / "negative for" / no longer pursued
 *   R3 investigating  "r/o", "rule out", "evaluate for", "work-up for" (wins over a hedge: "most likely X, r/o Y")
 *   R4 suspected      the clinician's hedged impression: "suspect", "possible", "likely", "c/w", "concerning for"
 *   R5 established    stated as fact with established words ("diagnosed", "known", "history of", "controlled"),
                    or a diagnosis followed over time ("Acute bronchitis, improving")
 *   R6 investigating  a finding or symptom with a test or referral ordered to answer it
 * When signals conflict or none apply, the AI judge applies the same rulebook to the block, and its
 * answer still passes the wording guard (never upgraded beyond the words). Rules decide; AI only breaks ties.
 */
import { z } from "zod";
import type { ConcernStatus } from "@/shared/types";
import { MODELS } from "@/shared/ai";
import { CAUSE_ONLY_LINE, checkConcernStatus, stripCause } from "./wording";
import { runStep, SHARED_RULES } from "./llm";

export const JUDGE_VERSION = "judge_concern_status@2";

const HEARSAY = /\b(details? (unknown|unavailable|not available)|was told|were told|been told|recalls? being told|told by (an?|the) (outside|other)|per (the )?patient'?s? (report|recollection)|outside (report|images?|imaging|records?) (is |are )?(not|un)available|not available for review)\b/i;
const RULED_OUT = /\b(ruled out|resolved|no longer (suspected|pursued|a concern)|negative for|not pursu\w*|excluded)\b/i;
const WORKUP = /\b(r\/o|rule out|ruling out|evaluat\w* (for|of)|work-?up (for|of)|to exclude)\b/i;
const HEDGED_DX = /\b(suspect\w*|possible|possibly|likely|probable|probably|c\/w|consistent with|concerning for|concern for|suggestive of|favou?r\w*|presumed)\b/i;
const ESTABLISHED = /\b(diagnosed with|known|history of|h\/o|dx:?|established|confirmed|(well[- ])?controlled|chronic|stable on)\b/i;
/** A diagnosis followed over time: "Acute bronchitis, improving", "COPD - stable". */
const COURSE = /^[\s#\d.)-]*[A-Za-z][^.;:\n]{2,60}?[,\-–]\s*(improving|stable|worsening|resolving|unchanged|clinically resolving)\b/i;

export const RULE_TEXT: Record<string, string> = {
  R1: "Secondhand or unseen information: the record itself has not been seen, so the status is unclear.",
  R2: "The record says it was ruled out, resolved, or is no longer pursued.",
  R3: "Workup words (\"r/o\", \"rule out\", \"evaluate for\"): a workup is under way.",
  R4: "The clinician's hedged impression (\"suspect\", \"possible\", \"likely\", \"c/w\"): suspected, not diagnosed.",
  R5: "Stated as fact with established words (\"diagnosed\", \"known\", \"controlled\").",
  R6: "A test or referral was ordered to answer it: being investigated.",
};

/** Where the concern's quote sits: prefer its occurrence in the assessment/plan over an earlier mention (HPI, reason for visit). */
export function locateConcern(text: string, quote: string): number {
  const q = quote.trim();
  const hits: number[] = [];
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) hits.push(i);
  if (hits.length <= 1) return hits[0] ?? -1;
  const ap = text.search(/\n\s*(A\/P|Assessment( and Plan)?|Impression|Plan)\s*:?/i);
  return hits.find((h) => ap >= 0 && h > ap) ?? hits[0];
}

/** The concern's own problem block: its line(s) in the note, up to the next numbered problem or blank line. */
export function problemBlock(text: string, start: number, end: number): string {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const rest = text.slice(end);
  const stop = rest.search(/\n\s*\n|\n\s*(\d+[.)]|#)\s|\n\s*[A-Z][A-Za-z /]{2,30}:\s/);
  return text.slice(lineStart, end + (stop >= 0 ? stop : Math.min(rest.length, 400))).trim().slice(0, 900);
}

export type RuleVerdict = { status: ConcernStatus; rule: keyof typeof RULE_TEXT } | null;

/** Deterministic rulebook. Returns null when the signals conflict or none apply (the AI judge decides those). */
const STOP = new Set("with without from that this left right mild acute chronic possible likely suspect evaluate rule pain new and the for not".split(" "));
/** Does a ruled-out / resolved phrase sit in the same clause as THIS concern's own words (not another problem on the line)? */
function ruledOutNear(block: string, label: string): boolean {
  const keys = (label.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w));
  return block
    .split(/[.;\n]+/)
    .some((clause) => RULED_OUT.test(clause) && (!keys.length || keys.some((k) => clause.toLowerCase().includes(k.length > 6 ? k.slice(0, 6) : k))));
}

/** Workup words in a clause about THIS concern ("evaluate for malabsorption" under anemia is about its cause). */
function workupNear(block: string, label: string): boolean {
  const keys = (label.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w));
  return block
    .split(/[.;\n]+/)
    .some((clause) => WORKUP.test(clause) && (!keys.length || keys.some((k) => clause.toLowerCase().includes(k.length > 6 ? k.slice(0, 6) : k))));
}

export function ruleStatus(block: string, hasLinkedOrder: boolean, label = ""): RuleVerdict {
  const hearsay = HEARSAY.test(block);
  const ruledOut = label ? ruledOutNear(block, label) : RULED_OUT.test(block);
  // A diagnosis whose only uncertainty is its cause: the condition is documented; the cause is not.
  const causeOnly = CAUSE_ONLY_LINE.test(block);
  const workup = causeOnly && label ? workupNear(block, label) : WORKUP.test(block);
  // Only a "<diagnosis>, likely from <cause>" line has its cause hedge set aside; any other hedge still counts.
  const hedged = HEDGED_DX.test(causeOnly ? stripCause(block) : block);
  if (causeOnly && !hearsay && !ruledOut && !workup && !hedged) return { status: "established", rule: "R5" };
  const established = ESTABLISHED.test(block) && checkConcernStatus(block, "established").ok;
  const negatedDx = /\b(never|not|no|denies|without)\b[^.\n]{0,25}\b(diagnosed|known|history|dx)\b/i.test(block);
  if (hearsay) return { status: "unclear", rule: "R1" };
  if (ruledOut && !workup && !hedged) return { status: "not_pursued", rule: "R2" };
  // "most likely X, r/o Y": a workup under way wins over the hedge.
  if (workup && !ruledOut) return { status: "investigating", rule: "R3" };
  if (hedged && !ruledOut) return { status: "suspected", rule: "R4" };
  if ((established || COURSE.test(block)) && !negatedDx && !hedged && !workup && !ruledOut && !/\?/.test(block)) return { status: "established", rule: "R5" };
  if (!hedged && !workup && !ruledOut && hasLinkedOrder) return { status: "investigating", rule: "R6" };
  return null;
}

const JudgeOut = z.object({
  judgements: z.array(
    z.object({
      concern: z.string().describe("the concern label as given"),
      status: z.enum(["suspected", "investigating", "established", "not_pursued", "unclear"]),
      status_words: z.string().describe("the VERBATIM words in the block that decide it"),
      rule: z.enum(["R1", "R2", "R3", "R4", "R5", "R6"]),
      reason: z.string().describe("one short plain sentence"),
    }),
  ),
});

const SYSTEM = `${SHARED_RULES}

Task: decide the status of each clinical concern from its own problem block, using ONLY this rulebook, in priority order:
R1 unclear: the concern rests on secondhand or unseen information ("details unknown", "was told", outside report not available).
R2 not_pursued: the block says it was ruled out, resolved, negative for it, or no longer pursued.
R3 investigating: workup words for this concern ("r/o", "rule out", "evaluate for", "work-up for"), even next to a hedged impression ("most likely X, r/o Y").
R4 suspected: the clinician's own hedged impression ("suspect", "possible", "likely", "c/w", "consistent with", "concerning for"), even if a test is ordered.
R5 established: stated as fact with established words ("diagnosed with", "known", "history of", "controlled"), or a named diagnosis described with its course ("X, improving", "X - stable"). Never established from hedged words.
R6 investigating: a finding or symptom (no hedged diagnosis) with a test or referral ordered in the note to answer it.
If the block mixes signals, apply the FIRST rule in this order that the block's own words support for THIS concern (not for a different problem in the same note).
status_words must be copied verbatim from the block.`;

export interface JudgeItem {
  label: string;
  block: string;
  linkedOrders: string[];
}

/** One small AI call per document for its borderline concerns only. Returns label -> verdict (verified by the wording guard). */
export async function judgeConcerns(items: JudgeItem[], ctx: { patientId: string; trigger: string; documentId: string }) {
  const out = new Map<string, { status: ConcernStatus; rule: string; reason: string; words: string }>();
  if (!items.length) return out;
  const prompt = items
    .map((x, i) => `<concern n="${i + 1}" label="${x.label.replace(/"/g, "'")}">\nOrders in this note linked to it: ${x.linkedOrders.join("; ") || "none"}\n<block>\n${x.block}\n</block>\n</concern>`)
    .join("\n\n");
  const res = await runStep(
    { step: "judge_concern_status", model: MODELS.extraction, promptVersion: JUDGE_VERSION, effort: "low", system: SYSTEM, prompt, schema: JudgeOut, maxTokens: 2000 },
    { patientId: ctx.patientId, trigger: ctx.trigger, inputDocumentIds: [ctx.documentId] },
  );
  for (const j of res.output.judgements) {
    const item = items.find((x) => x.label === j.concern) ?? items.find((x) => x.label.toLowerCase().startsWith(j.concern.toLowerCase().slice(0, 12)));
    if (!item || !item.block.includes(j.status_words.trim())) continue; // words must be in the block
    const guard = checkConcernStatus(item.block, j.status);
    if (!guard.ok) continue; // never upgraded beyond the words
    out.set(item.label, { status: j.status, rule: j.rule, reason: j.reason, words: j.status_words.trim() });
  }
  return out;
}
