import { after } from "next/server";
import { withStoreRequest } from "@/engine/db";
import { z } from "zod";
import { confirmDocument } from "@/engine/commands";
import { processDocument } from "@/engine/pipeline/orchestrator";
import { EntityIdParam, handle, idempotencyKey, ok, parse, readJson, withActor } from "@/engine/http";
import * as S from "@/engine/schemas/contract";

export const maxDuration = 300;

const Body = withActor({
  patientId: z.string().regex(/^pat_[a-z0-9_]+$/i),
  type: S.DocumentType.optional(),
  title: z.string().max(300).optional(),
  author: z.string().max(200).optional(),
  dates: z.object({ occurredAt: S.ISODate.nullable().optional(), documentedAt: S.ISODate.nullable().optional(), availableAt: S.ISODate.nullable().optional() }).optional(),
  source: z.object({ name: z.string().max(200) }).optional(),
});

/** A person confirms patient, type, dates and source. The real pipeline then runs after the response. */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "document id");
  const { actor, ...body } = parse(Body, await readJson(req), "body");
  const r = await confirmDocument(id, body, actor, { idempotencyKey: idempotencyKey(req), runPipeline: "deferred" });
  if (!r.alreadyConfirmed && r.document.status === "extracting")
    after(() => withStoreRequest(async () => {
      try {
        await processDocument(id);
      } catch (e) {
        console.error("[confirm] pipeline failed", id, e);
      }
    }));
  return ok(r.document, S.Document);
});
