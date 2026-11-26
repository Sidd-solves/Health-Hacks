"use client";
import { useEffect, useState } from "react";
import { Cable, Check, Copy, Database, Network, Play, ShieldCheck } from "lucide-react";
import type { Patient } from "@/shared/types";
import { apiPost, useAction, useApi, useSession } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { Chip, Dropdown, Skeleton } from "./ui";

interface Capability {
  capability: string;
  whereUserSeesIt: string;
  origin: string;
  status: "working" | "working_offline" | "simulated" | "partial" | "not_started";
  externalDependency: string;
  evidence: string;
  limitation?: string;
}
interface Coverage {
  updatedAt: string;
  honestyNote: string;
  capabilities: Capability[];
}

const STATUS: Record<Capability["status"], { label: string; tone: "emerald" | "sky" | "amber" | "slate" | "violet" }> = {
  working: { label: "Working, tested", tone: "emerald" },
  working_offline: { label: "Logic tested; needs live model", tone: "sky" },
  partial: { label: "Partial", tone: "amber" },
  simulated: { label: "Simulated on purpose", tone: "violet" },
  not_started: { label: "Not started", tone: "slate" },
};

export function Integrations() {
  const { actor } = useSession();
  const [toolList, setToolList] = useState<{ name: string; description: string }[] | null>(null);
  const card = useApi<Record<string, unknown>>("/api/a2a/agent-card");
  const fhir = useApi<{ name: string; base: string; status: string; reachable: boolean; checkedAt: string; note: string }>("/api/fhir/status");
  const cov = useApi<Coverage>("/api/coverage");
  const patients = useApi<Patient[]>("/api/patients");
  const [out, setOut] = useState<{ tool: string; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pid, setPid] = useState<string | null>(null);
  const [fhirId, setFhirId] = useState("");
  const { run, busy } = useAction();

  const rpc = async (method: string, params?: unknown) => {
    const r = await fetch("/api/mcp", { method: "POST", headers: { "content-type": "application/json", "x-carethread-actor": JSON.stringify(actor) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return r.json();
  };
  useEffect(() => {
    let live = true;
    fetch("/api/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) })
      .then((r) => r.json())
      .then((j) => live && setToolList(j.result?.tools ?? []))
      .catch(() => live && setToolList([]));
    return () => {
      live = false;
    };
  }, []);

  const sample: Record<string, Record<string, unknown>> = {
    get_worklist: {},
    get_case: { patientId: "pat_rosa_delgado" },
    list_patients: {},
    get_patient_summary: { patientId: "pat_rosa_delgado" },
    get_care_team: { patientId: "pat_rosa_delgado" },
    search_documents: { patientId: "pat_rosa_delgado", type: "imaging_report" },
    get_open_loops: {},
    export_fhir_tasks: { patientId: "pat_rosa_delgado" },
  };
  const downloadFhir = async () => {
    if (!pid) return;
    const r = await fetch(`/api/fhir/tasks/${pid}`, { headers: { "x-carethread-actor": JSON.stringify(actor) } });
    const blob = new Blob([JSON.stringify(await r.json(), null, 2)], { type: "application/fhir+json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${pid}-fhir-tasks.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="mx-auto max-w-[1300px]">
      <div className="page-head mb-3">
        <h1 className="text-[18px] font-semibold tracking-tight">Integrations</h1>
        <p className="text-[12px] text-ink-3">How other systems and AI agents use CareThread: an MCP server, an A2A agent card, and a read-only FHIR sandbox. All live in this demo.</p>
      </div>

      <div className="mb-3 grid gap-3 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="card lg:col-span-2">
          <div className="card-head">
            <Cable size={13} className="text-ink-3" /> MCP server
            <span className="font-normal text-ink-3">tools any agent platform can call</span>
            <code className="mono ml-auto rounded bg-[var(--surface-3)] px-1.5 py-0.5 text-[11px] font-normal">POST /api/mcp</code>
          </div>
          {!toolList ? (
            <Skeleton className="m-3 h-32" />
          ) : (
            <ul>
              {toolList.map((t) => (
                <li key={t.name} className="flex flex-wrap items-start gap-x-3 gap-y-1 sm:flex-nowrap border-b border-[var(--line)] px-3.5 py-2.5 last:border-0">
                  <code className="mono mt-0.5 shrink-0 rounded bg-[var(--surface-3)] px-1.5 py-0.5 text-[11.5px]">{t.name}</code>
                  <span className="min-w-0 flex-1 text-[12px] text-ink-2">{t.description}</span>
                  {t.name in sample ? (
                    <button
                      className="btn h-6 text-[11.5px]"
                      onClick={async () => {
                        const j = await rpc("tools/call", { name: t.name, arguments: sample[t.name] });
                        const text = j.result?.content?.[0]?.text ?? JSON.stringify(j);
                        let pretty = text;
                        try {
                          pretty = JSON.stringify(JSON.parse(text), null, 2);
                        } catch {
                          /* tool errors are plain text */
                        }
                        setOut({ tool: t.name, text: pretty.slice(0, 4000) });
                      }}
                    >
                      <Play size={11} /> Run
                    </button>
                  ) : (
                    <span className="shrink-0 text-[11px] text-ink-3">{t.name === "propose_action" ? "Proposes only; needs your identity" : "Needs a document id"}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {out && (
            <div className="border-t border-[var(--line)]">
              <div className="flex items-center gap-2 px-3.5 pt-2 text-[11.5px] text-ink-3">
                Response from <code className="mono">{out.tool}</code>, called as {actor.kind === "user" ? actor.name : actor.kind}
              </div>
              <pre className="mono scroll-thin m-3 mt-1.5 max-h-72 overflow-auto rounded-md bg-[#0f172a] p-3 text-[11px] leading-relaxed text-slate-100">{out.text}</pre>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div className="card">
            <div className="card-head">
              <Network size={13} className="text-ink-3" /> A2A agent card
              <button
                className="btn btn-ghost ml-auto h-6 text-[11.5px]"
                onClick={() => {
                  void navigator.clipboard?.writeText(JSON.stringify(card.data, null, 2));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="px-3.5 py-2.5 text-[12px] text-ink-2">
              Lets another agent discover CareThread and hand it work. Skills:{" "}
              {((card.data?.skills as { name: string }[] | undefined) ?? []).map((s) => (
                <code key={s.name} className="mono mr-1 rounded bg-[var(--surface-3)] px-1 py-0.5 text-[11px]">
                  {s.name}
                </code>
              ))}
            </div>
            <pre className="mono scroll-thin mx-3.5 mb-3 max-h-40 overflow-auto rounded-md bg-[var(--surface-2)] p-2 text-[10.5px] text-ink-2">{card.data ? JSON.stringify(card.data, null, 2).slice(0, 1200) : "…"}</pre>
          </div>
          <div className="card">
            <div className="card-head">
              <Database size={13} className="text-ink-3" /> FHIR R4 sandbox
              {fhir.data && <Chip tone={fhir.data.reachable ? "emerald" : "slate"}>{fhir.data.reachable ? "Reachable" : "Unavailable"}</Chip>}
            </div>
            <div className="px-3.5 py-2.5 text-[12px] text-ink-2">
              {fhir.data ? (
                <>
                  <div className="font-medium">{fhir.data.name}</div>
                  <code className="mono text-[11px] text-ink-3">{fhir.data.base}</code>
                  <div className="mt-1 text-[11.5px] text-ink-3">
                    {fhir.data.note} Checked {fmtDate(fhir.data.checkedAt)}.
                  </div>
                </>
              ) : (
                <Skeleton className="h-10" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] px-3.5 py-2.5">
              <Dropdown value={pid} placeholder="Select patient..." width={150} options={(patients.data ?? []).map((p) => ({ value: p.id, label: p.name }))} onChange={setPid} />
              <input value={fhirId} onChange={(e) => setFhirId(e.target.value)} placeholder="Sandbox patient id" aria-label="Sandbox patient id" className="field w-[130px]" />
              <button className="btn" disabled={!pid || !fhirId.trim() || !!busy} onClick={() => run("fhir", (a) => apiPost("/api/fhir/import", a, { patientId: pid, fhirPatientId: fhirId.trim(), max: 10 }), "Sandbox records sent to the intake inbox for confirmation")}>
                Import
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] px-3.5 py-2.5">
              <span className="text-[12px] text-ink-2">Export follow-ups as FHIR R4 Tasks</span>
              <button className="btn ml-auto" disabled={!pid} onClick={downloadFhir} title={pid ? "Download a Task Bundle" : "Select a patient above first"}>
                Download Bundle
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-head">
          <ShieldCheck size={13} className="text-ink-3" /> Capability coverage
          <span className="font-normal text-ink-3">what is proven today, and how</span>
          {cov.data && <span className="ml-auto text-[11px] font-normal text-ink-3">Updated {fmtDate(cov.data.updatedAt)}</span>}
        </div>
        {cov.data && <div className="border-b border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2 text-[11.5px] text-ink-2">{cov.data.honestyNote}</div>}
        <div className="scroll-thin max-h-[60vh] overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Capability</th>
                <th className="w-[200px]">Status</th>
                <th className="hidden w-[180px] lg:table-cell">Where you see it</th>
                <th className="hidden xl:table-cell">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {(cov.data?.capabilities ?? []).map((c) => (
                <tr key={c.capability} className="!cursor-default">
                  <td className="font-medium">
                    {c.capability}
                    {c.origin && !/original/i.test(c.origin) && <div className="text-[11px] font-normal text-ink-3">{c.origin}</div>}
                  </td>
                  <td>
                    <Chip tone={STATUS[c.status]?.tone ?? "slate"}>{STATUS[c.status]?.label ?? c.status}</Chip>
                  </td>
                  <td className="hidden text-[12px] text-ink-2 lg:table-cell">{c.whereUserSeesIt}</td>
                  <td className="hidden text-[11.5px] text-ink-3 xl:table-cell">{c.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
