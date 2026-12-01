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

import { pagesCheckedAtFileLevel } from "./packetImport";

describe("page completeness is judged on the whole file", () => {
  const fax = "SEP-10-2026 16:49  FROM:NORTHSIDE FAM MED   P.07/08\nAPPOINTMENT ...";
  it("a page-7-of-8 record from a fully received 8-page file is not missing pages", () => {
    expect(pagesCheckedAtFileLevel(fax, "Document looks incomplete: fax header shows page 7 of 8; other pages missing.", 8)).toBe(true);
  });
  it("keeps the warning when the file really was short, or the problem is not about pages", () => {
    expect(pagesCheckedAtFileLevel(fax, "Document looks incomplete: other pages missing.", 6)).toBe(false);
    expect(pagesCheckedAtFileLevel(fax, "Document looks incomplete: the impression section is cut off.", 8)).toBe(false);
    expect(pagesCheckedAtFileLevel(fax, "Document looks incomplete: pages missing.", undefined)).toBe(false);
  });
});
