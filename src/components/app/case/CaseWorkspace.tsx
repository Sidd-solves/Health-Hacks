"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { ArrowLeft, Bot, Eye, FileStack, History, Pause, Play, Sparkles, BookOpenText } from "lucide-react";
import type { CaseState, Citation } from "@/shared/types";
import { useApi } from "@/ui/api";
import { DOC_TYPE, PROVENANCE, TONE_VAR, fmtDate, type Tone } from "@/ui/labels";
import { Avatar, Chip, Skeleton } from "../ui";
import { AgentRuns } from "./AgentRuns";
import { Changes } from "./Changes";
import { CaseContext, Cite, useCase, type CaseCtx } from "./context";
import { SourceViewer } from "./SourceViewer";
import { TaskList } from "./TaskPanel";
import { Thread } from "./Thread";

export function CaseWorkspace() {
  const { patientId } = useParams<{ patientId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const [asOf, setAsOf] = useState<string | null>(null);
  const [mode, setMode] = useState<"ai" | "records">("ai");
  const [active, setActiveC] = useState<Citation | null>(null);
  const [activeTone, setTone] = useState<Tone>("sky");
  const [docId, setDocId] = useState<string | null>(null);
  const [right, setRight] = useState<"source" | "changes" | "agents">("source");
  const selected = search.get("task");

  const live = useApi<CaseState>(`/api/cases/${patientId}`, { poll: 6000 });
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

  if (live.error) return <div className="panel p-6 text-[13px]">{live.error.message}</div>;
  if (!ctx || !state) return <CaseSkeleton />;

  const doc = state.documents.find((d) => d.id === docId) ?? null;
  const p = state.patient;
  const open = state.tasks.filter((t) => !["verified", "declined", "replaced", "deferred"].includes(t.outcome)).length;

  return (
    <CaseContext.Provider value={ctx}>
      <div className="mx-auto max-w-[1600px]">
        {/* header */}
        <div className="rise mb-3 flex flex-wrap items-center gap-3">
          <Link href="/app" className="btn h-8 w-8 justify-center p-0" title="Back to worklist">
            <ArrowLeft size={14} />
          </Link>
          <Avatar id={p.id} name={p.name} size={36} />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[18px] font-semibold tracking-tight">{p.name}</h1>
              <Chip tone={open ? "amber" : "emerald"}>{open ? `${open} unfinished` : "Nothing unfinished"}</Chip>
            </div>
            <div className="text-[11.5px] text-ink-3">
              DOB {fmtDate(p.dob)} · {state.documents.length} records · care team {p.careTeam.map((m) => m.name).join(", ")}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ModeToggle mode={mode} setMode={setMode} />
          </div>
        </div>

        <TimeTravel state={live.data!} asOf={asOf} setAsOf={setAsOf} />

        {mode === "records" ? (
          <div key="records" className="fade grid gap-3 lg:grid-cols-[320px_1fr]" style={{ height: "calc(100vh - 210px)" }}>
            <div className="panel scroll-thin overflow-auto p-1.5">
              {[...state.documents]
                .sort((a, b) => (a.occurredAt ?? a.receivedAt).localeCompare(b.occurredAt ?? b.receivedAt))
                .map((d, i) => (
                  <button
                    key={d.id}
                    onClick={() => setDocId(d.id)}
                    className={`rise row-hover flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left ${docId === d.id ? "bg-white/6" : ""}`}
                    style={{ "--i": i } as CSSProperties}
                  >
                    <span className="h-7 w-1 rounded-full" style={{ background: TONE_VAR[DOC_TYPE[d.type].tone] }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium">{d.title}</span>
                      <span className="block text-[10.5px] text-ink-3">
                        {DOC_TYPE[d.type].label} · {fmtDate(d.occurredAt ?? d.documentedAt)}
                      </span>
                    </span>
                  </button>
                ))}
            </div>
            <div className="panel min-h-0 overflow-hidden">
              <SourceViewer doc={doc ?? state.documents[0] ?? null} plain />
            </div>
          </div>
        ) : (
          <div key="ai" className="fade grid gap-3 xl:grid-cols-[300px_minmax(0,1fr)_380px] lg:grid-cols-[280px_minmax(0,1fr)]">
            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                <FileStack size={12} className="text-violet" /> The thread
              </div>
              <Thread />
            </div>
            <div className="min-w-0">
              <Understanding />
              <TaskList selected={selected} onSelect={(id) => router.replace(`/app/cases/${patientId}?task=${id === selected ? "" : id}`, { scroll: false })} />
            </div>
            <div className="lg:col-span-2 xl:col-span-1">
              <div className="panel sticky top-16 flex flex-col overflow-hidden" style={{ height: "calc(100vh - 140px)" }}>
                <div className="flex border-b border-white/6 p-1">
                  {(["source", "changes", "agents"] as const).map((k) => (
                    <button key={k} onClick={() => setRight(k)} className={`flex h-7 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12px] transition-colors ${right === k ? "bg-white/8 font-semibold" : "text-ink-3 hover:text-ink-2"}`}>
                      {k === "source" ? <BookOpenText size={12} className="text-sky" /> : k === "changes" ? <History size={12} className="text-violet" /> : <Bot size={12} className="text-teal" />}
                      {k === "source" ? "Source" : k === "changes" ? "What changed" : "AI runs"}
                    </button>
                  ))}
                </div>
                <div className="min-h-0 flex-1">{right === "source" ? <SourceViewer doc={doc} onClose={doc ? () => setActive(null) : undefined} /> : right === "changes" ? <Changes /> : <AgentRuns />}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </CaseContext.Provider>
  );
}

function ModeToggle({ mode, setMode }: { mode: "ai" | "records"; setMode: (m: "ai" | "records") => void }) {
  return (
    <div className="relative flex rounded-xl border border-white/8 bg-white/[.03] p-0.5">
      <span
        className="absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-[10px] transition-all duration-500"
        style={{ left: mode === "records" ? 2 : "50%", transitionTimingFunction: "cubic-bezier(.16,1,.3,1)", background: mode === "ai" ? "var(--brand)" : "rgba(160,180,255,.14)", boxShadow: mode === "ai" ? "0 6px 20px -6px rgba(76,201,255,.8)" : undefined }}
      />
      <button onClick={() => setMode("records")} className={`relative flex h-7 w-[124px] items-center justify-center gap-1.5 text-[12px] font-semibold ${mode === "records" ? "text-ink" : "text-ink-3"}`}>
        <Eye size={13} /> Raw records
      </button>
      <button onClick={() => setMode("ai")} className={`relative flex h-7 w-[124px] items-center justify-center gap-1.5 text-[12px] font-semibold ${mode === "ai" ? "text-[#04121a]" : "text-ink-3"}`}>
        <Sparkles size={13} /> CareThread view
      </button>
    </div>
  );
}

/** Replay the case: step through the moments each record arrived; the engine answers "as of" each one. */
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
    }, 1700);
    return () => clearTimeout(t);
  }, [playing, idx, points, setAsOf]);
  const at = (i: number) => (i >= points.length ? null : points[i]);
  const doc = asOf ? state.documents.find((d) => d.receivedAt === asOf) : null;
  return (
    <div className="panel rise mb-3 flex items-center gap-3 px-3 py-2" style={{ "--i": 1 } as CSSProperties}>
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
      <History size={13} className="text-violet" />
      <div className="relative flex h-6 flex-1 items-center">
        <div className="absolute right-0 left-0 h-[3px] rounded-full bg-white/6" />
        <div className="absolute left-0 h-[3px] rounded-full transition-all duration-700" style={{ width: `${(idx / Math.max(1, points.length)) * 100}%`, background: "linear-gradient(90deg,var(--violet),var(--sky),var(--teal))", boxShadow: "0 0 10px var(--sky)" }} />
        {[...points, "now"].map((pt, i) => (
          <button
            key={pt}
            onClick={() => {
              setPlaying(false);
              setAsOf(at(i));
            }}
            title={pt === "now" ? "Now" : `${state.documents.find((d) => d.receivedAt === pt)?.title} · ${fmtDate(pt)}`}
            className="absolute h-3 w-3 -translate-x-1/2 rounded-full transition-transform hover:scale-150"
            style={{ left: `${(i / Math.max(1, points.length)) * 100}%`, background: i <= idx ? "var(--sky)" : "var(--night-3)", boxShadow: i === idx ? "0 0 0 3px rgba(76,201,255,.3), 0 0 12px var(--sky)" : "0 0 0 1.5px rgba(160,180,255,.3)" }}
          />
        ))}
      </div>
      <span className="w-[230px] truncate text-right text-[11.5px]">
        {asOf ? (
          <>
            <span className="text-violet">As of {fmtDate(asOf)}</span>
            <span className="text-ink-3"> · {doc?.title}</span>
          </>
        ) : (
          <span className="text-ink-3">Live · {fmtDate(state.asOf)}</span>
        )}
      </span>
    </div>
  );
}

function Understanding() {
  const { state } = useCase();
  const [all, setAll] = useState(false);
  const items = all ? state.summary : state.summary.slice(0, 4);
  if (!state.summary.length) return null;
  return (
    <div className="panel rise mb-3 p-3">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
        <Sparkles size={12} className="text-teal" /> What CareThread understands
        {state.summary.length > 4 && (
          <button onClick={() => setAll(!all)} className="ml-auto text-[11px] font-normal tracking-normal text-sky normal-case hover:underline">
            {all ? "Show less" : `Show all ${state.summary.length}`}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-2">
        {items.map((s, i) => (
          <div key={i} className="rise grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1" style={{ "--i": i } as CSSProperties}>
            <span className="mt-1.5 h-1.5 w-1.5 rounded-full" style={{ background: TONE_VAR[PROVENANCE[s.provenance].tone], boxShadow: `0 0 8px ${TONE_VAR[PROVENANCE[s.provenance].tone]}` }} />
            <div>
              <span className="text-[12.5px] leading-snug">{s.text}</span>{" "}
              <span className="text-[10.5px]" style={{ color: TONE_VAR[PROVENANCE[s.provenance].tone] }}>
                {PROVENANCE[s.provenance].label}
              </span>
              <div className="mt-1 flex flex-wrap gap-1">
                {s.citations.slice(0, 2).map((c, j) => (
                  <Cite key={j} c={c} tone={PROVENANCE[s.provenance].tone} />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CaseSkeleton() {
  return (
    <div className="mx-auto max-w-[1600px]">
      <div className="mb-3 flex items-center gap-3">
        <Skeleton className="h-9 w-9 rounded-full" />
        <Skeleton className="h-6 w-60" />
      </div>
      <Skeleton className="mb-3 h-10" />
      <div className="mb-2 text-[12px] text-ink-3">Rebuilding the case from its event log…</div>
      <div className="grid gap-3 xl:grid-cols-[300px_1fr_380px]">
        <Skeleton className="h-[60vh]" />
        <Skeleton className="h-[60vh]" />
        <Skeleton className="h-[60vh]" />
      </div>
    </div>
  );
}
