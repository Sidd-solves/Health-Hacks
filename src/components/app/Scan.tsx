"use client";
import Link from "next/link";
import { hiddenMask } from "@/ui/recordText";
import { useRouter } from "next/navigation";
import { Fragment as Frag, memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight, CheckCircle2, Loader2, UserPlus, Sparkles, GitCompareArrows, Download, FileText, Gauge, Play, Quote as QuoteIcon, Radar, RotateCcw, Search, ShieldCheck, X } from "lucide-react";
import type { CaseState } from "@/shared/types";
import { apiGet, apiPost, useApi, useSession } from "@/ui/api";
import { useAllCases } from "@/ui/data";
import { fmtDate } from "@/ui/labels";
import { unanalyzedDocs } from "@/ui/caseGaps";
import { generateCohort, type ScanDoc, type ScanPatient } from "@/ui/scan/cohort";
import { describe, isOpen, scanPatient, selfCheck, summarize, type ScanFind, type ScanSummary } from "@/ui/scan/scanner";
import { Chip, CountUp, Segmented, Skeleton } from "./ui";

type Size = "0" | "100" | "250" | "500" | "1000";
type CellState = "idle" | "clear" | "closed" | "waiting" | "open" | "late" | "lost";
const CELL: Record<CellState, { color: string; label: string }> = {
  idle: { color: "#e9e3d7", label: "Not read yet" },
  clear: { color: "#cfd8d3", label: "No follow-up needed" },
  closed: { color: "#10b981", label: "Evidence it was done" },
  waiting: { color: "#93a7c4", label: "Not due yet" },
  open: { color: "#f59e0b", label: "Open, due now" },
  late: { color: "#f43f5e", label: "Overdue" },
  lost: { color: "#9f1239", label: "Over a year late" },
};

interface Result {
  patients: ScanPatient[];
  finds: ScanFind[];
  byPatient: Map<string, ScanFind[]>;
  cell: Map<string, CellState>;
  summary: ScanSummary;
  computeMs: number;
  today: string;
  check: ReturnType<typeof selfCheck>;
  agreement: { agree: number; total: number; skipped: number; rows: { name: string; id: string; engine: boolean; scan: boolean }[] } | null;
}
let LAST: { size: Size; demo: boolean; result: Result } | null = null; // survives navigating away and back

function cellOf(fs: ScanFind[]): CellState {
  const open = fs.filter(isOpen);
  if (open.some((f) => (f.daysLate ?? 0) > 365)) return "lost";
  if (open.some((f) => f.status === "overdue")) return "late";
  if (open.length) return "open";
  if (fs.some((f) => f.status === "not_due")) return "waiting";
  if (fs.some((f) => f.status === "closed" || f.status === "closed_outside" || f.status === "declined")) return "closed";
  return "clear";
}

/** Engine CaseState → the scanner's plain record list (the scanner reads text only). */
function fromCase(s: CaseState): ScanPatient {
  const map = (t: string): ScanDoc["type"] =>
    t === "imaging_report" || t === "lab_report" || t === "appointment" || t === "patient_message" || t === "outside_record" ? (t as ScanDoc["type"]) : "visit_note";
  return {
    id: s.patient.id,
    name: s.patient.name,
    age: 0,
    source: "demo",
    docs: s.documents.map((d) => ({ id: d.id, type: map(d.type), title: d.title, date: (d.occurredAt ?? d.documentedAt ?? d.receivedAt).slice(0, 10), text: d.text })),
  };
}

function runScan(size: number, demo: Map<string, CaseState> | null, today: string): Result {
  const generated = generateCohort(size, today);
  const real = demo ? [...demo.values()].map(fromCase) : [];
  // Mix the demo cases into the population.
  // Scatter them at seeded random positions so they don't form a visible pattern in the grid.
  const patients: ScanPatient[] = [...generated];
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (const p of real) patients.splice(Math.floor(rand() * (patients.length + 1)), 0, p);

  const t0 = performance.now();
  const finds = patients.flatMap((p) => scanPatient(p, today));
  const computeMs = performance.now() - t0;
  const byPatient = new Map<string, ScanFind[]>();
  for (const f of finds) byPatient.set(f.patientId, [...(byPatient.get(f.patientId) ?? []), f]);
  const cell = new Map(patients.map((p) => [p.id, cellOf(byPatient.get(p.id) ?? [])]));

  // Cross-check with the full engine on the demo cases: does each agree on "has an unfinished recommended follow-up"?
  let agreement: Result["agreement"] = null;
  if (demo) {
    // Only patients the AI has fully read: for the rest the engine has tracked nothing yet, so there is nothing to compare.
    const read = [...demo.values()].filter((s) => unanalyzedDocs(s).length === 0);
    const rows = read.map((s) => ({
      id: s.patient.id,
      name: s.patient.name,
      engine: s.tasks.some((t) => t.kind === "follow_up_recommendation" && !["verified", "declined", "replaced", "deferred", "evidence_found"].includes(t.outcome)),
      scan: (byPatient.get(s.patient.id) ?? []).some((f) => isOpen(f) || f.status === "not_due"),
    }));
    agreement = { agree: rows.filter((x) => x.engine === x.scan).length, total: rows.length, skipped: demo.size - read.length, rows };
  }
  return { patients, finds, byPatient, cell, summary: summarize(patients, finds), computeMs, today, check: selfCheck(patients, finds), agreement };
}

const RUN_MS = 9000; // pacing so people can watch; the real compute time is shown separately

export function Scan() {
  const clock = useApi<{ now: string }>("/api/demo/clock");
  const demoCases = useAllCases();
  const [size, setSize] = useState<Size>(LAST?.size ?? "500");
  const [withDemo, setWithDemo] = useState(LAST?.demo ?? true);
  const [result, setResult] = useState<Result | null>(LAST?.result ?? null);
  const [shown, setShown] = useState(LAST ? LAST.result.patients.length : 0);
  const [running, setRunning] = useState(false);
  const raf = useRef<number | null>(null);

  const start = useCallback(() => {
    const today = (clock.data?.now ?? new Date().toISOString()).slice(0, 10);
    const res = runScan(Number(size), withDemo || size === "0" ? demoCases : null, today);
    LAST = { size, demo: withDemo, result: res };
    setResult(res);
    setShown(0);
    setRunning(true);
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / (res.patients.length < 60 ? 3500 : RUN_MS));
      const eased = 1 - Math.pow(1 - k, 2.2);
      setShown(Math.round(eased * res.patients.length));
      if (k < 1) raf.current = requestAnimationFrame(tick);
      else setRunning(false);
    };
    raf.current = requestAnimationFrame(tick);
  }, [clock.data, size, withDemo, demoCases]);
  useEffect(() => () => void (raf.current && cancelAnimationFrame(raf.current)), []);
  const skip = () => {
    if (raf.current) cancelAnimationFrame(raf.current);
    setShown(result?.patients.length ?? 0);
    setRunning(false);
  };

  const done = !!result && !running && shown >= result.patients.length;
  const live = useMemo(() => {
    if (!result) return null;
    const pts = result.patients.slice(0, shown);
    const ids = new Set(pts.map((p) => p.id));
    return summarize(pts, result.finds.filter((f) => ids.has(f.patientId)));
  }, [result, shown]);

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="page-head">
          <h1 className="flex items-center gap-2 text-[18px] font-semibold tracking-tight">
            <Radar size={18} className="text-[var(--accent)]" /> Lost Patients scan
          </h1>
          <p className="text-[12px] text-ink-3">A clinic population, plus the patients already in CareThread. Find everyone whose follow-up nobody finished, each with the sentence that proves it.</p>
        </div>
      </div>

      <div data-tour="scan" className="card mb-3 flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="text-[12.5px] font-medium">Population</span>
        <Segmented
          value={size}
          onChange={(v) => !running && setSize(v)}
          options={[
            { value: "0", label: "Only my patients" },
            { value: "100", label: "100" },
            { value: "250", label: "250" },
            { value: "500", label: "500" },
            { value: "1000", label: "1,000" },
          ]}
        />
        <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px]">
          <input type="checkbox" checked={withDemo || size === "0"} disabled={running || size === "0"} onChange={(e) => setWithDemo(e.target.checked)} className="accent-[var(--accent)]" />
          Include your {demoCases?.size ?? 0} CareThread patients
        </label>
        <span className="text-[11.5px] text-ink-4">Only patients with a full case appear in Patients. Quick scan: plain rules, no AI. Any patient can become a full case in one click.</span>
        <div className="ml-auto flex items-center gap-2">
          {running && (
            <button className="btn" onClick={skip}>
              Skip to results
            </button>
          )}
          <button className="btn btn-primary h-9 px-4 text-[13px]" disabled={running || !clock.data || ((withDemo || size === "0") && !demoCases)} onClick={start}>
            {result ? <RotateCcw size={14} /> : <Play size={14} />} {running ? "Scanning…" : result ? "Run again" : "Run scan"}
          </button>
        </div>
      </div>

      {!result ? (
        <Intro size={Number(size) + (withDemo ? (demoCases?.size ?? 0) : 0)} />
      ) : (
        <>
          <div className="mb-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Grid result={result} shown={shown} running={running} />
            <div className="flex flex-col gap-3">
              <Counters s={live!} total={result.patients.length} shown={shown} running={running} />
              <Feed result={result} shown={shown} />
            </div>
          </div>
          {done && <Results result={result} />}
        </>
      )}
    </div>
  );
}

function Intro({ size }: { size: number }) {
  const steps = [
    ["Find", "Supported follow-up recommendations, and sentences that say none is needed."],
    ["Match", "Later records with the same test on the same body part count as proof. A visit for something else does not."],
    ["Time", "The window comes from the report's own words; unclear timing is flagged for review."],
    ["Rank", "Most late first, raised by the report's urgent wording, a barrier, or a visit that only looks like follow-up."],
  ];
  const cols = size > 600 ? 42 : size > 300 ? 34 : size > 150 ? 26 : 18;
  return (
    <>
    <div className="card fade-up mb-3 grid gap-px overflow-hidden bg-[var(--line)] md:grid-cols-4">
      {steps.map(([t, b], i) => (
        <div key={t} className="fade-up bg-white p-4" style={{ animationDelay: `${i * 60}ms` }}>
          <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-[var(--accent)] text-[11px] text-white">{i + 1}</span> {t}
          </div>
          <p className="text-[12.5px] leading-relaxed text-ink-2">{b}</p>
        </div>
      ))}
    </div>
    <section className="card overflow-hidden">
      <div className="card-head">
        <Gauge size={13} className="text-ink-3" /> Ready to read {size.toLocaleString()} patients
        <span className="ml-auto font-normal text-ink-3">one square each</span>
      </div>
      <div className="grid gap-[3px] p-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} aria-hidden>
        {Array.from({ length: size }, (_, i) => (
          <span key={i} className="idle-breathe aspect-square rounded-[3px] bg-[var(--surface-3)]" style={{ animationDelay: `${(i % cols) * 40 + Math.floor(i / cols) * 25}ms` }} />
        ))}
      </div>
    </section>
    </>
  );
}

function Grid({ result, shown, running }: { result: Result; shown: number; running: boolean }) {
  const n = result.patients.length;
  const cols = n > 600 ? 42 : n > 300 ? 34 : n > 150 ? 26 : 18;
  const counts = useMemo(() => {
    const c: Record<CellState, number> = { idle: 0, clear: 0, closed: 0, waiting: 0, open: 0, late: 0, lost: 0 };
    result.patients.forEach((p, i) => c[i < shown ? result.cell.get(p.id)! : "idle"]++);
    return c;
  }, [result, shown]);
  return (
    <section className="card overflow-hidden">
      <div className="card-head">
        <Gauge size={13} className="text-ink-3" /> {running ? "Reading records" : "Every patient, one square each (counted per patient)"}
        <span className="ml-auto font-normal text-ink-3 tabular-nums">
          {shown.toLocaleString()} / {n.toLocaleString()}
        </span>
      </div>
      <div className="p-3">
        <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} role="img" aria-label={`${counts.lost + counts.late + counts.open} of ${n} patients have an unfinished follow-up`}>
          {result.patients.map((p, i) => (
            <Cell key={p.id} name={p.name} demo={p.source === "demo"} st={i < shown ? result.cell.get(p.id)! : "idle"} reading={running && i >= shown && i < shown + cols} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-ink-3">
          {(["lost", "late", "open", "waiting", "closed", "clear"] as CellState[]).map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: CELL[k].color }} />
              {CELL[k].label} <b className="font-semibold text-ink-2 tabular-nums">{counts[k]}</b>
            </span>
          ))}
          {result.agreement && (
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] ring-1 ring-slate-500 ring-offset-1" /> In CareThread
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

const Cell = memo(function Cell({ name, demo, st, reading }: { name: string; demo: boolean; st: CellState; reading: boolean }) {
  return (
    <span
      title={st !== "idle" ? `${name}: ${CELL[st].label}${demo ? " (demo case)" : ""}` : undefined}
      className={`aspect-square rounded-[3px] ${st !== "idle" ? "scan-pop" : ""} ${reading ? "scan-reading" : ""} ${demo && st !== "idle" ? "ring-1 ring-slate-500 ring-offset-1" : ""}`}
      style={{ background: CELL[st].color }}
    />
  );
});

function Counters({ s, total, shown, running }: { s: ScanSummary; total: number; shown: number; running: boolean }) {
  const tiles: { n: number; label: string; c: string }[] = [
    { n: s.records, label: "records read", c: "var(--ink-3)" },
    { n: s.recommendations, label: "follow-ups recommended", c: "var(--accent)" },
    { n: s.closed, label: "follow-ups closed with proof", c: "#059669" },
    { n: s.lostPatients, label: "patients with one unfinished", c: "#d97706" },
    { n: s.overdue, label: "follow-ups overdue", c: "#be123c" },
    { n: s.overYear, label: "follow-ups over a year late", c: "#e11d48" },
  ];
  return (
    <section className="card overflow-hidden">
      <div className="h-1 bg-[var(--surface-3)]">
        <div className="h-full bg-[var(--accent)] transition-[width] duration-200" style={{ width: `${(shown / Math.max(1, total)) * 100}%` }} />
      </div>
      <div className="grid grid-cols-2 gap-px bg-[var(--line)]">
        {tiles.map((t) => (
          <div key={t.label} className="bg-white px-3 py-2.5">
            <div className="stat-num text-[26px] leading-none tabular-nums" style={{ color: t.c }}>
              {running ? t.n.toLocaleString() : <CountUp value={t.n} />}
            </div>
            <div className="mt-1 text-[11.5px] text-ink-3">{t.label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Feed({ result, shown }: { result: Result; shown: number }) {
  const items = useMemo(() => {
    const out: ScanFind[] = [];
    for (let i = shown - 1; i >= 0 && out.length < 6; i--) {
      const fs = (result.byPatient.get(result.patients[i].id) ?? []).filter(isOpen);
      if (fs.length) out.push(fs.sort((a, b) => b.priority - a.priority)[0]);
    }
    return out;
  }, [result, shown]);
  return (
    <section className="card min-h-0 flex-1 overflow-hidden">
      <div className="card-head">
        <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" /> Found just now
      </div>
      <ul aria-live="polite" className="divide-y divide-[var(--line)]">
        {items.length === 0 && <li className="px-3 py-6 text-center text-[12px] text-ink-3">Unfinished follow-ups will appear here as they are found.</li>}
        {items.map((f) => (
          <li key={`${f.patientId}-${f.quote.start}`} className="feed-in px-3 py-2">
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium">
              <span className="truncate">{f.patientName}</span>
              <span className="text-ink-4">·</span>
              <span className="truncate text-ink-2">{f.test}</span>
              <span className="ml-auto shrink-0">
                <LateChip f={f} />
              </span>
            </div>
            <div className="mt-0.5 line-clamp-1 text-[11.5px] text-ink-3 italic">“{f.quote.text}”</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LateChip({ f }: { f: ScanFind }) {
  if (f.status === "closed" || f.status === "closed_outside") return <Chip tone="emerald">{f.status === "closed_outside" ? "Done elsewhere" : "Closed"}</Chip>;
  if (f.status === "declined") return <Chip tone="slate">Patient declined</Chip>;
  if (f.status === "not_due") return <Chip tone="sky">Not due yet</Chip>;
  if (f.status === "not_needed") return <Chip tone="slate">None needed</Chip>;
  if (f.status === "no_timing") return <Chip tone="violet">No timing given</Chip>;
  if (f.status === "due") return <Chip tone="amber">Due now</Chip>;
  const d = f.daysLate ?? 0;
  return <Chip tone={d > 365 ? "rose" : "orange"}>{d > 365 ? `${(d / 365).toFixed(1)} yrs late` : `${d} days late`}</Chip>;
}

type Filter = "open" | "lost" | "fake" | "barrier" | "closed" | "not_needed";

interface Deep {
  verdict?: "confirmed_open" | "actually_done" | "no_real_recommendation" | "not_due_yet" | "needs_a_person";
  summary?: string;
  quotes?: { label: string; docId: string; quote: string }[];
  cached?: boolean;
  unavailable?: boolean;
}
const VERDICT: Record<NonNullable<Deep["verdict"]>, { label: string; tone: "amber" | "emerald" | "slate" | "sky" | "violet" }> = {
  confirmed_open: { label: "AI confirms: still open", tone: "amber" },
  actually_done: { label: "AI disagrees: looks done", tone: "emerald" },
  no_real_recommendation: { label: "AI disagrees: no real recommendation", tone: "slate" },
  not_due_yet: { label: "AI: not due yet", tone: "sky" },
  needs_a_person: { label: "AI: needs a person", tone: "violet" },
};
const findKey = (f: ScanFind) => `${f.patientId}-${f.reportDocId}-${f.quote.start}`;

function Results({ result }: { result: Result }) {
  const { actor } = useSession();
  const [deep, setDeep] = useState<Map<string, Deep | "loading">>(new Map());
  const deepRead = (fs: ScanFind[]) => {
    for (const f of fs) {
      const k = findKey(f);
      if (deep.has(k)) continue;
      setDeep((m) => new Map(m).set(k, "loading"));
      const p = result.patients.find((x) => x.id === f.patientId);
      apiPost<Deep>("/api/scan/deep-read", actor, {
        patientName: f.patientName,
        today: result.today,
        test: f.test,
        scanStatus: f.status,
        docs: (p?.docs ?? []).map((d) => ({ id: d.id, type: d.type, title: d.title, date: d.date, text: d.text.slice(0, 8000) })),
      })
        .then((r) => setDeep((m) => new Map(m).set(k, r)))
        .catch(() => setDeep((m) => new Map(m).set(k, { unavailable: true })));
    }
  };
  const s = result.summary;
  const [filter, setFilter] = useState<Filter>("open");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<ScanFind | null>(null);
  const rows = useMemo(() => {
    const base = result.finds.filter((f) =>
      filter === "open" ? isOpen(f) : filter === "lost" ? isOpen(f) && (f.daysLate ?? 0) > 365 : filter === "fake" ? isOpen(f) && !!f.falseCompletion : filter === "barrier" ? isOpen(f) && !!f.barrier : filter === "closed" ? f.status === "closed" || f.status === "closed_outside" || f.status === "declined" : f.status === "not_needed",
    );
    const needle = q.trim().toLowerCase();
    return base.filter((f) => !needle || `${f.patientName} ${f.test} ${f.quote.text}`.toLowerCase().includes(needle)).sort((a, b) => b.priority - a.priority || (b.daysLate ?? 0) - (a.daysLate ?? 0));
  }, [result, filter, q]);
  const [limit, setLimit] = useState(40);

  return (
    <div className="flex flex-col gap-3">
      <section className="card fade-up overflow-hidden border-l-4 border-l-[#e11d48]">
        <div className="flex flex-wrap items-center gap-4 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-[20px] leading-tight font-semibold tracking-tight">
              {s.lostPatients} of {s.patients.toLocaleString()} patients have a follow-up nobody finished.
            </div>
            <div className="mt-1 text-[13px] text-ink-2">
              {s.overYear} are more than a year late. {s.falseCompletions} look done because of a later visit that was for something else. {s.barriers} told the care team what was in the way. Every one links to the sentence that proves it.
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn" onClick={() => download("lost-patients.csv", toCsv(result), "text/csv")}>
              <Download size={13} /> CSV
            </button>
            <button className="btn" onClick={() => download("lost-patients.fhir.json", toFhir(result), "application/fhir+json")}>
              <Download size={13} /> FHIR Tasks
            </button>
          </div>
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-3">
        <Funnel s={s} />
        <Lateness result={result} />
        <ByTest result={result} />
      </div>

      <TrustStrip result={result} />

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] px-3 py-2">
          <span className="text-[13px] font-semibold">Review list</span>
          <button className="btn h-7" onClick={() => deepRead(rows.slice(0, 5))} aria-label="Deep read top 5 with AI" title="Claude re-reads each patient's records and confirms or corrects the rules, with exact quotes">
            <Sparkles size={12} /> Deep read top 5 with AI
          </button>
          <span className="text-[11.5px] text-ink-3">ordered by how late, raised by the report&apos;s urgent wording. A priority for review, not a clinical risk score.</span>
          <div className="ml-auto flex max-w-full flex-wrap items-center gap-2">
            <div className="scroll-thin max-w-full overflow-x-auto [&>div]:w-max">
            <Segmented
              value={filter}
              onChange={(v) => {
                setFilter(v);
                setLimit(40);
              }}
              options={[
                { value: "open", label: `Unfinished follow-ups ${s.open}` },
                { value: "lost", label: `Over a year ${s.overYear}` },
                { value: "fake", label: `Looks done ${s.falseCompletions}` },
                { value: "barrier", label: `Barrier ${s.barriers}` },
                { value: "closed", label: `Closed ${s.closed}` },
                { value: "not_needed", label: `None needed ${s.notNeeded}` },
              ]}
            />
            </div>
            <span className="relative">
              <Search size={13} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-4" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a patient or test" aria-label="Find a patient or test" className="field h-7 w-[190px] pl-8" />
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th className="w-[46px]">#</th>
                <th>Patient</th>
                <th>Follow-up the report asked for</th>
                <th className="w-[120px]">Report</th>
                <th className="w-[130px]">Status</th>
                <th>Why it is on the list</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((f, i) => (
                <tr key={`${f.patientId}-${f.reportDocId}-${f.quote.start}`} onClick={() => setSel(f)} className={sel === f ? "sel" : ""} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setSel(f)}>
                  <td className="text-ink-4 tabular-nums">{i + 1}</td>
                  <td>
                    <div className="font-medium">{f.patientName}</div>
                    <div className="text-[11px] text-ink-4">{f.source === "demo" ? "In CareThread" : "Generated"}</div>
                  </td>
                  <td className="max-w-[380px]">
                    <div className="font-medium">{f.test}</div>
                    <div className="line-clamp-1 text-[11.5px] text-ink-3 italic">“{f.quote.text}”</div>
                  </td>
                  <td className="text-[12px] text-ink-2">{fmtDate(f.reportDate)}</td>
                  <td>
                    <LateChip f={f} />
                  </td>
                  <td className="max-w-[340px] text-[12px] text-ink-2">
                    {f.why.length ? f.why.join(" · ") : f.evidence ? `Proof: ${f.evidence.title}, ${fmtDate(f.evidence.date)}` : "—"}
                    {(() => {
                      const d = deep.get(findKey(f));
                      if (!d) return null;
                      if (d === "loading") return <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ink-3"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" /> Claude is re-reading the records…</div>;
                      if (d.unavailable || !d.verdict) return <div className="mt-1 text-[11.5px] text-ink-3">Deep read unavailable right now: no live Claude answer and no recording for this patient.</div>;
                      return (
                        <div className="fade mt-1.5 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-1.5">
                          <Chip tone={VERDICT[d.verdict].tone}>{VERDICT[d.verdict].label}</Chip>
                          <div className="mt-1 text-[11.5px] leading-snug text-ink-2">{d.summary}</div>
                          {d.quotes?.slice(0, 2).map((q) => (
                            <div key={q.label} className="mt-1 line-clamp-2 text-[11px] text-ink-3 italic">
                              {q.label}: “{q.quote}”
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-ink-3">
                    Nothing in this view.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {rows.length > limit && (
          <button className="w-full border-t border-[var(--line)] py-2 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[var(--surface-2)]" onClick={() => setLimit(limit + 60)}>
            Show more ({rows.length - limit} left)
          </button>
        )}
      </section>

      {sel && <Drawer f={sel} result={result} onClose={() => setSel(null)} />}
    </div>
  );
}

function Funnel({ s }: { s: ScanSummary }) {
  const steps = [
    { label: "Follow-ups recommended", n: s.recommendations, c: "var(--accent)" },
    { label: "Evidence it was done, or a decision", n: s.closed, c: "#10b981" },
    { label: "Not due yet", n: s.notDue, c: "#7581ad" },
    { label: "Still unfinished", n: s.open, c: "#f59e0b" },
    { label: "Past their window", n: s.overdue, c: "#fb7185" },
    { label: "Over a year late", n: s.overYear, c: "#e11d48" },
  ];
  const max = Math.max(1, s.recommendations);
  return (
    <section className="card p-3">
      <div className="mb-2 text-[13px] font-semibold">Where follow-ups go <span className="font-normal text-ink-3">(counted per follow-up)</span></div>
      <div className="flex flex-col gap-1.5">
        {steps.map((st, i) => (
          <div key={st.label}>
            <div className="mb-0.5 flex text-[11.5px] text-ink-2">
              {st.label}
              <b className="ml-auto tabular-nums">{st.n}</b>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
              <div className="bar-grow h-full rounded-full" style={{ width: `${(st.n / max) * 100}%`, background: st.c, animationDelay: `${i * 90}ms` } as CSSProperties} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 text-[11px] text-ink-4">{s.notNeeded} reports said no follow-up was needed and were correctly left alone.</div>
    </section>
  );
}

function Lateness({ result }: { result: Result }) {
  const open = result.finds.filter((f) => f.status === "overdue");
  const buckets = [
    { label: "< 3 mo", test: (d: number) => d <= 90 },
    { label: "3–6 mo", test: (d: number) => d > 90 && d <= 182 },
    { label: "6–12 mo", test: (d: number) => d > 182 && d <= 365 },
    { label: "1–2 yrs", test: (d: number) => d > 365 && d <= 730 },
    { label: "> 2 yrs", test: (d: number) => d > 730 },
  ].map((b) => ({ ...b, n: open.filter((f) => b.test(f.daysLate ?? 0)).length }));
  const max = Math.max(1, ...buckets.map((b) => b.n));
  return (
    <section className="card p-3">
      <div className="mb-2 text-[13px] font-semibold">How late the overdue ones are</div>
      <div className="flex h-[118px] items-end gap-2" role="img" aria-label={buckets.map((b) => `${b.label}: ${b.n}`).join(", ")}>
        {buckets.map((b, i) => (
          <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[11.5px] font-semibold tabular-nums">{b.n}</span>
            <div className="col-grow w-full rounded-t-md" style={{ height: `${(b.n / max) * 80}%`, background: i >= 3 ? "#e11d48" : "#fb7185", opacity: 0.55 + i * 0.1, animationDelay: `${i * 80}ms` }} />
            <span className="text-[10.5px] whitespace-nowrap text-ink-3">{b.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ByTest({ result }: { result: Result }) {
  const map = new Map<string, { open: number; total: number }>();
  for (const f of result.finds) {
    if (f.status === "not_needed") continue;
    const k = f.test;
    const v = map.get(k) ?? { open: 0, total: 0 };
    v.total++;
    if (isOpen(f)) v.open++;
    map.set(k, v);
  }
  const rows = [...map.entries()].sort((a, b) => b[1].open - a[1].open).slice(0, 6);
  const max = Math.max(1, ...rows.map((r) => r[1].total));
  return (
    <section className="card p-3">
      <div className="mb-2 text-[13px] font-semibold">Which follow-ups get lost</div>
      <div className="flex flex-col gap-1.5">
        {rows.map(([k, v], i) => (
          <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)_44px] items-center gap-2 text-[11.5px]">
            <span className="truncate text-ink-2" title={k}>
              {k}
            </span>
            <span className="relative h-2.5 overflow-hidden rounded-full bg-[var(--surface-3)]">
              <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-[var(--line-2)]" style={{ width: `${(v.total / max) * 100}%`, animationDelay: `${i * 70}ms` }} />
              <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-[#f59e0b]" style={{ width: `${(v.open / max) * 100}%`, animationDelay: `${i * 70 + 120}ms` }} />
            </span>
            <span className="text-right text-ink-3 tabular-nums">
              {v.open}/{v.total}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 text-[11px] text-ink-4">Amber: unfinished. Grey: all recommended.</div>
    </section>
  );
}

function TrustStrip({ result }: { result: Result }) {
  const a = result.agreement;
  const c = result.check;
  return (
    <section className="card grid gap-px overflow-hidden bg-[var(--line)] md:grid-cols-3">
      <div className="bg-white p-3">
        <div className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold">
          <ShieldCheck size={14} className="text-emerald" /> Checked against the full engine
        </div>
        {a ? (
          <>
            <div className="text-[13px]">
              Agreed on <b>{a.agree}</b> of {a.total} patients the AI has read about whether a recommended follow-up is unfinished.{a.skipped > 0 && <> {a.skipped} not read by AI yet, so not compared.</>} (Missing lab results and referrals are tracked by the full engine, not this quick scan.)
            </div>
            {a.agree < a.total && (
              <details className="mt-1 text-[11.5px] text-ink-3">
                <summary className="cursor-pointer">Where they differ</summary>
                <ul className="mt-1 list-disc pl-4">
                  {a.rows
                    .filter((r) => r.engine !== r.scan)
                    .map((r) => (
                      <li key={r.id}>
                        <Link className="text-[var(--accent)] hover:underline" href={`/app/cases/${r.id}`}>
                          {r.name}
                        </Link>
                        : engine says {r.engine ? "unfinished" : "nothing unfinished"}, quick scan says {r.scan ? "unfinished" : "nothing unfinished"}
                      </li>
                    ))}
                </ul>
              </details>
            )}
          </>
        ) : (
          <div className="text-[12.5px] text-ink-3">Include the demo cases to compare with the full engine.</div>
        )}
      </div>
      <div className="bg-white p-3">
        <div className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold">
          <CheckCircle2 size={14} className="text-emerald" /> Read the way it was written
        </div>
        <div className="text-[13px]">
          {c.total > 0 ? (
            <>
              On the generated records, the scan got <b>{c.right.toLocaleString()}</b> of {c.total.toLocaleString()} right (what the generator intended, scored after the scan).
            </>
          ) : (
            <>Only your uploaded patients were scanned, so there is no generated answer key. The full engine cross-check above is the comparison.</>
          )}
        </div>
      </div>
      <div className="bg-white p-3">
        <div className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold">
          <Gauge size={14} className="text-[var(--accent)]" /> How it runs
        </div>
        <div className="text-[13px]">
          {result.summary.records.toLocaleString()} records in <b>{result.computeMs < 1 ? "<1" : Math.round(result.computeMs)} ms</b> in your browser, with plain rules and no AI model. The run above is slowed so you can watch it.
        </div>
      </div>
    </section>
  );
}

function Drawer({ f, result, onClose }: { f: ScanFind; result: Result; onClose: () => void }) {
  const p = result.patients.find((x) => x.id === f.patientId)!;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose, f]);
  const marks = new Map<string, { q: { start: number; end: number }; tone: string; label: string }[]>();
  const add = (docId: string, q: { start: number; end: number }, tone: string, label: string) => marks.set(docId, [...(marks.get(docId) ?? []), { q, tone, label }]);
  add(f.quote.docId, f.quote, "rgba(255,181,71,.32)", "Recommendation");
  if (f.evidence) add(f.evidence.docId, f.evidence.quote, f.status === "declined" ? "rgba(159,180,216,.35)" : "rgba(59,228,139,.35)", f.status === "declined" ? "Decision" : "Proof");
  if (f.falseCompletion) add(f.falseCompletion.docId, f.falseCompletion.quote, "rgba(255,138,61,.32)", "Not the follow-up");
  if (f.barrier) add(f.barrier.docId, f.barrier.quote, "rgba(160,140,255,.32)", "Barrier");
  return (
    <div className="fixed inset-0 z-[55] flex justify-end bg-slate-900/25" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-label={`${f.patientName}: ${f.test}`} className="drawer-in flex h-full w-full max-w-[560px] flex-col bg-white shadow-2xl outline-none">
        <div className="flex items-start gap-3 border-b border-[var(--line)] px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-semibold">{f.patientName}</div>
            <div className="text-[12.5px] text-ink-3">
              {f.test} · report {fmtDate(f.reportDate)}
              {f.window && ` · window ${fmtDate(f.window.start)} to ${fmtDate(f.window.end)}`}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <LateChip f={f} />
              {f.falseCompletion && <Chip tone="orange">Looks done, isn&apos;t</Chip>}
              {f.barrier && <Chip tone="violet">{f.barrier.kind}</Chip>}
              {f.urgentWording && isOpen(f) && <Chip tone="amber">“{f.urgentWording}”</Chip>}
            </div>
          </div>
          <button className="btn btn-ghost h-8 w-8 justify-center p-0" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-auto p-4">
          {f.why.length > 0 && (
            <div className="mb-3 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-2.5 text-[12.5px]">
              <div className="mb-1 font-semibold">Why it is on the list</div>
              <ul className="list-disc pl-4 text-ink-2">
                {f.why.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {(f.falseCompletion || f.evidence) && <ProofCheck f={f} />}
          <div className="eyebrow mb-2">Records, oldest first</div>
          <ol className="relative flex flex-col gap-3 border-l border-[var(--line)] pl-4">
            {p.docs.map((d) => (
              <li key={d.id} className="relative">
                <span className="absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full border-2 border-white" style={{ background: marks.has(d.id) ? marks.get(d.id)![0].tone.replace("fe", "f9") : "#3a4778" }} />
                <div className="mb-1 flex items-center gap-1.5 text-[12.5px]">
                  <FileText size={12} className="text-ink-3" /> <b>{d.title}</b> <span className="text-ink-3">· {fmtDate(d.date)}</span>
                  {marks.get(d.id)?.map((m) => (
                    <span key={m.label} className="rounded px-1.5 text-[10.5px] font-medium" style={{ background: m.tone }}>
                      {m.label}
                    </span>
                  ))}
                </div>
                <Highlighted text={d.text} marks={marks.get(d.id) ?? []} />
              </li>
            ))}
          </ol>
        </div>
        <div className="flex items-center gap-2 border-t border-[var(--line)] px-4 py-2.5 text-[11.5px] text-ink-3">
          <QuoteIcon size={12} /> Highlights are the exact sentences the scan used.
          {p.source === "demo" ? (
            <Link href={`/app/cases/${p.id}`} className="btn btn-primary ml-auto h-8">
              Open full case <ArrowUpRight size={13} />
            </Link>
          ) : (
            <BuildCase p={p} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Proof check: the request next to the later record, compared on test, body site and side. */
function ProofCheck({ f }: { f: ScanFind }) {
  const other = f.falseCompletion ?? f.evidence!;
  const want = describe(`${f.reportTitle} ${f.quote.text}`);
  const got = describe(`${other.title} ${other.quote.text}`);
  const rows: [string, string | undefined, string | undefined][] = [
    ["Test", want.test, got.test],
    ["Body site", want.site, got.site],
    ["Side", want.side, got.side],
  ];
  const shown = rows.filter(([, a]) => a);
  const ok = f.status === "closed" || f.status === "closed_outside";
  return (
    <div className={`mb-3 overflow-hidden rounded-lg border ${ok ? "border-emerald-200" : "border-amber-200"}`}>
      <div className={`flex items-center gap-2 px-3 py-2 text-[12.5px] font-semibold ${ok ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
        <GitCompareArrows size={14} /> Proof check: {ok ? "this later record completes the request" : "this later record does not complete the request"}
      </div>
      <div className="grid grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)_28px] gap-x-2 gap-y-1 px-3 py-2 text-[12px]">
        <span />
        <span className="text-[11px] font-semibold text-ink-3">Requested ({fmtDate(f.reportDate)})</span>
        <span className="text-[11px] font-semibold text-ink-3">
          {other.title} ({fmtDate(other.date)})
        </span>
        <span />
        {shown.map(([k, a, b]) => {
          const match = !!b && a === b;
          return (
            <Frag key={k}>
              <span className="text-ink-3">{k}</span>
              <span className="font-medium">{a}</span>
              <span className={match ? "font-medium" : "text-ink-3"}>{b ?? "not mentioned"}</span>
              <span className={match ? "text-emerald" : "text-orange"} aria-label={match ? "matches" : "does not match"}>
                {match ? "✓" : "✗"}
              </span>
            </Frag>
          );
        })}
      </div>
      <div className="border-t border-[var(--line)] px-3 py-1.5 text-[11.5px] text-ink-3">
        {ok ? "Same test, same body site: it counts as done." : "A visit only counts when it is the same test on the same body site. This one stays open."}
      </div>
    </div>
  );
}

function Highlighted({ text, marks }: { text: string; marks: { q: { start: number; end: number }; tone: string }[] }) {
  const sorted = [...marks].sort((a, b) => a.q.start - b.q.start);
  const parts: React.ReactNode[] = [];
  let at = 0;
  const hide = hiddenMask(text); // demo tag line: kept in the record, not shown
  const shown = (a: number, b: number) => {
    let s = "";
    for (let k = a; k < b; k++) if (!hide[k]) s += text[k];
    return s;
  };
  sorted.forEach((m, i) => {
    if (m.q.start < at) return;
    parts.push(shown(at, m.q.start));
    parts.push(
      <mark key={i} className="rounded px-0.5" style={{ background: m.tone }}>
        {shown(m.q.start, m.q.end)}
      </mark>,
    );
    at = m.q.end;
  });
  parts.push(shown(at, text.length));
  return <pre className="mono rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-2.5 text-[11.5px] leading-relaxed whitespace-pre-wrap">{parts}</pre>;
}

function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function toCsv(r: Result) {
  const head = ["priority", "patient", "source", "follow_up", "report_date", "window_end", "days_late", "status", "looks_done_but_isnt", "barrier", "quote"];
  const rows = r.finds
    .filter(isOpen)
    .sort((a, b) => b.priority - a.priority)
    .map((f) => [f.priority, f.patientName, f.source, f.test, f.reportDate, f.window?.end ?? "", f.daysLate ?? "", f.status, f.falseCompletion ? "yes" : "", f.barrier?.kind ?? "", f.quote.text]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}
function toFhir(r: Result) {
  return JSON.stringify(
    {
      resourceType: "Bundle",
      type: "collection",
      meta: { tag: [{ display: "Fictional demo data" }] },
      entry: r.finds.filter(isOpen).map((f) => ({
        resource: {
          resourceType: "Task",
          status: "requested",
          intent: "plan",
          priority: (f.daysLate ?? 0) > 365 || f.urgentWording ? "urgent" : "routine",
          description: `${f.test} (${f.status === "overdue" ? `${f.daysLate} days past window` : f.status})`,
          for: { display: f.patientName },
          authoredOn: r.today,
          restriction: f.window ? { period: { start: f.window.start, end: f.window.end } } : undefined,
          note: [{ text: `Source: “${f.quote.text}” (${f.reportTitle}, ${f.reportDate})` }],
        },
      })),
    },
    null,
    2,
  );
}

export function ScanSkeleton() {
  return <Skeleton className="h-[70vh]" />;
}

/** Turn a scanned (simulated) patient into a real CareThread case: their records go through the full engine. */
function BuildCase({ p }: { p: ScanPatient }) {
  const { actor, bump, toast } = useSession();
  const router = useRouter();
  const [state, setState] = useState<string | null>(null);
  const go = async () => {
    setState("Starting");
    try {
      const year = new Date().getFullYear() - p.age;
      const type = (t: ScanDoc["type"]) => (t === "procedure_report" ? "imaging_report" : t);
      const r = await apiPost<{ patientId: string; documents: { id: string }[] }>("/api/packets/import", actor, {
        patient: { name: p.name, dob: `${year}-01-01` },
        records: p.docs.map((d) => ({ title: d.title, type: type(d.type), text: d.text, occurredAt: d.date })),
        sourceName: "Lost Patients scan",
      });
      for (let i = 0; i < 120; i++) {
        const c = await apiGet<CaseState>(`/api/cases/${r.patientId}`, actor).catch(() => null);
        const done = c ? c.documents.filter((d) => ["ready", "needs_attention", "failed"].includes(d.status)).length : 0;
        setState(`Reading ${Math.min(done + 1, r.documents.length)} of ${r.documents.length} records`);
        if (c && done >= r.documents.length) break;
        await new Promise((res) => setTimeout(res, 1000));
      }
      bump();
      router.push(`/app/cases/${r.patientId}`);
    } catch (e) {
      setState(null);
      toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <button className="btn btn-primary ml-auto h-8" disabled={!!state} onClick={go} title="Runs the full engine on this patient's records and adds them to Patients (birth year estimated from age)">
      {state ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} />} {state ?? "Build a full case"}
    </button>
  );
}
