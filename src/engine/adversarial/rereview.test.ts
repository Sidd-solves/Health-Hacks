/**
 * Regression tests for the second review round (findings on the first round's fixes).
 */
import { describe, expect, it } from "vitest";
import type { CaseEvent, Patient } from "@/shared/types";
import { appointmentStatusFromWords, orderKey } from "../pipeline/steps/extractConcerns";
import { BARRIER_WORDS } from "../pipeline/steps/findBarriers";
import { examTraits, gateEvidence, orderNumberNear, orderNumbersIn, scoreResultToOrder, bestOrderMatch } from "../rules/matching";
import { statesNoFollowUp } from "../pipeline/wording";
import { PostCheck } from "../pipeline/steps/common";
import { buildEvent } from "../events/append";
import { project } from "../projector/project";
import type { StoredEvent } from "../db/store";

describe("#1 appointment status is read from the words, future/negative aware", () => {
  const cases: [string, string][] = [
    ["Status: Scheduled - patient to be seen by Dr. Patel", "scheduled"],
    ["Status: Will be seen 5/20", "scheduled"],
    ["Not yet seen", "scheduled"],
    ["Status: Left without being seen", "no_show"],
    ["Status: Scheduled (pre-registration completed)", "scheduled"],
    ["Status: Scheduled; reminder call completed", "scheduled"],
    ["Status: Attended (checked in 10:22, checked out 11:15)", "attended"],
    ["Status: Checked-in", "attended"],
    ["Status: Kept", "attended"],
    ["Appointment canceled by clinic, not rescheduled", "canceled"],
    ["Patient did not show", "no_show"],
    ["Visit completed.", "attended"],
  ];
  for (const [t, want] of cases) it(`"${t}" -> ${want}`, () => expect(appointmentStatusFromWords(t)).toBe(want));
});

describe("#2 quotes are located inside the expected sentence first", () => {
  it("timing words in the Impression are found in the Impression, not the Findings", () => {
    const text = "Findings: lesion. Recommend MRI liver in 3 months for confirmation.\nImpression: MRI liver in 3 months recommended for confirmation.";
    const pc = new PostCheck([{ id: "d", text } as never]);
    const recStart = text.indexOf("Impression");
    const c = pc.cite("in 3 months", "d", { exactOnly: true, within: { start: recStart, end: text.length } })!;
    expect(c.start).toBeGreaterThan(recStart);
    expect(text.slice(c.start, c.end)).toBe("in 3 months");
  });
});

describe("#3 order identity and order numbers", () => {
  it("the same exam worded differently is one order; different labs stay separate", () => {
    expect(orderKey("Chest CT without contrast")).toBe(orderKey("CT CHEST WITHOUT CONTRAST"));
    expect(orderKey("TSH")).not.toBe(orderKey("Lipid panel"));
  });
  it("an MRN is never an order number", () => {
    expect(orderNumbersIn("Patient: Rosa Delgado MRN: FIC-204417")).toEqual([]);
    expect(orderNumbersIn("Order #ORD-88213")).toEqual(["ORD-88213"]);
    expect(orderNumbersIn("Accession: ACC1234567")).toContain("ACC1234567");
  });
  it("an order documented only in a note is not penalized for a report's accession number", () => {
    const o = { id: "o", label: "CT chest without contrast", concernIds: [], state: "requested" as const, citations: [], orderedAt: "2026-03-02" };
    const s = scoreResultToOrder({ text: "CT chest", orderReference: "ACC1234567", examDate: "2026-03-09" }, o, []);
    expect(s.score).toBeGreaterThan(0.7);
    expect(bestOrderMatch({ text: "CT chest", orderReference: "ACC1234567", examDate: "2026-03-09" }, [o])?.confidence.level).toBe("high");
  });
  it("the order number nearest the order's own line is used", () => {
    const t = "Order #ORD-1111\nTest: CT CHEST\n\nOrder #ORD-2222\nTest: CBC";
    const i = t.indexOf("Test: CBC");
    expect(orderNumberNear(t, { start: i, end: i + 9 })).toBe("ORD-2222");
  });
});

describe("#4 'Mr.' is not MRI and 'us' is not ultrasound", () => {
  it("reads exam types case-sensitively where words collide", () => {
    expect(examTraits("Discussed results with Mr. Okafor by phone.").modality).toBeNull();
    expect(examTraits("Please call us to schedule.").modality).toBeNull();
    expect(examTraits("US abdomen RUQ").modality).toBe("ultrasound");
    expect(examTraits("MRI liver with contrast").modality).toBe("mri");
  });
  it("a clinic visit mentioning Mr. X is not completion of an MRI", () => {
    const g = gateEvidence({
      task: {} as never,
      state: {} as never,
      claimed: "completion",
      evidenceText: "Clinic visit: Mr. Okafor seen for liver lesion follow-up",
      recommendationText: "Recommend MRI liver with contrast in 3 months for confirmation.",
      recommendationDate: "2026-04-06",
    });
    expect(g.supports).toBe("against");
  });
});

describe("#11 realistic barrier wording", () => {
  const cases: [string, string][] = [
    ["transportation", "My son works and can't take me."],
    ["transportation", "I don't have a way to get to the imaging center."],
    ["transportation", "It's too far away."],
    ["financial", "It's too pricey for me right now."],
    ["insurance", "My plan won't cover it."],
    ["no_appointment", "The earliest they can see me is in March."],
    ["no_appointment", "They are fully booked."],
    ["cant_contact_clinic", "I call and nobody picks up."],
    ["cant_contact_clinic", "I never heard back."],
    ["language", "Mi mamá solo habla español."],
    ["patient_preference", "I'd rather wait and see."],
    ["referral_not_received", "They said there is no referral on file."],
    ["outside_record_missing", "The other hospital hasn't sent the images."],
  ];
  for (const [kind, t] of cases) it(`${kind}: "${t}"`, () => expect(BARRIER_WORDS[kind].test(t)).toBe(true));
  it("a name line states no barrier", () => expect(BARRIER_WORDS.language.test("Patient: Rosa Delgado")).toBe(false));
});

describe("#15 more 'no follow-up needed' phrasings", () => {
  for (const t of ["Follow-up imaging is not needed.", "No additional imaging is recommended.", "Does not require further imaging.", "No dedicated follow-up is recommended."])
    it(t, () => expect(statesNoFollowUp(t)).toBe(true));
  it("a real recommendation is not misread", () => expect(statesNoFollowUp("Recommend follow-up imaging in 6 months.")).toBe(false));
});

describe("#7/#8 projector: human edits and rejections stick", () => {
  const patient: Patient = { id: "pat_x", name: "X Y", dob: "1970-01-01", careTeam: [], caregivers: [] };
  let seq = 0;
  const ev = (e: Parameters<typeof buildEvent>[0], at: string): StoredEvent => ({ ...(buildEvent(e, at) as CaseEvent), seq: ++seq });
  const sys = { kind: "system" as const, rule: "t" };
  const user = { kind: "user" as const, userId: "u", name: "Dr. A", role: "clinician" as const };
  const decision = { by: user, at: "2026-01-02", citations: [] };
  const task = {
    id: "task_1",
    patientId: "pat_x",
    kind: "missing_result" as const,
    title: "t",
    orderId: "ord_1",
    concernIds: [],
    outcome: "open" as const,
    due: { state: "none" as const, timing: { kind: "unspecified" as const }, why: "" },
    owner: { state: "none" as const },
    barrierIds: [],
    evidence: [],
    whyInList: "",
  };

  it("a later barrier update wins over an older correction of the same field", () => {
    const barrier = { id: "bar_1", taskId: "task_1", kind: "transportation" as const, status: "open" as const, provenance: "patient_reported" as const, citations: [] };
    const events = [
      ev({ patientId: "pat_x", type: "task.created", actor: sys, payload: { task } }, "2026-01-01"),
      ev({ patientId: "pat_x", type: "barrier.recorded", actor: sys, payload: { barrier } }, "2026-01-01"),
      ev({ patientId: "pat_x", type: "extraction.corrected", actor: user, payload: { targetId: "bar_1", field: "status", value: "investigating", decision } }, "2026-01-02"),
      ev({ patientId: "pat_x", type: "barrier.updated", actor: user, payload: { barrierId: "bar_1", patch: { status: "addressed" } } }, "2026-01-03"),
    ];
    const { state } = project({ patient, events, runs: [], asOf: "2026-01-04" });
    expect(state.barriers[0].status).toBe("addressed");
  });

  it("rejecting a result->order link unlinks the result", () => {
    const result = { id: "res_1", orderId: "ord_1", documentId: "doc_1", summary: "s", summaryCitations: [] };
    const edge = { id: "edge_1", from: "res_1", to: "ord_1", kind: "result_of" as const, citations: [], confidence: { level: "medium" as const, sources: [] }, status: "proposed" as const };
    const events = [
      ev({ patientId: "pat_x", type: "extraction.completed", actor: sys, payload: { runId: "run_1", step: "contextualize_result", documentIds: ["doc_1"], facts: { results: [result] }, rejected: [], reviewQueue: [] } }, "2026-01-01"),
      ev({ patientId: "pat_x", type: "edge.proposed", actor: sys, payload: { edge } }, "2026-01-01"),
      ev({ patientId: "pat_x", type: "edge.rejected", actor: user, payload: { edgeId: "edge_1", decision } }, "2026-01-02"),
    ];
    const { state } = project({ patient, events, runs: [], asOf: "2026-01-03" });
    expect(state.results[0].orderId).toBeNull();
  });

  it("a reopen records the rejected evidence so rules cannot silently re-add it", () => {
    const withEv = { ...task, evidence: [{ documentId: "doc_9", citations: [], provenance: "documented_fact" as const, supports: "completion" as const, explanation: "e" }] };
    const events = [
      ev({ patientId: "pat_x", type: "task.created", actor: sys, payload: { task: withEv } }, "2026-01-01"),
      ev({ patientId: "pat_x", type: "task.reopened", actor: user, payload: { taskId: "task_1", reason: "not the right exam" } }, "2026-01-02"),
    ];
    const { state, extras } = project({ patient, events, runs: [], asOf: "2026-01-03" });
    expect(state.tasks[0].evidence).toHaveLength(0);
    expect(extras.excludedEvidence.task_1).toEqual(["doc_9"]);
  });

  it("a run that never finished is shown as failed after 15 real minutes, whatever the demo clock says", () => {
    const run = { id: "run_1", patientId: "pat_x", step: "find_incidental" as const, model: "m", promptVersion: "v", trigger: "t", status: "running" as const, startedAt: "2026-09-16T15:00:00.000Z", wallStartedAt: "2026-11-24T10:00:00.000Z", inputDocumentIds: [], output: null, needsHumanReview: false };
    const fresh = project({ patient, events: [], runs: [run], asOf: "2026-09-16T15:00:00.000Z", wallNow: "2026-11-24T10:05:00.000Z" });
    expect(fresh.state.aiRuns[0].status).toBe("running");
    const stale = project({ patient, events: [], runs: [run], asOf: "2026-09-16T15:00:00.000Z", wallNow: "2026-11-24T10:30:00.000Z" });
    expect(stale.state.aiRuns[0].status).toBe("failed");
  });
});
