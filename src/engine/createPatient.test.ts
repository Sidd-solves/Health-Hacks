import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/shared/types";
import { setStore } from "./db";
import { MemoryStore } from "./db/memory";
import { createPatient, getCaseState, listPatients } from "./index";

const chen: Actor = { kind: "user", userId: "usr_amara_chen", name: "Dr. Amara Chen", role: "clinician" };

describe("createPatient (a person's own upload)", () => {
  beforeEach(() => setStore(new MemoryStore()));
  it("creates an empty case with the demo care team, once per name + birth date", async () => {
    const p = await createPatient({ name: "  Jane   Rivera ", dob: "1971-03-04" }, chen);
    expect(p.name).toBe("Jane Rivera");
    expect(p.id).toMatch(/^pat_jane_rivera_[0-9a-f]{6}$/);
    const again = await createPatient({ name: "jane rivera", dob: "1971-03-04" }, chen);
    expect(again.id).toBe(p.id);
    expect((await listPatients()).length).toBe(1);
    const s = await getCaseState(p.id);
    expect(s.tasks).toEqual([]);
  });
  it("refuses patients/caregivers, bad names and impossible dates", async () => {
    await expect(createPatient({ name: "Jane", dob: "1971-03-04" }, { kind: "patient", patientId: "pat_x", name: "X" } as Actor)).rejects.toThrow();
    await expect(createPatient({ name: "<script>", dob: "1971-03-04" }, chen)).rejects.toThrow(/name/);
    await expect(createPatient({ name: "Jane Doe", dob: "3020-01-01" }, chen)).rejects.toThrow(/birth date/);
  });
});
