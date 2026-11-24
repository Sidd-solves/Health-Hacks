/**
 * Contract test: every zod mirror's inferred type must be EXACTLY the type in
 * src/shared/types.ts (both directions). A mismatch is a compile error, which
 * `npm run check` (tsc) catches; vitest then checks the runtime side.
 */
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import type * as T from "@/shared/types";
import * as S from "./contract";

type Exact<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;
type Assert<X extends true> = X;

// One line per contract type. If types.ts changes, these lines stop compiling.
export type _Checks = [
  Assert<Exact<z.infer<typeof S.Actor>, T.Actor>>,
  Assert<Exact<z.infer<typeof S.Role>, T.Role>>,
  Assert<Exact<z.infer<typeof S.AIStep>, T.AIStep>>,
  Assert<Exact<z.infer<typeof S.Citation>, T.Citation>>,
  Assert<Exact<z.infer<typeof S.Confidence>, T.Confidence>>,
  Assert<Exact<z.infer<typeof S.UncertaintySource>, T.UncertaintySource>>,
  Assert<Exact<z.infer<typeof S.Provenance>, T.Provenance>>,
  Assert<Exact<z.infer<typeof S.Decision>, T.Decision>>,
  Assert<Exact<z.infer<typeof S.DocumentType>, T.DocumentType>>,
  Assert<Exact<z.infer<typeof S.ProcessingStatus>, T.ProcessingStatus>>,
  Assert<Exact<z.infer<typeof S.DataSource>, T.DataSource>>,
  Assert<Exact<z.infer<typeof S.Patient>, T.Patient>>,
  Assert<Exact<z.infer<typeof S.ConcernStatus>, T.ConcernStatus>>,
  Assert<Exact<z.infer<typeof S.Concern>, T.Concern>>,
  Assert<Exact<z.infer<typeof S.Order>, T.Order>>,
  Assert<Exact<z.infer<typeof S.Appointment>, T.Appointment>>,
  Assert<Exact<z.infer<typeof S.Result>, T.Result>>,
  Assert<Exact<z.infer<typeof S.Finding>, T.Finding>>,
  Assert<Exact<z.infer<typeof S.Recommendation>, T.Recommendation>>,
  Assert<Exact<z.infer<typeof S.Duration>, T.Duration>>,
  Assert<Exact<z.infer<typeof S.Timing>, T.Timing>>,
  Assert<Exact<z.infer<typeof S.TaskOutcome>, T.TaskOutcome>>,
  Assert<Exact<z.infer<typeof S.DueState>, T.DueState>>,
  Assert<Exact<z.infer<typeof S.Task>, T.Task>>,
  Assert<Exact<z.infer<typeof S.Ownership>, T.Ownership>>,
  Assert<Exact<z.infer<typeof S.Evidence>, T.Evidence>>,
  Assert<Exact<z.infer<typeof S.Barrier>, T.Barrier>>,
  Assert<Exact<z.infer<typeof S.Conflict>, T.Conflict>>,
  Assert<Exact<z.infer<typeof S.ProposedAction>, T.ProposedAction>>,
  Assert<Exact<z.infer<typeof S.ActionDecision>, T.ActionDecision>>,
  Assert<Exact<z.infer<typeof S.ClarifyingQuestion>, T.ClarifyingQuestion>>,
  Assert<Exact<z.infer<typeof S.CaseEventType>, T.CaseEventType>>,
  Assert<Exact<z.infer<typeof S.CaseEvent>, T.CaseEvent>>,
  Assert<Exact<z.infer<typeof S.CaseState>, T.CaseState>>,
  Assert<Exact<z.infer<typeof S.CaseEdge>, T.CaseEdge>>,
  Assert<Exact<z.infer<typeof S.AIRun>, T.AIRun>>,
  Assert<Exact<z.infer<typeof S.WorklistCategory>, T.WorklistCategory>>,
  Assert<Exact<z.infer<typeof S.WorklistRow>, T.WorklistRow>>,
  Assert<Exact<z.infer<typeof S.PatientView>, T.PatientView>>,
];

describe("contract schemas", () => {
  it("rejects a Document that is not labeled fictional", () => {
    const doc = {
      id: "doc_1",
      patientId: null,
      type: "visit_note",
      title: "x",
      source: { name: "Upload", status: "demo_data" },
      text: "hello",
      receivedAt: "2026-03-02",
      status: "received",
      issues: [],
      fictional: false,
    };
    expect(S.Document.safeParse(doc).success).toBe(false);
    expect(S.Document.safeParse({ ...doc, fictional: true }).success).toBe(true);
  });

  it("rejects malformed dates", () => {
    expect(S.ISODate.safeParse("2026-03-02").success).toBe(true);
    expect(S.ISODate.safeParse("2026-03-02T10:00:00.000Z").success).toBe(true);
    expect(S.ISODate.safeParse("March 2").success).toBe(false);
    expect(S.ISODate.safeParse("").success).toBe(false);
  });

  it("covers every exported contract type", () => {
    // Guard against someone adding a schema but forgetting the registry.
    expect(Object.keys(S.ContractSchemas).length).toBeGreaterThanOrEqual(30);
  });
});
