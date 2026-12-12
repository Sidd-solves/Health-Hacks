"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, CircleAlert, CornerDownLeft, FastForward, Mic, MicOff, Play, Sparkles, Square, Volume2, VolumeX } from "lucide-react";
import { catchLine, mergeCaught, timingOf, type Caught } from "@/ui/visitCatch";
import type { CaseState, Document, Patient } from "@/shared/types";
import { ApiError, apiGet, apiPost, useApi, useSession } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { Avatar, Chip, Dropdown, Empty } from "./ui";
import { DemoModeBanner } from "./DemoModeBanner";

/** The sample visit (same words as the fictional fixture the pipeline reads). */
const SAMPLE: { t: string; who: "doctor" | "patient"; text: string }[] = [
  { t: "00:12", who: "doctor", text: "So the shoulder has been bothering you for about six weeks now?" },
  { t: "00:16", who: "patient", text: "Yeah, since I was moving those boxes at work. It wakes me up at night." },
  { t: "02:40", who: "doctor", text: "The exam looks like the rotator cuff is irritated, maybe a partial tear. I'm sending a referral to physical therapy." },
  { t: "02:52", who: "patient", text: "Okay. Will that fix it?" },
  { t: "03:05", who: "doctor", text: "Hopefully. I also want to get an MRI of your right shoulder to make sure there's no tear we need a surgeon for." },
  { t: "03:14", who: "patient", text: "Do I need to do anything for that?" },
  { t: "03:18", who: "doctor", text: "No, we'll put the order in and the imaging center will call you." },
  { t: "04:02", who: "doctor", text: "About the tiredness. Your thyroid number came back a little high today, 4.9." },
  { t: "04:10", who: "patient", text: "Is that bad?" },
  { t: "04:14", who: "doctor", text: "It's borderline. We'll recheck your thyroid level in about three months, and if it's still up we'll talk about treatment." },
  { t: "04:25", who: "patient", text: "Got it. Three months." },
  { t: "05:40", who: "doctor", text: "And keep taking the lisinopril. Your blood pressure looks good." },
  { t: "05:48", who: "patient", text: "Will do. Thanks, doc." },
];
const SAMPLE_PATIENT = "pat_dennis_kowalski";
const SAMPLE_FIXTURE = "kow-d2";
/** The sample visit happened on this day (data/fictional/cases/spoken-promise). Due dates count from the visit, like the engine does. */
const SAMPLE_VISIT_DATE = "2026-10-14T12:00:00.000Z";
const isConversation = (d: Document) => /\b(conversation|transcript)\b/i.test(`${d.title} ${d.source.name}`) && !/\bcall\b/i.test(d.title);

type SR = { start: () => void; stop: () => void; abort?: () => void; onerror: (e: { error: string }) => void; onresult: (e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onend: () => void; continuous: boolean; interimResults: boolean; lang: string };

/** Due dates for things said in a visit count from the visit day, matching the engine's tracked follow-up. */
function visitAnchor(state: CaseState, sample: boolean): string {
  const doc = [...state.documents].reverse().find((d) => /^Visit conversation/i.test(d.title));
  return doc?.occurredAt ?? (sample ? SAMPLE_VISIT_DATE : state.asOf);
}

/** Add a spoken interval the way the engine does: whole months and years are calendar months, not 30-day blocks. */
function addDue(anchor: string, days: number): string {
  const d = new Date(anchor);
  if (days >= 365 && days % 365 === 0) d.setUTCFullYear(d.getUTCFullYear() + days / 365);
  else if (days >= 28 && days % 30 === 0) d.setUTCMonth(d.getUTCMonth() + days / 30);
  else d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

export function VisitMode() {
  const { actor, bump, toast } = useSession();
  const patients = useApi<Patient[]>("/api/patients");
  const fixtures = useApi<{ fixtureId: string }[]>("/api/demo/inject");
  const [pid, setPid] = useState<string | null>(null);
  const chosen = pid ?? (patients.data?.some((p) => p.id === SAMPLE_PATIENT) ? SAMPLE_PATIENT : (patients.data?.[0]?.id ?? null));
  const [lines, setLines] = useState<{ t: string; who: string; text: string }[]>([]);
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(true);
  const [phase, setPhase] = useState<"idle" | "listening" | "labeling" | "review" | "reading" | "done">("idle");
  const [state, setState] = useState<CaseState | null>(null);
  const [recording, setRecording] = useState(false);
  const [interim, setInterim] = useState("");
  const [labeled, setLabeled] = useState<null | { checked: number; kept: number; other: number }>(null);
  const started = useRef(0);
  const rec = useRef<SR | null>(null);
  const keepListening = useRef(false);
  const linesRef = useRef<{ t: string; who: string; text: string }[]>([]);
  const stop = useRef(false);
  const skip = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const [heard, setHeard] = useState<Caught[]>([]);
  const [claude, setClaude] = useState<"off" | "thinking" | "on" | "unavailable">("off");
  const [level, setLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [sentDoc, setSentDoc] = useState<string | null>(null);
  const askTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const meter = useRef<{ stream: MediaStream; ctx: AudioContext; raf: number } | null>(null);

  /** Every new line is checked at once by plain rules; Claude re-reads the whole visit a moment later. */
  const hear = (text: string, t: string, n: number) => {
    const found = catchLine(text, n, t);
    if (found.length) setHeard((h) => mergeCaught([...h, ...found]));
    if (askTimer.current) clearTimeout(askTimer.current);
    askTimer.current = setTimeout(askClaude, 1200);
  };
  const askClaude = async () => {
    const all = linesRef.current.filter((l) => l.text.trim());
    if (!all.length) return;
    setClaude((c) => (c === "unavailable" ? c : "thinking"));
    try {
      const r = await apiPost<{ source: string; items?: { line: number; kind: Caught["kind"]; what: string; when: string | null; quote: string }[] }>("/api/visit/catch", actor, { lines: all.map((l) => l.text) });
      if (r.source !== "model" || !r.items) return setClaude("unavailable");
      setClaude("on");
      const now = all;
      setHeard((h) =>
        mergeCaught([
          ...h,
          ...r.items!.map((x) => {
            const tm = timingDays(x.when);
            return { key: `c${x.line}:${x.what}`, kind: x.kind, what: x.what, when: x.when ?? undefined, dueInDays: tm, quote: x.quote, time: now[x.line - 1]?.t ?? "", line: x.line, by: "claude" as const };
          }),
        ]),
      );
    } catch {
      setClaude("unavailable");
    }
  };
  const stopMeter = () => {
    const m = meter.current;
    if (!m) return;
    cancelAnimationFrame(m.raf);
    m.stream.getTracks().forEach((x) => x.stop());
    void m.ctx.close();
    meter.current = null;
    setLevel(0);
  };
  const startMeter = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        setLevel(Math.min(1, peak / 60));
        if (meter.current) meter.current.raf = requestAnimationFrame(tick);
      };
      meter.current = { stream, ctx, raf: requestAnimationFrame(tick) };
      return true;
    } catch {
      return false;
    }
  };
  useEffect(() => () => stopMeter(), []);
  const addTyped = () => {
    const text = typed.trim();
    if (!text) return;
    const s = started.current ? Math.floor((Date.now() - started.current) / 1000) : 0;
    const t = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    const n = linesRef.current.length + 1;
    setLines((x) => [...x, { t, who: "Speaker", text }]);
    linesRef.current = [...linesRef.current, { t, who: "Speaker", text }];
    hear(text, t, n);
    setTyped("");
    if (phase === "idle") {
      if (!started.current) started.current = Date.now();
      setPhase("review");
    }
  };

  const sampleAvailable = chosen === SAMPLE_PATIENT && (fixtures.data ?? []).some((f) => f.fixtureId === SAMPLE_FIXTURE);
  const load = async () => (chosen ? setState(await apiGet<CaseState>(`/api/cases/${chosen}`, actor)) : null);
  useEffect(() => {
    let live = true;
    if (chosen) apiGet<CaseState>(`/api/cases/${chosen}`, actor).then((s) => live && setState(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, [chosen, actor]);
  useEffect(() => {
    linesRef.current = lines;
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" });
  }, [lines, interim]);

  const speak = (text: string, who: string) =>
    new Promise<void>((res) => {
      if (!voice || typeof window === "undefined" || !window.speechSynthesis) return setTimeout(res, 900 + text.length * 18);
      const u = new SpeechSynthesisUtterance(text);
      const vs = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
      u.voice = vs[who === "doctor" ? 0 : Math.min(1, vs.length - 1)] ?? null;
      u.pitch = who === "doctor" ? 1.05 : 0.85;
      u.rate = 1.08;
      u.onend = () => res();
      u.onerror = () => res();
      window.speechSynthesis.speak(u);
    });

  const playSample = async () => {
    setLines([]);
    linesRef.current = [];
    setHeard([]);
    setSentDoc(null);
    setClaude("off");
    setPlaying(true);
    setPhase("listening");
    stop.current = false;
    skip.current = false;
    for (const l of SAMPLE) {
      if (stop.current) break;
      setLines((x) => [...x, { t: l.t, who: l.who === "doctor" ? "Dr. Chen" : "Dennis", text: l.text }]);
      linesRef.current = [...linesRef.current, { t: l.t, who: l.who, text: l.text }];
      if (l.who === "doctor") hear(l.text, l.t, linesRef.current.length);
      // "Skip to the end": the rest of the same conversation appears at once (nothing is cut out of it).
      if (skip.current) continue;
      await speak(l.text, l.who);
      if (!skip.current) await new Promise((r) => setTimeout(r, 250));
    }
    setPlaying(false);
    if (stop.current) return setPhase("idle");
    setPhase("reading");
    const readStart = Date.now();
    try {
      try {
        await apiPost("/api/demo/inject", actor, { fixtureId: SAMPLE_FIXTURE });
      } catch (e) {
        // Played before: this exact conversation is already in the case, so show what CareThread read from it.
        if (!(e instanceof ApiError && e.status === 409)) throw e;
      }
      // The pipeline may still be finishing: re-read until the conversation's facts are in.
      for (let i = 0; i < 8; i++) {
        const s = await apiGet<CaseState>(`/api/cases/${chosen}`, actor);
        setState(s);
        if (analyze(s).rows.length) break;
        await new Promise((r) => setTimeout(r, 700));
      }
      void fixtures.reload();
      bump();
      // Keep "Reading the conversation…" on screen for a moment so the handoff from listening is visible.
      await new Promise((r) => setTimeout(r, Math.max(0, 1400 - (Date.now() - readStart))));
      setPhase("done");
      toast({ tone: "ok", text: "Conversation read. CareThread compared what was said with what was ordered." });
    } catch (e) {
      setPhase("idle");
      toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const startRecording = async () => {
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) {
      setMicError("This browser can't turn speech into text. Open this page in Google Chrome, or type the lines below.");
      return;
    }
    setMicError(null);
    // Ask for the microphone first, so a block shows up as a clear message instead of silence.
    if (!(await startMeter())) {
      setMicError("The microphone is blocked. Open this page in Google Chrome, allow the microphone when asked, then press Record again. You can also type the lines below.");
      return;
    }
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = "en-US";
    started.current = Date.now();
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res.isFinal) {
          live += res[0].transcript;
          continue;
        }
        const s = Math.floor((Date.now() - started.current) / 1000);
        const t = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
        const text = res[0].transcript.trim();
        if (!text) continue;
        linesRef.current = [...linesRef.current, { t, who: "Speaker", text }];
        setLines((x) => [...x, { t, who: "Speaker", text }]);
        hear(text, t, linesRef.current.length);
      }
      setInterim(live.trim());
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return; // a quiet moment; keep listening
      keepListening.current = false;
      stopMeter();
      setRecording(false);
      setMicError(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "The microphone is blocked. Open this page in Google Chrome, allow the microphone when asked, then press Record again. You can also type the lines below."
          : e.error === "network"
            ? "Speech-to-text needs an internet connection in Chrome. Check the connection, or type the lines below."
            : `Speech-to-text stopped (${e.error}). Press Record to try again, or type the lines below.`,
      );
    };
    // Chrome stops listening after a pause; keep going until the person presses Stop.
    r.onend = () => {
      if (rec.current === r && keepListening.current) {
        try {
          r.start();
          return;
        } catch {
          /* fall through */
        }
      }
      setRecording(false);
    };
    keepListening.current = true;
    r.start();
    rec.current = r;
    setLines([]);
    linesRef.current = [];
    setHeard([]);
    setClaude("off");
    setInterim("");
    setLabeled(null);
    setRecording(true);
    setPhase("listening");
  };

  /** Stop listening, then let Claude sort who said what (code checks the words are unchanged). */
  const stopRecording = async () => {
    keepListening.current = false;
    rec.current?.stop();
    stopMeter();
    setRecording(false);
    setInterim("");
    await new Promise((r) => setTimeout(r, 600)); // the last words arrive just after stop
    const heard = linesRef.current.filter((l) => l.text.trim());
    if (!heard.length) return setPhase("idle");
    setPhase("labeling");
    try {
      const r = await apiPost<{ source: string; turns?: { speaker: string; text: string; line: number }[]; checked?: number; kept?: number }>("/api/visit/speakers", actor, { lines: heard.map((l) => l.text) });
      if (r.source === "model" && r.turns) {
        const first = patients.data?.find((x) => x.id === chosen)?.name.split(" ")[0] ?? "Patient";
        const who = (s: string) => (s === "doctor" ? "Doctor" : s === "patient" ? first : s === "other" ? "Side conversation" : "Speaker");
        setLines(r.turns.map((t) => ({ t: heard[t.line - 1]?.t ?? "", who: who(t.speaker), text: t.text })));
        setLabeled({ checked: r.checked ?? 0, kept: r.kept ?? 0, other: r.turns.filter((t) => t.speaker === "other").length });
      } else toast({ tone: "info", text: "Speaker labels need live AI. The lines are kept as heard." });
    } catch {
      toast({ tone: "info", text: "Could not label speakers. The lines are kept as heard." });
    }
    setPhase("review");
  };

  const sendRecording = async () => {
    if (!chosen || !lines.length) return;
    const p = patients.data?.find((x) => x.id === chosen);
    const today = (state?.asOf ?? new Date().toISOString()).slice(0, 10);
    const kept = lines.filter((l) => l.who !== "Side conversation");
    const text = `Visit conversation (live transcript, consented)\nPatient: ${p?.name}\nDate: ${today}\nRecorded: ${new Date().toLocaleTimeString()}\n\n${kept.map((l) => `[${l.t}] ${l.who}: ${l.text}`).join("\n")}`;
    setPhase("reading");
    try {
      setSentDoc(null);
      const doc = await apiPost<Document>("/api/documents", actor, { text, patientId: chosen, type: "visit_note", title: "Visit conversation (live transcript)", sourceName: "Visit conversation (live transcript)", occurredAt: today });
      // Wait for the safety checks to finish before confirming (confirming earlier is refused).
      for (let i = 0; i < 40; i++) {
        const d = await apiGet<Document>(`/api/documents/${doc.id}`, actor);
        if (d.status === "awaiting_confirmation" || d.status === "needs_attention") break;
        await new Promise((r) => setTimeout(r, 500));
      }
      setSentDoc(doc.id);
      await apiPost(`/api/documents/${doc.id}/confirm`, actor, { patientId: chosen, type: "visit_note" });
      // Read the case again until CareThread has finished reading the conversation.
      for (let i = 0; i < 90; i++) {
        const s = await apiGet<CaseState>(`/api/cases/${chosen}`, actor);
        setState(s);
        const d = s.documents.find((x) => x.id === doc.id);
        if (d && (d.status === "ready" || d.status === "needs_attention" || d.status === "failed")) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      bump();
      setPhase("done");
      toast({ tone: "ok", text: "Conversation read. CareThread compared what was said with what was ordered." });
    } catch (e) {
      setPhase("review");
      toast({ tone: "error", text: e instanceof ApiError && e.status === 409 ? "This exact conversation is already in the record." : e instanceof Error ? e.message : String(e) });
    }
  };

  const caught = useMemo(() => (state ? analyze(state, sentDoc) : null), [state, sentDoc]);
  // Results appear only once a visit has been heard and read on this screen, so nothing looks pre-made.
  const shown = phase === "done" && !!caught?.hasConversation;

  return (
    <div data-tour="visit" className="mx-auto max-w-[1400px]">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="page-head">
          <h1 className="text-[18px] font-semibold tracking-tight">Visit mode</h1>
          <p className="text-[12px] text-ink-3">Promises made out loud in the exam room become tracked follow-ups, and anything said but never ordered is flagged.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[12px] text-ink-3">Patient</span>
          <Dropdown value={chosen} width={220} options={(patients.data ?? []).map((x) => ({ value: x.id, label: x.name, icon: <Avatar id={x.id} name={x.name} size={18} /> }))} onChange={(v) => { setPid(v); setLines([]); linesRef.current = []; setHeard([]); setSentDoc(null); setPhase("idle"); }} />
        </div>
      </div>

      <DemoModeBanner what="A visit you record yourself" />
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* the exam room */}
        <div className="card flex flex-col overflow-hidden" style={{ height: "calc(100vh - 150px)" }}>
          <div className="card-head">
            Exam room
            {(playing || recording) && (
              <span className="flex items-center gap-1.5 font-normal text-ink-3">
                <span className="live-dot" style={{ "--c": "var(--rose)" } as React.CSSProperties} /> {recording ? "Recording" : "Visit in progress"}
                {recording && (
                  <span className="ml-1 flex h-3.5 items-end gap-[2px]" aria-label="Microphone level">
                    {[0.15, 0.35, 0.55, 0.75, 0.9].map((th, i) => (
                      <span key={i} className="w-[3px] rounded-full transition-[height,background-color] duration-75" style={{ height: `${30 + i * 17}%`, background: level > th ? "var(--rose)" : "var(--line-2)" }} />
                    ))}
                  </span>
                )}
              </span>
            )}
            <span className="ml-auto flex items-center gap-1.5 font-normal">
              <button className="btn btn-ghost h-7" onClick={() => setVoice(!voice)} title="Read the sample aloud">
                {voice ? <Volume2 size={13} /> : <VolumeX size={13} />} {voice ? "Voice on" : "Voice off"}
              </button>
            </span>
          </div>
          <div ref={box} className="scroll-thin min-h-0 flex-1 overflow-auto px-4 py-3">
            {micError && (
              <div className="fade mb-3 flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-[12.5px] text-orange">
                <CircleAlert size={14} className="mt-0.5 shrink-0" />
                <span className="flex-1">{micError}</span>
                <button className="text-[11.5px] font-semibold underline" onClick={() => setMicError(null)}>Dismiss</button>
              </div>
            )}
            {!lines.length && phase === "idle" && (
              <div className="flex h-full flex-col items-center justify-center gap-5 py-6 text-center">
                <span className="mic-orb grid h-16 w-16 place-items-center rounded-full text-[var(--pink)]">
                  <Mic size={26} />
                </span>
                <div>
                  <div className="text-[16px] font-semibold">A one-minute visit with Dennis Kowalski</div>
                  <p className="mx-auto mt-1 max-w-[380px] text-[13px] text-ink-2">
                    {sampleAvailable ? "Press play. While they talk, CareThread listens for every test or plan the doctor promises, then checks it against what was actually ordered." : chosen === SAMPLE_PATIENT ? "The sample visit has already been read. Reset the demo (Demo menu) to play it again, or record your own." : "Pick Dennis Kowalski to play the sample visit, or record your own."}
                  </p>
                </div>
                {sampleAvailable && (
                  <button className="btn btn-primary h-10 px-5 text-[14px]" onClick={playSample}>
                    <Play size={14} /> Play the sample visit
                  </button>
                )}
                <ol className="mt-2 grid w-full max-w-[460px] grid-cols-3 gap-2 text-left text-[12px]">
                  {[
                    ["Listens", "Every line, with a timestamp"],
                    ["Compares", "Said vs. ordered vs. written"],
                    ["Flags", "Promises that never became orders"],
                  ].map(([t, d], i) => (
                    <li key={t} className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-2.5">
                      <span className="font-mono text-[10.5px] text-ink-3">0{i + 1}</span>
                      <div className="font-semibold">{t}</div>
                      <div className="text-ink-3">{d}</div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {lines.map((l, i) => {
              const side = l.who === "Side conversation";
              const c = l.who.startsWith("Dr") || l.who === "Doctor" ? "var(--sky)" : side ? "var(--ink-4)" : l.who === "Speaker" ? "var(--ink-3)" : "var(--violet)";
              return (
                <div key={`${i}-${l.who}`} className={`fade-up mb-2.5 grid grid-cols-[44px_1fr] gap-2 ${side ? "opacity-55" : ""}`} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                  <span className="mono pt-0.5 text-[11px] text-ink-4">{l.t}</span>
                  <div className="border-l-2 pl-2.5" style={{ borderColor: c }}>
                    <span className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: c }}>
                      {l.who}
                      {side && <span className="badge" style={{ "--c": "var(--ink-3)" } as React.CSSProperties}>not part of the visit · left out</span>}
                    </span>
                    <p className={`text-[13.5px] leading-relaxed ${side ? "line-through decoration-[var(--line-2)]" : ""}`}>{l.text}</p>
                  </div>
                </div>
              );
            })}
            {recording && interim && (
              <div className="mb-2.5 grid grid-cols-[44px_1fr] gap-2">
                <span className="live-dot mt-1.5" style={{ "--c": "var(--rose)" } as React.CSSProperties} />
                <p className="text-[13.5px] leading-relaxed text-ink-3 italic">{interim}…</p>
              </div>
            )}
            {phase === "labeling" && <div className="fade mt-2 flex items-center gap-2 text-[12.5px] text-[var(--violet)]"><span className="live-dot" style={{ "--c": "var(--violet)" } as React.CSSProperties} /> Claude is working out who said what…</div>}
            {phase === "review" && labeled && (
              <div className="fade mt-2 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2 text-[12px] text-ink-2">
                Speakers labeled by Claude; every line checked word for word against what was heard{labeled.kept ? ` (${labeled.kept} kept unlabeled)` : ""}.{labeled.other ? ` ${labeled.other} side-conversation line${labeled.other > 1 ? "s" : ""} will be left out.` : ""}
              </div>
            )}
            {phase === "reading" && <div className="fade mt-2 flex items-center gap-2 text-[12.5px] text-ink-3"><span className="live-dot" /> Reading the conversation, matching it against orders and the signed note…</div>}
          </div>
          <form
            className="flex items-center gap-2 border-t border-[var(--line)] px-4 py-2"
            onSubmit={(e) => {
              e.preventDefault();
              addTyped();
            }}
          >
            <input className="field h-8 flex-1 text-[13px]" value={typed} disabled={playing || phase === "reading" || phase === "labeling"} onChange={(e) => setTyped(e.target.value)} placeholder="Or type what was said, e.g. “You need an MRI in one month”" aria-label="Type a line of the visit" />
            <button className="btn h-8" type="submit" disabled={!typed.trim()}>
              <CornerDownLeft size={12} /> Add line
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] px-4 py-2.5">
            {playing ? (
              <>
                <button className="btn" onClick={() => { stop.current = true; window.speechSynthesis?.cancel(); }}>
                  <Square size={12} /> Stop
                </button>
                <button className="btn btn-primary" onClick={() => { skip.current = true; window.speechSynthesis?.cancel(); }}>
                  <FastForward size={12} /> Skip to the end
                </button>
              </>
            ) : !lines.length && phase === "idle" && sampleAvailable ? null : (
              <button className="btn btn-primary" disabled={!sampleAvailable || recording || phase === "reading"} onClick={playSample}>
                <Play size={12} /> Play the sample visit
              </button>
            )}
            {recording ? (
              <button className="btn" onClick={stopRecording}>
                <MicOff size={12} /> Stop recording
              </button>
            ) : phase === "review" ? (
              <button className="btn btn-primary" onClick={sendRecording}>
                <ArrowUpRight size={12} /> Send to CareThread
              </button>
            ) : (
              <button className="btn" disabled={playing || phase === "reading" || phase === "labeling" || !chosen} onClick={startRecording}>
                <Mic size={12} /> Record a visit
              </button>
            )}
            <span className="ml-auto text-[11px] text-ink-3">Only record with consent.</span>
          </div>
        </div>

        {/* what CareThread caught */}
        <div className="flex flex-col gap-3">
          {(heard.length > 0 || recording || playing) && (
            <div className="card overflow-hidden">
              <div className="card-head">
                Caught while listening
                <span className="badge" style={{ "--c": "var(--accent)" } as React.CSSProperties}>{heard.length}</span>
                <span className="ml-auto flex items-center gap-1.5 text-[11px] font-normal text-ink-3">
                  {claude === "thinking" ? (
                    <>
                      <span className="live-dot" style={{ "--c": "var(--violet)" } as React.CSSProperties} /> Claude is reading along…
                    </>
                  ) : claude === "on" ? (
                    <>
                      <Sparkles size={11} className="text-[var(--violet)]" /> Claude + rules
                    </>
                  ) : claude === "unavailable" ? (
                    <span title="Live AI is off in this build, so plain rules catch tests, timing and referrals as you speak.">Rules only · live AI off</span>
                  ) : (
                    <>
                      <span className="live-dot" style={{ "--c": "var(--rose)" } as React.CSSProperties} /> Listening
                    </>
                  )}
                </span>
              </div>
              {!heard.length ? (
                <div className="flex items-center gap-2 px-4 py-3 text-[12.5px] text-ink-3">
                  <span className="live-dot" style={{ "--c": "var(--rose)" } as React.CSSProperties} /> Say a test, referral or recheck and its timing. It shows up here the moment the line ends.
                </div>
              ) : (
                <ul className="divide-y divide-[var(--line)]">
                  {heard.map((c, i) => {
                    const ord = orderFor(state, c.what);
                    const due = c.dueInDays != null && state ? addDue(visitAnchor(state, chosen === SAMPLE_PATIENT), c.dueInDays) : null;
                    return (
                      <li key={c.key} className="fade-up grid grid-cols-[4px_1fr_auto] gap-3 px-4 py-2.5" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                        <span className="rounded-full" style={{ background: KIND_COLOR[c.kind] }} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13px] font-semibold">{tidyWhat(c.what)}</span>
                            {c.when ? <Chip tone="sky">{c.when}</Chip> : <Chip tone="slate">Timing not said</Chip>}
                            {due && <span className="mono text-[10.5px] text-ink-3">due ≈ {fmtDate(due)}</span>}
                          </div>
                          <div className="mt-0.5 truncate text-[12px] text-ink-2 italic" title={c.quote}>
                            <span className="mono not-italic text-ink-4">{c.time}</span> “{c.quote}”
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          {ord ? <Chip tone="emerald" title={`${ord.label} · ordered ${fmtDate(ord.orderedAt)}`}><Check size={10} /> Order on file</Chip> : <Chip tone="orange"><CircleAlert size={10} /> Not ordered yet</Chip>}
                          <span className="text-[10px] text-ink-4">{c.by === "claude" ? "caught by Claude" : "caught by rules"}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
          {heard.length > 0 && state && <AfterVisitSummary heard={heard} state={state} />}
          <div className="card overflow-hidden">
            <div className="card-head">
              What CareThread caught
              {state && (
                <Link href={`/app/cases/${state.patient.id}`} className="btn btn-ghost ml-auto h-7 font-normal">
                  Open case <ArrowUpRight size={12} />
                </Link>
              )}
            </div>
            {phase === "done" && sentDoc && caught && !caught.rows.length ? (
              <div className="flex items-start gap-2.5 px-4 py-3.5 text-[12.5px] text-ink-2">
                <Check size={15} className="mt-0.5 shrink-0 text-[var(--emerald)]" />
                <div>
                  <div className="font-semibold text-ink">Saved to {state?.patient.name}’s record</div>
                  {heard.length
                    ? `Live AI is off in this build, so the full read (orders, signed note, new follow-ups) runs when it is on. The ${heard.length} item${heard.length > 1 ? "s" : ""} caught while listening are above, each quoting the words heard.`
                    : "Nothing in this conversation named a test, referral or recheck."}
                </div>
              </div>
            ) : !shown || !caught ? (
              <Empty icon={<Check size={22} />} title={playing || recording ? "Listening…" : phase === "reading" || phase === "labeling" ? "Reading the conversation…" : "Waiting for a conversation"}>
                After the visit, every test or plan that was said out loud shows up here, next to what was actually ordered and written in the note.
              </Empty>
            ) : (
              <div className="fade">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Said in the room</th>
                      <th className="w-[230px]">In the record</th>
                    </tr>
                  </thead>
                  <tbody>
                    {caught.rows.map((r, i) => (
                      <tr key={r.key} className="fade !cursor-default" style={{ animationDelay: `${i * 450}ms`, animationFillMode: "both" }}>
                        <td className="max-w-0">
                          <div className="mb-0.5 flex items-center gap-1.5">
                            <span className="font-semibold">{r.what}</span>
                            {r.time && <span className="mono text-[10.5px] text-ink-4">at {r.time}</span>}
                          </div>
                          <div className="text-[12px] text-ink-2 italic">“{r.quote}”</div>
                        </td>
                        <td>
                          {r.status === "missing" ? (
                            <div>
                              <Chip tone="orange">
                                <CircleAlert size={10} /> Never ordered
                              </Chip>
                              <div className="mt-1 text-[11.5px] text-ink-3">No order and no mention in the signed note.</div>
                            </div>
                          ) : r.status === "plan" ? (
                            <div>
                              <Chip tone="sky">Tracked follow-up</Chip>
                              <div className="mt-1 text-[11.5px] text-ink-3">{r.detail}</div>
                            </div>
                          ) : (
                            <div>
                              <Chip tone="emerald">
                                <Check size={10} /> Written down
                              </Chip>
                              <div className="mt-1 text-[11.5px] text-ink-3">{r.detail}</div>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {shown && caught && caught.missing > 0 && (
            <div className="card fade border-amber-200 bg-amber-50/60 p-3.5 text-[12.5px]" style={{ animationDelay: `${caught.rows.length * 450}ms`, animationFillMode: "both" }}>
              <div className="mb-1 font-semibold text-orange">
                {caught.missing} thing{caught.missing > 1 ? "s" : ""} said in the visit never made it into an order
              </div>
              <div className="text-ink-2">
                {caught.opened === caught.missing
                  ? `CareThread opened ${caught.missing > 1 ? "a follow-up for each" : "a follow-up for it"}, in the clinician’s queue, quoting the exact words and the time they were said. It closes as soon as an order or the signed note names it.`
                  : `The doctor gets a day to sign the order. If no order or signed note names ${caught.missing > 1 ? "them" : "it"} by then, CareThread opens ${caught.missing > 1 ? "a follow-up for each" : "a follow-up"} in the clinician’s queue, quoting the exact words.${caught.opened ? ` ${caught.opened} already open.` : ""}`}
              </div>
            </div>
          )}
          <div className="card p-3.5 text-[12px] text-ink-2">
            <div className="mb-1 font-semibold text-ink">Why this matters</div>
            Ambient scribes write the note and stop there. Plans said out loud (“I’ll order an MRI”, “let’s recheck in three months”) are the easiest to lose, because they never become an order. CareThread keeps each one open until the record proves it happened.
          </div>
          {!heard.length && (
            <div className="card overflow-hidden">
              <div className="card-head">What it listens for</div>
              <ul className="divide-y divide-[var(--line)]">
                {LISTENS.map((x, i) => (
                  <li key={x.kind} className="rise grid grid-cols-[4px_92px_minmax(0,1fr)] items-center gap-2.5 px-3.5 py-1.5 text-[12px]" style={{ "--i": i } as React.CSSProperties}>
                    <span className="h-4 rounded-full" style={{ background: KIND_COLOR[x.kind] }} />
                    <span className="font-medium">{x.label}</span>
                    <span className="truncate italic text-ink-3">“{x.example}”</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const timingDays = (when: string | null | undefined) => (when ? (timingOf(when) ?? timingOf(`in ${when}`))?.dueInDays : undefined);

const LISTENS: { kind: Caught["kind"]; label: string; example: string }[] = [
  { kind: "imaging", label: "Imaging", example: "Let's get an MRI of that knee" },
  { kind: "lab", label: "Labs", example: "We'll recheck your A1c in three months" },
  { kind: "referral", label: "Referrals", example: "I'm sending you to cardiology" },
  { kind: "procedure", label: "Procedures", example: "You're due for a colonoscopy" },
  { kind: "visit", label: "Return visits", example: "Come back in six weeks" },
  { kind: "medication", label: "Medicines", example: "Let's start a statin" },
];

const KIND_COLOR: Record<Caught["kind"], string> = { imaging: "var(--sky)", lab: "var(--violet)", referral: "var(--teal)", procedure: "var(--pink)", visit: "var(--amber)", medication: "var(--emerald)" };

/** Is there already an order in the record that names the same test? (Code check, not AI.) */
function orderFor(s: CaseState | null, what: string) {
  if (!s) return undefined;
  const stop = new Set(["the", "of", "to", "and", "scan", "test", "visit", "referral", "follow-up", "right", "left", "panel", "work"]);
  const words = what.toLowerCase().replace(/[^a-z0-9 -]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !stop.has(w));
  if (!words.length) return undefined;
  // Only orders backed by something other than a spoken conversation count as "on file".
  const spoken = new Set(s.documents.filter(isConversation).map((d) => d.id));
  return s.orders.find((o) => o.citations.some((c) => !spoken.has(c.documentId)) && words.some((w) => o.label.toLowerCase().includes(w.length > 6 ? w.slice(0, 6) : w)));
}

/** Said vs written: every order or plan cited in a visit conversation, and whether the record backs it. */
function analyze(s: CaseState, only?: string | null) {
  const convs = s.documents.filter((d) => (only ? d.id === only : isConversation(d)));
  const ids = new Set(convs.map((d) => d.id));
  const stampOf = (docId: string, start: number) => s.documents.find((d) => d.id === docId)?.text.slice(0, start).match(/\[(\d{1,2}:\d{2})\][^[]*$/)?.[1];
  const rows: { key: string; what: string; quote: string; time?: string; status: "missing" | "written" | "plan"; detail?: string; opened?: boolean }[] = [];
  // A plan said for later that is already a tracked follow-up shows once, as that follow-up.
  const planCites = s.findings.flatMap((f) => f.recommendation?.citations ?? []).filter((c) => ids.has(c.documentId));
  for (const o of s.orders) {
    const said = o.citations.find((c) => ids.has(c.documentId));
    if (!said) continue;
    const isPlan = planCites.some((c) => c.documentId === said.documentId && c.start < said.end && said.start < c.end);
    if (isPlan && !o.citations.some((c) => !ids.has(c.documentId))) continue;
    const written = o.citations.find((c) => !ids.has(c.documentId));
    const spoken = s.tasks.find((t) => t.orderId === o.id && /said in the visit/i.test(t.title) && !["verified"].includes(t.outcome));
    rows.push({
      key: o.id,
      what: o.label,
      quote: said.quote,
      time: stampOf(said.documentId, said.start),
      status: spoken || !written ? "missing" : "written",
      opened: !!spoken,
      detail: written ? `${s.documents.find((d) => d.id === written.documentId)?.title} · ${fmtDate(o.orderedAt)}` : undefined,
    });
  }
  for (const f of s.findings) {
    const c = f.recommendation?.citations.find((x) => ids.has(x.documentId));
    if (!c) continue;
    const t = s.tasks.find((x) => x.recommendationOf === f.id);
    rows.push({ key: f.id, what: t?.title.replace(/\s*\(.*\)$/, "") ?? f.recommendation!.text, quote: c.quote, time: stampOf(c.documentId, c.start), status: "plan", detail: t ? t.due.why.split(".")[0] : "Tracked" });
  }
  const missing = rows.filter((r) => r.status === "missing");
  return { hasConversation: convs.length > 0, rows, missing: missing.length, opened: missing.filter((r) => r.opened).length };
}

/** "Referral to physical therapy referral for shoulder" -> "referral to physical therapy for shoulder"; keeps acronyms (MRI, CT). */
/** Drop a repeated word the extractor sometimes leaves ("Referral to X referral for Y"). Keeps the original case. */
function tidyWhat(what: string): string {
  return what.replace(/\b(referral|test|scan)\b(.*?)\s+\1\b/i, "$1$2");
}

function plainWhat(what: string): string {
  const t = what.replace(/\b(referral|test|scan)\b(.*?)\s+\1\b/i, "$1$2");
  return t.replace(/\b([A-Z][a-z]+)\b/g, (w, _x, i: number) => (i === 0 ? w.toLowerCase() : w));
}

const PLAIN: Record<Caught["kind"], string> = {
  imaging: "Get a scan",
  lab: "Get a lab test",
  referral: "See a specialist",
  procedure: "Have a procedure",
  visit: "Come back for a visit",
  medication: "Medicine change",
};

/**
 * The patient's take-home list, in plain words, built only from what was said in the room
 * (each line quotes it). A draft for the clinician to approve; nothing is sent.
 */
function AfterVisitSummary({ heard, state }: { heard: Caught[]; state: CaseState }) {
  const [approved, setApproved] = useState(false);
  const clinician = state.patient.careTeam.find((m) => m.role === "clinician")?.name ?? "your care team";
  const coord = state.patient.careTeam.find((m) => m.role === "coordinator")?.name;
  const items = heard.filter((c) => c.kind !== "medication");
  return (
    <div className="card fade overflow-hidden">
      <div className="card-head">
        After-visit summary for {state.patient.name.split(" ")[0]}
        <span className="ml-auto">{approved ? <Chip tone="emerald"><Check size={10} /> Approved (simulated send)</Chip> : <Chip tone="amber">Draft · needs approval</Chip>}</span>
      </div>
      <div className="grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_200px]">
        <ol className="flex flex-col gap-2">
          {items.map((c, i) => {
            const due = c.dueInDays != null ? addDue(visitAnchor(state, state.patient.id === SAMPLE_PATIENT), c.dueInDays) : null;
            return (
              <li key={c.key} className="flex items-start gap-2.5">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold text-white" style={{ background: KIND_COLOR[c.kind] }}>
                  {i + 1}
                </span>
                <span className="min-w-0 text-[13px] leading-snug">
                  <b>{PLAIN[c.kind]}:</b> {plainWhat(c.what)}
                  {c.when ? <span className="text-ink-2"> · {c.when}</span> : <span className="text-ink-3"> · your care team will tell you when</span>}
                  {due && <span className="mono text-[11px] text-ink-3"> (around {fmtDate(due)})</span>}
                  <span className="block truncate text-[11.5px] italic text-ink-3">Your doctor said: “{c.quote}”</span>
                </span>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-col gap-2 rounded-lg bg-[var(--surface-2)] p-2.5 text-[12px]">
          <div className="font-semibold">If something gets in the way</div>
          <div className="text-ink-2">Call {coord ?? clinician}. A ride, cost or a time that doesn&apos;t work can all be fixed.</div>
          <div className="text-[11px] text-ink-3">Nothing here is a diagnosis. Only what was said in the visit.</div>
          <button className="btn btn-primary mt-auto h-8 justify-center" disabled={approved} onClick={() => setApproved(true)}>
            {approved ? "Sent to the patient app (simulated)" : "Approve and send"}
          </button>
        </div>
      </div>
    </div>
  );
}

