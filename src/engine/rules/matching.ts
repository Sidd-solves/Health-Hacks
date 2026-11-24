/**
 * Matching rules (PURE). Result<->order, and evidence<->task gates. Scores come
 * from modality, body site, laterality, dates and status. Every score carries
 * plain-words reasons. The model's evidence classification is CHECKED here and
 * downgraded when the documented facts contradict it (wrong side, wrong body
 * part, before the recommendation, canceled/no-show).
 */
import type { Appointment, Confidence, Order, Task, CaseState } from "@/shared/types";
import { CONFIG } from "../config";

export interface ExamTraits {
  modality: string | null;
  sites: string[];
  laterality: "left" | "right" | "bilateral" | null;
}

const MODALITIES: [string, RegExp][] = [
  ["ct", /\b(ct|cat scan|computed tomograph\w*|ldct|low[- ]dose ct)\b/i],
  ["pet", /\bpet(\/ct|-ct)?\b/i],
  ["mri", /\b(mri|mr|magnetic resonance)\b/i],
  ["ultrasound", /\b(ultrasound|us|sonograph\w*|echography|doppler)\b/i],
  ["echo", /\b(echo(cardiogram)?|tte|tee)\b/i],
  ["xray", /\b(x-?ray|radiograph\w*|cxr)\b/i],
  ["mammogram", /\b(mammo\w*)\b/i],
  ["colonoscopy", /\bcolonoscop\w*\b/i],
  ["biopsy", /\b(biopsy|fna|fine[- ]needle)\b/i],
  ["pft", /\b(pft|pulmonary function)\b/i],
  ["stress", /\bstress test\b/i],
  ["lab", /\b(cbc|cmp|bmp|tsh|lipid|a1c|panel|lab(oratory)?)\b/i],
];

const SITES: [string, RegExp][] = [
  ["chest", /\b(chest|thorax|thoracic|lungs?|pulmonary|rul|rll|lul|lll|upper lobe|lower lobe)\b/i],
  ["abdomen", /\b(abdomen|abdominal|abd|ruq|luq|rlq|llq|(right|left) (upper|lower) quadrant)\b/i],
  ["pelvis", /\bpelvi[sc]\b/i],
  ["liver", /\b(liver|hepatic)\b/i],
  ["kidney", /\b(kidneys?|renal)\b/i],
  ["thyroid", /\bthyroid\b/i],
  ["neck", /\bneck\b/i],
  ["breast", /\bbreasts?\b/i],
  ["head", /\b(head|brain|cranial)\b/i],
  ["knee", /\bknees?\b/i],
  ["heart", /\b(heart|cardiac|aortic|echo(cardiogram)?)\b/i],
  ["colon", /\b(colon|colonoscop\w*)\b/i],
  ["adrenal", /\badrenal\b/i],
];

/** Calendar dates written in text (MM/DD/YYYY, M/D/YY, YYYY-MM-DD) as epoch ms. */
export function datesIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/g)) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const t = Date.UTC(y, Number(m[1]) - 1, Number(m[2]));
    if (!Number.isNaN(t) && Number(m[1]) <= 12) out.push(t);
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) out.push(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return out;
}

export function examTraits(text: string): ExamTraits {
  const modality = MODALITIES.find(([, r]) => r.test(text))?.[0] ?? null;
  const sites = SITES.filter(([, r]) => r.test(text)).map(([s]) => s);
  // Abdominal quadrants ("right upper quadrant") are regions, not laterality.
  const lat = text.replace(/\b(right|left) (upper|lower) quadrant\b/gi, " ");
  const l = /\bleft\b|\blt\b/i.test(lat);
  const r = /\bright\b|\brt\b/i.test(lat);
  const laterality = /\bbilateral\b/i.test(lat) || (l && r) ? "bilateral" : l ? "left" : r ? "right" : null;
  return { modality, sites, laterality };
}

const SITE_FAMILY: Record<string, string> = { liver: "abdomen", kidney: "abdomen", adrenal: "abdomen", colon: "abdomen", neck: "thyroid" };
function sitesOverlap(a: string[], b: string[]) {
  if (!a.length || !b.length) return null; // unknown
  const fam = (s: string) => SITE_FAMILY[s] ?? s;
  return a.some((x) => b.some((y) => x === y || fam(x) === fam(y)));
}

export interface MatchScore {
  score: number;
  reasons: string[];
  confidence: Confidence;
}

/** Score how well a result (by its descriptive text) answers an order. */
const ORDER_NO = /\b[A-Z]{2,5}[-#]?\d{4,}\b/g;

export function scoreResultToOrder(
  result: { text: string; examDate?: string | null; orderReference?: string | null },
  order: Order,
  /** Full text of the documents the order is cited in (for order-number matching). */
  orderDocsText = "",
  /** True when another result is already linked to this order. */
  alreadyResulted = false,
): MatchScore {
  const reasons: string[] = [];
  let score = 0;
  const rt = examTraits(result.text);
  const ot = examTraits(order.label);
  const ref = result.orderReference?.match(ORDER_NO)?.[0] ?? null;
  const known = new Set([...(orderDocsText.match(ORDER_NO) ?? []), ...order.citations.flatMap((c) => c.quote.match(ORDER_NO) ?? [])]);
  if (ref && known.has(ref)) {
    score += 0.6;
    reasons.push(`Report references order ${ref}`);
  } else if (ref && known.size) {
    score -= 0.5;
    reasons.push(`Report references order ${ref}, which is not this order`);
  }
  if (alreadyResulted) {
    score -= 0.4;
    reasons.push("This order already has a linked result");
  }
  if (rt.modality && ot.modality) {
    if (rt.modality === ot.modality) {
      score += 0.35;
      reasons.push(`Same test type (${rt.modality})`);
    } else {
      score -= 0.5;
      reasons.push(`Different test type (${rt.modality} vs ${ot.modality})`);
    }
  }
  const overlap = sitesOverlap(rt.sites, ot.sites);
  if (overlap === true) {
    score += 0.3;
    reasons.push(`Same body region (${ot.sites.join(", ")})`);
  } else if (overlap === false) {
    score -= 0.5;
    reasons.push(`Different body region (${rt.sites.join(", ")} vs ${ot.sites.join(", ")})`);
  }
  if (ot.laterality && rt.laterality && ot.laterality !== rt.laterality && rt.laterality !== "bilateral") {
    score -= 0.6;
    reasons.push(`Different side (${rt.laterality} vs ${ot.laterality})`);
  }
  if (result.examDate && order.orderedAt) {
    if (Date.parse(result.examDate.slice(0, 10)) + 86_400_000 < Date.parse(order.orderedAt.slice(0, 10))) {
      score -= 0.6;
      reasons.push("Exam happened before the order");
    } else {
      score += 0.1;
      reasons.push("Exam on/after the order date");
    }
  }
  if (order.state === "canceled" || order.state === "replaced") {
    score -= 0.4;
    reasons.push(`Order was ${order.state}`);
  }
  score = Math.max(0, Math.min(1, score));
  const level = score >= CONFIG.matchAcceptThreshold ? "high" : score >= CONFIG.matchProposeThreshold ? "medium" : "low";
  return {
    score,
    reasons,
    confidence: {
      level,
      sources: level === "high" ? [] : ["uncertain_match"],
      ...(level === "high" ? {} : { wouldResolve: "A clinician confirming which order this result answers" }),
    },
  };
}

export function bestOrderMatch(
  result: Parameters<typeof scoreResultToOrder>[0],
  orders: Order[],
  ctx: { orderDocsText?: (o: Order) => string; isResulted?: (o: Order) => boolean } = {},
) {
  const scored = orders
    .map((o) => ({ order: o, ...scoreResultToOrder(result, o, ctx.orderDocsText?.(o) ?? "", ctx.isResulted?.(o) ?? false) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < CONFIG.matchProposeThreshold) return null;
  // Ambiguous: two orders score nearly the same -> never auto-accept.
  const runnerUp = scored[1];
  if (runnerUp && best.score - runnerUp.score < 0.1) {
    return { ...best, confidence: { ...best.confidence, level: "medium" as const, sources: ["uncertain_match" as const] } };
  }
  return best;
}

export type EvidenceSupport = "completion" | "partial" | "against";

export interface EvidenceGate {
  supports: EvidenceSupport;
  reasons: string[];
  downgraded: boolean;
}

/**
 * Check a model's "this satisfies the task" classification against documented
 * facts. Returns the support level the RULES accept.
 */
export function gateEvidence(args: {
  task: Task;
  state: CaseState;
  claimed: EvidenceSupport;
  evidenceText: string;
  evidenceDate?: string | null;
  appointment?: Appointment;
  recommendationText?: string;
  recommendationDate?: string | null;
}): EvidenceGate {
  const reasons: string[] = [];
  if (args.claimed !== "completion" && args.claimed !== "partial") return { supports: args.claimed, reasons, downgraded: false };

  if (args.appointment && ["canceled", "no_show", "rescheduled", "scheduled", "unknown"].includes(args.appointment.status)) {
    reasons.push(`Appointment status is "${args.appointment.status}", which never counts as completion`);
    return { supports: "against", reasons, downgraded: true };
  }
  if (args.recommendationText) {
    const want = examTraits(args.recommendationText);
    const got = examTraits(args.evidenceText);
    // The evidence must actually name the requested exam (or its body region); silence is not proof.
    if (want.modality && !got.modality && !(want.sites.length && sitesOverlap(want.sites, got.sites) === true)) {
      reasons.push(`Does not mention the requested exam (${want.modality})`);
      return { supports: "against", reasons, downgraded: true };
    }
    if (want.modality && got.modality && want.modality !== got.modality && !(want.modality === "biopsy" && got.modality === "ultrasound")) {
      reasons.push(`Different exam type (${got.modality}, requested ${want.modality})`);
      return { supports: "against", reasons, downgraded: true };
    }
    if (sitesOverlap(want.sites, got.sites) === false) {
      reasons.push(`Different body region (${got.sites.join(", ")}, requested ${want.sites.join(", ")})`);
      return { supports: "against", reasons, downgraded: true };
    }
    if (want.laterality && got.laterality && want.laterality !== "bilateral" && got.laterality !== "bilateral" && want.laterality !== got.laterality) {
      reasons.push(`Wrong side (${got.laterality}, requested ${want.laterality})`);
      return { supports: "against", reasons, downgraded: true };
    }
  }
  // Explicit dates inside the cited evidence ("performed 01/15/2026") that all predate the recommendation.
  if (args.recommendationDate) {
    const recT = Date.parse(args.recommendationDate.slice(0, 10));
    const dates = datesIn(args.evidenceText);
    if (dates.length && dates.every((d) => d < recT)) {
      reasons.push("The exam it describes predates the recommendation");
      return { supports: "against", reasons, downgraded: true };
    }
  }
  if (args.evidenceDate && args.recommendationDate) {
    if (Date.parse(args.evidenceDate.slice(0, 10)) < Date.parse(args.recommendationDate.slice(0, 10))) {
      reasons.push("Evidence predates the recommendation");
      return { supports: "against", reasons, downgraded: true };
    }
  }
  return { supports: args.claimed, reasons, downgraded: false };
}
