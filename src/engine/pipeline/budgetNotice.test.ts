import { afterEach, describe, expect, it } from "vitest";
import { assertBudget, budgetReached } from "./llm";

describe("spending limit is said plainly", () => {
  const prev = process.env.CARETHREAD_BUDGET_USD;
  afterEach(() => {
    if (prev === undefined) delete process.env.CARETHREAD_BUDGET_USD;
    else process.env.CARETHREAD_BUDGET_USD = prev;
  });
  it("reports the limit and blocks live calls once it is used up", () => {
    process.env.CARETHREAD_BUDGET_USD = "0";
    expect(budgetReached()).toMatch(/spending limit is reached/);
    expect(() => assertBudget()).toThrow(/Budget reached: .*nothing was sent to Claude/);
  });
  it("says nothing while there is budget left", () => {
    process.env.CARETHREAD_BUDGET_USD = "1000000";
    expect(budgetReached()).toBeNull();
  });
});
