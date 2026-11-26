import { describe, expect, it } from "vitest";
import type { Actor, Role } from "@/shared/types";
import { MATRIX, assertAllowed, isAllowed, permissionForDecision, type Action } from "./index";

const actor = (role: Role): Actor =>
  role === "patient"
    ? { kind: "patient", patientId: "pat_1" }
    : role === "caregiver"
      ? { kind: "caregiver", name: "Ana", patientId: "pat_1" }
      : { kind: "user", userId: `usr_${role}`, name: role, role };

const ROLES: Role[] = ["clinician", "coordinator", "supervisor", "patient", "caregiver"];

describe("permission matrix: every cell", () => {
  for (const action of Object.keys(MATRIX) as Action[]) {
    for (const role of ROLES) {
      const expected = MATRIX[action].includes(role);
      it(`${role} ${expected ? "may" : "may NOT"} ${action}`, () => {
        expect(isAllowed(actor(role), action)).toBe(expected);
        if (expected) expect(() => assertAllowed(actor(role), action, { patientId: "pat_1" })).not.toThrow();
        else expect(() => assertAllowed(actor(role), action, { patientId: "pat_1" })).toThrow();
      });
    }
  }
});

describe("product rules on permissions (R17)", () => {
  it("a coordinator can never verify clinical completion or record clinical decisions", () => {
    expect(isAllowed(actor("coordinator"), "verify_completion")).toBe(false);
    expect(isAllowed(actor("coordinator"), "record_clinical_decision")).toBe(false);
    expect(isAllowed(actor("coordinator"), "change_deadline")).toBe(false);
  });
  it("patients never read the clinical workspace and are scoped to their own record", () => {
    expect(isAllowed(actor("patient"), "read_case")).toBe(false);
    expect(() => assertAllowed(actor("patient"), "read_patient_view", { patientId: "pat_other" })).toThrow(/own record/);
  });
  it("system/AI/external actors are never allowed through the API", () => {
    for (const a of [
      { kind: "ai", step: "find_incidental", model: "m", runId: "run_1" },
      { kind: "system", rule: "x" },
      { kind: "external", system: "ehr" },
    ] as Actor[])
      expect(isAllowed(a, "verify_completion")).toBe(false);
  });
  it("patient-facing wording needs a clinician; logistics can be approved by a coordinator", () => {
    const base = { id: "a", what: "x", why: "y", citations: [], performer: "p", needsApproval: true, proposedBy: { kind: "system", rule: "r" } as Actor, state: "proposed" as const };
    expect(permissionForDecision({ ...base, kind: "patient_explanation" }, { decision: "approve" })).toBe("approve_clinical_action");
    expect(permissionForDecision({ ...base, kind: "record_barrier" }, { decision: "approve" })).toBe("approve_coordination_action");
    expect(permissionForDecision({ ...base, kind: "agenda_item" }, { decision: "approve" })).toBe("approve_escalation");
  });
});
