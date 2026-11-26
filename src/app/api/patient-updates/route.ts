import { z } from "zod";
import { patientUpdate } from "@/engine/commands";
import { handle, ok, parse, readJson, withActor } from "@/engine/http";

/**
 * Patient view actions: { actor (patient|caregiver), kind: question | barrier | already_done, text, taskId? }.
 * Becomes a portal message in the staff intake inbox (reviewed before it changes anything).
 */
export const POST = handle(async (req) => {
  const b = parse(withActor({ kind: z.enum(["question", "barrier", "already_done"]), text: z.string().min(1).max(4000), taskId: z.string().optional() }), await readJson(req), "body");
  return ok(await patientUpdate({ kind: b.kind, text: b.text, taskId: b.taskId }, b.actor), undefined, 202);
});
