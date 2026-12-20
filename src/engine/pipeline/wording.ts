/**
 * Wording guard (R3): never upgrade documented wording. The model must return
 * the document's own status words verbatim next to every classification; this
 * module checks that the chosen classification is no stronger than those words.
 */
import type { ConcernStatus } from "@/shared/types";

/** Hedged / investigative language: never "established". */
const HEDGE = [
  /\bevaluat(e|ion|ing) (for|of)\b/i,
  /\brule out\b/i,
  /\br\/o\b/i,
  /\b(to )?exclude\b/i,
  /\bcannot (be )?exclude[d]?\b/i,
  /\bpossibl[ey]\b/i,
  /\bprobabl[ey]\b/i,
  /\blikely\b/i,
  /\bsuspicious for\b/i,
  /\bsuspect(ed)?\b/i,
  /\bconcern(ing)? for\b/i,
  /\bquestionable\b/i,
  /\b(may|might|could) (be|represent)\b/i,
  /\bcan be seen with\b/i,
  /\bconsistent with\b/i,
  /\bcompatible with\b/i,
  /\bc\/w\b/i,
  /\bversus\b|\bvs\.?\b/i,
  /\bdifferential\b|\bddx\b/i,
  /\bworkup\b|\bwork-up\b|\bwork up\b/i,
  /\?\s*\w/,
];

/**
 * A hedge about a condition's CAUSE, not the condition: "Iron deficiency anemia, likely from heavy
 * menstrual bleeding" documents the anemia and is unsure only where it comes from.
 * ("Leukocytosis, likely reactive" has no cause clause: that hedge is about the finding itself.)
 */
export const CAUSE_HEDGE = /,?\s*\b(?:most\s+)?(?:likely|probably|possibly|presumably|presumed|suspected(?:\s+to\s+be)?)\s+(?:from|due\s+to|secondary\s+to|caused\s+by|related\s+to|because\s+of|2\/2)\b[^.;\n]*/gi;
/** The words with any cause-only hedge removed. */
export const stripCause = (s: string) => s.replace(CAUSE_HEDGE, "");
/** A diagnosis line whose only hedge is about its cause: "2. Iron deficiency anemia, likely from ...". */
export const CAUSE_ONLY_LINE = /^[\s#\d.)-]*[A-Za-z][^,;:\n?]{2,60},\s*(?:most\s+)?(?:likely|probably|possibly|presumably|presumed)\s+(?:from|due\s+to|secondary\s+to|caused\s+by|related\s+to|because\s+of|2\/2)\b/im;

/** Language that genuinely documents an established condition. */
const ESTABLISHED = [/\bdiagnosed with\b/i, /\bconfirmed\b/i, /\bknown\b/i, /\bhistory of\b|\bh\/o\b/i, /\bestablished\b/i, /\bdx:?\b/i, /\b(well[- ])?controlled\b/i, /\bchronic\b/i, /\bstable on\b/i, /^[\s#\d.)-]*[A-Za-z][^.;:\n]{2,60}?[,\-–]\s*(improving|stable|worsening|resolving|unchanged)\b/i, /^\s*(assessment|diagnos[ie]s|impression)\s*:/im];

const NEGATED = [/\bno longer\b/i, /\bnot pursu/i, /\bruled out\b/i, /\bresolved\b/i, /\bdiscontinue/i, /\bnegative for\b/i, /\bexcluded\b/i];
const PRIOR = [/\bpreviously\b/i, /\bprior\b/i, /\bin the past\b/i, /\bhad considered\b/i];

export const STATUS_STRENGTH: Record<ConcernStatus, number> = {
  unclear: 0,
  suspected: 1,
  investigating: 1,
  previously_considered: 1,
  not_pursued: 1,
  established: 3,
};

export interface WordingCheck {
  ok: boolean;
  reason?: string;
  /** The strongest status the words support. */
  allowed: ConcernStatus[];
}

/**
 * Given the document's own words for a concern and the model's proposed
 * status, decide whether the status is supported. "established" requires
 * explicit established language AND no hedging.
 */
export function checkConcernStatus(statusWords: string, proposed: ConcernStatus): WordingCheck {
  const own = CAUSE_ONLY_LINE.test(statusWords) ? stripCause(statusWords) : statusWords;
  const hedged = HEDGE.some((r) => r.test(own));
  const established = ESTABLISHED.some((r) => r.test(statusWords)) || CAUSE_ONLY_LINE.test(statusWords);
  const allowed: ConcernStatus[] = ["unclear", "suspected", "investigating"];
  if (NEGATED.some((r) => r.test(statusWords))) allowed.push("not_pursued");
  if (PRIOR.some((r) => r.test(statusWords))) allowed.push("previously_considered");
  if (established && !hedged) allowed.push("established");
  if (!allowed.includes(proposed)) {
    return {
      ok: false,
      reason: `Status "${proposed}" is stronger than the documented words "${statusWords}"`,
      allowed,
    };
  }
  return { ok: true, allowed };
}

/** True if a free-text claim asserts a diagnosis is confirmed/excluded while the source words are hedged. */
export function isUpgrade(sourceWords: string, claim: string): boolean {
  const hedged = HEDGE.some((r) => r.test(sourceWords));
  const definitive = /\b(confirms?|confirmed|rules? out|ruled out|excludes?|excluded|diagnosis of|diagnosed)\b/i.test(claim);
  const sourceDefinitive = /\b(confirm|ruled out|excluded|diagnos)/i.test(sourceWords);
  return hedged && definitive && !sourceDefinitive;
}

/** "No follow-up needed" language (R8). */
export const NO_FOLLOW_UP = [
  /\bno (specific |further |additional |routine |dedicated )?(imaging )?follow[- ]?up (is (needed |required |recommended )?)?for (this|these|the)\b/i,
  /\bno [a-z]+ or (further )?(imaging|follow[- ]?up)( imaging)? (is |are )?(needed|necessary|required|recommended|indicated)\b/i,
  /\bfollow[- ]?up (imaging )?(is )?not (needed|necessary|required|recommended|indicated)\b/i,
  /\bno (additional|further|dedicated) (imaging|follow[- ]?up|evaluation|workup)( imaging)? (is )?(needed|necessary|required|recommended|indicated)\b/i,
  /\bdoes not require (any )?(further|additional)? ?(imaging|follow[- ]?up|evaluation)\b/i,
  /\bno (imaging )?surveillance (is )?(needed|recommended|required)\b/i,
  /\bno (further |additional )?(imaging )?follow[- ]?up (imaging )?(is )?(needed|necessary|required|recommended|indicated)\b/i,
  /\bno further (imaging|workup|evaluation) (is )?(needed|necessary|required|recommended|indicated)\b/i,
  /\bdoes not require (further )?follow[- ]?up\b/i,
  /\bno (further )?imaging follow[- ]?up is recommended\b/i,
  /\bno follow[- ]?up (imaging )?(is )?needed\b/i,
];

export function statesNoFollowUp(text: string): boolean {
  return NO_FOLLOW_UP.some((r) => r.test(text));
}
