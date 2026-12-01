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
  ["ct", /\b(ct|hrct|cat scan|computed tomograph\w*|ldct|low[- ]dose ct)\b/i],
  ["pet", /\bPET(\/CT|-CT)?\b|\bpositron emission\b/i],
  // Case-sensitive "MRI"/"MR" (never "Mr. Okafor"), or spelled out.
  ["mri", /\bMRI\b|\bMRA\b|\bMRCP\b|\bMR\b(?!\.)/],
  ["mri", /\b(mri|magnetic resonance)\b/i],
  // Case-sensitive "US"/"U/S" (never "call us"), or spelled out.
  ["ultrasound", /\bUS\b|\bU\/S\b/],
  ["ultrasound", /\b(ultrasound|sonograph\w*|echography|doppler|u\/s)\b/i],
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
  ["chest", /\b(chest|thorax|thoracic|lungs?|pulmonary|rul|rml|rll|lul|lll|lingula|upper lobe|middle lobe|lower lobe|cxr)\b/i],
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

const TEST_ALIASES: [RegExp, RegExp][] = [
  [/\bcmp\b|comprehensive metabolic/i, /\bcmp\b|comprehensive metabolic panel/i],
  [/\bbmp\b|basic metabolic/i, /\bbmp\b|basic metabolic panel/i],
  [/\bcbc\b|complete blood count/i, /\bcbc\b|complete blood count/i],
  [/\btsh\b|thyroid stimulating/i, /\btsh\b|thyroid stimulating hormone/i],
  [/\blipid|cholesterol/i, /\blipid|\bcholesterol|\bldl\b|\bhdl\b|triglyceride/i],
  [/\ba1c\b|hemoglobin a1c|hba1c/i, /\ba1c\b|hemoglobin a1c|hba1c/i],
  [/\bua\b|urinalysis/i, /\burinalysis\b|\bua\b/i],
  [/\bferritin|iron stud/i, /\bferritin|\biron\b/i],
];

/**
 * Does a result document actually contain the test this order asked for? Used to let one panel
 * report answer several orders placed together, never to guess: the test must be named in the report.
 */
export function testNamedIn(orderLabel: string, reportText: string): boolean {
  for (const [orderRe, reportRe] of TEST_ALIASES) if (orderRe.test(orderLabel)) return reportRe.test(reportText);
  return false;
}

/** Every exam type named in a text (a recommendation can name several: "HRCT and PFTs"). */
export function modalitiesIn(text: string): Set<string> {
  return new Set(MODALITIES.filter(([, re]) => re.test(text)).map(([m]) => m));
}

/** Body sites named in a text. */
export function sitesIn(text: string): string[] {
  return SITES.filter(([, re]) => re.test(text)).map(([s]) => s);
}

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
/** Order/accession numbers only when LABELED as such (an MRN is never an order number). */
const ORDER_LABELED = /\b(?:order|accession|acc|requisition|req)\b\.?\s*(?:#|no\.?|number)?\s*[:#]?\s*([A-Z]{1,5}[-#]?\d{4,}|\d{4,})\b/gi;
const ORDER_PREFIXED = /\b(ORD-?\d{4,}|ACC-?\d{4,})\b/gi;

export function orderNumbersIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(ORDER_PREFIXED)) out.add(m[1].toUpperCase());
  for (const m of text.matchAll(ORDER_LABELED)) out.add(m[1].toUpperCase());
  return [...out];
}

/** The order number written just before (or on the line of) one of the order's citations. */
export function orderNumberNear(docText: string, cite: { start: number; end: number }): string | null {
  const before = docText.slice(Math.max(0, cite.start - 250), cite.end + 40);
  const all = [...before.matchAll(ORDER_LABELED), ...before.matchAll(ORDER_PREFIXED)].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const relEnd = cite.end - Math.max(0, cite.start - 250);
  const preceding = all.filter((m) => (m.index ?? 0) < relEnd);
  return preceding.length ? (preceding[preceding.length - 1][1] ?? preceding[preceding.length - 1][0]).toUpperCase() : null;
}

export function scoreResultToOrder(
  result: { text: string; examDate?: string | null; orderReference?: string | null },
  order: Order,
  /** Order numbers documented next to this order's own citations (see orderNumberNear). */
  orderNumbers: string[] = [],
  /** True when another result is already linked to this order. */
  alreadyResulted = false,
): MatchScore {
  const reasons: string[] = [];
  let score = 0;
  const rt = examTraits(result.text);
  const ot = examTraits(order.label);
  const refText = result.orderReference && !/\bmrn\b|medical record/i.test(result.orderReference) ? result.orderReference : "";
  const ref = orderNumbersIn(refText)[0] ?? (/^[A-Z]{0,5}[-#]?\d{4,}$/i.test(refText.trim()) ? refText.trim().toUpperCase() : null);
  // Only the order's OWN numbers count; an order documented only in a note has none (no penalty).
  const known = new Set(orderNumbers.map((x) => x.toUpperCase()));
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
  // Labs have no body region; the strongest signal is the report naming the exact test that was ordered.
  if (rt.modality === "lab" && ot.modality === "lab" && testNamedIn(order.label, `${result.text} ${result.orderReference ?? ""}`)) {
    score += 0.35;
    reasons.push(`Report names the ordered test (${order.label})`);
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
    if (predates(result.examDate, order.orderedAt)) {
      // A result can never answer an order written after it (a recheck ordered later is still owed).
      return { score: 0, reasons: [...reasons, "Result predates the order, so it cannot answer it"], confidence: { level: "low" as const, sources: ["uncertain_match" as const], wouldResolve: "A result dated on or after the order" } };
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

/** True when a result's exam is more than a day before the order (time zones and same-day draws allowed). */
export function predates(examDate: string, orderedAt: string): boolean {
  return Date.parse(examDate.slice(0, 10)) + 86_400_000 < Date.parse(orderedAt.slice(0, 10));
}

export function bestOrderMatch(
  result: Parameters<typeof scoreResultToOrder>[0],
  orders: Order[],
  ctx: { orderNumbers?: (o: Order) => string[]; isResulted?: (o: Order) => boolean } = {},
) {
  const scored = orders
    .map((o) => ({ order: o, ...scoreResultToOrder(result, o, ctx.orderNumbers?.(o) ?? [], ctx.isResulted?.(o) ?? false) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < CONFIG.matchProposeThreshold) return null;
  // Same exam type AND same body region, on/after the order date, and no other plausible order: unambiguous.
  const runner = scored[1];
  const unambiguous =
    best.reasons.some((r) => r.startsWith("Same test type")) &&
    best.reasons.some((r) => r.startsWith("Same body region")) &&
    best.reasons.some((r) => r.startsWith("Exam on/after")) &&
    (!runner || runner.score < CONFIG.matchProposeThreshold);
  if (unambiguous && best.confidence.level !== "high")
    return { ...best, confidence: { level: "high" as const, sources: [] }, reasons: [...best.reasons, "Only matching order"] };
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
  /** Full text of a result report, so a lab panel can be checked for the requested test. */
  evidenceDocText?: string;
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
    if (want.modality && !got.modality) {
      reasons.push(`Does not mention the requested exam (${want.modality})`);
      return { supports: "against", reasons, downgraded: true };
    }
    if (want.modality && got.modality && want.modality !== got.modality && !(want.modality === "biopsy" && got.modality === "ultrasound")) {
      reasons.push(`Different exam type (${got.modality}, requested ${want.modality})`);
      return { supports: "against", reasons, downgraded: true };
    }
    // A lab report proves only the tests it contains: a TSH + CMP report is not a lipid panel.
    if (want.modality === "lab" && got.modality === "lab" && TEST_ALIASES.some(([re]) => re.test(args.recommendationText!)) && !testNamedIn(args.recommendationText, args.evidenceDocText ?? args.evidenceText)) {
      reasons.push("The lab report does not contain the requested test");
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
