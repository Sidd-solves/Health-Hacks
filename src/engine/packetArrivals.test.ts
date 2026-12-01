import { describe, expect, it } from "vitest";
import { arrivals } from "./packetImport";

const r = (occurredAt?: string) => ({ title: "r", type: "visit_note" as const, text: "t", occurredAt });

describe("arrivals (records imported into a case)", () => {
  it("each record arrives a few minutes after its own date, oldest first", () => {
    const at = arrivals([r("2026-04-06"), r("2026-04-09T10:42:00.000Z")], "1900-01-01T00:00:00.000Z", "2026-10-15T17:45:00.000Z");
    expect(at).toEqual(["2026-04-06T12:05:00.000Z", "2026-04-09T10:47:00.000Z"]);
  });

  it("never lands in the future, even when the case's last event is exactly now", () => {
    const now = "2026-10-15T17:45:00.000Z";
    const at = arrivals([r("2026-10-08"), r("2026-10-12")], now, now);
    for (const a of at) expect(Date.parse(a)).toBeLessThanOrEqual(Date.parse(now));
  });
});
