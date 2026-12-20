import { describe, expect, it } from "vitest";
import type { Order } from "@/shared/types";
import { bestOrderMatch, predates } from "./matching";

const order = (id: string, label: string, orderedAt: string): Order => ({ id, kind: "test", label, concernIds: [], orderedAt, state: "requested", citations: [] });

describe("a result never answers an order written after it", () => {
  it("April 7 CBC/ferritin links to the April 6 order, not the April 20 recheck", () => {
    const orders = [order("o_apr6", "CBC and ferritin", "2026-04-06"), order("o_apr20", "Recheck CBC and ferritin", "2026-04-20")];
    const best = bestOrderMatch({ text: "lab CBC ferritin Lab results", examDate: "2026-04-07" }, orders);
    expect(best?.order.id).toBe("o_apr6");
  });

  it("with only the later order, nothing links: the recheck stays owed", () => {
    const best = bestOrderMatch({ text: "lab CBC ferritin Lab results", examDate: "2026-04-07" }, [order("o_apr20", "Recheck CBC and ferritin", "2026-04-20")]);
    expect(best).toBeNull();
  });

  it("same-day and next-day draws still count", () => {
    expect(predates("2026-04-06", "2026-04-06")).toBe(false);
    expect(predates("2026-04-05", "2026-04-06")).toBe(false);
    expect(predates("2026-04-04", "2026-04-06")).toBe(true);
  });
});
