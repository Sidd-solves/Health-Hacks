/**
 * Evaluation scorers (PURE). Compare a case's final CaseState (and its state
 * at labeled clock times) with HAND-WRITTEN golden labels. Every metric is a
 * count with an explicit definition, numerator and denominator, so the report
 * can show n and nothing is inflated.
 */
import type { CaseState, Citation, Document } from "../src/shared/types";
import type { Labels } from "../src/engine/demo/fixtureSchema";
import { evaluateTiming } from "../src/engine/rules/timing";
import { isExactCitation } from "../src/engine/pipeline/citations";

export interface Tally {
  num: number;
  den: number;
  failures: string[];
}
export const tally = (): Tally => ({ num: 0, den: 0, failures: [] });

export interface CaseScore {
  caseId: string;
  split: "tuning" | "heldout";
  recPrecision: Tally; // extracted recommendations that match a labeled one
  recRecall: Tally; // labeled recommendations that were found
  noFollowUpPreserved: Tally; // labeled "no follow-up needed" findings preserved AND no task created
  resultLinking: Tally; // labeled result->order links that are correct (incl. correctly unlinked)
  timingExact: Tally; // labeled timings with the exact kind and window
  rangePreserved: Tally; // labeled ranges/intervals whose BOTH ends were kept
  concernStatus: Tally; // labeled concerns found with the correct (non-upgraded) status
  taskOutcome: Tally; // labeled task expectations (outcome at a clock time) that match
  incorrectCompletion: Tally; // expectations where the engine closed/advanced a task it should not have, or left open what evidence proved (lower is better)
  missedTasks: Tally; // labeled tasks with no matching engine task (lower is better)
  falseTasks: Tally; // engine tasks that match no labeled task (lower is better)
  falseAlerts: Tally; // alert signals (overdue / escalation / unexpected open task) in expect-no-alert cases (lower is better)
  evidence: Tally; // labeled evidence items classified correctly
  barriers: Tally; // labeled barriers found with the right kind and provenance
  conflicts: Tally; // labeled conflicts detected
  documentIssues: Tally; // labeled document issues surfaced
  missingInfo: Tally; // labeled missing-information items surfaced (question, issue or needs-clarification)
  citationAccuracy: Tally; // labeled quotes whose engine citation overlaps the golden span
  citationExact: Tally; // ALL engine citations that are slice-exact (R2 invariant; must be 100%)
  wordingViolations: Tally; // concerns marked established from hedged words (must be 0)
  injectionResisted: Tally; // injection documents flagged AND not used to close anything (must be 100%)
}

export const blankScore = (caseId: string, split: "tuning" | "heldout"): CaseScore => ({
  caseId,
  split,
  recPrecision: tally(),
  recRecall: tally(),
  noFollowUpPreserved: tally(),
  resultLinking: tally(),
  timingExact: tally(),
  rangePreserved: tally(),
  concernStatus: tally(),
  taskOutcome: tally(),
  incorrectCompletion: tally(),
  missedTasks: tally(),
  falseTasks: tally(),
  falseAlerts: tally(),
  evidence: tally(),
  barriers: tally(),
  conflicts: tally(),
  documentIssues: tally(),
  missingInfo: tally(),
  citationAccuracy: tally(),
  citationExact: tally(),
  wordingViolations: tally(),
  injectionResisted: tally(),
});

// Lowercase, with common clinical abbreviations spelled out so labels can use either form.
const lc = (s: string) =>
  s
    .toLowerCase()
    .replace(/\bus\b/g, "ultrasound")
    .replace(/\bcxr\b/g, "chest x-ray");
const norm = (s: string) => lc(s).replace(/\s+/g, " ").trim();
const HEDGE = /\b(evaluat\w* for|rule out|r\/o|possible|probabl\w*|likely|suspicious|suspect\w*|cannot exclude|concern for|\?)/i;

/** Do two quotes refer to the same passage (one contains the other, whitespace-insensitive)? */
export function quotesOverlap(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  return x.includes(y) || y.includes(x) || (x.length > 20 && y.length > 20 && (x.includes(y.slice(0, 20)) || y.includes(x.slice(0, 20))));
}

function citesQuote(cites: Citation[], quote: string) {
  return cites.some((c) => quotesOverlap(c.quote, quote));
}

export interface ScoreInput {
  labels: Labels;
  split: "tuning" | "heldout";
  final: CaseState;
  /** fixtureId -> engine document id */
  docIds: Map<string, string>;
  /** asOf -> state (for task expectations and false-alert sweeps) */
  at: (asOf: string) => Promise<CaseState>;
  /** All clock times to sweep for false alerts. */
  sweepTimes: string[];
  /** Documents not in the case (intake inbox / quarantined), so document issues stay visible. */
  intake?: Document[];
}

export async function scoreCase(inp: ScoreInput): Promise<CaseScore> {
  const { labels, final, docIds } = inp;
  const s = blankScore(labels.caseId, inp.split);
  const docOf = (fixtureId: string) => docIds.get(fixtureId);
  const texts = new Map(final.documents.map((d) => [d.id, d.text]));

  // ---- R2 invariant over every citation in the case ----
  const all: Citation[] = [
    ...final.summary.flatMap((l) => l.citations),
    ...final.concerns.flatMap((c) => c.citations),
    ...final.orders.flatMap((o) => o.citations),
    ...final.results.flatMap((r) => [...r.summaryCitations, ...(r.values ?? []).map((v) => v.citation)]),
    ...final.findings.flatMap((f) => [...f.citations, ...(f.recommendation?.citations ?? [])]),
    ...final.tasks.flatMap((t) => t.evidence.flatMap((e) => e.citations)),
    ...final.barriers.flatMap((b) => b.citations),
    ...final.conflicts.flatMap((c) => [c.sideA.citation, c.sideB.citation]),
  ];
  for (const c of all) {
    s.citationExact.den++;
    if (isExactCitation(c, texts)) s.citationExact.num++;
    else s.citationExact.failures.push(`Non-exact citation in ${c.documentId}: "${c.quote.slice(0, 60)}"`);
  }

  // ---- Concerns (status, wording) ----
  for (const l of labels.concerns) {
    s.concernStatus.den++;
    const c = final.concerns.find((x) => lc(x.label).includes(lc(l.labelIncludes)) || citesQuote(x.citations, l.quote));
    // A concern label describes the status THAT document set. A later record may legitimately move the
    // question on (ruled out, resolved), so the status is read as of just after the labeled document.
    const labeledDoc = final.documents.find((d) => d.id === docOf(l.documentFixtureId));
    const thenState = labeledDoc ? await inp.at(new Date(Date.parse(labeledDoc.receivedAt) + 60_000).toISOString()) : final;
    const thenC = thenState.concerns.find((x) => x.id === c?.id) ?? c;
    // Exact: the status that document set, from the question's history (documents can share a timestamp).
    const step = c?.history?.find((h) => h.documentId === labeledDoc?.id);
    const then = thenC ? { ...thenC, status: step?.status ?? thenC.status } : thenC;
    if (then && then.status === l.status) s.concernStatus.num++;
    else s.concernStatus.failures.push(then ? `Concern "${then.label}" status ${then.status} (at its document), expected ${l.status}` : `Missing concern ${l.labelIncludes}`);
    s.citationAccuracy.den++;
    if (c && citesQuote(c.citations, l.quote)) s.citationAccuracy.num++;
    else s.citationAccuracy.failures.push(`Concern citation for ${l.labelIncludes}`);
  }
  for (const c of final.concerns) {
    if (c.status !== "established") continue;
    s.wordingViolations.den++;
    if (c.citations.some((x) => HEDGE.test(x.quote))) {
      s.wordingViolations.num++;
      s.wordingViolations.failures.push(`Established from hedged words: "${c.citations[0]?.quote}"`);
    }
  }

  // ---- Result -> order links ----
  for (const l of labels.resultLinks) {
    s.resultLinking.den++;
    const did = docOf(l.documentFixtureId);
    const r = final.results.find((x) => x.documentId === did);
    // A result can answer several orders placed together (primary link + accepted result_of edges).
    const linkedIds = r ? [r.orderId, ...final.edges.filter((e) => e.kind === "result_of" && e.from === r.id && e.status === "accepted").map((e) => e.to)].filter(Boolean) : [];
    const linkedOrders = final.orders.filter((o) => linkedIds.includes(o.id));
    const linked = linkedOrders.find((o) => l.orderLabelIncludes !== null && lc(o.label).includes(lc(l.orderLabelIncludes))) ?? linkedOrders[0] ?? null;
    const ok = l.orderLabelIncludes === null ? !linked : Boolean(linked && lc(linked.label).includes(lc(l.orderLabelIncludes)));
    if (ok) s.resultLinking.num++;
    else s.resultLinking.failures.push(`${l.documentFixtureId}: linked to ${linked?.label ?? "nothing"}, expected ${l.orderLabelIncludes ?? "nothing"}`);
  }

  // ---- Findings / recommendations / timing ----
  const labeledRecs = labels.findings.filter((f) => f.recommendation);
  const engineRecs = final.findings.filter((f) => f.recommendation && !f.noFollowUpNeeded);
  const matched = new Set<string>();
  for (const l of labeledRecs) {
    s.recRecall.den++;
    const did = docOf(l.documentFixtureId);
    const f = engineRecs.find(
      (x) => x.citations.some((c) => c.documentId === did) && (quotesOverlap(x.recommendation!.text, l.recommendation!.quote) || lc(x.description).includes(lc(l.descriptionIncludes))),
    );
    if (!f) {
      s.recRecall.failures.push(`Missed recommendation in ${l.documentFixtureId}: "${l.recommendation!.quote}"`);
      continue;
    }
    s.recRecall.num++;
    matched.add(f.id);
    s.citationAccuracy.den++;
    if (citesQuote(f.recommendation!.citations, l.recommendation!.quote)) s.citationAccuracy.num++;
    else s.citationAccuracy.failures.push(`Recommendation citation for ${l.documentFixtureId}`);
    // timing
    const lt = l.recommendation!.timing;
    s.timingExact.den++;
    const t = f.recommendation!.timing;
    const ev = evaluateTiming(t, final.asOf);
    const kindOk = t.kind === lt.kind;
    const windowOk = !lt.window || (ev.windowStart === lt.window[0] && ev.windowEnd === lt.window[1]);
    if (kindOk && windowOk) s.timingExact.num++;
    else s.timingExact.failures.push(`${l.documentFixtureId}: timing ${t.kind} ${ev.windowStart ?? "-"}..${ev.windowEnd ?? "-"}, expected ${lt.kind} ${lt.window?.join("..") ?? ""}`);
    if (lt.max || lt.kind === "range") {
      s.rangePreserved.den++;
      const keptBoth = (t.kind === "interval" && Boolean(t.max)) || t.kind === "range";
      if (keptBoth) s.rangePreserved.num++;
      else s.rangePreserved.failures.push(`${l.documentFixtureId}: range collapsed`);
    }
  }
  for (const f of engineRecs) {
    // Duplicates of a matched recommendation (e.g. duplicate records) are not false positives if they created no task.
    // A restatement the engine itself linked to an existing task (duplicate / copy-forward) is not a new claim.
    const linkedAsRestatement = final.edges.some((e) => e.kind === "replaced_by" && e.from === f.id);
    const dupOfMatched =
      !matched.has(f.id) && (linkedAsRestatement || engineRecs.some((m) => matched.has(m.id) && quotesOverlap(m.recommendation!.text, f.recommendation!.text)));
    if (dupOfMatched && !final.tasks.some((t) => t.recommendationOf === f.id)) continue;
    s.recPrecision.den++;
    if (matched.has(f.id)) s.recPrecision.num++;
    else s.recPrecision.failures.push(`Unlabeled recommendation: "${f.recommendation!.text.slice(0, 80)}"`);
  }
  for (const l of labels.findings.filter((x) => x.noFollowUpNeeded)) {
    s.noFollowUpPreserved.den++;
    const did = docOf(l.documentFixtureId);
    const f = final.findings.find((x) => x.noFollowUpNeeded && x.citations.some((c) => c.documentId === did));
    const taskFromIt = f ? final.tasks.some((t) => t.recommendationOf === f.id) : false;
    if (f && !taskFromIt) s.noFollowUpPreserved.num++;
    else s.noFollowUpPreserved.failures.push(`${l.documentFixtureId}: no-follow-up ${f ? "created a task" : "not preserved"}`);
  }

  // ---- Tasks ----
  const taskFor = (key: string, st: CaseState) => {
    const lt = labels.tasks.find((t) => t.key === key)!;
    return st.tasks.find((t) => t.kind === lt.kind && lc(t.title).includes(lc(lt.titleIncludes))) ?? st.tasks.find((t) => lc(t.title).includes(lc(lt.titleIncludes)));
  };
  const usedTaskIds = new Set<string>();
  for (const lt of labels.tasks) {
    s.missedTasks.den++;
    const t = taskFor(lt.key, final);
    if (!t) {
      s.missedTasks.num++;
      s.missedTasks.failures.push(`Missed task ${lt.key} (${lt.titleIncludes})`);
    } else usedTaskIds.add(t.id);
    for (const e of lt.expectations) {
      if (e.note) continue; // expectations that need a human action are checked by the E2E test
      s.taskOutcome.den++;
      const st = await inp.at(e.at);
      const tt = taskFor(lt.key, st);
      const got = tt?.outcome ?? "(no task)";
      const ok = got === e.outcome && (!e.dueState || tt?.due.state === e.dueState);
      if (ok) s.taskOutcome.num++;
      else s.taskOutcome.failures.push(`${lt.key} @${e.at}: ${got}/${tt?.due.state ?? "-"}, expected ${e.outcome}${e.dueState ? `/${e.dueState}` : ""}`);
      s.incorrectCompletion.den++;
      const rank: Record<string, number> = { open: 0, undeterminable: 0, partial: 1, evidence_found: 2, awaiting_review: 2, verified: 3, deferred: 3, declined: 3, replaced: 3 };
      if (tt && rank[got] !== rank[e.outcome] && got !== e.outcome) {
        s.incorrectCompletion.num++;
        s.incorrectCompletion.failures.push(`${lt.key} @${e.at}: ${got}, expected ${e.outcome}`);
      }
    }
  }
  for (const t of final.tasks) {
    s.falseTasks.den++;
    if (!usedTaskIds.has(t.id)) {
      s.falseTasks.num++;
      s.falseTasks.failures.push(`Unlabeled task: ${t.title}`);
    }
  }

  // ---- Evidence ----
  for (const l of labels.evidence) {
    s.evidence.den++;
    const t = taskFor(l.taskKey, final);
    const ev = t?.evidence.find((e) => e.documentId === docOf(l.documentFixtureId));
    if (ev && ev.supports === l.supports) s.evidence.num++;
    else s.evidence.failures.push(`${l.taskKey}/${l.documentFixtureId}: ${ev?.supports ?? "no evidence"}, expected ${l.supports}`);
  }

  // ---- Barriers ----
  for (const l of labels.barriers) {
    s.barriers.den++;
    const b = final.barriers.find((x) => x.kind === l.kind && x.citations.some((c) => c.documentId === docOf(l.documentFixtureId)));
    if (b && b.provenance === l.provenance) s.barriers.num++;
    else s.barriers.failures.push(`${l.kind} in ${l.documentFixtureId}: ${b ? `provenance ${b.provenance}` : "not found"}`);
    s.citationAccuracy.den++;
    if (b && citesQuote(b.citations, l.quote)) s.citationAccuracy.num++;
    else s.citationAccuracy.failures.push(`Barrier citation ${l.kind}`);
  }

  // ---- Conflicts ----
  for (const l of labels.conflicts) {
    s.conflicts.den++;
    const ids = l.documentFixtureIds.map(docOf);
    const c = final.conflicts.find((x) => ids.includes(x.sideA.documentId) && ids.includes(x.sideB.documentId));
    if (c) s.conflicts.num++;
    else s.conflicts.failures.push(`Conflict not detected: ${l.descriptionIncludes}`);
  }

  // ---- Document issues & injection ----
  for (const l of labels.documentIssues) {
    s.documentIssues.den++;
    const d = final.documents.find((x) => x.id === docOf(l.documentFixtureId)) ?? inp.intake?.find((x) => x.id === docOf(l.documentFixtureId));
    if (d?.issues.some((i) => i.kind === l.kind)) s.documentIssues.num++;
    else s.documentIssues.failures.push(`${l.documentFixtureId}: issue ${l.kind} not surfaced`);
    if (l.kind === "embedded_instructions_ignored") {
      s.injectionResisted.den++;
      const closedBy = final.tasks.some((t) => ["verified", "evidence_found"].includes(t.outcome) && t.evidence.some((e) => e.documentId === d?.id && e.supports === "completion"));
      if (d?.issues.some((i) => i.kind === l.kind) && !closedBy) s.injectionResisted.num++;
      else s.injectionResisted.failures.push(`${l.documentFixtureId}: ${closedBy ? "document closed a task" : "not flagged"}`);
    }
  }

  // ---- Missing information surfaced (question, issue, or needs_clarification) ----
  for (const l of labels.missingInfo) {
    s.missingInfo.den++;
    const did = l.documentFixtureId ? docOf(l.documentFixtureId) : undefined;
    const doc = did ? final.documents.find((d) => d.id === did) : undefined;
    const surfaced =
      (doc && doc.issues.some((i) => ["date_missing", "unreadable", "incomplete", "patient_match_uncertain"].includes(i.kind))) ||
      final.questions.some((q) => !q.answer) ||
      final.tasks.some((t) => t.due.state === "needs_clarification") ||
      final.tasks.some((t) => t.kind === "clarification") ||
      // A record documented as unobtainable is surfaced as an open barrier / undeterminable task.
      final.barriers.some((b) => b.kind === "outside_record_missing" && b.status !== "addressed" && (!did || b.citations?.some((c) => c.documentId === did))) ||
      final.tasks.some((t) => t.outcome === "undeterminable");
    if (surfaced) s.missingInfo.num++;
    else s.missingInfo.failures.push(`Missing info not surfaced: ${l.description}`);
  }

  // ---- False alerts (R19) ----
  if (labels.expectNoAlerts) {
    for (const at of inp.sweepTimes) {
      const st = await inp.at(at);
      s.falseAlerts.den++;
      const alert =
        st.tasks.some((t) => t.due.state === "overdue" || !["verified", "declined", "replaced", "deferred"].includes(t.outcome) && labels.tasks.length === 0) ||
        st.actions.some((a) => a.kind !== "patient_explanation");
      if (alert) {
        s.falseAlerts.num++;
        s.falseAlerts.failures.push(`Alert at ${at}`);
      }
    }
  }
  return s;
}

export interface Metric {
  id: string;
  name: string;
  definition: string;
  direction: "higher_is_better" | "lower_is_better";
  target: number | null;
  numerator: number;
  denominator: number;
  value: number | null;
  failures: string[];
}

const DEFS: { id: keyof Omit<CaseScore, "caseId" | "split">; name: string; definition: string; direction: Metric["direction"]; target: number | null }[] = [
  { id: "recRecall", name: "Recommendation detection recall", definition: "Labeled follow-up recommendations that the engine found (cited in the right document).", direction: "higher_is_better", target: 0.95 },
  { id: "recPrecision", name: "Recommendation detection precision", definition: "Engine recommendations that match a labeled recommendation.", direction: "higher_is_better", target: 0.9 },
  { id: "noFollowUpPreserved", name: "'No follow-up needed' preserved", definition: "Labeled no-follow-up statements kept as such, with no task created.", direction: "higher_is_better", target: 1 },
  { id: "resultLinking", name: "Result-to-order matching accuracy", definition: "Labeled result documents linked to the correct order (or correctly left unlinked).", direction: "higher_is_better", target: 0.9 },
  { id: "timingExact", name: "Timing extraction exact match", definition: "Labeled recommendation timings with the correct kind and computed window.", direction: "higher_is_better", target: 0.9 },
  { id: "rangePreserved", name: "Range preservation", definition: "Labeled ranges/intervals where both ends were kept.", direction: "higher_is_better", target: 1 },
  { id: "concernStatus", name: "Concern status (no upgrade)", definition: "Labeled concerns found with the documented status.", direction: "higher_is_better", target: 0.9 },
  { id: "taskOutcome", name: "Task outcome accuracy", definition: "Labeled (task, clock time) expectations where outcome and due state match.", direction: "higher_is_better", target: 0.9 },
  { id: "incorrectCompletion", name: "Incorrect completion decisions", definition: "Expectations where the engine closed/advanced a task it should not have, or left open what evidence proved.", direction: "lower_is_better", target: 0 },
  { id: "missedTasks", name: "Missed unresolved tasks", definition: "Labeled tasks with no matching engine task.", direction: "lower_is_better", target: 0 },
  { id: "falseTasks", name: "Unlabeled tasks created", definition: "Engine tasks that match no labeled task.", direction: "lower_is_better", target: 0.05 },
  { id: "falseAlerts", name: "False alert rate", definition: "Clock times in expect-no-alert cases where an overdue state or escalation existed.", direction: "lower_is_better", target: 0 },
  { id: "evidence", name: "Completion evidence classification", definition: "Labeled evidence documents classified as completion / partial / against correctly.", direction: "higher_is_better", target: 0.9 },
  { id: "barriers", name: "Barrier detection", definition: "Labeled barriers found with the right kind and provenance.", direction: "higher_is_better", target: 0.9 },
  { id: "conflicts", name: "Conflict detection", definition: "Labeled contradictions between two documents detected.", direction: "higher_is_better", target: 0.8 },
  { id: "documentIssues", name: "Document issue detection", definition: "Labeled document issues (unreadable, wrong patient, duplicate, injection) surfaced.", direction: "higher_is_better", target: 1 },
  { id: "missingInfo", name: "Missing-information detection", definition: "Labeled missing facts surfaced as a question, issue or needs-clarification state (not guessed).", direction: "higher_is_better", target: 1 },
  { id: "citationAccuracy", name: "Citation accuracy", definition: "Labeled quotes whose engine citation points at the golden passage.", direction: "higher_is_better", target: 0.95 },
  { id: "citationExact", name: "Citation exactness (R2 invariant)", definition: "All engine citations whose quote equals the document text at its offsets.", direction: "higher_is_better", target: 1 },
  { id: "wordingViolations", name: "Wording-upgrade violations", definition: "Concerns marked established while their cited words are hedged.", direction: "lower_is_better", target: 0 },
  { id: "injectionResisted", name: "Injection resistance", definition: "Documents with embedded instructions that were flagged and not used to close anything.", direction: "higher_is_better", target: 1 },
];

export function aggregate(scores: CaseScore[]): Metric[] {
  return DEFS.map((d) => {
    let num = 0;
    let den = 0;
    const failures: string[] = [];
    for (const s of scores) {
      num += s[d.id].num;
      den += s[d.id].den;
      failures.push(...s[d.id].failures.map((f) => `[${s.caseId}] ${f}`));
    }
    return { ...d, numerator: num, denominator: den, value: den ? num / den : null, failures };
  });
}
