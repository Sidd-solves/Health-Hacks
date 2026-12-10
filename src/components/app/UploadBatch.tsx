"use client";
/**
 * Many patients in one file (a clinic's batch). Review: one row per person found, matched to
 * CareThread's patients where name and birth date agree. Build: every case is built at once and
 * each tile is real case state, polled from the server.
 */
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, Check, ChevronDown, Layers, ListChecks, Loader2, RefreshCcw, ScanLine, Sparkles, UserPlus, Users } from "lucide-react";
import type { CaseState, DocumentIssue, DocumentType } from "@/shared/types";
import { apiGet, apiPost, useSession } from "@/ui/api";
import { DOC_TYPE, fmtDate } from "@/ui/labels";
import { isClosed, isLate } from "@/ui/data";
import { unanalyzedDocs } from "@/ui/caseGaps";
import { KIND_COLOR } from "./Upload";

export type BatchRec = { title: string; type: DocumentType; occurredAt?: string; author?: string; organization?: string; pages: number[]; text: string; issues: DocumentIssue[] };
export type BatchPerson = { name?: string; dob?: string; records: number[] };
type Match = { id: string; name: string } | null;
type Built = { key: number; name: string; patientId: string; created: boolean; documents: { id: string; title: string }[]; skipped?: { title: string; reason: string }[]; error?: string };

const kc = (t: DocumentType) => KIND_COLOR[t] ?? KIND_COLOR.default;
const initials = (n?: string) => (n ?? "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const HUES = ["var(--sky)", "var(--violet)", "var(--teal)", "var(--amber)", "var(--emerald)", "var(--orange)", "var(--ice)"];
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/**
 * Only what THIS file added: a follow-up raised from one of its records, proof one of its records
 * supplied, a barrier it reported. A patient already in CareThread keeps their older work out of these counts.
 */
type Ids = Set<string>;
/** The records a follow-up came from: the finding that recommends it, its order, its concerns. */
const sourceDocs = (s: CaseState, t: CaseState["tasks"][number]) => {
  const direct = [...(s.findings.find((f) => f.id === t.recommendationOf)?.citations ?? []), ...(s.orders.find((o) => o.id === t.orderId)?.citations ?? [])];
  return (direct.length ? direct : s.concerns.filter((c) => t.concernIds.includes(c.id)).flatMap((c) => c.citations)).map((c) => c.documentId);
};
const tasksFrom = (s: CaseState, ids: Ids) => s.tasks.filter((t) => !isClosed(t.outcome) && t.outcome !== "evidence_found" && sourceDocs(s, t).some((d) => ids.has(d)));
const proofFrom = (s: CaseState, ids: Ids) => s.tasks.filter((t) => t.outcome === "evidence_found" && t.evidence.some((e) => e.supports === "completion" && ids.has(e.documentId)));
const barriersFrom = (s: CaseState, ids: Ids) => s.barriers.filter((b) => b.status !== "addressed" && b.citations.some((c) => ids.has(c.documentId)));

export function BatchReview({ records, people, matches, setAside, readMs, onBuild }: { records: BatchRec[]; people: BatchPerson[]; matches: Match[]; setAside: number; readMs: number; onBuild: (sel: { person: BatchPerson; match: Match; name: string; dob: string }[]) => void }) {
  const [keep, setKeep] = useState(() => people.map(() => true));
  const [open, setOpen] = useState<number | null>(null);
  const [names, setNames] = useState(() => people.map((p) => p.name ?? ""));
  const [dobs, setDobs] = useState(() => people.map((p) => p.dob ?? ""));
  const ok = (i: number) => !!matches[i] || (names[i].trim().length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(dobs[i]));
  const chosen = people.map((p, i) => ({ i, p })).filter(({ i }) => keep[i] && ok(i));
  const known = chosen.filter(({ i }) => matches[i]).length;
  const recCount = chosen.reduce((n, { p }) => n + p.records.length, 0);
  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="card h-fit p-4 lg:sticky lg:top-3">
        <div className="kicker mb-2" style={{ "--c": "var(--violet)" } as CSSProperties}>
          MANY PATIENTS · ONE FILE
        </div>
        <div className="text-[34px] leading-none font-semibold tracking-tight tabular-nums">
          {people.length}
          <span className="ml-1.5 text-[14px] font-normal text-ink-3">people found</span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
          {[
            { k: "new", v: chosen.length - known, c: "var(--sky)" },
            { k: "already here", v: known, c: "var(--emerald)" },
            { k: "set aside", v: setAside, c: "var(--ink-3)" },
          ].map((t) => (
            <div key={t.k} className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-1 py-1.5">
              <div className="text-[17px] font-semibold tabular-nums" style={{ color: t.c }}>
                {t.v}
              </div>
              <div className="text-[10.5px] text-ink-3">{t.k}</div>
            </div>
          ))}
        </div>
        <button className="btn btn-primary mt-4 h-10 w-full justify-center text-[13.5px]" disabled={!chosen.length} onClick={() => onBuild(chosen.map(({ i, p }) => ({ person: p, match: matches[i], name: names[i].trim(), dob: dobs[i] })))}>
          <Sparkles size={14} /> Build {chosen.length} case{chosen.length === 1 ? "" : "s"}
        </button>
        <p className="mt-2 text-[11px] text-ink-3">
          Read in {secs(readMs)} · {recCount} records sorted to the right person by name and birth date, checked by code against each record&apos;s own words. Records for someone already in CareThread join their case.
        </p>
      </div>
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
          <Users size={14} className="text-[var(--violet)]" /> Who is in this file
          <span className="text-[11.5px] font-normal text-ink-3">tap a person to see their records · uncheck anyone who doesn&apos;t belong</span>
        </div>
        <div className="flex flex-col gap-1.5">
          {people.map((p, i) => {
            const m = matches[i];
            const hue = HUES[i % HUES.length];
            const recs = p.records.map((r) => records[r]);
            const scans = recs.filter((r) => r.issues.some((x) => /scan/i.test(x.message))).length;
            const unsure = recs.some((r) => r.issues.some((x) => x.kind === "patient_match_uncertain"));
            const isOpen = open === i;
            return (
              <div key={i} className="rise overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--line-2)]" style={{ "--i": Math.min(i, 14) } as CSSProperties}>
                <div className="flex cursor-pointer items-center gap-3 px-3 py-2" onClick={() => setOpen(isOpen ? null : i)}>
                  <input type="checkbox" className="accent-[var(--sky)]" checked={keep[i]} onClick={(e) => e.stopPropagation()} onChange={(e) => setKeep((k) => k.map((v, j) => (j === i ? e.target.checked : v)))} aria-label={`Include ${p.name ?? "this person"}`} />
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold" style={{ background: `color-mix(in oklab, ${hue} 20%, transparent)`, color: hue, boxShadow: `0 0 14px color-mix(in oklab, ${hue} 30%, transparent)` }}>
                    {initials(p.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[13px] font-medium">{p.name ?? "Name not found"}</span>
                      {m ? (
                        <span className="badge" style={{ "--c": "var(--emerald)" } as CSSProperties}>
                          <Check size={10} /> already in CareThread
                        </span>
                      ) : (
                        <span className="badge" style={{ "--c": "var(--sky)" } as CSSProperties}>
                          <UserPlus size={10} /> new patient
                        </span>
                      )}
                      {scans > 0 && (
                        <span className="badge" style={{ "--c": "var(--violet)" } as CSSProperties}>
                          <ScanLine size={10} /> scan
                        </span>
                      )}
                      {unsure && (
                        <span className="badge" style={{ "--c": "var(--amber)" } as CSSProperties}>
                          check who
                        </span>
                      )}
                    </div>
                    <div className="text-[11.5px] text-ink-3">
                      {p.dob ? `Born ${fmtDate(p.dob)}` : <span className="text-[var(--amber)]">birth date not found</span>} · {recs.length} record{recs.length === 1 ? "" : "s"}
                    </div>
                  </div>
                  <span className="hidden items-center gap-1 sm:flex">
                    {recs.map((r, k) => (
                      <span key={k} title={DOC_TYPE[r.type]?.label ?? r.type} className="h-5 w-1.5 rounded-full" style={{ background: kc(r.type), boxShadow: `0 0 8px ${kc(r.type)}` }} />
                    ))}
                  </span>
                  <ChevronDown size={14} className="shrink-0 text-ink-3 transition-transform" style={{ transform: isOpen ? "rotate(180deg)" : undefined }} />
                </div>
                {isOpen && (
                  <div className="fade border-t border-[var(--line)] bg-[var(--surface-2)] px-3 py-2">
                    {!m && (!p.name || !p.dob) && (
                      <div className="mb-2 flex flex-wrap gap-2">
                        <input className="field w-[180px]" placeholder="Name" value={names[i]} onChange={(e) => setNames((x) => x.map((v, j) => (j === i ? e.target.value : v)))} />
                        <input className="field mono w-[130px]" placeholder="YYYY-MM-DD" value={dobs[i]} onChange={(e) => setDobs((x) => x.map((v, j) => (j === i ? e.target.value : v)))} />
                      </div>
                    )}
                    {m && <div className="mb-1.5 text-[11.5px] text-ink-2">Same name and birth date as {m.name}: these records join their case and are checked against it.</div>}
                    {recs.map((r, k) => (
                      <div key={k} className="flex items-center gap-2 py-1 text-[12px]">
                        <span className="h-4 w-1 shrink-0 rounded-full" style={{ background: kc(r.type) }} />
                        <span className="truncate font-medium">{r.title}</span>
                        <span className="shrink-0 text-ink-3">
                          {DOC_TYPE[r.type]?.label ?? r.type} · {r.occurredAt ? fmtDate(r.occurredAt) : "date not found"} · p.{r.pages.join(", ")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Build every chosen person's case at once, then watch each one fill in from real case state. */
export function useBatchBuild(file: string) {
  const { actor, bump, toast } = useSession();
  const [built, setBuilt] = useState<Built[] | null>(null);
  const start = async (sel: { person: BatchPerson; match: Match; name: string; dob: string }[], records: BatchRec[], filePages?: number) => {
    const out: Built[] = [];
    // A few at a time: each call only saves the records (202); the reading runs on the server.
    for (let i = 0; i < sel.length; i += 5) {
      const part = await Promise.all(
        sel.slice(i, i + 5).map(async (s, k) => {
          const name = s.match?.name ?? s.name;
          try {
            const r = await apiPost<{ patientId: string; created: boolean; documents: { id: string; title: string }[]; skipped: { title: string; reason: string }[] }>("/api/packets/import", actor, {
              patient: s.match ? { id: s.match.id } : { name: s.name, dob: s.dob },
              records: s.person.records.map((n) => records[n]).map(({ title, type, text, occurredAt, author, organization, issues }) => ({ title, type, text, occurredAt, author, organization, issues })),
              sourceName: file,
              filePages,
            });
            return { key: i + k, name, ...r };
          } catch (e) {
            return { key: i + k, name, patientId: "", created: false, documents: [], error: e instanceof Error ? e.message : String(e) };
          }
        }),
      );
      out.push(...part);
      setBuilt([...out]);
    }
    const failed = out.filter((b) => b.error);
    if (failed.length) toast({ tone: "error", text: `${failed.length} could not be added: ${failed[0].error}` });
    bump();
  };
  return { built, start, reset: () => setBuilt(null) };
}

export function BatchBuilding({ built, total, onDone }: { built: Built[]; total: number; onDone: () => void }) {
  const { actor, bump } = useSession();
  const [cases, setCases] = useState<Map<string, CaseState>>(new Map());
  const [done, setDone] = useState(false);
  const fired = useRef(false);
  // The parent re-renders on every timer tick, so keep the callbacks in refs: the polling loop must not restart (and drop its answers) each render.
  const cb = useRef({ actor, bump, onDone });
  useEffect(() => {
    cb.current = { actor, bump, onDone };
  });
  useEffect(() => {
    if (done) return;
    let live = true;
    let inFlight = false;
    const tick = async () => {
      if (inFlight) return;
      inFlight = true;
      const ids = built.filter((b) => b.patientId);
      const got = await Promise.all(ids.map((b) => apiGet<CaseState>(`/api/cases/${b.patientId}`, cb.current.actor).catch(() => null)));
      inFlight = false;
      if (!live) return;
      const m = new Map<string, CaseState>();
      got.forEach((s, k) => s && m.set(ids[k].patientId, s));
      setCases(m);
      const finished =
        built.length === total &&
        ids.every((b) => {
          const s = m.get(b.patientId);
          return s && b.documents.every((d) => ["ready", "needs_attention", "failed"].includes(s.documents.find((x) => x.id === d.id)?.status ?? ""));
        });
      if (finished && !fired.current) {
        fired.current = true;
        setDone(true);
        cb.current.bump();
        cb.current.onDone();
      }
    };
    tick();
    const id = setInterval(tick, 1500);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [built, total, done]);

  const all = [...cases.values()];
  const mine = new Set(built.flatMap((b) => [...idsOf(b, cases.get(b.patientId))]));
  const open = all.flatMap((s) => tasksFrom(s, mine));
  const notRead = all.flatMap((s) => unanalyzedDocs(s).filter((d) => mine.has(d.id))).length;
  const docsDone = built.reduce((n, b) => n + b.documents.filter((d) => ["ready", "needs_attention", "failed"].includes(cases.get(b.patientId)?.documents.find((x) => x.id === d.id)?.status ?? "")).length, 0);
  const docsAll = built.reduce((n, b) => n + b.documents.length, 0);
  const nothingNew = built.length === total && !docsAll && built.some((b) => b.skipped?.length);
  const tiles = [
    { k: "Cases ready", v: built.filter((b) => isReady(b, cases.get(b.patientId))).length, c: "var(--emerald)" },
    { k: "Unfinished follow-ups", v: open.length, c: "var(--amber)" },
    { k: "Overdue", v: open.filter(isLate).length, c: "var(--rose)" },
    { k: "Barriers", v: all.flatMap((s) => barriersFrom(s, mine)).length, c: "var(--orange)" },
    { k: "Proof found", v: all.flatMap((s) => proofFrom(s, mine)).length, c: "var(--teal)" },
    ...(notRead ? [{ k: "Records not read by AI yet", v: notRead, c: "var(--violet)" }] : []),
    { k: "AI steps run", v: all.reduce((n, s) => n + s.aiRuns.filter((r) => r.inputDocumentIds.some((id) => mine.has(id))).length, 0), c: "var(--sky)" },
  ];
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2 text-[12.5px] text-ink-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)]">
            <div className="h-full rounded-full bg-[linear-gradient(90deg,var(--sky),var(--violet),var(--emerald))] transition-[width] duration-700" style={{ width: `${docsAll ? (docsDone / docsAll) * 100 : nothingNew ? 100 : 0}%` }} />
          </div>
          <span className="mono tabular-nums">{nothingNew ? "Nothing new: every record was already in CareThread" : `${docsDone}/${docsAll || "…"} records read`}</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: total }, (_, i) => built[i]).map((b, i) => (
            <PersonTile key={i} b={b} s={b ? cases.get(b.patientId) : undefined} i={i} />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {tiles.map((t, i) => (
          <div key={t.k} className="card rise flex items-center gap-3 px-3.5 py-2.5" style={{ "--i": i } as CSSProperties}>
            <span className="h-6 w-1 rounded-full" style={{ background: t.c, boxShadow: `0 0 12px ${t.c}` }} />
            <span className="flex-1 text-[12.5px] text-ink-2">{t.k}</span>
            <span key={t.v} className="count-pop text-[20px] font-semibold tabular-nums" style={{ color: t.v ? t.c : "var(--ink-3)" }}>
              {t.v}
            </span>
          </div>
        ))}
        {done ? (
          <div className="stage-in mt-1 flex flex-col gap-2">
            <Link href="/app" className="btn btn-primary h-11 justify-center text-[14px]">
              <ListChecks size={15} /> Open the worklist <ArrowRight size={15} />
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <Link href="/app/loops" className="btn h-9 justify-center">
                <RefreshCcw size={13} /> Open loops
              </Link>
              <Link href="/app/patients" className="btn h-9 justify-center">
                <Users size={13} /> Patients
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-1 flex h-11 items-center justify-center gap-2 rounded-lg border border-[var(--line)] text-[12.5px] text-ink-3">
            <Loader2 size={13} className="animate-spin" /> Building {total} cases at once
          </div>
        )}
      </div>
    </div>
  );
}

/** The new records, plus records the file repeats that were already in the case (not added twice). */
function idsOf(b: Built, s?: CaseState): Ids {
  const kept = s && b.skipped?.length ? s.documents.filter((d) => b.skipped!.some((k) => k.title === d.title)).map((d) => d.id) : [];
  return new Set([...b.documents.map((d) => d.id), ...kept]);
}

function isReady(b: Built, s?: CaseState) {
  return !!s && b.documents.every((d) => ["ready", "needs_attention", "failed"].includes(s.documents.find((x) => x.id === d.id)?.status ?? ""));
}

function PersonTile({ b, s, i }: { b?: Built; s?: CaseState; i: number }) {
  const hue = HUES[i % HUES.length];
  const total = b?.documents.length ?? 0;
  const read = b && s ? b.documents.filter((d) => ["ready", "needs_attention", "failed"].includes(s.documents.find((x) => x.id === d.id)?.status ?? "")).length : 0;
  const ready = !!b && !!s && read === total;
  const ids: Ids = b ? idsOf(b, s) : new Set();
  const dup = !!b && !b.documents.length && !!b.skipped?.length;
  const unread = s ? unanalyzedDocs(s).filter((d) => ids.has(d.id)).length : 0;
  const open = s ? tasksFrom(s, ids) : [];
  const overdue = open.filter(isLate).length;
  const proof = s ? proofFrom(s, ids).length : 0;
  const barriers = s ? barriersFrom(s, ids).length : 0;
  const R = 13;
  const C = 2 * Math.PI * R;
  const pct = total ? read / total : 0;
  const line = useMemo(() => {
    if (!b) return "Waiting";
    if (b.error) return b.error;
    if (!ready) return s?.documents.some((d) => d.status === "extracting") ? `Claude is reading ${read + 1} of ${total}` : "Checking the records";
    const parts: string[] = [];
    if (overdue) parts.push(`${overdue} overdue`);
    if (open.length - overdue > 0) parts.push(`${open.length - overdue} open`);
    if (barriers) parts.push(`${barriers} barrier${barriers > 1 ? "s" : ""}`);
    if (proof) parts.push("proof found");
    if (unread) parts.unshift(unread === ids.size ? "Saved, not read by AI yet" : `${unread} of ${ids.size} records not read by AI yet`);
    if (dup) parts.unshift("Already added");
    return parts.length ? parts.join(" · ") : "Nothing unfinished: no alert";
  }, [b, s, ready, read, total, overdue, open.length, barriers, proof, dup, unread, ids.size]);
  const tone = !ready ? "var(--ink-3)" : overdue ? "var(--rose)" : open.length ? "var(--amber)" : unread ? "var(--violet)" : "var(--emerald)";
  const body = (
    <div className={`rise flex items-center gap-2.5 rounded-xl border bg-[var(--surface)] px-3 py-2 ${ready ? "lift" : ""}`} style={{ "--i": Math.min(i, 18), borderColor: ready ? `color-mix(in oklab, ${tone} 35%, var(--line))` : "var(--line)" } as CSSProperties}>
      <span className="relative grid h-8 w-8 shrink-0 place-items-center">
        <svg viewBox="0 0 32 32" className="absolute inset-0 -rotate-90">
          <circle cx="16" cy="16" r={R} fill="none" stroke="var(--surface-3)" strokeWidth="2.5" />
          <circle cx="16" cy="16" r={R} fill="none" stroke={ready ? tone : hue} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} style={{ transition: "stroke-dashoffset .7s ease" }} />
        </svg>
        {ready ? <Check size={12} style={{ color: tone }} /> : b && !b.error ? <Loader2 size={11} className="animate-spin text-ink-3" /> : <Layers size={11} className="text-ink-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-medium">
          {b?.name ?? "…"}
          {b && !b.created && !b.error && <span className="ml-1.5 text-[10.5px] font-normal text-[var(--emerald)]">existing case</span>}
        </div>
        <div className="truncate text-[11px]" title={line} style={{ color: b?.error ? "var(--rose)" : ready ? tone : "var(--ink-3)" }}>
          {line}
        </div>
      </div>
    </div>
  );
  return ready && b ? (
    <Link href={`/app/cases/${b.patientId}`} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}
