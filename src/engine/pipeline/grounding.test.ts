import { describe, expect, it } from "vitest";
import { dateAppearsIn, groundLabel, negatedMatch, parseTimingWords, sentenceAround } from "./grounding";

describe("parseTimingWords (re-review #5)", () => {
  const ok: [string, unknown][] = [
    ["in 6-12 months", { min: { value: 6, unit: "months" }, max: { value: 12, unit: "months" } }],
    ["6 to 12 months", { min: { value: 6, unit: "months" }, max: { value: 12, unit: "months" } }],
    ["within 3-6 mo", { min: { value: 3, unit: "months" }, max: { value: 6, unit: "months" } }],
    ["12-month", { min: { value: 12, unit: "months" } }],
    ["in 3 months' time", { min: { value: 3, unit: "months" } }],
    ["in one year", { min: { value: 1, unit: "years" } }],
    ["in a year", { min: { value: 1, unit: "years" } }],
    ["annually", { min: { value: 12, unit: "months" } }],
    ["in twenty-four months", { min: { value: 24, unit: "months" } }],
    ["in 6 months to 1 year", { min: { value: 6, unit: "months" }, max: { value: 1, unit: "years" } }],
    ["in 6 weeks to 3 months", { min: { value: 6, unit: "weeks" }, max: { value: 3, unit: "months" } }],
  ];
  for (const [w, want] of ok) it(`parses "${w}"`, () => expect(parseTimingWords(w)).toEqual(want));
  for (const w of ["in 3 more days", "beyond 8 more weeks", "at 3, 6 and 12 months", "in 6/12 months", "by end of year", "3 months and again at 12 months"])
    it(`refuses ambiguous "${w}"`, () => expect(parseTimingWords(w)).toBeNull());
});

describe("dateAppearsIn (re-review #6)", () => {
  it("accepts real formats", () => {
    for (const s of ["March 9, 2026", "Mar. 9th, 2026", "09-Mar-2026", "9 March 2026", "3/9/26", "03/09/2026", "2026-03-09", "2026-3-9"])
      expect(dateAppearsIn("2026-03-09", s), s).toBe(true);
  });
  it("rejects month names inside other words and detached days", () => {
    expect(dateAppearsIn("2026-05-15", "Lesion may represent hemangioma, 15 mm. Signed 2026.")).toBe(false);
    expect(dateAppearsIn("2026-10-03", "Discussed with doctor. 3 views. 2026")).toBe(false);
    expect(dateAppearsIn("2026-03-19", "March 9, 2026 at 19:00")).toBe(false);
    expect(dateAppearsIn("2026-12-01", "decreased 1 cm in 2026")).toBe(false);
  });
});

describe("sentenceAround (re-review #14)", () => {
  it("does not split on decimals or abbreviations", () => {
    const t = "Findings: 1.6 cm lesion seen by Dr. Brandt. Recommend MRI in approx. 3 months. Next.";
    const i = t.indexOf("1.6");
    expect(sentenceAround(t, i, i + 3).text).toBe("Findings: 1.6 cm lesion seen by Dr. Brandt.");
    const j = t.indexOf("3 months");
    expect(sentenceAround(t, j, j + 8).text).toBe("Recommend MRI in approx. 3 months.");
  });
});

describe("groundLabel (re-review #17)", () => {
  it("understands common abbreviations and plurals", () => {
    expect(groundLabel("Rule out cholelithiasis", "RUQ pain - r/o cholelithiasis.", "x").grounded).toBe(true);
    expect(groundLabel("Right upper quadrant ultrasound", "Plan: RUQ ultrasound.", "x").grounded).toBe(true);
    expect(groundLabel("Orthopedic surgery", "Department: Orthopedics surgery", "x").grounded).toBe(true);
    expect(groundLabel("Malignant tumor", "8 mm nodule", "8 mm nodule").text).toBe("8 mm nodule");
  });
});

describe("negatedMatch (re-review #12)", () => {
  it("sees negation before a decision word", () => {
    expect(negatedMatch(/declin\w*/i, "Patient did not decline the colonoscopy.")).toBe(true);
    expect(negatedMatch(/declin\w*/i, "Patient declines colonoscopy after discussion.")).toBe(false);
  });
});
