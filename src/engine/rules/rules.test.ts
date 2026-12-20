import { describe, expect, it } from "vitest";
import type { CaseState, Evidence, Order, Task } from "@/shared/types";
import { bestOrderMatch, examTraits, gateEvidence, scoreResultToOrder } from "./matching";
import { decideOutcome, canVerify } from "./completion";
import { classifyRecommendation, shingleSimilarity, findNearDuplicate } from "./dedupe";
import { decideEscalation } from "./escalation";
import { buildPatientView } from "./patientView";
import { explainTask } from "./worklist";

const cite = (q = "x") => ({ documentId: "doc_1", start: 0, end: q.length, quote: q });
const order = (label: string, extra: Partial<Order> = {}): Order => ({ id: `ord_${label}`, label, concernIds: [], state: "requested", citations: [cite(label)], orderedAt: "2026-03-02", ...extra });
const task = (extra: Partial<Task> = {}): Task => ({
  id: "task_1",
  patientId: "pat_1",
  kind: "follow_up_recommendation",
  title: "Follow-up chest CT in 6-12 months",
  concernIds: [],
  outcome: "open",
  due: { state: "due", timing: { kind: "interval", anchor: "2026-03-09", min: { value: 6, unit: "months" }, max: { value: 12, unit: "months" }, derivation: "" }, why: "" },
  owner: { state: "none" },
  barrierIds: [],
  evidence: [],
  whyInList: "",
  ...extra,
});
const ev = (supports: Evidence["supports"], provenance: Evidence["provenance"] = "documented_fact", documentId = "doc_2"): Evidence => ({ documentId, citations: [cite()], provenance, supports, explanation: supports });
const emptyState = (extra: Partial<CaseState> = {}): CaseState => ({
  patient: { id: "pat_1", name: "Test Patient", dob: "1970-01-01", careTeam: [{ userId: "u1", name: "Dr. A", role: "clinician" }, { userId: "u2", name: "Coord", role: "coordinator" }], caregivers: [] },
  asOf: "2026-09-16",
  summary: [],
  documents: [],
  concerns: [],
  orders: [],
  appointments: [],
  results: [],
  findings: [],
  tasks: [],
  barriers: [],
  conflicts: [],
  actions: [],
  questions: [],
  edges: [],
  aiRuns: [],
  ...extra,
});
const extras = () => ({ reviewQueue: [], reviewResolved: [], suggestedReasons: [], appliedEventIds: [], taskTimeline: {}, resultRecordedAt: {}, patientReports: [], notifications: [], deferredActions: {}, rejectedActions: {}, excludedEvidence: {} });

describe("matching", () => {
  it("reads modality, site and laterality; quadrants are not laterality", () => {
    expect(examTraits("CT chest without contrast")).toMatchObject({ modality: "ct", sites: ["chest"], laterality: null });
    expect(examTraits("US right upper quadrant")).toMatchObject({ modality: "ultrasound", laterality: null });
    expect(examTraits("Diagnostic mammogram, LEFT breast").laterality).toBe("left");
  });
  it("prefers the referenced order number and rejects a different one", () => {
    const ct = order("CT chest without contrast");
    expect(scoreResultToOrder({ text: "CT chest", orderReference: "ORD-88213" }, ct, ["ORD-88213"]).score).toBe(1);
    expect(scoreResultToOrder({ text: "CT chest", orderReference: "ORD-91877" }, ct, ["ORD-88213"]).score).toBeLessThan(0.45);
  });
  it("never auto-links an exam that predates the order, or the wrong modality", () => {
    expect(scoreResultToOrder({ text: "CT chest", examDate: "2026-01-01" }, order("CT chest")).score).toBeLessThan(0.45);
    expect(bestOrderMatch({ text: "MRI liver" }, [order("RUQ ultrasound")])).toBeNull();
  });
  it("treats two equally good orders as ambiguous (proposed, not accepted)", () => {
    const m = bestOrderMatch({ text: "CT chest" }, [order("CT chest a"), order("CT chest b", { id: "ord_b" })]);
    expect(m?.confidence.level).not.toBe("high");
  });
  it("gates completion claims: wrong side, wrong body part, wrong modality, canceled visit, too early", () => {
    const base = { task: task(), state: emptyState(), claimed: "completion" as const, recommendationText: "Recommend diagnostic mammogram of the LEFT breast in 6 months", recommendationDate: "2026-03-01" };
    expect(gateEvidence({ ...base, evidenceText: "Ultrasound RIGHT breast" }).supports).toBe("against");
    expect(gateEvidence({ ...base, recommendationText: "Recommend renal ultrasound in 6 months", evidenceText: "Ultrasound thyroid" }).supports).toBe("against");
    expect(gateEvidence({ ...base, recommendationText: "Recommend follow-up chest CT", evidenceText: "Chest X-ray" }).supports).toBe("against");
    expect(gateEvidence({ ...base, evidenceText: "mammogram left breast", appointment: { id: "a", documentId: "d", status: "canceled", relatedOrderIds: [], citations: [], confidence: { level: "high", sources: [] } } }).supports).toBe("against");
    expect(gateEvidence({ ...base, evidenceText: "mammogram left breast", evidenceDate: "2026-02-01" }).supports).toBe("against");
    expect(gateEvidence({ ...base, evidenceText: "Diagnostic mammogram left breast", evidenceDate: "2026-09-01" }).supports).toBe("completion");
  });
});

describe("completion (R6, R13)", () => {
  it("documented evidence -> evidence_found, never verified without review", () => {
    expect(decideOutcome(task({ evidence: [ev("completion")] })).outcome).toBe("evidence_found");
    expect(canVerify(task({ evidence: [ev("completion")] })).ok).toBe(true);
  });
  it("patient-reported only -> evidence_found at most, and cannot be verified", () => {
    const t = task({ evidence: [ev("completion", "patient_reported")] });
    expect(decideOutcome(t).outcome).toBe("evidence_found");
    expect(canVerify(t).ok).toBe(false);
  });
  it("partial, against, undeterminable", () => {
    expect(decideOutcome(task({ evidence: [ev("partial")] })).outcome).toBe("partial");
    expect(decideOutcome(task({ evidence: [ev("against")] })).outcome).toBe("open");
    expect(decideOutcome(task(), { hasOutsideRecordMissing: true }).outcome).toBe("undeterminable");
  });
  it("documented decisions are never overridden or counted as done", () => {
    for (const o of ["declined", "deferred", "replaced", "verified"] as const)
      expect(decideOutcome(task({ outcome: o, evidence: [ev("completion")] })).outcome).toBe(o);
  });
});

describe("dedupe", () => {
  it("detects near-duplicate documents despite header changes", () => {
    const a = "CT CHEST\nFindings: 6 mm nodule left lower lobe. Recommend CT in 12 months. No effusion.";
    const b = "RECEIVED VIA FAX 05/01\nCT CHEST\nFindings: 6 mm nodule left lower lobe. Recommend CT in 12 months. No effusion.";
    expect(shingleSimilarity(a, b)).toBeGreaterThan(0.7);
    expect(findNearDuplicate(b, [{ id: "d1", text: a }], 0.7)?.id).toBe("d1");
  });
  it("classifies duplicates and copy-forward against existing tasks", () => {
    const f1 = { id: "f1", resultId: "r1", description: "nodule", incidental: true, citations: [], confidence: { level: "high" as const, sources: [] }, recommendation: { text: "Recommend follow-up CT in 6 months.", timing: { kind: "unspecified" as const }, citations: [] } };
    const f2 = { ...f1, id: "f2" };
    const open = emptyState({ findings: [f1], tasks: [task({ recommendationOf: "f1" })] });
    expect(classifyRecommendation(f2, open).kind).toBe("duplicate");
    const closed = emptyState({ findings: [f1], tasks: [task({ recommendationOf: "f1", outcome: "verified" })] });
    expect(classifyRecommendation(f2, closed).kind).toBe("copy_forward");
    expect(classifyRecommendation({ ...f2, recommendation: { ...f1.recommendation, text: "Recommend MRI brain." } }, open).kind).toBe("new");
  });
});

describe("escalation (R18, R19)", () => {
  const overdue = task({ due: { state: "overdue", timing: { kind: "date", date: "2026-01-01", derivation: "" }, why: "" } });
  it("never escalates closed tasks or tasks awaiting verification", () => {
    for (const o of ["verified", "declined", "replaced", "evidence_found"] as const)
      expect(decideEscalation(task({ ...overdue, outcome: o }), emptyState(), extras(), "2026-09-16").option).toBe("none");
  });
  it("escalates the blocker, not the task", () => {
    const s = emptyState({ barriers: [{ id: "b", taskId: "task_1", kind: "transportation", status: "open", provenance: "patient_reported", citations: [] }] });
    expect(decideEscalation(overdue, s, extras(), "2026-09-16").option).toBe("coordination_team");
  });
  it("prefers an agenda item at an upcoming visit", () => {
    const s = emptyState({ appointments: [{ id: "a", documentId: "d", status: "scheduled", scheduledFor: "2026-10-01", relatedOrderIds: [], citations: [], confidence: { level: "high", sources: [] } }] });
    expect(decideEscalation(overdue, s, extras(), "2026-09-16").option).toBe("agenda_item");
  });
  it("asks for ownership before reminding nobody, and never stacks alerts", () => {
    expect(decideEscalation(overdue, emptyState(), extras(), "2026-09-16").option).toBe("ownership_clarification");
    const owned = task({ ...overdue, owner: { state: "acknowledged", name: "Dr. A" } });
    expect(decideEscalation(owned, emptyState(), extras(), "2026-09-16").option).toBe("owner_reminder");
    const x = { ...extras(), notifications: [{ taskId: "task_1", actionId: "a1", at: "2026-09-14", acknowledged: false }] };
    expect(decideEscalation(owned, emptyState(), x, "2026-09-16").option).toBe("none");
    const y = { ...extras(), notifications: [{ taskId: "task_1", actionId: "a1", at: "2026-08-01", acknowledged: false }, { taskId: "task_1", actionId: "a2", at: "2026-08-20", acknowledged: false }] };
    expect(decideEscalation(owned, emptyState(), y, "2026-09-16").option).toBe("supervisor_review");
  });
  it("deferred tasks resurface exactly at reviewAt", () => {
    const d = task({ ...overdue, outcome: "deferred", reviewAt: "2026-10-01", owner: { state: "acknowledged", name: "Dr. A" } });
    expect(decideEscalation(d, emptyState(), extras(), "2026-09-30").option).toBe("none");
    expect(decideEscalation(d, emptyState(), extras(), "2026-10-01").option).not.toBe("none");
  });
});

describe("worklist explanations", () => {
  it("gives every applicable category and a plain reason, no severity score", () => {
    const t = task({ due: { state: "overdue", timing: { kind: "date", date: "2026-01-01", derivation: "" }, why: "" } });
    const s = emptyState({ tasks: [t], barriers: [{ id: "b", taskId: "task_1", kind: "transportation", status: "open", provenance: "patient_reported", citations: [] }] });
    const ex = explainTask(t, s, extras(), "2026-09-16");
    expect(ex.categories).toEqual(expect.arrayContaining(["overdue", "unowned", "blocked"]));
    expect(ex.whyInList).toMatch(/Overdue/);
    expect(ex.whyInList).toMatch(/patient-reported/);
    expect(ex.whyInList).not.toMatch(/score|severity|risk/i);
  });
});

describe("patient view (R17)", () => {
  it("never leaks unapproved AI text or findings", () => {
    const s = emptyState({
      tasks: [task()],
      findings: [{ id: "f", resultId: "r", description: "SECRET nodule", incidental: true, citations: [], confidence: { level: "high", sources: [] } }],
      actions: [
        { id: "a1", taskId: "task_1", kind: "patient_explanation", what: "Unapproved AI draft about SECRET", why: "w", citations: [], performer: "p", needsApproval: true, draft: "SECRET draft", proposedBy: { kind: "ai", step: "prepare_action", model: "m", runId: "r" }, state: "proposed" },
        { id: "a2", taskId: "task_1", kind: "patient_explanation", what: "Coordinator-approved", why: "w", citations: [], performer: "p", needsApproval: true, draft: "SECRET coordinator", proposedBy: { kind: "ai", step: "prepare_action", model: "m", runId: "r" }, state: "approved", decidedBy: { by: { kind: "user", userId: "u2", name: "Coord", role: "coordinator" }, at: "2026-09-01", citations: [] } },
      ],
    });
    const v = JSON.stringify(buildPatientView(s));
    expect(v).not.toMatch(/SECRET/);
    const approved = emptyState({
      ...s,
      actions: [{ ...s.actions[0], id: "a3", state: "approved", what: "Your follow-up scan", draft: "Your care team recommends a follow-up scan.", decidedBy: { by: { kind: "user", userId: "u1", name: "Dr. A", role: "clinician" }, at: "2026-09-01", citations: [] } }],
    });
    const v2 = buildPatientView(approved);
    expect(v2.nextSteps[0].why).toBe("Your care team recommends a follow-up scan.");
    expect(v2.nextSteps[0].timing).toMatch(/Between/);
  });
});
