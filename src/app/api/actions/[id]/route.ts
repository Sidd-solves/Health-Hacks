import { z } from "zod";
import { decideAction } from "@/engine/commands";
import { EntityIdParam, handle, idempotencyKey, ok, parse, patientForEntity, readJson } from "@/engine/http";
import { Actor, ActionDecision, ProposedAction } from "@/engine/schemas/contract";

// One shared limit for every API route, so Vercel runs them all in one function that shares the demo clinic.
export const maxDuration = 300;


/** Body: { actor, decision: "approve" | "reject" | "defer" | "edit", ... }. Approval hands the action to the SIMULATED outbox. */
export const POST = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const id = parse(EntityIdParam, (await ctx.params).id, "action id");
  const raw = (await readJson(req)) as Record<string, unknown>;
  const { actor, patientId: hint } = parse(z.object({ actor: Actor, patientId: z.string().optional() }), raw, "body");
  const rest = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== "actor" && k !== "patientId"));
  const decision = parse(ActionDecision, rest, "decision");
  const patientId = await patientForEntity(id, hint);
  return ok(await decideAction(id, patientId, decision, actor, idempotencyKey(req)), ProposedAction);
});
