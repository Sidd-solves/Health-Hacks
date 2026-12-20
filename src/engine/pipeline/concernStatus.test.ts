import { describe, expect, it } from "vitest";
import { problemBlock, ruleStatus, locateConcern } from "./concernStatus";

const rule = (block: string, linked = false) => ruleStatus(block, linked)?.status ?? "judge";

describe("concern status rulebook (from real note wording)", () => {
  it("R1 secondhand / unseen -> unclear", () => {
    expect(rule("Possible incidental pancreatic finding on outside imaging (details unknown).")).toBe("unclear");
    expect(rule("She recalls being told there was a little something on the pancreas.")).toBe("unclear");
  });
  it("R2 ruled out / resolved -> not_pursued", () => {
    expect(rule("CT negative for pneumonia, cough improving.")).toBe("not_pursued");
    expect(rule("RUQ symptoms resolved on low-fat diet.")).toBe("not_pursued");
  });
  it("R3 workup words -> investigating, even next to a hedge", () => {
    expect(rule("RUQ pain - r/o cholelithiasis.")).toBe("investigating");
    expect(rule("Fatigue - most likely shift-work sleep disruption; rule out thyroid/metabolic cause.")).toBe("investigating");
    expect(rule("Will evaluate for community-acquired pneumonia.")).toBe("investigating");
  });
  it("R4 hedged impression -> suspected, even with a test ordered", () => {
    expect(rule("Exertional chest tightness - c/w stable angina, intermediate-high pretest probability.", true)).toBe("suspected");
    expect(rule("Right shoulder pain - suspect rotator cuff tendinopathy.", true)).toBe("suspected");
    expect(rule("Concerning for primary lung malignancy until proven otherwise.", true)).toBe("suspected");
  });
  it("R5 stated as fact -> established; never from a negated phrase", () => {
    expect(rule("HTN - controlled, continue lisinopril 10 mg.")).toBe("established");
    expect(rule("1. Acute bronchitis, improving.")).toBe("established");
    expect(rule("Leukocytosis - mild, likely reactive.")).toBe("suspected");
    expect(rule("Patient was never diagnosed with lung cancer.")).not.toBe("established");
  });
  it("R6 a finding with a test ordered to answer it -> investigating", () => {
    expect(rule("# Thyroid nodule, R lobe, palpable - new\n  - US thyroid / soft tissue neck", true)).toBe("investigating");
  });
  it("a ruled-out phrase about ANOTHER problem on the same line does not rule this one out", () => {
    expect(ruleStatus("Acute bronchitis, improving. CT negative for pneumonia, cough improving.", false, "Acute bronchitis")?.status).not.toBe("not_pursued");
    expect(ruleStatus("Benign hemangioma confirmed; radiology recommends no further imaging. RUQ symptoms resolved on low-fat diet.", false, "Benign hemangioma confirmed")?.status).toBe("established");
    expect(ruleStatus("CT negative for pneumonia, cough improving.", false, "Evaluate for community-acquired pneumonia")?.status).toBe("not_pursued");
  });
  it("leaves genuinely unclear blocks to the AI judge", () => {
    expect(rule("Fatigue.")).toBe("judge");
  });
  it("problem blocks stop at the next problem (numbered or #)", () => {
    const t = "A/P:\n# Thyroid nodule - new\n  - US thyroid\n# Palpitations - likely caffeine.";
    const at = locateConcern(t, "Thyroid nodule - new");
    expect(problemBlock(t, at, at + 20)).not.toMatch(/likely caffeine/);
  });
  it("prefers the assessment mention over an earlier one", () => {
    const t = "CC: Exertional chest tightness\n\nA/P:\n1. Exertional chest tightness - c/w stable angina";
    expect(locateConcern(t, "Exertional chest tightness")).toBeGreaterThan(t.indexOf("A/P"));
  });
});

describe("an uncertain CAUSE is not an uncertain condition", () => {
  it("'Anemia, likely from bleeding' documents the anemia", () => {
    expect(ruleStatus("2. Iron deficiency anemia, likely from heavy menstrual bleeding.\n   Start ferrous sulfate 325 mg PO daily w/ vit C.\n   Celiac panel (tTG-IgA) to evaluate for malabsorption.\n   Recheck CBC and ferritin in 3 months.", true, "Iron deficiency anemia")?.status).toBe("established");
    expect(rule("Anemia, likely from bleeding.")).toBe("established");
  });
  it("'Possible anemia' and 'Evaluate for anemia' stay uncertain, and differ", () => {
    expect(rule("Possible anemia.")).toBe("suspected");
    expect(rule("Evaluate for anemia.")).toBe("investigating");
    expect(rule("Leukocytosis - mild, likely reactive.")).toBe("suspected");
  });
  it("the wording guard allows 'established' only when the hedge is about the cause", async () => {
    const { checkConcernStatus } = await import("./wording");
    expect(checkConcernStatus("Iron deficiency anemia, likely from heavy menstrual bleeding.", "established").ok).toBe(true);
    expect(checkConcernStatus("Possible iron deficiency anemia.", "established").ok).toBe(false);
  });
});

describe("one condition across records", () => {
  it("hedged and plain mentions of the same condition share a key; different conditions do not", async () => {
    const { coreKey } = await import("./steps/extractConcerns");
    expect(coreKey("Possible iron deficiency anemia")).toBe(coreKey("Iron deficiency anemia"));
    expect(coreKey("Evaluate for community-acquired pneumonia")).toBe(coreKey("Community-acquired pneumonia"));
    expect(coreKey("Iron deficiency anemia")).not.toBe(coreKey("Evaluate for malabsorption"));
    expect(coreKey("Fatigue")).toBe(""); // a bare symptom word never merges
  });
});
