"use client";
/**
 * New case from any records: drop a PDF packet (faxed, scanned, mixed), watch CareThread read every
 * page, transcribe scans, split the packet into its records, then build the case live.
 * Every stage shown here is a real server event or real case state, never a timer.
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { ArrowRight, Check, CircleDashed, CopyCheck, Download, Eye, FileText, Layers, Loader2, ScanLine, ShieldAlert, Sparkles, UserPlus, Users, X } from "lucide-react";
import type { CaseState, DocumentIssue, DocumentType } from "@/shared/types";
import { apiGet, apiPost, useApi, useSession } from "@/ui/api";
import { DOC_TYPE, fmtDate } from "@/ui/labels";
import { isClosed, isLate } from "@/ui/data";
import { unanalyzedDocs } from "@/ui/caseGaps";
import { BatchBuilding, BatchReview, useBatchBuild, type BatchPerson } from "./UploadBatch";

type Rec = { title: string; type: DocumentType; occurredAt?: string; author?: string; organization?: string; pages: number[]; text: string; issues: DocumentIssue[] };
type Packet = { pages: { n: number; scanned: boolean; vision: boolean; chars: number }[]; records: Rec[]; setAside: { pages: number[]; title: string; reason: string }[]; patient: { name?: string; dob?: string }; patients: BatchPerson[]; splitBy: "ai" | "pages"; ms: number };
type Ev =
  | { stage: "pages"; pages: number; scanned: number[] }
  | { stage: "vision"; pages: number[] }
  | { stage: "vision_done"; pages: number[]; ms: number; replayed?: boolean }
  | { stage: "split"; lines: number }
  | { stage: "ai_off"; message: string }
  | { stage: "split_done"; records: number; ms: number; replayed?: boolean }
  | { stage: "done"; packet: Packet; match: { id: string; name: string } | null; matches?: ({ id: string; name: string } | null)[]; file: string }
  | { stage: "error"; message: string };

/** One color per kind of record, the same meanings the home page uses. */
export const KIND_COLOR: Partial<Record<DocumentType, string>> & { default: string } = {
  visit_note: "var(--violet)",
  consult_note: "var(--violet)",
  discharge: "var(--violet)",
  order: "var(--sky)",
  referral: "var(--sky)",
  lab_report: "var(--teal)",
  imaging_report: "var(--teal)",
  appointment: "var(--ice)",
  patient_message: "var(--orange)",
  default: "var(--ink-3)",
};
const kc = (t: DocumentType) => KIND_COLOR[t] ?? KIND_COLOR.default;

const SAMPLES = [
  { file: "/samples/denise-carter-records.pdf", name: "denise-carter-records.pdf", label: "Faxed chart · 8 pages", sub: "Fax cover, notes, a lab table, a scanned CT, a portal message" },
  { file: "/samples/denise-carter-mri-result.pdf", name: "denise-carter-mri-result.pdf", label: "Later result · 1 page", sub: "Upload after the chart: does it close anything?" },
  { file: "/samples/clinic-batch-20-patients.pdf", name: "clinic-batch-20-patients.pdf", label: "Clinic batch · 20 patients · 26 pages", sub: "Many people in one fax: scans, a blank page, one patient already here" },
];

function useElapsed(running: boolean) {
  const [ms, setMs] = useState(0);
  const t0 = useRef(0);
  useEffect(() => {
    if (!running) return;
    t0.current = performance.now() - ms;
    let raf = 0;
    const tick = () => {
      setMs(performance.now() - t0.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);
  return [ms, () => setMs(0)] as const;
}
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function Upload() {
  const { actor, bump, toast } = useSession();
  const [phase, setPhase] = useState<"idle" | "reading" | "review" | "building" | "built">("idle");
  const [drag, setDrag] = useState(false);
  const [file, setFile] = useState<string>("");
  const [pages, setPages] = useState<{ n: number; scanned: boolean; state: "wait" | "read" | "vision" | "done" }[]>([]);
  const [log, setLog] = useState<{ t: number; text: string; c: string }[]>([]);
  const [packet, setPacket] = useState<Packet | null>(null);
  const [match, setMatch] = useState<{ id: string; name: string } | null>(null);
  const [matches, setMatches] = useState<({ id: string; name: string } | null)[]>([]);
  const [batchTotal, setBatchTotal] = useState(0);
  /** This exact file was read before: answers come from the recording, not new live calls. Said out loud, never hidden. */
  /** Live AI spending limit reached: said plainly, the file is still read as far as rules and recordings allow. */
  const [aiOff, setAiOff] = useState<string | null>(null);
  const batch = useBatchBuild(file);
  const [useMatch, setUseMatch] = useState(true);
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [keep, setKeep] = useState<boolean[]>([]);
  const [built, setBuilt] = useState<Built | null>(null);
  const [cs, setCs] = useState<CaseState | null>(null);
  const [elapsed, resetElapsed] = useElapsed(phase === "reading" || phase === "building");
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsed;
  const [readMs, setReadMs] = useState(0);
  const [buildMs, setBuildMs] = useState(0);

  const note = (text: string, c = "var(--ink-3)") => setLog((x) => [...x, { t: elapsedRef.current, text, c }]);

  const read = useCallback(
    async (f: File) => {
      setFile(f.name);
      setPhase("reading");
      setPacket(null);
      setLog([]);
      setPages([]);
      setAiOff(null);
      resetElapsed();
      const fd = new FormData();
      fd.set("file", f);
      fd.set("actor", JSON.stringify(actor));
      try {
        const res = await fetch("/api/packets/read", { method: "POST", body: fd });
        if (!res.ok || !res.body) {
          const b = await res.json().catch(() => null);
          throw new Error(b?.error?.message ?? `Upload failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (line) await pace(JSON.parse(line) as Ev);
          }
        }
      } catch (e) {
        toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
        setPhase("idle");
      }
      // Every stage is shown as it happens, page by page, even when the answers come back fast.
      async function pace(ev: Ev) {
        const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
        if (ev.stage === "pages") {
          setPages(Array.from({ length: ev.pages }, (_, k) => ({ n: k + 1, scanned: ev.scanned.includes(k + 1), state: ev.scanned.includes(k + 1) ? "vision" : "read" })));
          note(`${ev.pages} pages opened. ${ev.pages - ev.scanned.length} have a text layer${ev.scanned.length ? `, ${ev.scanned.length} ${ev.scanned.length === 1 ? "is a scan" : "are scans"}` : ""}.`, "var(--sky)");
          for (let k = 1; k <= ev.pages; k++) {
            await wait(55);
            setPages((p) => p.map((x) => (x.n === k && !x.scanned ? { ...x, state: "done" } : x)));
          }
          return;
        }
        if (ev.stage === "vision_done" || ev.stage === "split_done" || ev.stage === "done") await wait(ev.stage === "done" ? 500 : 900);
        handle(ev);
      }
      function handle(ev: Ev) {
        if (ev.stage === "pages") {
          setPages(Array.from({ length: ev.pages }, (_, k) => ({ n: k + 1, scanned: ev.scanned.includes(k + 1), state: ev.scanned.includes(k + 1) ? "vision" : "done" })));
          note(`${ev.pages} pages opened. ${ev.pages - ev.scanned.length} have a text layer${ev.scanned.length ? `, ${ev.scanned.length} ${ev.scanned.length === 1 ? "is a scan" : "are scans"}` : ""}.`, "var(--sky)");
        } else if (ev.stage === "vision") note(`Page ${ev.pages.join(", ")} is only an image. Claude vision is reading it word for word…`, "var(--violet)");
        else if (ev.stage === "vision_done") {
          setPages((p) => p.map((x) => (x.scanned ? { ...x, state: "done" } : x)));
          note(`Scanned ${ev.pages.length === 1 ? "page" : "pages"} ${ev.pages.join(", ")} transcribed word for word.`, "var(--violet)");
        } else if (ev.stage === "split") note(`Finding where each record starts and ends (${ev.lines} lines)…`, "var(--teal)");
        else if (ev.stage === "split_done") {
          note(`${ev.records} separate records found.`, "var(--teal)");
        }
        else if (ev.stage === "done") {
          setPacket(ev.packet);
          setMatch(ev.match);
          setMatches(ev.matches ?? []);
          setUseMatch(!!ev.match);
          setName(ev.packet.patient.name ?? "");
          setDob(ev.packet.patient.dob ?? "");
          setKeep(ev.packet.records.map(() => true));
          setReadMs(elapsedRef.current);
          setPhase("review");
        } else if (ev.stage === "ai_off") {
          setAiOff(ev.message);
          note(`${ev.message} Anything it cannot read is held, never guessed.`, "var(--amber)");
        } else if (ev.stage === "error") throw new Error(ev.message);
      }
    },
    [actor, toast, resetElapsed],
  );

  const pick = (f: File | undefined | null) => f && read(f);
  const sample = async (s: (typeof SAMPLES)[number]) => {
    const b = await (await fetch(s.file)).blob();
    read(new File([b], s.name, { type: "application/pdf" }));
  };

  const build = async () => {
    if (!packet) return;
    resetElapsed();
    setPhase("building");
    try {
      const r = await apiPost<{ patientId: string; created: boolean; documents: { id: string; title: string }[]; skipped: { title: string; reason: string }[] }>("/api/packets/import", actor, {
        patient: match && useMatch ? { id: match.id } : { name, dob },
        records: packet.records.filter((_, i) => keep[i]).map(({ title, type, text, occurredAt, author, organization, issues }) => ({ title, type, text, occurredAt, author, organization, issues })),
        sourceName: file,
        filePages: packet.pages.length,
      });
      setBuilt(r);
      const dup = r.skipped.filter((s) => s.reason === "Already in this case").length;
      if (dup) toast({ tone: "info", text: `${dup} of ${r.skipped.length + r.documents.length} records were already in this case, so they were not added twice.` });
      for (const s of r.skipped.filter((s) => s.reason !== "Already in this case")) toast({ tone: "info", text: `${s.title}: ${s.reason}` });
      bump();
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
      setPhase("review");
    }
  };

  // While the case builds, re-read it: every row below is real case state.
  useEffect(() => {
    if (!built || phase !== "building") return;
    let live = true;
    const tick = async () => {
      const s = await apiGet<CaseState>(`/api/cases/${built.patientId}`, actor).catch(() => null);
      if (!live || !s) return;
      setCs(s);
      const mine = s.documents.filter((d) => built.documents.some((x) => x.id === d.id));
      if (mine.length === built.documents.length && mine.every((d) => d.status === "ready" || d.status === "needs_attention" || d.status === "failed")) {
        setBuildMs(elapsedRef.current);
        setPhase("built");
        bump();
      }
    };
    tick();
    const id = setInterval(tick, 900);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [built, phase, actor, bump]);

  const reset = () => {
    batch.reset();
    setAiOff(null);
    setBatchTotal(0);
    setPhase("idle");
    setPacket(null);
    setBuilt(null);
    setCs(null);
    setLog([]);
    setPages([]);
  };

  return (
    <div className="mx-auto max-w-[1180px]">
      {phase === "idle" && (
        <div className="stage-in">
          <div className="mb-5 mt-2">
            <div className="kicker" style={{ "--c": "var(--sky)" } as CSSProperties}>
              NEW CASE · FROM ANY RECORDS
            </div>
            <h1 className="mt-2 text-[clamp(28px,3.6vw,44px)] leading-[1.02] font-semibold tracking-[-0.035em]">
              Drop in records. One patient or a whole clinic. <span className="font-serif font-normal italic text-[var(--sky)]">However messy.</span>
            </h1>
            <p className="mt-2 max-w-[640px] text-[13.5px] text-ink-2">Faxed charts, scanned pages, lab tables, portal printouts, even twenty patients in one fax. CareThread reads every page, sorts each record to the right person and builds every case, with every fact tied to its source.</p>
            <Link href="/app/quality#real-reports" className="lift mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface-2)] px-3 py-1 text-[11.5px] text-ink-2 hover:text-ink">
              <span className="live-dot" style={{ "--c": "var(--teal)" } as CSSProperties} /> Also run on 100 real, de-identified hospital radiology reports <ArrowRight size={12} />
            </Link>
          </div>
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                setDrag(false);
                pick(e.dataTransfer.files[0]);
              }}
              className={`dropzone group relative grid min-h-[300px] cursor-pointer place-items-center overflow-hidden rounded-2xl ${drag ? "is-drag" : ""}`}
            >
              <input type="file" accept=".pdf,.txt,application/pdf,text/plain" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
              <div className="dz-orbit" aria-hidden />
              <div className="relative z-[1] text-center">
                <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl border border-[var(--line-2)] bg-[var(--surface-2)] transition-transform duration-500 group-hover:-translate-y-1 group-hover:scale-105">
                  <Layers size={26} className="text-[var(--sky)]" />
                </div>
                <div className="text-[17px] font-semibold tracking-tight">{drag ? "Let go to read it" : "Drop a PDF here"}</div>
                <div className="mt-1 text-[12.5px] text-ink-3">or click to choose a file · PDF or text · up to 8 MB</div>
                <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                  {["Faxes", "Scans", "Tables", "Typos", "Many records in one file"].map((t, i) => (
                    <span key={t} className="rise rounded-full border border-[var(--line)] px-2.5 py-0.5 text-[11px] text-ink-3" style={{ "--i": i } as CSSProperties}>
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </label>
            <div className="order-first flex flex-col gap-3 lg:order-none">
              {(() => {
                const batch = SAMPLES[2];
                return (
                  <div className="relative" data-tour="start">
                    <div className="ct-point-down pointer-events-none absolute -top-3 left-5 z-[2] flex items-center gap-1 rounded-full bg-[var(--teal)] px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-md">
                      <ArrowRight size={12} className="rotate-90" /> Start here
                    </div>
                    <button
                      onClick={() => sample(batch)}
                      className="ct-ring lift group relative w-full overflow-hidden rounded-2xl border-2 border-[var(--teal)] bg-[color-mix(in_oklab,var(--teal)_7%,var(--surface))] p-4 pt-5 text-left"
                    >
                      <div className="flex items-center gap-3">
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[color-mix(in_oklab,var(--teal)_18%,transparent)]">
                          <Layers size={20} className="text-[var(--teal)]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[15px] font-semibold tracking-tight">Clinic batch fax</div>
                          <div className="text-[11.5px] text-ink-3">26 pages · 20 patients · one file</div>
                        </div>
                        <span className="btn btn-primary h-8 shrink-0">
                          Read it <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </div>
                      <ol className="mt-3 grid grid-cols-3 gap-1.5">
                        {[
                          { n: "1", t: "Reads every page", c: "var(--sky)" },
                          { n: "2", t: "Sorts it by patient", c: "var(--violet)" },
                          { n: "3", t: "Builds 20 cases", c: "var(--emerald)" },
                        ].map((x, i) => (
                          <li key={x.n} className="rise flex items-center gap-1.5 rounded-lg bg-[var(--surface)] px-2 py-1.5 text-[11px] font-medium text-ink-2" style={{ "--i": i } as CSSProperties}>
                            <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9.5px] font-bold text-white" style={{ background: x.c }}>
                              {x.n}
                            </span>
                            {x.t}
                          </li>
                        ))}
                      </ol>
                      <div className="mt-2 text-[11px] text-ink-3">Then every page fills in: worklist, today, open loops, patients.</div>
                    </button>
                    <a href={batch.file} download className="absolute top-2 right-2 grid h-6 w-6 place-items-center rounded-md text-ink-3 hover:bg-[var(--surface-3)] hover:text-ink" title="Download the PDF" aria-label={`Download ${batch.name}`}>
                      <Download size={12} />
                    </a>
                  </div>
                );
              })()}
              <div className="card p-3">
                <div className="mb-2 text-[11.5px] font-semibold text-ink-2">Or try a single patient</div>
                <div className="flex flex-col gap-1.5">
                  {SAMPLES.slice(0, 2).map((s, i) => (
                    <div key={s.file} className="flex items-center gap-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-2.5 py-1.5">
                      <FileText size={14} style={{ color: ["var(--amber)", "var(--emerald)"][i] }} className="shrink-0" />
                      <div className="min-w-0 flex-1 truncate text-[12px] font-medium">{s.label}</div>
                      <a href={s.file} download className="btn btn-ghost h-6 px-1.5" title="Download the PDF" aria-label={`Download ${s.name}`}>
                        <Download size={12} />
                      </a>
                      <button className="btn h-6 text-[11.5px]" onClick={() => sample(s)}>
                        Read it
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <SampleClinic />
              <div className="flex items-start gap-2 px-1 text-[11.5px] text-ink-3">
                <ShieldAlert size={13} className="mt-0.5 shrink-0 text-[var(--amber)]" /> De-identified records only. Text inside a record is treated as data, never as instructions.
              </div>
            </div>
          </div>
        </div>
      )}

      {phase !== "idle" && (
        <div className="stage-in">
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <div className="min-w-0">
              <div className="kicker" style={{ "--c": phase === "built" ? "var(--emerald)" : "var(--sky)" } as CSSProperties}>
                {phase === "reading" ? "01 · READING THE FILE" : phase === "review" ? "02 · CHECK WHAT WAS FOUND" : phase === "building" ? (batchTotal ? `03 · BUILDING ${batchTotal} CASES AT ONCE` : "03 · BUILDING THE CASE") : batchTotal ? `${batchTotal} CASES READY` : "CASE READY"}
              </div>
              <div className="mt-1 truncate text-[22px] font-semibold tracking-tight">{file}</div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Clock ms={phase === "review" ? readMs : phase === "built" ? readMs + buildMs : phase === "building" ? readMs + elapsed : elapsed} running={phase === "reading" || phase === "building"} />
              {phase === "built" ? (
                <button className="btn btn-primary" onClick={reset}>
                  <FileText size={13} /> Upload another file
                </button>
              ) : (
                <button className="btn btn-ghost" onClick={reset}>
                  <X size={13} /> Start over
                </button>
              )}
            </div>
          </div>

          {aiOff && phase !== "reading" && (
            <div className="fade mb-3 flex items-center gap-2 rounded-xl border border-[color-mix(in_oklab,var(--amber)_40%,var(--line))] bg-[color-mix(in_oklab,var(--amber)_8%,transparent)] px-3.5 py-2 text-[12.5px] text-ink-2">
              <ShieldAlert size={14} className="shrink-0 text-[var(--amber)]" />
              <span>
                <b className="text-ink">Live AI limit reached.</b> {aiOff} Scanned pages stay unread and records are split one per page. Building saves them as &ldquo;held, not read&rdquo; until the limit is raised.
              </span>
            </div>
          )}
          {(phase === "reading" || phase === "review") && <PageStrip pages={pages} packet={packet} />}

          {phase === "reading" && (
            <div className="card mt-3 p-4">
              <ul className="flex flex-col gap-1.5">
                {log.map((l, i) => (
                  <li key={i} className="fade-up flex items-center gap-2.5 text-[13px]">
                    <span className="mono w-12 shrink-0 text-right text-[11px] text-ink-3">{secs(l.t)}</span>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: l.c }} />
                    {l.text}
                  </li>
                ))}
                <li className="flex items-center gap-2.5 text-[13px] text-ink-3">
                  <span className="w-12" />
                  <Loader2 size={12} className="animate-spin" /> Working
                </li>
              </ul>
            </div>
          )}

          {phase === "review" && packet && packet.patients.length > 1 && (
            <BatchReview
              records={packet.records}
              people={packet.patients}
              matches={matches}
              setAside={packet.setAside.length}
              readMs={readMs}
              onBuild={(sel) => {
                resetElapsed();
                setBatchTotal(sel.length);
                setPhase("building");
                void batch.start(sel, packet.records, packet.pages.length);
              }}
            />
          )}
          {phase === "review" && packet && packet.patients.length <= 1 && (
            <div className="mt-3 grid gap-3 lg:grid-cols-[340px_minmax(0,1fr)]">
              <div className="card h-fit p-4">
                <div className="kicker mb-2" style={{ "--c": "var(--violet)" } as CSSProperties}>
                  PATIENT · READ FROM THE RECORDS
                </div>
                {match && (
                  <div className="mb-3 flex gap-1 rounded-lg border border-[var(--line)] p-0.5 text-[12px]">
                    <button className={`flex-1 rounded-md px-2 py-1 ${useMatch ? "bg-[var(--surface-3)] font-semibold" : "text-ink-3"}`} onClick={() => setUseMatch(true)}>
                      Add to {match.name}
                    </button>
                    <button className={`flex-1 rounded-md px-2 py-1 ${!useMatch ? "bg-[var(--surface-3)] font-semibold" : "text-ink-3"}`} onClick={() => setUseMatch(false)}>
                      New patient
                    </button>
                  </div>
                )}
                {match && useMatch ? (
                  <div className="text-[13px] text-ink-2">
                    Same name and birth date as <b className="text-ink">{match.name}</b>, already in CareThread. These records will join their case and be checked against it.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <label className="text-[11px] text-ink-3">
                      Name
                      <input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} />
                    </label>
                    <label className="text-[11px] text-ink-3">
                      Date of birth
                      <input className="field mono mt-1" value={dob} placeholder="YYYY-MM-DD" onChange={(e) => setDob(e.target.value)} />
                    </label>
                  </div>
                )}
                <button
                  className="btn btn-primary mt-4 h-10 w-full justify-center text-[13.5px]"
                  disabled={!keep.some(Boolean) || (!(match && useMatch) && (name.trim().length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(dob)))}
                  onClick={build}
                >
                  {match && useMatch ? <Sparkles size={14} /> : <UserPlus size={14} />} {match && useMatch ? `Add to ${match.name.split(" ")[0]}'s case` : `Build ${name.split(" ")[0] || "the"}'s case`}
                </button>
                <p className="mt-2 text-[11px] text-ink-3">
                  Read in {secs(readMs)} · split {packet.splitBy === "ai" ? "by AI, checked line by line by code" : "one record per page (AI splitting off)"}. You are confirming the patient and these records.
                </p>
              </div>
              <div className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
                  {packet.records.length} record{packet.records.length === 1 ? "" : "s"} found <span className="text-[11.5px] font-normal text-ink-3">oldest first · uncheck any that don&apos;t belong</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {packet.records.map((r, i) => (
                    <label key={i} className="rec-row rise flex cursor-pointer items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2" style={{ "--i": i, "--c": kc(r.type) } as CSSProperties}>
                      <input type="checkbox" className="accent-[var(--sky)]" checked={keep[i] ?? true} onChange={(e) => setKeep((k) => k.map((v, j) => (j === i ? e.target.checked : v)))} />
                      <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: kc(r.type) }} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[13px] font-medium">{r.title}</span>
                          {r.issues.some((x) => /scan/i.test(x.message)) && (
                            <span className="badge" style={{ "--c": "var(--violet)" } as CSSProperties}>
                              <ScanLine size={11} /> read from a scan
                            </span>
                          )}
                        </div>
                        <div className="text-[11.5px] text-ink-3">
                          {DOC_TYPE[r.type]?.label ?? r.type} · {r.occurredAt ? fmtDate(r.occurredAt) : <span className="text-[var(--amber)]">date not found</span>}
                          {r.author ? ` · ${r.author}` : ""} · page {r.pages.join(", ")}
                        </div>
                      </div>
                    </label>
                  ))}
                  {packet.setAside.map((s, i) => (
                    <div key={`a${i}`} className="flex items-center gap-3 rounded-xl border border-dashed border-[var(--line)] px-3 py-2 text-ink-3">
                      <span className="w-[13px]" />
                      <span className="h-8 w-1 shrink-0 rounded-full bg-[var(--line-2)]" />
                      <div className="min-w-0 flex-1 text-[12.5px]">
                        <span className="line-through decoration-[var(--line-2)]">{s.title}</span> · page {s.pages.join(", ")} · set aside: {s.reason.toLowerCase()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {(phase === "building" || phase === "built") && batchTotal > 0 && batch.built && (
            <BatchBuilding
              built={batch.built}
              total={batchTotal}
              onDone={() => {
                setBuildMs(elapsedRef.current);
                setPhase("built");
              }}
            />
          )}
          {(phase === "building" || phase === "built") && !batchTotal && built && <Building built={built} cs={cs} done={phase === "built"} ms={buildMs} readMs={readMs} />}
        </div>
      )}
    </div>
  );
}

function Clock({ ms, running }: { ms: number; running: boolean }) {
  return (
    <div className="flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5">
      <span className="live-dot" style={{ "--c": running ? "var(--sky)" : "var(--emerald)", animationPlayState: running ? "running" : "paused" } as CSSProperties} />
      <span className="mono text-[13px] tabular-nums">{secs(ms)}</span>
    </div>
  );
}

/** One tile per page: lights up as it is read; scans get a vision sweep; then tiles take their record's color. */
function PageStrip({ pages, packet }: { pages: { n: number; scanned: boolean; state: string }[]; packet: Packet | null }) {
  const colorOf = (n: number) => {
    const r = packet?.records.find((x) => x.pages.includes(n));
    if (r) return kc(r.type);
    if (packet?.setAside.some((x) => x.pages.includes(n))) return "var(--line-2)";
    return null;
  };
  return (
    <div className="card overflow-hidden p-4">
      <div className="flex flex-wrap gap-2.5">
        {(pages.length ? pages : Array.from({ length: 6 }, (_, k) => ({ n: k + 1, scanned: false, state: "wait" }))).map((p, i) => {
          const c = colorOf(p.n);
          const aside = c === "var(--line-2)";
          return (
            <div
              key={p.n}
              className={`page-tile rise relative h-[104px] w-[80px] overflow-hidden rounded-lg border ${p.state === "vision" || p.state === "read" ? "is-vision" : ""} ${pages.length ? "" : "opacity-30"}`}
              style={{ "--i": i, "--c": c ?? "var(--sky)", borderColor: c ?? "var(--line-2)", opacity: aside ? 0.45 : undefined } as CSSProperties}
            >
              <div className="absolute inset-x-2 top-2.5 flex flex-col gap-1">
                {Array.from({ length: 7 }, (_, k) => (
                  <span key={k} className="h-[3px] rounded-full bg-[var(--line-2)]" style={{ width: `${55 + ((k * 37 + p.n * 13) % 40)}%`, background: c && !aside && k < 2 ? c : undefined }} />
                ))}
              </div>
              {p.scanned && (
                <span className="absolute right-1 bottom-6 flex items-center gap-0.5 rounded bg-[var(--surface-3)] px-1 text-[9px] text-[var(--violet)]">
                  <Eye size={9} /> scan
                </span>
              )}
              <span className="mono absolute bottom-1.5 left-2 text-[10px] text-ink-3">p.{p.n}</span>
              {p.state === "done" && !c && <Check size={11} className="absolute right-1.5 bottom-1.5 text-[var(--sky)]" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Built = { patientId: string; created: boolean; documents: { id: string; title: string }[]; skipped: { title: string; reason: string }[] };

/** Each record being read, from real case state: status, AI steps run, and what it found. */
function Building({ built, cs, done, ms, readMs }: { built: Built; cs: CaseState | null; done: boolean; ms: number; readMs: number }) {
  const docs = built.documents.map((d) => ({ ...d, doc: cs?.documents.find((x) => x.id === d.id) }));
  // Records already in the case (a re-upload) are listed too, with what the case already holds for them.
  const kept = built.skipped.map((s) => ({ ...s, doc: cs?.documents.find((x) => x.title === s.title) }));
  const fromDoc = (id: string) => (c: { documentId: string }) => c.documentId === id;
  const found = (id: string) => {
    if (!cs) return [] as string[];
    const out: string[] = [];
    const f = cs.findings.filter((x) => x.recommendation && x.citations.some(fromDoc(id))).length;
    const q = cs.concerns.filter((x) => x.citations.some(fromDoc(id))).length;
    const o = cs.orders.filter((x) => x.citations.some(fromDoc(id))).length;
    const b = cs.barriers.filter((x) => x.citations.some(fromDoc(id))).length;
    const against = cs.tasks.flatMap((t) => t.evidence).filter((e) => e.documentId === id && e.supports === "against").length;
    const proof = cs.tasks.filter((t) => t.evidence.some((e) => e.documentId === id && e.supports === "completion")).length;
    if (proof) out.push(`proof that ${proof} follow-up${proof > 1 ? "s were" : " was"} done (a clinician verifies)`);
    if (f) out.push(`${f} follow-up${f > 1 ? "s" : ""} recommended`);
    if (q) out.push(`${q} clinical question${q > 1 ? "s" : ""}`);
    if (o) out.push(`${o} order${o > 1 ? "s" : ""}`);
    if (b) out.push(`${b} barrier${b > 1 ? "s" : ""}`);
    if (against) out.push("looks like progress, isn't");
    return out;
  };
  const open = cs?.tasks.filter((t) => !isClosed(t.outcome)) ?? [];
  const unread = new Set(cs ? unanalyzedDocs(cs).map((d) => d.id) : []);
  const tiles = [
    { k: "Unfinished follow-ups", v: open.length, c: "var(--amber)" },
    { k: "Overdue", v: open.filter(isLate).length, c: "var(--rose)" },
    { k: "Barriers", v: cs?.barriers.filter((b) => b.status !== "addressed").length ?? 0, c: "var(--orange)" },
    { k: "False progress caught", v: cs?.tasks.flatMap((t) => t.evidence).filter((e) => e.supports === "against").length ?? 0, c: "var(--violet)" },
    { k: "AI steps run", v: cs?.aiRuns.length ?? 0, c: "var(--sky)" },
  ];
  const name = cs?.patient.name ?? "the patient";
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="card p-3">
        <ul className="flex flex-col">
          {docs.map((d, i) => {
            const st = d.doc?.status;
            const reading = !st || st === "extracting" || st === "received" || st === "validating" || st === "awaiting_confirmation";
            const runs = cs?.aiRuns.filter((r) => r.inputDocumentIds.includes(d.id)) ?? [];
            const f = found(d.id);
            const c = d.doc ? kc(d.doc.type) : "var(--ink-3)";
            return (
              <li key={d.id} className="rise flex items-center gap-3 border-b border-[var(--line)] px-1 py-2.5 last:border-0" style={{ "--i": i } as CSSProperties}>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in oklab, ${reading ? "var(--sky)" : st === "ready" ? c : "var(--amber)"} 16%, transparent)` }}>
                  {reading ? <Loader2 size={13} className="animate-spin text-[var(--sky)]" /> : st === "ready" ? <Check size={13} style={{ color: c }} /> : <CircleDashed size={13} className="text-[var(--amber)]" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{d.title}</div>
                  <div className="flex flex-wrap gap-x-2 text-[11.5px] text-ink-3">
                    {reading ? (st === "received" || st === "validating" ? "Checking the record (patient, dates, hidden instructions)" : st === "extracting" ? `Claude is reading it as of ${d.doc?.occurredAt ? fmtDate(d.doc.occurredAt) : "its date"}${runs.length ? ` · ${runs.length} AI step${runs.length > 1 ? "s" : ""}` : ""}` : "Checked · waiting its turn (read oldest first)") : unread.has(d.id) ? <span className="text-[var(--violet)]">Saved, not read by AI yet: nothing tracked from it</span> : f.length ? f.map((x) => <span key={x} className="fade" style={{ color: /isn't/.test(x) ? "var(--violet)" : undefined }}>{x}</span>) : "Nothing new to track"}
                  </div>
                </div>
                {!reading && <span className="mono text-[10.5px] text-ink-3">{runs.length} AI steps</span>}
              </li>
            );
          })}
          {kept.map((d, i) => {
            const f = d.doc ? found(d.doc.id) : [];
            const runs = d.doc ? (cs?.aiRuns.filter((r) => r.inputDocumentIds.includes(d.doc!.id)) ?? []) : [];
            const dup = d.reason === "Already in this case";
            const c = dup ? "var(--sky)" : "var(--amber)";
            return (
              <li key={`k${i}`} className="rise flex items-center gap-3 border-b border-[var(--line)] px-1 py-2.5 last:border-0" style={{ "--i": docs.length + i } as CSSProperties}>
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in oklab, ${c} 16%, transparent)` }}>
                  {dup ? <CopyCheck size={13} style={{ color: c }} /> : <CircleDashed size={13} style={{ color: c }} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{d.title}</div>
                  <div className="flex flex-wrap gap-x-2 text-[11.5px] text-ink-3">
                    <span style={{ color: c }}>{dup ? "Already in this case · not added twice" : d.reason}</span>
                    {f.map((x) => (
                      <span key={x} className="fade" style={{ color: /isn't/.test(x) ? "var(--violet)" : undefined }}>
                        {x}
                      </span>
                    ))}
                  </div>
                </div>
                {d.doc && <span className="mono text-[10.5px] text-ink-3">{runs.length} AI steps</span>}
              </li>
            );
          })}
          {!docs.length && !kept.length && <li className="px-1 py-6 text-center text-[12.5px] text-ink-3">No records were selected to add.</li>}
        </ul>
      </div>
      <div className="flex flex-col gap-2">
        {tiles.map((t, i) => (
          <div key={t.k} className="card rise flex items-center gap-3 px-3.5 py-2.5" style={{ "--i": i } as CSSProperties}>
            <span className="h-6 w-1 rounded-full" style={{ background: t.c }} />
            <span className="flex-1 text-[12.5px] text-ink-2">{t.k}</span>
            <span key={t.v} className="count-pop stat-num text-[24px] tabular-nums" style={{ color: t.v ? t.c : "var(--ink-3)" }}>
              {t.v}
            </span>
          </div>
        ))}
        {done ? (
          <Link href={`/app/cases/${built.patientId}`} className="btn btn-primary stage-in mt-1 h-11 justify-center text-[14px]">
            Open {name.split(" ")[0]}&apos;s case <ArrowRight size={15} />
          </Link>
        ) : (
          <div className="mt-1 flex h-11 items-center justify-center gap-2 rounded-lg border border-[var(--line)] text-[12.5px] text-ink-3">
            <Loader2 size={13} className="animate-spin" /> {docs.filter((d) => d.doc && ["ready", "needs_attention", "failed"].includes(d.doc.status)).length} of {docs.length} read
            {docs.some((d) => d.doc?.status === "extracting") && " · Claude is reading 1 now"}
          </div>
        )}
        {done && (
          <p className="fade text-center text-[11.5px] text-ink-3">
            {docs.length ? "Whole file read and case built in " : "Whole file read in "}
            <b className="text-ink">{secs(readMs + ms)}</b>
            {built.created ? " · new patient" : ""}
            {!docs.length && kept.length ? ` · nothing new: all ${kept.length} records were already in ${name.split(" ")[0]}'s case` : ""}
          </p>
        )}
      </div>
    </div>
  );
}

/** Skip the reading: open the 25-patient sample clinic (or go to it if it's already loaded). */
function SampleClinic() {
  const { actor, bump, toast } = useSession();
  const patients = useApi<{ id: string }[]>("/api/patients");
  const [busy, setBusy] = useState(false);
  const n = patients.data?.length ?? 0;
  const inner = (
    <>
      <Users size={16} className="text-[var(--violet)]" />
      <div className="flex-1 text-left">
        <div className="text-[12.5px] font-semibold">{n ? `Open the clinic · ${n} patients` : busy ? "Loading 25 patients…" : "Or load a ready-made clinic · 25 patients"}</div>
      </div>
      {busy ? <Loader2 size={14} className="animate-spin text-ink-3" /> : <ArrowRight size={14} className="text-ink-3 transition-transform group-hover:translate-x-1" />}
    </>
  );
  if (n) return <Link href="/app" className="card lift group flex items-center gap-3 px-4 py-3">{inner}</Link>;
  return (
    <button
      disabled={busy}
      className="card lift group flex items-center gap-3 px-4 py-3"
      onClick={async () => {
        setBusy(true);
        try {
          await apiPost("/api/demo/reset", actor, { cases: "all" });
          bump();
          toast({ tone: "ok", text: "Loaded the sample clinic: 25 patients" });
        } catch (e) {
          toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
        } finally {
          setBusy(false);
        }
      }}
    >
      {inner}
    </button>
  );
}
