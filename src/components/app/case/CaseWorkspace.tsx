"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ArrowLeft, BookOpenText, Bot, CheckCheck, Eye, FileText, History, MessageCircleQuestion, Pause, Play, Sparkles, Target } from "lucide-react";
import type { CaseState, Citation } from "@/shared/types";
import { apiPost, useAction, useApi, useSession } from "@/ui/api";
import { DOC_TYPE, PROVENANCE, TONE_VAR, UNCERTAINTY, fmtDate, relDays, type Tone } from "@/ui/labels";
import { ageOf, isClosed } from "@/ui/data";
import { caseGaps } from "@/ui/caseGaps";
import { alternativesIn, confidenceTally, rangeFlag, spokenOnly } from "@/ui/clinical";
import { Avatar, Chip, LoadError, Segmented, Skeleton } from "../ui";
import { AgentRuns } from "./AgentRuns";
import { Assistant } from "./Assistant";
import { TimeMachine } from "./TimeMachine";
import { Changes } from "./Changes";
import { CaseContext, Cite, useCase, type CaseCtx } from "./context";
import { SourceViewer } from "./SourceViewer";
import { TaskList } from "./TaskPanel";
import { Thread } from "./Thread";

interface ReviewQueue {
  items: { key: string; documentId?: string; targetId?: string; reason: string; sources: string[]; at: string; documentTitle?: string }[];
  resolved?: { key: string; reason: string; decision: "accepted" | "corrected" | "dismissed"; note?: string; by: string; decidedAt: string; documentTitle?: string }[];
  failedRuns?: { step: string; error?: string }[];
}

export function CaseWorkspace() {
  const { patientId } = useParams<{ patientId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const [asOf, setAsOf] = useState<string | null>(null);
  const [mode, setMode] = useState<"ai" | "records">("ai");
  const [active, setActiveC] = useState<Citation | null>(null);
  const [activeTone, setTone] = useState<Tone>("sky");
  const [docId, setDocId] = useState<string | null>(null);
  const [right, setRight] = useState<"source" | "ask" | "changes" | "agents">("source");
  const selected = search.get("task");

  const live = useApi<CaseState>(`/api/cases/${patientId}`, { poll: 8000 });
  const past = useApi<CaseState>(asOf ? `/api/cases/${patientId}?asOf=${encodeURIComponent(asOf)}` : null);
  const state = asOf ? (past.data ?? live.data) : live.data;

  const setActive = useCallback((c: Citation | null, tone: Tone = "sky") => {
    setActiveC(c);
    setTone(tone);
    if (c) {
      setDocId(c.documentId);
      setRight("source");
    }
  }, []);
  const ctx: CaseCtx | null = useMemo(() => (state ? { state, patientId, active, setActive, activeTone, readOnly: !!asOf } : null), [state, patientId, active, setActive, activeTone, asOf]);

  if (live.error && !live.data)
    return live.error.status === 404 ? (
      <div className="card fade-up grid place-items-center gap-2 px-6 py-12 text-center">
        <div className="text-[14px] font-semibold">This patient isn&apos;t in the demo right now</div>
        <div className="max-w-md text-[12.5px] text-ink-3">The demo data may have been reset. Pick a patient from the list, or use Demo → Reset to reload every case.</div>
        <Link href="/app/patients" className="btn mt-1">
          Open the patient list
        </Link>
      </div>
    ) : (
      <LoadError what="this case" message={live.error.message} onRetry={live.reload} />
    );
  if (!ctx || !state) return <CaseSkeleton />;

  // Never an empty panel: until a quote is clicked, show where the first open follow-up came from.
  const firstOpen = state.tasks.find((t) => !isClosed(t.outcome));
  const origin = firstOpen?.recommendationOf ? state.findings.find((f) => f.id === firstOpen.recommendationOf)?.citations[0]?.documentId : firstOpen?.orderId ? state.orders.find((o) => o.id === firstOpen.orderId)?.citations[0]?.documentId : undefined;
  const fallback = state.documents.find((d) => d.id === origin) ?? [...state.documents].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0] ?? null;
  const doc = state.documents.find((d) => d.id === docId) ?? fallback;
  const p = state.patient;
  const gaps = caseGaps(state);
  const { open, overdue } = gaps;

  return (
    <CaseContext.Provider value={ctx}>
      <div className="card mb-3 flex flex-wrap items-center gap-3 px-4 py-3">
        <Link href="/app" className="btn h-8 w-8 justify-center p-0" title="Back to the worklist">
          <ArrowLeft size={14} />
        </Link>
        <Avatar id={p.id} name={p.name} size={38} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[17px] font-semibold tracking-tight">{p.name}</h1>
            {open.length ? <Chip tone="amber">{open.length} open follow-up{open.length > 1 ? "s" : ""}</Chip> : (gaps.unanalyzed.length ? <Chip tone="slate">Nothing tracked yet</Chip> : <Chip tone="emerald">No open tracked follow-ups</Chip>)}
            {overdue > 0 && <Chip tone="rose">{overdue} overdue</Chip>}
            {gaps.proof > 0 && <Chip tone="teal">{gaps.proof} proof to check</Chip>}
            {gaps.unreviewed > 0 && <Chip tone="sky">{gaps.unreviewed} result{gaps.unreviewed > 1 ? "s" : ""} awaiting review</Chip>}
            {gaps.waitingOrders > 0 && <Chip tone="slate">{gaps.waitingOrders} order{gaps.waitingOrders > 1 ? "s" : ""} waiting</Chip>}
            {gaps.unanalyzed.length > 0 && <Chip tone="violet">{gaps.unanalyzed.length} record{gaps.unanalyzed.length > 1 ? "s" : ""} not analyzed yet</Chip>}
            <span className="text-[11px] text-ink-4">{/_[0-9a-f]{6}$/.test(p.id) ? "Added from an uploaded record" : "Preloaded patient"}</span>
          </div>
          <div className="text-[12px] text-ink-3">
            {ageOf(p.dob, state.asOf)} years · DOB {fmtDate(p.dob)} · {state.documents.length} record{state.documents.length === 1 ? "" : "s"} · Care team: {p.careTeam.map((m) => `${m.name} (${m.role})`).join(", ")}
          </div>
        </div>
        <ConfidenceSummary />
        <div className="ml-auto">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "records", label: "Raw records", icon: <Eye size={12} /> },
              { value: "ai", label: "CareThread view", icon: <Sparkles size={12} /> },
            ]}
          />
        </div>
      </div>

      <TimeTravel state={live.data!} asOf={asOf} setAsOf={setAsOf} />

      {mode === "records" ? (
        <div className="grid gap-3 lg:grid-cols-[320px_minmax(0,1fr)]" style={{ height: "calc(100vh - 220px)" }}>
          <div className="card scroll-thin overflow-auto">
            <div className="card-head">
              <FileText size={13} className="text-ink-3" /> Records as received <span className="font-normal text-ink-3">{state.documents.length}</span>
            </div>
            {[...state.documents]
              .sort((a, b) => (a.occurredAt ?? a.receivedAt).localeCompare(b.occurredAt ?? b.receivedAt))
              .map((d) => (
                <button key={d.id} onClick={() => setDocId(d.id)} className={`flex w-full items-start gap-2.5 border-b border-[var(--line)] px-3.5 py-2.5 text-left hover:bg-[var(--surface-2)] ${(docId ?? state.documents[0]?.id) === d.id ? "bg-blue-50" : ""}`}>
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_VAR[DOC_TYPE[d.type].tone] }} />
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-medium">{d.title}</span>
                    <span className="block text-[11px] text-ink-3">
                      {DOC_TYPE[d.type].label} · {fmtDate(d.occurredAt ?? d.documentedAt)}
                    </span>
                  </span>
                </button>
              ))}
          </div>
          <div className="card min-h-0 overflow-hidden">
            <SourceViewer doc={doc ?? state.documents[0] ?? null} plain />
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_440px]">
          <div className="flex min-w-0 flex-col gap-3">
            <section data-tour="followups">
              <div className="eyebrow mb-2">Follow-ups</div>
              <TaskList selected={selected} onSelect={(id) => router.replace(`/app/cases/${patientId}?task=${id === selected ? "" : id}`, { scroll: false })} />
            </section>
            <TimeMachine />
            <ClinicalQuestion />
            <Understanding />
            <OrdersTable />
            <ReviewFlags patientId={patientId} />
            <section className="card">
              <div className="card-head">
                <History size={13} className="text-ink-3" /> Case timeline
                <span className="font-normal text-ink-3">concern, orders, results and findings in the order they happened</span>
              </div>
              <div className="p-3">
                <Thread />
              </div>
            </section>
          </div>
          <div data-tour="rightpane" className="card flex h-[75vh] flex-col overflow-hidden lg:sticky lg:top-[60px] lg:h-[calc(100vh-76px)]">
            <div className="flex border-b border-[var(--line)]">
              {(["source", "ask", "changes", "agents"] as const).map((k) => (
                <button key={k} onClick={() => setRight(k)} aria-pressed={right === k} className={`relative flex h-9 flex-1 items-center justify-center gap-1.5 text-[12.5px] ${right === k ? "font-semibold text-ink" : "text-ink-3 hover:text-ink-2"}`}>
                  {k === "source" ? <BookOpenText size={13} /> : k === "ask" ? <MessageCircleQuestion size={13} /> : k === "changes" ? <History size={13} /> : <Bot size={13} />}
                  {k === "source" ? "Source" : k === "ask" ? "Ask" : k === "changes" ? "What changed" : "AI runs"}
                  {right === k && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[var(--accent)]" />}
                </button>
              ))}
            </div>
            <div className={`min-h-0 flex-1 ${right === "ask" ? "" : "hidden"}`}>
              <Assistant key={patientId} />
            </div>
            {right !== "ask" && <div className="min-h-0 flex-1">{right === "source" ? <SourceViewer doc={doc} onClose={docId ? () => { setActive(null); setDocId(null); } : undefined} /> : right === "changes" ? <Changes /> : <AgentRuns />}</div>}
          </div>
        </div>
      )}
    </CaseContext.Provider>
  );
}

/** Replay: the case as CareThread knew it when each record arrived (the engine answers "as of"). */
function TimeTravel({ state, asOf, setAsOf }: { state: CaseState; asOf: string | null; setAsOf: (v: string | null) => void }) {
  const points = useMemo(() => [...new Set(state.documents.map((d) => d.receivedAt))].sort(), [state.documents]);
  const [playing, setPlaying] = useState(false);
  const idx = asOf ? points.indexOf(asOf) : points.length;
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      const next = idx + 1;
      if (next >= points.length) {
        setAsOf(null);
        setPlaying(false);
      } else setAsOf(points[next]);
    }, 1600);
    return () => clearTimeout(t);
  }, [playing, idx, points, setAsOf]);
  const doc = asOf ? state.documents.find((d) => d.receivedAt === asOf) : null;
  return (
    <div className={`card mb-3 flex items-center gap-3 px-3 py-2 ${asOf ? "border-blue-300 bg-blue-50/40" : ""}`}>
      <button
        className="btn h-7 w-7 justify-center p-0"
        title={playing ? "Pause" : "Replay how the case was built"}
        onClick={() => {
          if (!playing && !asOf) setAsOf(points[0]);
          setPlaying(!playing);
        }}
      >
        {playing ? <Pause size={12} /> : <Play size={12} />}
      </button>
      <span className="text-[12px] font-medium">Replay</span>
      <div className="relative mx-2 flex h-5 flex-1 items-center">
        <div className="absolute right-0 left-0 h-[2px] rounded-full bg-[var(--surface-3)]" />
        <div className="absolute left-0 h-[2px] rounded-full bg-[var(--accent)] transition-all duration-500" style={{ width: `${(idx / Math.max(1, points.length)) * 100}%` }} />
        {[...points, "now"].map((pt, i) => (
          <button
            key={pt}
            onClick={() => {
              setPlaying(false);
              setAsOf(i >= points.length ? null : points[i]);
            }}
            title={pt === "now" ? "Now" : `${state.documents.find((d) => d.receivedAt === pt)?.title} · ${fmtDate(pt)}`}
            className="absolute h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 transition-transform hover:scale-125"
            style={{ left: `${(i / Math.max(1, points.length)) * 100}%`, background: i <= idx ? "var(--accent)" : "white", borderColor: i <= idx ? "var(--accent)" : "var(--line-2)" }}
          />
        ))}
      </div>
      <span className="hidden w-[260px] truncate text-right text-[12px] sm:block">
        {asOf ? (
          <>
            <b className="text-violet">As of {fmtDate(asOf)}</b> <span className="text-ink-3">· {doc?.title}</span>
          </>
        ) : (
          <span className="text-ink-3">Now · {fmtDate(state.asOf)}</span>
        )}
      </span>
    </div>
  );
}

function Understanding() {
  const { state } = useCase();
  const [all, setAll] = useState(false);
  if (!state.summary.length) return null;
  const items = all ? state.summary : state.summary.slice(0, 4);
  return (
    <section className="card">
      <div className="card-head">
        <Sparkles size={13} className="text-ink-3" /> What CareThread understands
        <span className="font-normal text-ink-3">every line cites the record</span>
        {state.summary.length > 4 && (
          <button onClick={() => setAll(!all)} className="ml-auto text-[12px] font-medium text-[var(--accent)] hover:underline">
            {all ? "Show less" : `Show all ${state.summary.length}`}
          </button>
        )}
      </div>
      <ul>
        {items.map((s, i) => (
          <li key={i} className="grid gap-x-3 gap-y-1 border-b border-[var(--line)] px-3.5 py-2.5 last:border-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="text-[12.5px] leading-snug">
              {s.text} <Chip tone={PROVENANCE[s.provenance].tone}>{PROVENANCE[s.provenance].label}</Chip>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              {s.citations.slice(0, 1).map((c, j) => (
                <Cite key={j} c={c} tone={PROVENANCE[s.provenance].tone} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Tracer-style loop table for this patient: every order, whether its result came back, how long it has been open. */
function OrdersTable() {
  const { state, patientId, readOnly, setActive } = useCase();
  const { actor } = useSession();
  const { run, busy } = useAction();
  if (!state.orders.length && !state.results.length) return null;
  const clinician = actor.kind === "user" && actor.role === "clinician";
  const rows = state.orders.map((o) => {
    const r = state.results.find((x) => x.orderId === o.id || state.edges.some((e) => e.kind === "result_of" && e.from === x.id && e.to === o.id && e.status === "accepted"));
    const rdoc = r ? state.documents.find((d) => d.id === r.documentId) : undefined;
    const end = rdoc?.occurredAt ?? state.asOf;
    return { o, r, rdoc, days: o.orderedAt ? relDays(o.orderedAt, end) : null };
  });
  const unlinked = state.results.filter((r) => !rows.some((x) => x.r?.id === r.id));
  return (
    <section className="card overflow-hidden">
      <div className="card-head">
        <CheckCheck size={13} className="text-ink-3" /> Orders and results
        <span className="font-normal text-ink-3">did each test come back, and has anyone reviewed it</span>
      </div>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Order</th>
              <th className="w-[100px]">Ordered</th>
              <th className="w-[120px]">Loop</th>
              <th className="w-[90px]">Days</th>
              <th>Result</th>
              <th className="w-[130px]">Reviewed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ o, r, rdoc, days }) => {
              const canceled = o.state === "canceled" || o.state === "replaced";
              return (
                <tr key={o.id} className="!cursor-default">
                  <td>
                    <div className="font-medium">{o.label}</div>
                    <div className="text-[11px] text-ink-3">{o.reason ? `Reason: ${o.reason}` : "Reason not documented"}</div>
                  </td>
                  <td className="text-ink-2 tabular-nums">{spokenOnly(state, o.id) ? <Chip tone="orange">Said, not ordered</Chip> : fmtDate(o.orderedAt)}</td>
                  <td>{spokenOnly(state, o.id) ? <Chip tone="orange">Never ordered</Chip> : canceled ? <Chip tone="slate">{o.state === "replaced" ? "Replaced" : "Canceled"}</Chip> : r ? (r.reviewedBy ? <Chip tone="emerald">Reviewed</Chip> : <Chip tone="amber">Result in, review pending</Chip>) : <Chip tone="rose">Waiting</Chip>}</td>
                  <td className="tabular-nums" style={{ color: !r && !canceled && (days ?? 0) > 21 ? "var(--rose)" : undefined }}>
                    {days !== null && days < 0 ? <span className="text-[var(--amber)]" title="A result dated before its order cannot complete it. A clinician should check this link.">result predates order</span> : days !== null ? `${days} d` : "—"}
                  </td>
                  <td className="max-w-0">
                    {rdoc ? (
                      <button className="block w-full truncate text-left text-[12.5px] text-[var(--accent)] hover:underline" onClick={() => r?.summaryCitations[0] && setActive(r.summaryCitations[0], "teal")}>
                        {rdoc.title}
                      </button>
                    ) : (
                      <span className="text-ink-3">{canceled ? "—" : "Not received"}</span>
                    )}
                    {r?.orderMatch && r.orderMatch.level !== "high" && <div className="text-[11px] text-amber">Match confidence {r.orderMatch.level}</div>}
                    {r?.values?.length ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {r.values.slice(0, 6).map((v, k) => {
                          const f = rangeFlag(v.value, v.refRange);
                          const critical = /critical/i.test(v.citation.quote);
                          return (
                            <button
                              key={k}
                              onClick={() => setActive(v.citation, f ? "rose" : "teal")}
                              title={`Reference range in the report: ${v.refRange ?? "not stated"}`}
                              className="rounded border px-1.5 py-0.5 text-[11px] tabular-nums hover:bg-[var(--surface-2)]"
                              style={{ borderColor: f ? "rgba(255,92,122,.45)" : "var(--line)", color: f ? "var(--rose)" : "var(--ink-2)" }}
                            >
                              {v.name} {v.value}
                              {v.unit && !String(v.value).trim().toLowerCase().endsWith(v.unit.toLowerCase()) ? ` ${v.unit}` : ""} {f && <b>{f}</b>}
                              {critical && <b> critical</b>}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    {r ? (
                      r.reviewedBy ? (
                        <span className="text-[12px] text-emerald">Reviewed</span>
                      ) : readOnly ? (
                        <span className="text-ink-3">Not yet</span>
                      ) : clinician ? (
                        <button className="btn h-6 text-[11.5px]" disabled={!!busy} onClick={() => run(r.id, (a) => apiPost(`/api/results/${r.id}/review`, a, { patientId }), "Result marked reviewed. Reviewing never closes a follow-up by itself.")}>
                          Mark reviewed
                        </button>
                      ) : (
                        <span className="text-[11.5px] text-ink-3">Clinician only</span>
                      )
                    ) : (
                      <span className="text-ink-4">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {unlinked.map((r) => (
              <tr key={r.id} className="!cursor-default">
                <td>
                  <div className="font-medium">{state.documents.find((d) => d.id === r.documentId)?.title}</div>
                  <div className="text-[11px] text-ink-3">Result with no matching order</div>
                </td>
                <td className="text-ink-4">—</td>
                <td>
                  <Chip tone="slate">No order</Chip>
                </td>
                <td className="text-ink-4">—</td>
                <td className="max-w-0 truncate text-ink-2">{r.summary}</td>
                <td>{r.reviewedBy ? <span className="text-[12px] text-emerald">Reviewed</span> : <span className="text-ink-3">Not yet</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReviewFlags({ patientId }: { patientId: string }) {
  const q = useApi<ReviewQueue>(`/api/cases/${patientId}/review-queue`);
  const { state, setActive, readOnly } = useCase();
  const { run, busy } = useAction();
  const [noteFor, setNoteFor] = useState<{ key: string; decision: "corrected" | "dismissed" } | null>(null);
  const [note, setNote] = useState("");
  const [showDone, setShowDone] = useState(false);
  // A step that never ran ("find_incidental failed: ...") has nothing to accept or correct; the
  // "Analysis incomplete" notice and the AI runs tab already show it.
  const items = (q.data?.items ?? []).filter((x) => !/^[a-z_]+ failed: /i.test(x.reason));
  const done = q.data?.resolved ?? [];
  if (!items.length && !done.length) return null;
  // The quoted words in a flag ("FERRITIN 6 L ng/mL 15-150"), located in the record so a person can see them in place.
  const sourceOf = (x: ReviewQueue["items"][number]): Citation | null => {
    const quote = /"([^"]{3,300})"/.exec(x.reason)?.[1];
    const doc = state.documents.find((d) => d.id === x.documentId);
    if (!doc) return null;
    const at = quote ? doc.text.indexOf(quote) : -1;
    return at >= 0 ? { documentId: doc.id, start: at, end: at + quote!.length, quote: quote! } : { documentId: doc.id, start: 0, end: Math.min(80, doc.text.length), quote: doc.text.slice(0, Math.min(80, doc.text.length)) };
  };
  const decide = (key: string, decision: "accepted" | "corrected" | "dismissed", n?: string) =>
    run(`rv-${key}`, (a) => apiPost(`/api/cases/${patientId}/review-queue`, a, { key, decision, note: n }), decision === "accepted" ? "Accepted. Saved to the case." : decision === "corrected" ? "Correction saved." : "Dismissed, with your reason.").then(() => {
      setNoteFor(null);
      setNote("");
      q.reload();
    });
  return (
    <section className="card overflow-hidden">
      <div className="card-head">
        <AlertTriangle size={13} className="text-amber" /> Flagged for human review
        <span className="font-normal text-ink-3">where the AI was unsure, the engine kept the record’s own words and asks a person</span>
        {items.length > 0 && <Chip tone="amber">{items.length} to decide</Chip>}
        {done.length > 0 && (
          <button className="ml-auto text-[11.5px] font-normal text-ink-3 hover:text-ink" onClick={() => setShowDone(!showDone)}>
            {showDone ? "Hide" : "Show"} {done.length} decided
          </button>
        )}
      </div>
      <ul>
        {items.slice(0, 12).map((x, i) => {
          const src = sourceOf(x);
          const missedValue = /missed (finding|result|value)/i.test(x.reason) && state.results.some((r) => r.documentId === x.documentId);
          return (
            <li key={x.key} className="border-b border-[var(--line)] px-3.5 py-2 last:border-0" style={{ "--i": i } as CSSProperties}>
              <div className="flex items-start gap-3">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px]">{x.reason}</div>
                  <div className="text-[11px] text-ink-3">
                    {x.documentTitle ?? "Case"} · {fmtDate(x.at)} · {x.sources.map((s) => UNCERTAINTY[s as keyof typeof UNCERTAINTY] ?? s).join(", ")}
                  </div>
                </div>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-4">
                {src && (
                  <button className="btn btn-ghost h-6 text-[11.5px]" onClick={() => setActive(src, "amber")}>
                    <Eye size={11} /> See it in the record
                  </button>
                )}
                {!readOnly && (
                  <>
                    <button className="btn h-6 text-[11.5px]" disabled={!!busy} onClick={() => decide(x.key, "accepted")} title={missedValue ? "Adds these exact words to the result's summary" : "Marks it as reviewed and relevant"}>
                      <CheckCheck size={11} /> {missedValue ? "Accept: add to the result" : "Accept"}
                    </button>
                    <button className="btn btn-ghost h-6 text-[11.5px]" onClick={() => setNoteFor({ key: x.key, decision: "corrected" })}>
                      Correct
                    </button>
                    <button className="btn btn-ghost h-6 text-[11.5px]" onClick={() => setNoteFor({ key: x.key, decision: "dismissed" })}>
                      Dismiss
                    </button>
                  </>
                )}
              </div>
              {noteFor?.key === x.key && (
                <div className="fade mt-1.5 flex flex-wrap gap-1.5 pl-4">
                  <input
                    autoFocus
                    className="field h-7 min-w-[220px] flex-1 text-[12px]"
                    placeholder={noteFor.decision === "corrected" ? "What is right (e.g. 'Return in 2 weeks is a visit, not a test')" : "Why it doesn't matter"}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && note.trim() && decide(x.key, noteFor.decision, note.trim())}
                  />
                  <button className="btn h-7 text-[11.5px]" disabled={!note.trim() || !!busy} onClick={() => decide(x.key, noteFor.decision, note.trim())}>
                    Save {noteFor.decision === "corrected" ? "correction" : "dismissal"}
                  </button>
                  <button className="btn btn-ghost h-7 text-[11.5px]" onClick={() => setNoteFor(null)}>
                    Cancel
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {showDone && (
        <ul className="border-t border-[var(--line)] bg-[var(--surface-2)]">
          {done.map((d) => (
            <li key={d.key} className="flex items-start gap-2.5 px-3.5 py-1.5 text-[11.5px]">
              <Chip tone={d.decision === "accepted" ? "emerald" : d.decision === "corrected" ? "sky" : "slate"}>{d.decision}</Chip>
              <span className="min-w-0 flex-1 text-ink-2">
                {d.reason}
                {d.note ? <span className="text-ink-3"> · “{d.note}”</span> : null}
                <span className="text-ink-4"> · {d.by}, {fmtDate(d.decidedAt)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Question journey: each documented clinical question, why it has its status, how it moved across the records, and what would settle it. */
function ClinicalQuestion() {
  const { state, setActive } = useCase();
  if (!state.concerns.length) return null;
  const STATUS: Record<string, { label: string; tone: "violet" | "sky" | "emerald" | "slate" | "amber" }> = {
    suspected: { label: "Suspected", tone: "violet" },
    investigating: { label: "Being investigated", tone: "sky" },
    established: { label: "Established", tone: "emerald" },
    previously_considered: { label: "Previously considered", tone: "slate" },
    not_pursued: { label: "Ruled out / not pursued", tone: "slate" },
    unclear: { label: "Status unclear", tone: "amber" },
  };
  const DOT: Record<string, string> = { violet: "var(--violet)", sky: "var(--sky)", emerald: "var(--emerald)", slate: "var(--ink-4)", amber: "var(--amber)" };
  return (
    <section className="card">
      <div className="card-head">
        <Target size={13} className="text-ink-3" /> Question journey
        <span className="font-normal text-ink-3">what the clinician was trying to find out, and how far it got</span>
      </div>
      {state.concerns.map((c) => {
        const quote = c.citations[0]?.quote ?? "";
        const doc = state.documents.find((d) => d.id === c.citations[0]?.documentId);
        const sentence = doc && c.citations[0] ? doc.text.slice(Math.max(0, doc.text.lastIndexOf("\n", c.citations[0].start)), Math.max(doc.text.indexOf("\n", c.citations[0].end), c.citations[0].end)) : quote;
        const lbl = c.label.toLowerCase();
        const alts = alternativesIn(`${c.label} ${sentence}`).filter((a) => !lbl.includes(a.toLowerCase()) && !a.toLowerCase().includes(lbl.replace(/^(evaluate for|r\/o|rule out)\s+/, "")));
        const tests = state.orders.filter((o) => o.concernIds.includes(c.id));
        const st = STATUS[c.status] ?? { label: c.status, tone: "slate" as const };
        const steps = c.history?.length ? c.history : [{ documentId: c.citations[0]?.documentId ?? "", at: (doc?.occurredAt ?? doc?.receivedAt ?? state.asOf).slice(0, 10), status: c.status, citation: c.citations[0], reason: "", by: "ai" as const }];
        // What would settle it: a linked test still waiting, an answer that arrived, or nothing ordered at all.
        const answered = tests.map((o) => ({ o, r: state.results.find((r) => r.orderId === o.id) })).filter((x) => x.r);
        const waiting = tests.filter((o) => !state.results.some((r) => r.orderId === o.id) && o.state !== "canceled" && o.state !== "replaced");
        const open = c.status === "suspected" || c.status === "investigating";
        const lastAt = steps[steps.length - 1]?.at;
        const idle = lastAt ? relDays(lastAt, state.asOf) : 0;
        // Stalled = a workup was started and then nothing: no test waiting, no answer, 30+ days. (A passing impression is not "stalled".)
        const stalled = c.status === "investigating" && !waiting.length && !answered.length && idle > 30;
        return (
          <div key={c.id} className="border-b border-[var(--line)] px-3.5 py-3 last:border-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[14px] font-semibold">{c.label}</span>
              <Chip tone={st.tone}>{st.label}</Chip>
              {stalled && <Chip tone="amber">Stalled {idle} days</Chip>}
              {c.confidence.level !== "high" && <Chip tone="slate">Extraction confidence {c.confidence.level}</Chip>}
            </div>
            {c.statusReason && (
              <div className="mb-2 flex items-start gap-1.5 text-[12px] text-ink-2">
                <span className={`mt-px shrink-0 rounded px-1 text-[10.5px] font-semibold ${c.statusReason.by === "rules" ? "bg-[var(--surface-3)] text-ink-2" : "bg-violet-50 text-violet-700"}`}>{c.statusReason.by === "rules" ? "Rule" : "AI judge"}</span>
                <span>{c.statusReason.text}</span>
              </div>
            )}
            <ol className="relative mb-2 flex flex-wrap items-stretch gap-x-1 gap-y-2">
              {steps.map((h, k) => {
                const t = STATUS[h.status] ?? STATUS.unclear;
                const d = state.documents.find((x) => x.id === h.documentId);
                return (
                  <li key={`${h.documentId}-${k}`} className="fade-up flex items-stretch" style={{ animationDelay: `${k * 70}ms` }}>
                    {k > 0 && <span className="mx-1 self-center text-ink-4">→</span>}
                    <button type="button" onClick={() => h.citation && setActive(h.citation, "violet")} className="group max-w-[260px] rounded-md border border-[var(--line)] px-2 py-1.5 text-left transition hover:-translate-y-px hover:border-[var(--line-2)] hover:bg-[var(--surface-2)]" title={h.reason || undefined}>
                      <div className="flex items-center gap-1.5 text-[11px] text-ink-3">
                        <span className="h-2 w-2 rounded-full" style={{ background: DOT[t.tone] }} />
                        {fmtDate(h.at)} · {d?.title ?? "record"}
                      </div>
                      <div className="text-[12px] font-semibold">{t.label}</div>
                      {h.citation && <div className="line-clamp-2 text-[11.5px] text-ink-2 italic">“{h.citation.quote}”</div>}
                    </button>
                  </li>
                );
              })}
              <li className="fade-up flex items-stretch" style={{ animationDelay: `${steps.length * 70}ms` }}>
                <span className="mx-1 self-center text-ink-4">→</span>
                <div className={`max-w-[280px] rounded-md border border-dashed px-2 py-1.5 text-[12px] ${stalled ? "border-amber-300 bg-amber-50/60" : "border-[var(--line-2)]"}`}>
                  <div className="text-[11px] text-ink-3">What would settle it</div>
                  {answered.length > 0 ? (
                    answered.map(({ o, r }) => (
                      <button key={o.id} type="button" className="block text-left font-medium text-[var(--accent)] hover:underline" onClick={() => r!.summaryCitations[0] && setActive(r!.summaryCitations[0], "teal")}>
                        Answer arrived: {o.label}
                      </button>
                    ))
                  ) : waiting.length > 0 ? (
                    waiting.map((o) => (
                      <div key={o.id} className="font-medium">
                        Waiting on {o.label}
                        {o.orderedAt ? <span className="font-normal text-ink-3"> · ordered {fmtDate(o.orderedAt)}</span> : null}
                      </div>
                    ))
                  ) : open ? (
                    <div className="font-medium">{stalled ? "Nothing ordered to answer it, and nothing new for " + idle + " days" : "Nothing ordered to answer it yet"}</div>
                  ) : (
                    <div className="font-medium">{c.status === "established" ? "Answered: documented as established" : c.status === "not_pursued" ? "Closed: ruled out or no longer pursued" : "Needs the original record"}</div>
                  )}
                </div>
              </li>
            </ol>
            {alts.length > 0 && (
              <div className="text-[12px] text-ink-2">
                <span className="text-ink-3">Alternatives the note names: </span>
                {alts.join(" · ")}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** How sure the engine was when reading and matching this case. About extraction, never a diagnosis probability. */
function ConfidenceSummary() {
  const { state } = useCase();
  const t = confidenceTally(state);
  if (!t.total) return null;
  return (
    <div className="hidden items-center gap-2 rounded-md border border-[var(--line)] px-2.5 py-1 text-[11.5px] lg:flex" title="Confidence of reading and matching the records. Not a diagnosis probability.">
      <span className="text-ink-3">{t.total} facts read:</span>
      <span className="font-semibold text-emerald tabular-nums">{t.high} high</span>
      <span className="font-semibold text-amber tabular-nums">{t.medium} medium</span>
      <span className="font-semibold text-rose tabular-nums">{t.low} low</span>
      {t.flagged > 0 && <span className="text-ink-3">· {t.flagged} steps flagged for review</span>}
    </div>
  );
}

function CaseSkeleton() {
  return (
    <div>
      <Skeleton className="mb-3 h-[64px]" />
      <Skeleton className="mb-3 h-10" />
      <div className="mb-2 text-[12px] text-ink-3">Rebuilding the case from its event log…</div>
      <div className="grid gap-3 lg:grid-cols-[1fr_440px]">
        <Skeleton className="h-[60vh]" />
        <Skeleton className="h-[60vh]" />
      </div>
    </div>
  );
}
