"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, CircleAlert, FastForward, Mic, MicOff, Play, Square, Volume2, VolumeX } from "lucide-react";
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
const isConversation = (d: Document) => /\b(conversation|transcript)\b/i.test(`${d.title} ${d.source.name}`) && !/\bcall\b/i.test(d.title);

type SR = { start: () => void; stop: () => void; onresult: (e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onend: () => void; continuous: boolean; interimResults: boolean; lang: string };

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
    setPlaying(true);
    setPhase("listening");
    stop.current = false;
    skip.current = false;
    for (const l of SAMPLE) {
      if (stop.current) break;
      setLines((x) => [...x, { t: l.t, who: l.who === "doctor" ? "Dr. Chen" : "Dennis", text: l.text }]);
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

  const startRecording = () => {
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) return toast({ tone: "error", text: "This browser has no speech recognition. Use Chrome." });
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
        setLines((x) => [...x, { t: `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`, who: "Speaker", text: res[0].transcript.trim() }]);
      }
      setInterim(live.trim());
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
    setInterim("");
    setLabeled(null);
    setRecording(true);
    setPhase("listening");
  };

  /** Stop listening, then let Claude sort who said what (code checks the words are unchanged). */
  const stopRecording = async () => {
    keepListening.current = false;
    rec.current?.stop();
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
    const text = `Visit conversation (live transcript, consented)\nPatient: ${p?.name}\nDate: ${today}\n\n${kept.map((l) => `[${l.t}] ${l.who}: ${l.text}`).join("\n")}`;
    setPhase("reading");
    try {
      const doc = await apiPost<Document>("/api/documents", actor, { text, patientId: chosen, type: "visit_note", title: "Visit conversation (live transcript)", sourceName: "Visit conversation (live transcript)", occurredAt: today });
      // Wait for the safety checks to finish before confirming (confirming earlier is refused).
      for (let i = 0; i < 40; i++) {
        const d = await apiGet<Document>(`/api/documents/${doc.id}`, actor);
        if (d.status === "awaiting_confirmation" || d.status === "needs_attention") break;
        await new Promise((r) => setTimeout(r, 500));
      }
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
      toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const caught = useMemo(() => (state ? analyze(state) : null), [state]);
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
          <Dropdown value={chosen} width={220} options={(patients.data ?? []).map((x) => ({ value: x.id, label: x.name, icon: <Avatar id={x.id} name={x.name} size={18} /> }))} onChange={(v) => { setPid(v); setLines([]); setPhase("idle"); }} />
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
              </span>
            )}
            <span className="ml-auto flex items-center gap-1.5 font-normal">
              <button className="btn btn-ghost h-7" onClick={() => setVoice(!voice)} title="Read the sample aloud">
                {voice ? <Volume2 size={13} /> : <VolumeX size={13} />} {voice ? "Voice on" : "Voice off"}
              </button>
            </span>
          </div>
          <div ref={box} className="scroll-thin min-h-0 flex-1 overflow-auto px-4 py-3">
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
            ) : (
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
          <div className="card overflow-hidden">
            <div className="card-head">
              What CareThread caught
              {state && (
                <Link href={`/app/cases/${state.patient.id}`} className="btn btn-ghost ml-auto h-7 font-normal">
                  Open case <ArrowUpRight size={12} />
                </Link>
              )}
            </div>
            {!shown || !caught ? (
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
              <div className="text-ink-2">CareThread opened {caught.missing > 1 ? "a follow-up for each" : "a follow-up for it"}, in the clinician’s queue, quoting the exact words and the time they were said. It closes as soon as an order or the signed note names it.</div>
            </div>
          )}
          <div className="card p-3.5 text-[12px] text-ink-2">
            <div className="mb-1 font-semibold text-ink">Why this matters</div>
            Ambient scribes write the note and stop there. Plans said out loud (“I’ll order an MRI”, “let’s recheck in three months”) are the easiest to lose, because they never become an order. CareThread keeps each one open until the record proves it happened.
          </div>
        </div>
      </div>
    </div>
  );
}

/** Said vs written: every order or plan cited in a visit conversation, and whether the record backs it. */
function analyze(s: CaseState) {
  const convs = s.documents.filter(isConversation);
  const ids = new Set(convs.map((d) => d.id));
  const stampOf = (docId: string, start: number) => s.documents.find((d) => d.id === docId)?.text.slice(0, start).match(/\[(\d{1,2}:\d{2})\][^[]*$/)?.[1];
  const rows: { key: string; what: string; quote: string; time?: string; status: "missing" | "written" | "plan"; detail?: string }[] = [];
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
      detail: written ? `${s.documents.find((d) => d.id === written.documentId)?.title} · ${fmtDate(o.orderedAt)}` : undefined,
    });
  }
  for (const f of s.findings) {
    const c = f.recommendation?.citations.find((x) => ids.has(x.documentId));
    if (!c) continue;
    const t = s.tasks.find((x) => x.recommendationOf === f.id);
    rows.push({ key: f.id, what: t?.title.replace(/\s*\(.*\)$/, "") ?? f.recommendation!.text, quote: c.quote, time: stampOf(c.documentId, c.start), status: "plan", detail: t ? t.due.why.split(".")[0] : "Tracked" });
  }
  return { hasConversation: convs.length > 0, rows, missing: rows.filter((r) => r.status === "missing").length };
}
