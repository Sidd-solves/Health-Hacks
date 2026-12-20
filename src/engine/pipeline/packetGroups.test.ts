import { describe, expect, it } from "vitest";
import { groupByPatient, type PacketRecord } from "./packet";

const rec = (name?: string, dob?: string): PacketRecord => ({ title: "r", type: "visit_note", pages: [1], text: "t", issues: [], patient: name || dob ? { name, dob } : undefined });

describe("groupByPatient (clinic batches)", () => {
  it("one patient written two ways is one person", () => {
    const g = groupByPatient([rec("Denise Carter", "1971-02-14"), rec("Denise Carter"), rec()]);
    expect(g).toHaveLength(1);
    expect(g[0].records).toEqual([0, 1, 2]);
    expect(g[0].dob).toBe("1971-02-14");
  });

  it("many people in one file become separate groups, in order", () => {
    const rs = [rec("Marcus Bell", "1961-03-02"), rec("Priya Natarajan", "1983-07-19"), rec(), rec("Marcus Bell")];
    const g = groupByPatient(rs);
    expect(g.map((x) => x.name)).toEqual(["Marcus Bell", "Priya Natarajan"]);
    expect(g[0].records).toEqual([0, 3]);
    expect(g[1].records).toEqual([1, 2]);
    // the unnamed page is placed with the record before it, and flagged for a person to check
    expect(rs[2].issues[0].kind).toBe("patient_match_uncertain");
  });

  it("same name, different birth date: two people, never merged", () => {
    const g = groupByPatient([rec("Sam Lee", "1950-01-01"), rec("Sam Lee", "1990-05-05")]);
    expect(g).toHaveLength(2);
  });
});
