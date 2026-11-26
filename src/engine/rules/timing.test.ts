import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { addDuration, evaluateTiming, formatDate, isDueSoon, toDate } from "./timing";

describe("addDuration", () => {
  it("adds months with end-of-month clamping", () => {
    expect(addDuration("2026-01-31", { value: 1, unit: "months" })).toBe("2026-02-28");
    expect(addDuration("2028-01-31", { value: 1, unit: "months" })).toBe("2028-02-29"); // leap year
    expect(addDuration("2026-03-09", { value: 6, unit: "months" })).toBe("2026-09-09");
    expect(addDuration("2026-03-09", { value: 12, unit: "months" })).toBe("2027-03-09");
    expect(addDuration("2026-08-31", { value: 6, unit: "months" })).toBe("2027-02-28");
  });
  it("adds weeks, days and years", () => {
    expect(addDuration("2026-12-25", { value: 2, unit: "weeks" })).toBe("2027-01-08");
    expect(addDuration("2026-02-28", { value: 1, unit: "days" })).toBe("2026-03-01");
    expect(addDuration("2028-02-29", { value: 1, unit: "years" })).toBe("2029-02-28");
  });
  it("uses the UTC calendar date of a timestamp anchor", () => {
    expect(addDuration("2026-03-09T23:30:00-05:00", { value: 1, unit: "days" })).toBe("2026-03-11");
    expect(toDate("2026-03-09T23:30:00-05:00")).toBe("2026-03-10");
  });
});

describe("evaluateTiming", () => {
  const rosa = {
    kind: "interval" as const,
    anchor: "2026-03-09",
    anchorDescription: "the CT",
    min: { value: 6, unit: "months" as const },
    max: { value: 12, unit: "months" as const },
    derivation: "",
  };

  it("derives the Rosa window in plain words and keeps both ends", () => {
    const ev = evaluateTiming(rosa, "2026-05-20");
    expect(ev.windowStart).toBe("2026-09-09");
    expect(ev.windowEnd).toBe("2027-03-09");
    expect(ev.derivation).toBe("6–12 months after the CT on Mar 9, 2026 = Sep 9, 2026 to Mar 9, 2027.");
    expect(ev.dueState).toBe("upcoming");
  });

  it("moves upcoming -> due -> overdue across the window edges", () => {
    expect(evaluateTiming(rosa, "2026-09-08").dueState).toBe("upcoming");
    expect(evaluateTiming(rosa, "2026-09-09").dueState).toBe("due");
    expect(evaluateTiming(rosa, "2027-03-09").dueState).toBe("due");
    expect(evaluateTiming(rosa, "2027-03-10").dueState).toBe("overdue");
  });

  it("gives a single target date an administrative grace period, stated in the reason", () => {
    const t = { kind: "interval" as const, anchor: "2026-04-06", min: { value: 3, unit: "months" as const }, derivation: "" };
    expect(evaluateTiming(t, "2026-07-08").dueState).toBe("due");
    expect(evaluateTiming(t, "2026-07-08").why).toMatch(/administrative/);
    expect(evaluateTiming(t, "2026-08-05").dueState).toBe("due");
    expect(evaluateTiming(t, "2026-08-06").dueState).toBe("overdue");
  });

  it("never invents a date for a missing anchor, unspecified timing or unmet condition", () => {
    const noAnchor = evaluateTiming({ ...rosa, anchor: null }, "2026-05-20");
    expect(noAnchor.dueState).toBe("needs_clarification");
    expect(noAnchor.windowStart).toBeUndefined();
    expect(noAnchor.clarification).toMatch(/counted from/);

    const unspecified = evaluateTiming({ kind: "unspecified" }, "2026-05-20");
    expect(unspecified.dueState).toBe("needs_clarification");
    expect(unspecified.windowEnd).toBeUndefined();

    const cond = evaluateTiming({ kind: "conditional", condition: "after biopsy" }, "2026-05-20");
    expect(cond.dueState).toBe("needs_clarification");
  });

  it("computes conditional timing once the condition is met and the follow-on is documented", () => {
    const ev = evaluateTiming({ kind: "conditional", condition: "after biopsy" }, "2026-06-01", {
      conditionMetAt: "2026-05-01",
      thenTiming: { kind: "interval", anchor: "2026-05-01", min: { value: 3, unit: "months" }, derivation: "" },
    });
    expect(ev.windowStart).toBe("2026-08-01");
    expect(ev.dueState).toBe("upcoming");
  });

  it("keeps both ends of a documented range even if given reversed", () => {
    const ev = evaluateTiming({ kind: "range", from: "2027-01-10", to: "2026-12-01", derivation: "" }, "2026-12-05");
    expect(ev.windowStart).toBe("2026-12-01");
    expect(ev.windowEnd).toBe("2027-01-10");
    expect(ev.dueState).toBe("due");
  });

  it("flags due-soon only before the window opens", () => {
    const ev = evaluateTiming(rosa, "2026-08-20");
    expect(isDueSoon(ev, "2026-08-20", 30)).toBe(true);
    expect(isDueSoon(evaluateTiming(rosa, "2026-06-01"), "2026-06-01", 30)).toBe(false);
  });

  it("formats dates without timezone drift", () => {
    expect(formatDate("2026-03-09")).toBe("Mar 9, 2026");
    expect(formatDate("2026-12-31T23:59:59.000Z")).toBe("Dec 31, 2026");
  });
});

describe("timing properties", () => {
  const date = fc
    .date({ min: new Date("2000-01-01T00:00:00Z"), max: new Date("2099-12-31T00:00:00Z"), noInvalidDate: true })
    .map((d) => d.toISOString().slice(0, 10));
  const unit = fc.constantFrom("days" as const, "weeks" as const, "months" as const, "years" as const);

  it("adding a positive duration always moves forward", () => {
    fc.assert(
      fc.property(date, fc.integer({ min: 1, max: 60 }), unit, (d, v, u) => {
        expect(addDuration(d, { value: v, unit: u }) > d).toBe(true);
      }),
      { numRuns: 3000 },
    );
  });

  it("interval windows are ordered, contain the min date, and states are monotonic in time", () => {
    fc.assert(
      fc.property(date, fc.integer({ min: 1, max: 24 }), fc.integer({ min: 0, max: 24 }), date, (anchor, a, b, nowD) => {
        const ev = evaluateTiming(
          { kind: "interval", anchor, min: { value: a, unit: "months" }, max: { value: a + b, unit: "months" }, derivation: "" },
          nowD,
        );
        expect(ev.windowStart! <= ev.windowEnd!).toBe(true);
        const order = { upcoming: 0, due: 1, overdue: 2 } as Record<string, number>;
        const later = evaluateTiming(
          { kind: "interval", anchor, min: { value: a, unit: "months" }, max: { value: a + b, unit: "months" }, derivation: "" },
          addDuration(nowD, { value: 40, unit: "days" }),
        );
        expect(order[later.dueState]).toBeGreaterThanOrEqual(order[ev.dueState]);
      }),
      { numRuns: 3000 },
    );
  });

  it("produces valid calendar dates for every input", () => {
    fc.assert(
      fc.property(date, fc.integer({ min: 1, max: 120 }), unit, (d, v, u) => {
        const out = addDuration(d, { value: v, unit: u });
        expect(/^\d{4}-\d{2}-\d{2}$/.test(out)).toBe(true);
        expect(new Date(`${out}T00:00:00Z`).toISOString().slice(0, 10)).toBe(out);
      }),
      { numRuns: 3000 },
    );
  });
});
