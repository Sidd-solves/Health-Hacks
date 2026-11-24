import { beforeAll, describe, expect, it } from "vitest";
import { setStore, getStore } from "../db";
import { MemoryStore } from "../db/memory";
import { importSandboxPatient, sandboxStatus, fhirTitle } from "./sandbox";
import { setModelInvoker } from "../pipeline/llm";
import { scriptedInvoker } from "../testing/scriptedModel";

const report = { resourceType: "DiagnosticReport", id: "dr1", status: "final", code: { text: "CT chest" }, effectiveDateTime: "2026-02-01", conclusion: "No acute findings." };
const fakeFetch = (async (url: string) => {
  const u = String(url);
  if (u.includes("/metadata")) return new Response(JSON.stringify({ resourceType: "CapabilityStatement" }), { status: 200 });
  if (u.includes("/DiagnosticReport?")) return new Response(JSON.stringify({ resourceType: "Bundle", entry: [{ resource: report }] }), { status: 200 });
  return new Response(JSON.stringify({ resourceType: "Bundle", entry: [] }), { status: 200 });
}) as unknown as typeof fetch;
const downFetch = (async () => {
  throw new Error("network");
}) as unknown as typeof fetch;

describe("FHIR sandbox reader", () => {
  beforeAll(async () => {
    setStore(new MemoryStore());
    setModelInvoker(scriptedInvoker);
    await getStore().upsertPatient({ id: "pat_sandbox", name: "Sandbox Patient", dob: "1970-01-01", careTeam: [], caregivers: [] });
  });
  it("labels everything as sandbox and keeps imports awaiting confirmation", async () => {
    const r = await importSandboxPatient({ patientId: "pat_sandbox", fhirPatientId: "123", actor: { kind: "user", userId: "u", name: "U", role: "clinician" }, fetcher: fakeFetch });
    expect(r.source.status).toBe("sandbox");
    expect(r.imported).toHaveLength(1);
    const d = r.imported[0];
    expect(d.source.status).toBe("sandbox");
    expect(d.text).toMatch(/SANDBOX RECORD/);
    expect(d.occurredAt).toBe("2026-02-01");
    expect(d.confirmedBy).toBeUndefined();
    expect(fhirTitle(report)).toBe("DiagnosticReport: CT chest (dr1)");
  });
  it("reports unavailable honestly when the sandbox is down", async () => {
    expect((await sandboxStatus(downFetch)).status).toBe("unavailable");
    await expect(importSandboxPatient({ patientId: "pat_sandbox", fhirPatientId: "123", actor: { kind: "user", userId: "u", name: "U", role: "clinician" }, fetcher: downFetch })).rejects.toThrow(/unavailable/);
  });
  it("rejects injection-shaped FHIR ids", async () => {
    await expect(importSandboxPatient({ patientId: "pat_sandbox", fhirPatientId: "1&_include=*", actor: { kind: "user", userId: "u", name: "U", role: "clinician" }, fetcher: fakeFetch })).rejects.toThrow(/Invalid/);
  });
});
