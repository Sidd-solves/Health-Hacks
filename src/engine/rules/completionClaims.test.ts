import { describe, expect, it } from "vitest";
import type { Appointment, CaseState, Document } from "@/shared/types";
import { completionClaimConflicts, mentionsDay } from "./conflicts";

const doc = (id: string, text: string): Document => ({ id, text, title: id, type: "visit_note", status: "ready", issues: [], fictional: true } as unknown as Document);
const appt = (documentId: string, quote: string, status: Appointment["status"], department: string): Appointment => ({
  id: `a_${documentId}`, documentId, scheduledFor: "2026-06-02T09:30:00.000Z", status, department, relatedOrderIds: [], citations: [{ documentId, start: 0, end: quote.length, quote }], confidence: { level: "high", sources: [] },
});
const state = (docs: Document[], appts: Appointment[]) => ({ documents: docs, appointments: appts } as unknown as CaseState);

describe("a completion claim against the clinic's own record", () => {
  const derm = doc("d2", "Status: CANCELED. Not rescheduled.");
  const a = appt("d2", "Status: CANCELED. Not rescheduled.", "canceled", "Dermatology");
  it("'Referral to dermatology completed 6/2' vs dermatology canceled on 6/2 -> conflict quoting both", () => {
    const c = completionClaimConflicts(state([derm, doc("d3", "Appt was scheduled for 6/2. Referral to dermatology completed 6/2. Status changed to CLOSED.")], [a]));
    expect(c).toHaveLength(1);
    expect(c[0].sideB.citation.quote + c[0].sideA.citation.quote).toMatch(/completed 6\/2/);
  });
  it("a different day, a different service, or 'scheduled' is not a conflict", () => {
    expect(completionClaimConflicts(state([derm, doc("d3", "Dermatology referral completed 6/16.")], [a]))).toHaveLength(0);
    expect(completionClaimConflicts(state([derm, doc("d3", "Ophthalmology exam completed 6/2.")], [a]))).toHaveLength(0);
    expect(completionClaimConflicts(state([derm, doc("d3", "Dermatology appointment scheduled for 6/2.")], [a]))).toHaveLength(0);
  });
  it("reads dates the way notes write them", () => {
    expect(mentionsDay("seen 6/2", "2026-06-02")).toBe(true);
    expect(mentionsDay("on 06/02/2026", "2026-06-02")).toBe(true);
    expect(mentionsDay("on June 2", "2026-06-02")).toBe(true);
    expect(mentionsDay("on June 21", "2026-06-02")).toBe(false);
    expect(mentionsDay("on 6/2/2025", "2026-06-02")).toBe(false);
  });
});

import { sameSubject } from "./conflicts";
describe("a model-reported disagreement must be about the same thing", () => {
  it("keeps real contradictions", () => {
    expect(sameSubject("A1c drawn 4/2 was 6.2 %, at goal.", "Hemoglobin A1c   9.4 %   H")).toBe(true);
    expect(sameSubject("Mammogram 2/10 showed a 12 mm mass in the RIGHT breast.", "Findings: 12 mm irregular mass, LEFT breast, 2 o'clock.")).toBe(true);
    expect(sameSubject("simple R ovarian cyst 2.8 cm", "CORRECTION: the 2.8 cm cystic lesion is in the LEFT ovary, not the right")).toBe(true);
  });
  it("drops look-alikes: different findings, sides of different organs, section headers", () => {
    expect(sameSubject("No follow-up imaging is needed.", "9 mm solid nodule, right upper lobe. Recommend follow-up chest CT in 12 months.")).toBe(false);
    expect(sameSubject("COMPARISON: None.", "2.4 cm minimally complex left renal cyst (Bosniak IIF).")).toBe(false);
    expect(sameSubject("Imaging of the right side only. No abnormality on the right. No follow-up needed.", "1.2 cm TI-RADS 4 nodule, left thyroid lobe.")).toBe(false);
  });
});

import { lateralityConflicts, valueConflicts } from "./conflicts";
const d2 = (id: string, type: string, text: string, occurredAt?: string): Document => ({ id, text, title: id, type, status: "ready", issues: [], fictional: true, occurredAt } as unknown as Document);
describe("numbers and sides copied wrong", () => {
  it("a note's A1c that the same-day lab contradicts is a conflict; a matching one is not", () => {
    const lab = d2("lab", "lab_report", "Collected: 04/02/2026\nHemoglobin A1c   9.4 %   H   (4.0-5.6)", "2026-04-02");
    expect(valueConflicts(state([lab, d2("n", "visit_note", "Type 2 diabetes. A1c drawn 4/2 was 6.2 %, at goal.")], []))).toHaveLength(1);
    expect(valueConflicts(state([lab, d2("n", "visit_note", "Type 2 diabetes. A1c on 4/2 was 9.4 %, above goal.")], []))).toHaveLength(0);
    expect(valueConflicts(state([lab, d2("n", "visit_note", "A1c 6.2 % in January.")], []))).toHaveLength(0); // a different draw
  });
  it("the same finding on opposite sides is a conflict; a different finding is not", () => {
    const rep = d2("r", "imaging_report", "Findings: 12 mm irregular mass, LEFT breast, 2 o'clock. Right breast: no suspicious findings.");
    expect(lateralityConflicts(state([rep, d2("n", "visit_note", "Mammogram 2/10 showed a 12 mm mass in the RIGHT breast. Plan biopsy.")], []))).toHaveLength(1);
    expect(lateralityConflicts(state([rep, d2("n", "visit_note", "Mammogram 2/10 showed a 12 mm mass in the LEFT breast.")], []))).toHaveLength(0);
    expect(lateralityConflicts(state([rep, d2("n", "visit_note", "5 mm cyst in the right kidney.")], []))).toHaveLength(0);
  });
});
