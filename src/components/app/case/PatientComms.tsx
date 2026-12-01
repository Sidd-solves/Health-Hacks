"use client";
import { useRef, useState } from "react";
import { Bot, Languages, Mic, Phone, PhoneOff, Send, Volume2 } from "lucide-react";
import type { Document, Task } from "@/shared/types";
import { apiPost, mcpCall, useAction, useApi, useSession } from "@/ui/api";
import { useModelMode } from "@/ui/data";
import { Chip, Dropdown } from "../ui";
import { useCase } from "./context";

export const LANGS: { value: string; label: string; speech: string; template: boolean }[] = [
  { value: "en", label: "English", speech: "en-US", template: true },
  { value: "es", label: "Español", speech: "es-ES", template: true },
  { value: "vi", label: "Tiếng Việt", speech: "vi-VN", template: false },
  { value: "zh", label: "中文", speech: "zh-CN", template: false },
  { value: "ar", label: "العربية", speech: "ar-SA", template: false },
  { value: "ht", label: "Kreyòl ayisyen", speech: "fr-HT", template: false },
  { value: "ru", label: "Русский", speech: "ru-RU", template: false },
];

/** Read text aloud in a language (browser voice; nothing leaves the device). */
export function say(text: string, speech = "en-US"): Promise<void> {
  return new Promise((res) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return res();
    window.speechSynthesis.cancel();
    // Some browsers never fire "end" (no audio device, background tab): never let the UI hang on it.
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        res();
      }
    };
    setTimeout(finish, Math.min(20000, 1500 + text.split(/\s+/).length * 380));
    const u = new SpeechSynthesisUtterance(text);
    u.lang = speech;
    const v = window.speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(speech.slice(0, 2).toLowerCase()));
    if (v) u.voice = v;
    u.rate = 1.02;
    u.onend = finish;
    u.onerror = finish;
    window.speechSynthesis.speak(u);
  });
}

export function guessSpeech(text: string): string {
  if (/[一-鿿]/.test(text)) return "zh-CN";
  if (/[؀-ۿ]/.test(text)) return "ar-SA";
  if (/[Ѐ-ӿ]/.test(text)) return "ru-RU";
  if (/[ăâđêôơư]/i.test(text)) return "vi-VN";
  if (/\b(su|usted|equipo|seguimiento|próximo|hola)\b/i.test(text)) return "es-ES";
  return "en-US";
}

interface Draft {
  title: string;
  text: string;
  language: string;
  source: "model" | "template";
  model?: string;
}

/** Feature 2: a plain-language explanation in the patient's language. Draft -> clinician approval -> patient view. */
export function ExplainPanel({ task, onDone }: { task: Task; onDone: () => void }) {
  const { state, patientId } = useCase();
  const { actor } = useSession();
  const { run, busy } = useAction();
  const [lang, setLang] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const finding = task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf) : undefined;
  const order = task.orderId ? state.orders.find((o) => o.id === task.orderId) : undefined;
  const cites = (finding?.recommendation?.citations ?? order?.citations ?? []).slice(0, 1);
  const clinician = state.patient.careTeam.find((m) => m.role === "clinician")?.name ?? "The clinician";
  const L = LANGS.find((l) => l.value === lang);
  const mode = useModelMode();

  // Every attempt ends in a visible outcome: a draft, or the reason it failed with Retry.
  const [failed, setFailed] = useState<string | null>(null);
  const write = async () => {
    setFailed(null);
    const d = await run("draft", async (a) => {
      try {
        return await apiPost<Draft>("/api/drafts/patient-explanation", a, { taskId: task.id, language: lang, patientId });
      } catch (e) {
        setFailed(e instanceof Error ? e.message : String(e));
        throw e;
      }
    });
    if (d) setDraft(d);
  };

  return (
    <div className="fade mt-2.5 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Languages size={14} className="text-ink-3" />
        <span className="text-[12.5px] font-semibold">Explain to the patient</span>
        <Dropdown value={lang} width={170} options={LANGS.map((l) => ({ value: l.value, label: l.label, hint: l.template ? (mode === "live" ? "Claude draft" : "Reviewed template") : mode === "live" ? "Claude draft · untested" : "Translation unavailable here" }))} onChange={setLang} />
        <button className="btn btn-primary" disabled={!lang || !!busy || (!!L && !L.template && mode !== "live")} onClick={write}>
          <Bot size={12} /> {draft ? "Write again" : "Write draft"}
        </button>
        {L && !L.template && (
          <span className="text-[11px] text-ink-3">
            {mode === "live"
              ? `Claude writes the ${L.label} draft. This language is not tested yet, so a clinician who reads ${L.label} should check it before approving.`
              : `Translation unavailable here: ${L.label} needs a live Claude draft, and this deployment replays recorded answers. English and Spanish use reviewed templates.`}
          </span>
        )}
      </div>
      {busy === "draft" && (
        <div className="fade mb-2 flex items-center gap-2 text-[12px] text-ink-3">
          <span className="live-dot" style={{ "--c": "var(--sky)" } as React.CSSProperties} /> {L && !L.template ? `Claude is writing the ${L.label} draft…` : "Writing the draft…"}
        </div>
      )}
      {failed && busy !== "draft" && (
        <div className="fade mb-2 flex flex-wrap items-center gap-2 rounded-md border border-[color-mix(in_oklab,var(--rose)_40%,var(--line))] bg-[color-mix(in_oklab,var(--rose)_8%,transparent)] px-2.5 py-1.5 text-[12px] text-ink-2">
          <b className="text-ink">Draft not written.</b> {failed}
          <button className="btn h-6 text-[11.5px]" onClick={write}>
            Retry
          </button>
        </div>
      )}
      {draft && (
        <div className="fade">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            {draft.source === "model" ? <Chip tone="teal">AI draft · {draft.model}</Chip> : <Chip tone="amber">Reviewed template</Chip>}
            <Chip tone="violet">Needs clinician approval</Chip>
            <button className="btn btn-ghost h-6 text-[11.5px]" onClick={() => say(`${draft.title}. ${draft.text}`, L?.speech ?? guessSpeech(draft.text))}>
              <Volume2 size={12} /> Listen
            </button>
          </div>
          <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="field mb-1.5 font-semibold" />
          <textarea value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={6} className="field h-auto py-2 leading-relaxed" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-[11px] text-ink-3">The patient sees nothing until {clinician} approves it. Edits are kept.</span>
            <button
              className="btn btn-primary"
              disabled={!!busy || !draft.text.trim()}
              onClick={() =>
                run(
                  "propose",
                  (a) =>
                    mcpCall(a, "propose_action", {
                      patientId,
                      taskId: task.id,
                      kind: "patient_explanation",
                      what: draft.title,
                      why: `Plain-language explanation for the patient (${LANGS.find((l) => l.value === draft.language)?.label ?? draft.language}). A clinician must approve it before the patient sees it.`,
                      performer: clinician,
                      draft: draft.text,
                      citations: cites,
                    }),
                  "Sent for clinician approval. It appears under Proposed next steps.",
                ).then((r) => r && onDone())
              }
            >
              <Send size={12} /> Send for approval
            </button>
          </div>
          {actor.kind === "user" && actor.role !== "clinician" && <p className="mt-1.5 text-[11px] text-ink-3">You can draft it; only a clinician can approve it.</p>}
        </div>
      )}
    </div>
  );
}

type SR = { start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; lang: string };

/** Feature 3: a simulated phone call. The answer comes back into the case as a patient message the engine reads. */
export function CallPanel({ task, onDone }: { task: Task; onDone: () => void }) {
  const mode = useModelMode();
  const { state, patientId } = useCase();
  const { actor, bump, toast } = useSession();
  const fixtures = useApi<{ fixtureId: string; title: string; patient: string }[]>("/api/demo/inject");
  const [phase, setPhase] = useState<"ready" | "calling" | "listening" | "sending" | "done">("ready");
  const [said, setSaid] = useState("");
  const rec = useRef<SR | null>(null);
  const first = state.patient.name.split(" ")[0];
  const approved = state.actions.find((a) => a.taskId === task.id && a.kind === "patient_explanation" && ["approved", "sent", "delivered", "acknowledged"].includes(a.state));
  const replies = (fixtures.data ?? []).filter((f) => f.patient === state.patient.name && /^phone call/i.test(f.title));

  const what = task.title.replace(/\s*\(.*\)\s*$/, "").replace(/^(Consult not received|Result not received|Said in the visit, never ordered):\s*/i, "");
  const draftLang = approved?.draft ? guessSpeech(approved.draft) : "en-US";
  const script = approved?.draft
    ? draftLang.startsWith("es")
      ? `${approved.draft} ¿Hay algo que le dificulte hacerlo?`
      : draftLang.startsWith("en")
        ? `Hi ${first}, this is your care team. ${approved.draft} Is there anything that makes this hard for you?`
        : approved.draft
    : `Hi ${first}, this is the care team at your clinic. We're calling about your ${what.toLowerCase()}. Have you been able to get it done or scheduled? Is anything making it hard, like a ride, cost or timing?`;

  const call = async () => {
    setPhase("calling");
    await say(script, guessSpeech(script));
    setPhase("listening");
  };

  const send = async (text: string, fixtureId?: string) => {
    setPhase("sending");
    try {
      if (fixtureId) await apiPost("/api/demo/inject", actor, { fixtureId });
      else {
        const doc = await apiPost<Document>("/api/documents", actor, {
          text: `CareThread phone call (simulated) - transcript\nPatient: ${state.patient.name}\nCall about: ${task.title}\n\nCareThread: ${script}\n${first}: ${text}`,
          patientId,
          type: "patient_message",
          title: `Phone call (simulated): ${task.title.slice(0, 80)}`,
          sourceName: "CareThread call (simulated)",
        });
        await apiPost(`/api/documents/${doc.id}/confirm`, actor, { patientId, type: "patient_message" });
        if (mode !== "live") toast({ tone: "info", text: "Reply saved to the case. Reading a typed reply needs live Claude, which this deployment does not have; the sample replies work now." });
      }
      await new Promise((r) => setTimeout(r, 1200));
      bump();
      setPhase("done");
      toast({ tone: "ok", text: "Call logged. CareThread read the reply for barriers and completion claims." });
      onDone();
    } catch (e) {
      setPhase("listening");
      toast({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const listen = () => {
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) return toast({ tone: "error", text: "This browser has no speech recognition. Type the reply instead." });
    const r = new Ctor();
    r.lang = "en-US";
    r.onresult = (e) => setSaid(Array.from(e.results).map((x) => x[0].transcript).join(" "));
    r.onend = () => (rec.current = null);
    r.start();
    rec.current = r;
  };

  return (
    <div className="fade mt-2.5 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-3">
      <div className="mb-2 flex items-center gap-2">
        <Phone size={14} className="text-ink-3" />
        <span className="text-[12.5px] font-semibold">Call {state.patient.name}</span>
        <Chip tone="amber">Simulated, no real phone call</Chip>
        {approved && <Chip tone="emerald">Uses the approved explanation</Chip>}
      </div>
      <div className="mb-2 rounded-md border border-[var(--line)] bg-white p-2.5 text-[12.5px] leading-relaxed">
        <span className="text-[11px] font-semibold text-[var(--accent)]">CareThread</span>
        <p>{script}</p>
      </div>
      {phase === "ready" && (
        <button className="btn btn-primary" onClick={call}>
          <Phone size={12} /> Start call
        </button>
      )}
      {phase === "calling" && (
        <div className="flex items-center gap-2 text-[12px] text-ink-3">
          <span className="live-dot" /> Speaking to {first}…
        </div>
      )}
      {(phase === "listening" || phase === "sending") && (
        <div className="fade">
          <div className="eyebrow mb-1.5">{first} answers</div>
          {replies.length > 0 && (
            <div className="mb-2 flex flex-col gap-1">
              {replies.map((f) => (
                <button key={f.fixtureId} disabled={phase === "sending"} className="btn h-auto justify-start py-1.5 text-left font-normal" onClick={() => send(f.title, f.fixtureId)}>
                  “{f.title.replace(/^Phone call \(simulated\):\s*/i, "")}” <span className="ml-auto text-[11px] text-ink-3">sample reply</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <input value={said} onChange={(e) => setSaid(e.target.value)} placeholder={`What ${first} says`} className="field flex-1" />
            <button className="btn" onClick={listen} title="Speak the reply">
              <Mic size={12} />
            </button>
            <button className="btn btn-primary" disabled={!said.trim() || phase === "sending"} onClick={() => send(said)}>
              <PhoneOff size={12} /> End call
            </button>
          </div>
        </div>
      )}
      {phase === "done" && <div className="text-[12px] text-emerald">Call logged to the case.</div>}
      <p className="mt-2 text-[11px] text-ink-3">A reply like “I already had it done” is recorded as patient-reported. It never closes the follow-up until the record arrives.</p>
    </div>
  );
}
