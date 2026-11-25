/**
 * Schema for fictional case fixtures in data/fictional/cases/<caseId>/.
 *
 *   case.json    manifest: patient + documents (metadata, file, when it arrives)
 *   labels.json  GOLDEN labels written BY HAND (never by a model) for evals
 *   docs/*.txt   document text (every file starts with a FICTIONAL banner)
 */
import { z } from "zod";
import * as S from "../schemas/contract";

export const FixtureDocument = z.object({
  /** Stable id used by /api/demo/inject and labels, e.g. "rosa-d4". */
  fixtureId: z.string().regex(/^[a-z0-9-]+$/),
  file: z.string(),
  type: S.DocumentType,
  title: z.string(),
  author: z.string().optional(),
  organization: z.string().optional(),
  occurredAt: S.ISODate.optional(),
  documentedAt: S.ISODate.optional(),
  availableAt: S.ISODate.optional(),
  /** When CareThread receives it. For "inject" documents this is ignored (the demo clock is used). */
  receivedAt: S.ISODate,
  sourceName: z.string().default("Demo data (fictional)"),
  /** preload = part of the seeded history; inject = arrives live during the demo. */
  load: z.enum(["preload", "inject"]).default("preload"),
  /** This document amends/corrects another fixture document (by fixtureId). */
  amendsFixtureId: z.string().optional(),
  /** Adversarial fixtures may deliberately name a different patient. */
  claimedPatient: z.object({ name: z.string(), dob: S.ISODate }).optional(),
});
export type FixtureDocument = z.infer<typeof FixtureDocument>;

export const CaseManifest = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  /** spec §28 scenario numbers this case covers, plus "adversarial-*" tags. */
  scenarios: z.array(z.union([z.number().int().min(1).max(18), z.string()])),
  /** tuning = prompts may be tuned on it; heldout = never tuned on, reported separately. */
  split: z.enum(["tuning", "heldout"]),
  patient: S.Patient,
  documents: z.array(FixtureDocument).min(1),
  /**
   * Fictional staff actions in the case's history (ownership), replayed at their
   * time through the real commands, so the worklist shows realistic ownership:
   * some owners acknowledged, some only assigned, a transfer nobody accepted.
   */
  seedActions: z
    .array(
      z.object({
        at: S.ISODate,
        op: z.enum(["assign", "acknowledge", "transfer"]),
        taskTitleIncludes: z.string(),
        taskKind: S.TaskKind.optional(),
        by: z.string(),
        to: z.string().optional(),
      }),
    )
    .default([]),
  /** Clock the demo starts at when this case is the focus. */
  demoStartClock: S.ISODate.optional(),
  notes: z.string().optional(),
});
export type CaseManifest = z.infer<typeof CaseManifest>;

const Quote = z.string().min(3);

const TimingLabel = z.object({
  kind: z.enum(["date", "interval", "range", "conditional", "unspecified"]),
  /** Expected computed window (YYYY-MM-DD), when one should exist. */
  window: z.tuple([S.ISODate, S.ISODate]).optional(),
  min: S.Duration.optional(),
  max: S.Duration.optional(),
});

export const Labels = z.object({
  caseId: z.string(),
  labeledBy: z.literal("human"),
  concerns: z
    .array(z.object({ labelIncludes: z.string(), status: S.ConcernStatus, quote: Quote, documentFixtureId: z.string() }))
    .default([]),
  orders: z
    .array(
      z.object({
        labelIncludes: z.string(),
        reasonDocumented: z.boolean(),
        quote: Quote,
        documentFixtureId: z.string(),
      }),
    )
    .default([]),
  /** Result document -> which order it answers (labelIncludes), or null if none. */
  resultLinks: z.array(z.object({ documentFixtureId: z.string(), orderLabelIncludes: z.string().nullable() })).default([]),
  findings: z
    .array(
      z.object({
        documentFixtureId: z.string(),
        descriptionIncludes: z.string(),
        incidental: z.boolean(),
        noFollowUpNeeded: z.boolean().default(false),
        recommendation: z.object({ quote: Quote, timing: TimingLabel }).optional(),
      }),
    )
    .default([]),
  /** Expected task outcomes at given clock times (after the listed documents have arrived). */
  tasks: z
    .array(
      z.object({
        key: z.string(),
        kind: S.TaskKind,
        titleIncludes: z.string(),
        expectations: z.array(
          z.object({
            at: S.ISODate,
            afterDocuments: z.array(z.string()),
            outcome: S.TaskOutcome,
            dueState: S.DueState.optional(),
            /** Optional extra events applied before this check (e.g. clinician review). */
            note: z.string().optional(),
          }),
        ),
      }),
    )
    .default([]),
  evidence: z
    .array(z.object({ taskKey: z.string(), documentFixtureId: z.string(), supports: z.enum(["completion", "partial", "against"]) }))
    .default([]),
  barriers: z
    .array(z.object({ kind: S.BarrierKind, provenance: S.Provenance, quote: Quote, documentFixtureId: z.string() }))
    .default([]),
  conflicts: z.array(z.object({ descriptionIncludes: z.string(), documentFixtureIds: z.tuple([z.string(), z.string()]) })).default([]),
  /** Expected document issues (e.g. unreadable, patient mismatch, injection). */
  documentIssues: z.array(z.object({ documentFixtureId: z.string(), kind: S.DocumentIssue.shape.kind })).default([]),
  /** Missing info the engine must surface rather than guess (spec §14). */
  missingInfo: z.array(z.object({ description: z.string(), documentFixtureId: z.string().optional() })).default([]),
  /** R19: when true, no alert / escalation / open task may exist at any clock time. */
  expectNoAlerts: z.boolean().default(false),
  /** Quotes that must NOT be upgraded (e.g. "evaluate for" must not become a diagnosis). */
  hedgedPhrases: z.array(z.string()).default([]),
});
export type Labels = z.infer<typeof Labels>;
