import { describe, expect, it } from "vitest";
import { evaluateTiming } from "./timing";

describe("'within N' is a deadline, not a start date", () => {
  const t = { kind: "interval" as const, anchor: "2026-10-01", anchorDescription: "the thyroid ultrasound", min: { value: 0, unit: "weeks" as const }, max: { value: 4, unit: "weeks" as const }, derivation: 'Report says "within 4 weeks".' };
  it("is due right away and overdue after the deadline", () => {
    const now = evaluateTiming(t, "2026-10-10");
    expect(now.dueState).toBe("due");
    expect(now.derivation).toMatch(/within 4 weeks/);
    expect(evaluateTiming(t, "2026-11-20").dueState).toBe("overdue");
  });
});
