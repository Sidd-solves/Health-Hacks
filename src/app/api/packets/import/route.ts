import { after } from "next/server";
import { withStoreRequest } from "@/engine/db";
import { z } from "zod";
import { handle, ok, parse, readJson, withActor } from "@/engine/http";
import { importPacket, processImported } from "@/engine/packetImport";
import * as S from "@/engine/schemas/contract";

export const maxDuration = 300;

const Record = z.object({
  title: z.string().min(1).max(200),
  type: S.DocumentType,
  text: z.string().min(1).max(200_000),
  occurredAt: S.ISODate.optional(),
  author: z.string().max(200).optional(),
  organization: z.string().max(200).optional(),
  issues: z.array(S.DocumentIssue).max(20).optional(),
});
const Body = withActor({
  patient: z.union([z.object({ id: z.string().regex(/^pat_[a-z0-9_]+$/i) }), z.object({ name: z.string().min(2).max(80), dob: z.string().min(10).max(30) })]),
  records: z.array(Record).min(1).max(40),
  sourceName: z.string().max(200).default("Uploaded packet"),
  /** How many pages the whole file had, all received: page-count warnings are judged at the file level. */
  filePages: z.number().int().min(1).max(500).optional(),
});

/** POST { actor, patient, records[], sourceName } -> { patientId, created, documents[], skipped[] } (202). Records are read in date order after the response. */
export const POST = handle(async (req) => {
  const b = parse(Body, await readJson(req), "body");
  const r = await importPacket({ patient: b.patient, records: b.records, sourceName: b.sourceName }, b.actor);
  after(() => withStoreRequest(() => processImported(r.patientId, r.documents, b.actor, b.filePages)));
  return ok(r, undefined, 202);
});
