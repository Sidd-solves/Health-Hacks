"use client";
import { useEffect, useState } from "react";
import { Bot, Cable, Check, Copy, Database, Hospital, Loader2, Network, Play, ShieldCheck, X } from "lucide-react";
import type { CaseState } from "@/shared/types";
import type { Patient } from "@/shared/types";
import { apiPost, useAction, useApi, useSession } from "@/ui/api";
import { useModelMode } from "@/ui/data";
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

/** Wall-clock milliseconds, for timing a live tool call. */
const nowMs = () => performance.now();

export function Integrations() {
  const { actor } = useSession();
  const [toolList, setToolList] = useState<{ name: string; description: string }[] | null>(null);
  const card = useApi<Record<string, unknown>>("/api/a2a/agent-card");
  const fhir = useApi<{ name: string; base: string; status: string; reachable: boolean; checkedAt: string; note: string }>("/api/fhir/status");
  const cov = useApi<Coverage>("/api/coverage");
  const patients = useApi<Patient[]>("/api/patients");
  const [out, setOut] = useState<{ tool: string; text: string; ms: number } | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [toolPid, setToolPid] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pid, setPid] = useState<string | null>(null);
  const [fhirId, setFhirId] = useState("");
  const { run, busy } = useAction();
  const mode = useModelMode();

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

  const who = toolPid ?? patients.data?.find((p) => p.id === "pat_rosa_delgado")?.id ?? patients.data?.[0]?.id ?? "pat_rosa_delgado";
  // Real arguments for every tool, taken from the chosen patient's case (ids are looked up, never typed).
  const argsFor = async (name: string): Promise<Record<string, unknown>> => {
    if (name === "get_worklist" || name === "list_patients") return {};
    if (name === "get_open_loops") return { patientId: who };
    if (name === "search_documents") return { patientId: who, text: "" };
    if (name === "get_document" || name === "get_evidence" || name === "propose_action") {
      const c = (await (await fetch(`/api/cases/${who}`, { headers: { "x-carethread-actor": JSON.stringify(actor) } })).json()) as CaseState;
      if (name === "get_document") return { patientId: who, documentId: c.documents[c.documents.length - 1]?.id ?? "" };
      const t = c.tasks.find((x) => x.outcome !== "verified" && x.outcome !== "declined") ?? c.tasks[0];
      if (name === "get_evidence") return { patientId: who, taskId: t?.id ?? "" };
      return { patientId: who, taskId: t?.id ?? "", kind: "agenda_item", what: `Put "${t?.title ?? "this follow-up"}" on the next visit agenda`, why: "Raised by an outside agent over MCP (demo)", performer: t?.owner.name ?? "Care team" };
    }
    return { patientId: who };
  };
  const callTool = async (name: string) => {
    setRunning(name);
    const t0 = nowMs();
    try {
      const j = await rpc("tools/call", { name, arguments: await argsFor(name) });
      const text = j.result?.content?.[0]?.text ?? JSON.stringify(j.error ?? j);
      let pretty = text;
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        /* tool errors are plain text */
      }
      setOut({ tool: name, text: pretty.slice(0, 6000), ms: nowMs() - t0 });
    } finally {
      setRunning(null);
    }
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

      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        {[
          { icon: Bot, c: "var(--violet)", t: "Other AI agents ask CareThread", d: "MCP: any agent (a scheduling bot, a prior-auth agent) can read a case or propose a step. Press Run to call a tool live." },
          { icon: Network, c: "var(--sky)", t: "Agents can find CareThread", d: "A2A agent card: the public profile other agents read to know what CareThread can do." },
          { icon: Hospital, c: "var(--teal)", t: "Hospital records in and out", d: "FHIR R4: pull records from a test hospital server, export follow-ups as FHIR Tasks an EHR can read." },
        ].map((x, i) => (
          <div key={x.t} className="card rise lift flex gap-2.5 p-3" style={{ "--i": i } as React.CSSProperties}>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklab, ${x.c} 16%, transparent)` }}>
              <x.icon size={15} style={{ color: x.c }} />
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold">{x.t}</div>
              <div className="text-[11.5px] leading-snug text-ink-3">{x.d}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="mb-3 grid gap-3 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="card lg:col-span-2">
          <div className="card-head">
            <Cable size={13} className="text-ink-3" /> MCP server
            <span className="font-normal text-ink-3">tools any agent platform can call</span>
            <span className="ml-auto flex items-center gap-1.5 font-normal">
              <Dropdown value={who} placeholder="Select patient..." width={150} options={(patients.data ?? []).map((p) => ({ value: p.id, label: p.name }))} onChange={setToolPid} />
              <code className="mono hidden rounded bg-[var(--surface-3)] px-1.5 py-0.5 text-[11px] sm:inline">POST /api/mcp</code>
            </span>
          </div>
          {!toolList ? (
            <Skeleton className="m-3 h-32" />
          ) : (
            <ul>
              {toolList.map((t) => (
                <li key={t.name} className="flex flex-wrap items-start gap-x-3 gap-y-1 sm:flex-nowrap border-b border-[var(--line)] px-3.5 py-2.5 last:border-0">
                  <code className="mono mt-0.5 shrink-0 rounded bg-[var(--surface-3)] px-1.5 py-0.5 text-[11.5px]">{t.name}</code>
                  <span className="min-w-0 flex-1 text-[12px] text-ink-2">{t.description}</span>
                  <button className="btn h-6 shrink-0 text-[11.5px]" disabled={!!running} onClick={() => callTool(t.name)}>
                    {running === t.name ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />} {t.name === "propose_action" ? "Propose" : "Run"}
                  </button>
                  {out?.tool === t.name && (
                    <div className="fade w-full basis-full">
                      <div className="flex items-center gap-2 pt-1.5 text-[11px] text-ink-3">
                        <span className="live-dot" style={{ "--c": "var(--emerald)" } as React.CSSProperties} /> Live response in {Math.round(out.ms)} ms, called as {actor.kind === "user" ? actor.name : actor.kind}
                        {t.name === "propose_action" && " · recorded as a proposal for a person to approve; nothing was sent"}
                        <button className="ml-auto text-ink-3 hover:text-ink" onClick={() => setOut(null)} aria-label="Close response">
                          <X size={12} />
                        </button>
                      </div>
                      <pre className="mono scroll-thin mt-1 max-h-64 overflow-auto rounded-md bg-[#0b1220] p-2.5 text-[10.5px] leading-relaxed text-slate-200">{out.text}</pre>
                    </div>
                  )}
                </li>
              ))}
            </ul>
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
              <button className="btn btn-ghost h-7 px-2 text-[11px]" onClick={() => setFhirId("example")} title="Fill in a test patient id from the public HAPI server">
                Use a test id
              </button>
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
        {cov.data && (
          <div className="border-b border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2 text-[11.5px] text-ink-2">
            {mode === "live"
              ? "Live in this deployment: Claude Sonnet 5.5 reads every new upload (PDFs, scans through vision, many patients in one file, recorded visits). The preloaded fictional cases replay answers recorded from live runs (225 cases; see Quality). Deadlines, completion and escalation come from rules proven by tests."
              : cov.data.honestyNote}
          </div>
        )}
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
