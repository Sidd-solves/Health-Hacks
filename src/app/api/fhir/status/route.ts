import { connection } from "next/server";
import { handle, ok } from "@/engine/http";
import { sandboxStatus } from "@/engine/fhir/sandbox";

/** Honest integration status: "sandbox" when reachable, "unavailable" otherwise. Never "connected to a hospital". */
export const GET = handle(async () => {
  await connection();
  return ok(await sandboxStatus());
});
