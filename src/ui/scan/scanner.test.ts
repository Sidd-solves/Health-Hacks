import { describe, expect, it } from "vitest";
import { generateCohort, type ScanPatient } from "./cohort";
import { isOpen, scanPatient, selfCheck, summarize } from "./scanner";

const TODAY = "2026-10-21";

describe("Lost Patients scan", () => {
  it("is deterministic for the same size and seed", () => {
    expect(JSON.stringify(generateCohort(50, TODAY))).toBe(JSON.stringify(generateCohort(50, TODAY)));
  });

  it("matches the generator's intent on a 1,000-patient cohort", () => {
    const pts = generateCohort(1000, TODAY);
    const finds = pts.flatMap((p) => scanPatient(p, TODAY));
    const c = selfCheck(pts, finds);
    expect(c.misses).toEqual([]);
    expect(c.right).toBe(c.total);
  });

  it("does not flag a report that says no follow-up is needed", () => {
    const p: ScanPatient = { id: "x", name: "X", age: 50, source: "generated", docs: [{ id: "d", type: "imaging_report", title: "CT", date: "2025-01-01", text: "IMPRESSION: 4 mm nodule; per guidelines no follow-up CT is needed." }] };
    const f = scanPatient(p, TODAY);
    expect(f).toHaveLength(1);
    expect(f[0].status).toBe("not_needed");
  });

  it("an unrelated later visit does not close the follow-up", () => {
    const p: ScanPatient = {
      id: "y",
      name: "Y",
      age: 60,
      source: "generated",
      docs: [
        { id: "a", type: "imaging_report", title: "CT chest", date: "2025-01-01", text: "IMPRESSION: Nodule. Recommend follow-up chest CT in 6-12 months." },
        { id: "b", type: "appointment", title: "Appointment", date: "2025-06-01", text: "APPOINTMENT: attended. Orthopedics visit for knee pain." },
      ],
    };
    const [f] = scanPatient(p, TODAY);
    expect(isOpen(f)).toBe(true);
    expect(f.status).toBe("overdue");
    expect(f.falseCompletion?.quote.text).toMatch(/knee/);
    expect(p.docs[0].text.slice(f.quote.start, f.quote.end)).toBe(f.quote.text);
  });

  it("a later CT of a different body part is not proof", () => {
    const p: ScanPatient = {
      id: "z",
      name: "Z",
      age: 60,
      source: "generated",
      docs: [
        { id: "a", type: "imaging_report", title: "CT chest", date: "2025-01-01", text: "Recommend follow-up chest CT in 6 months." },
        { id: "b", type: "imaging_report", title: "CT head", date: "2025-05-01", text: "EXAM: CT HEAD. No acute findings." },
      ],
    };
    expect(scanPatient(p, TODAY)[0].status).toBe("overdue");
  });

  it("summary counts add up", () => {
    const pts = generateCohort(300, TODAY);
    const finds = pts.flatMap((p) => scanPatient(p, TODAY));
    const s = summarize(pts, finds);
    expect(s.closed + s.open + s.notDue).toBe(s.recommendations);
    expect(s.overYear).toBeLessThanOrEqual(s.overdue);
  });

  const pt = (docs: ScanPatient["docs"]): ScanPatient => ({ id: "p", name: "P", age: 60, source: "demo", docs });
  const rec = { id: "a", type: "imaging_report" as const, title: "Report", date: "2025-01-01" };

  it("a note saying the test was NOT ordered is not proof", () => {
    const f = scanPatient(pt([{ ...rec, text: "Recommend MRI of the liver in 3 months." }, { id: "b", type: "visit_note", title: "Discharge", date: "2025-02-01", text: "We have not ordered an MRI of the liver from our side." }]), TODAY);
    expect(f[0].status).toBe("overdue");
  });

  it("the other side of the body is not proof", () => {
    const f = scanPatient(pt([{ ...rec, text: "Recommend follow-up left breast ultrasound in 6 months." }, { id: "b", type: "imaging_report", title: "US", date: "2025-07-01", text: "EXAM: ULTRASOUND RIGHT BREAST, TARGETED. Benign." }]), TODAY);
    expect(f[0].status).toBe("overdue");
  });

  it("'recommends no further imaging' is not a recommendation", () => {
    expect(scanPatient(pt([{ ...rec, text: "Radiology recommends no further imaging." }]), TODAY).every((f) => f.status === "not_needed")).toBe(true);
  });

  it("reads 'Repeat X in N' and 'Follow-up imaging' phrasings", () => {
    expect(scanPatient(pt([{ ...rec, text: "Repeat echocardiogram in 12 months to reassess." }]), TODAY)[0].test).toMatch(/Echo/);
    expect(scanPatient(pt([{ ...rec, text: "Follow-up imaging to ensure resolution." }]), TODAY)).toHaveLength(1);
  });

  it("a two-part recommendation needs proof of both parts", () => {
    const f = scanPatient(pt([{ ...rec, text: "Recommend follow-up CT chest and pulmonary function tests in 3 months." }, { id: "b", type: "imaging_report", title: "CT chest", date: "2025-04-10", text: "EXAM: CT CHEST. Stable." }]), TODAY);
    expect(f[0].status).toBe("overdue");
    expect(f[0].why.join()).toMatch(/part/);
  });

  it("a documented decline closes it as a decision, not as done", () => {
    const f = scanPatient(pt([{ ...rec, text: "Repeat colonoscopy in 1 year." }, { id: "b", type: "visit_note", title: "GI note", date: "2025-06-01", text: "Patient declined repeat colonoscopy after discussion." }]), TODAY);
    expect(f[0].status).toBe("declined");
  });
});
