import { describe, expect, it } from "vitest";
import { plainExplanation } from "./labels";

describe("AI explanations shown in plain words", () => {
  it("drops engine labels and says what they mean", () => {
    const t = "The MRI was performed on 10/12/2026 and evaluated the same lesion. The radiologist states no further imaging is needed, but this is the performing radiologist's report, so it is marked satisfies rather than clinician_reviewed_complete.";
    const out = plainExplanation(t);
    expect(out).not.toMatch(/_|marked satisfies/);
    expect(out).toMatch(/performed on 10\/12\/2026/);
    expect(out).toMatch(/A clinician still needs to review it\./);
  });
  it("leaves ordinary explanations alone", () => {
    expect(plainExplanation("Different modality and body site.")).toBe("Different modality and body site.");
  });
});
