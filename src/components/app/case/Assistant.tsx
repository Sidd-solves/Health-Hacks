"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageCircleQuestion, SearchX } from "lucide-react";
import { answer, SUGGESTED, type Answer } from "@/ui/assistant";
import { apiPost, useSession } from "@/ui/api";
import type { Citation } from "@/shared/types";
import { TONE_VAR } from "@/ui/labels";
import { Cite, useCase } from "./context";

interface Turn {
  q: string;
  a: Answer | null; // null while Claude is reading
  by: "model" | "rules";
  model?: string;
  cached?: boolean;
}

interface ModelAnswer {
  source: "model" | "unavailable";
  headline?: string;
  answered?: boolean;
  lines?: { text: string; cite: Citation }[];
  model?: string;
  cached?: boolean;
}

/** Ask the case: answers come only from this patient's record, each line with its source passage. */
export function Assistant() {
  const { state, readOnly } = useCase();
  const { actor } = useSession();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length]);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    setQ("");
    // Viewing an earlier date: the rules answer reflects that date exactly, so use it.
    if (readOnly) return setTurns((x) => [...x, { q: t, a: answer(state, t), by: "rules" }]);
    const idx = turns.length;
    setTurns((x) => [...x, { q: t, a: null, by: "model" }]);
    const settle = (turn: Turn) => setTurns((x) => x.map((y, k) => (k === idx ? turn : y)));
    apiPost<ModelAnswer>("/api/assistant", actor, { patientId: state.patient.id, question: t })
      .then((r) => {
        if (r.source !== "model" || !r.lines) return settle({ q: t, a: answer(state, t), by: "rules" });
        settle({
          q: t,
          by: "model",
          model: r.model,
          cached: r.cached,
          a: { headline: r.headline ?? "", found: Boolean(r.answered), basis: "this patient's records", lines: r.lines.map((l) => ({ text: l.text, cite: l.cite, tone: "sky" as const })) },
        });
      })
      .catch(() => settle({ q: t, a: answer(state, t), by: "rules" }));
  };

  return (
    <div className="flex h-full flex-col">
      <div className="scroll-thin min-h-0 flex-1 overflow-auto p-3" aria-live="polite">
        {turns.length === 0 && (
          <div className="fade-up">
            <div className="mb-1 flex items-center gap-2 text-[13px] font-semibold">
              <MessageCircleQuestion size={15} className="text-[var(--accent)]" /> Ask about {state.patient.name.split(" ")[0]}&apos;s case
            </div>
            <p className="mb-3 text-[12px] text-ink-3">Answers come only from this patient&apos;s records. Click any quote to open the source.</p>
            <div className="flex flex-col gap-1.5">
              {SUGGESTED.map((s, i) => (
                <button key={s} onClick={() => ask(s)} className="fade-up rounded-md border border-[var(--line)] px-2.5 py-1.5 text-left text-[12.5px] transition hover:-translate-y-px hover:border-[var(--accent)] hover:bg-blue-50/50" style={{ animationDelay: `${i * 40}ms` }}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className="fade-up mb-4">
            <div className="mb-2 ml-auto w-fit max-w-[85%] rounded-lg rounded-br-sm bg-[var(--accent)] px-2.5 py-1.5 text-[12.5px] text-white">{t.q}</div>
            {!t.a ? (
              <div className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-2.5 text-[12.5px] text-ink-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" /> Reading {state.patient.name.split(" ")[0]}&apos;s records and checking every quote…
              </div>
            ) : (
            <div className="rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-2.5">
              <div className="mb-1.5 flex items-start gap-1.5 text-[13px] font-semibold">
                {!t.a.found && <SearchX size={14} className="mt-0.5 text-ink-3" />}
                {t.a.headline}
              </div>
              <ul className="flex flex-col gap-2">
                {t.a.lines.map((l, j) =>
                  l.section ? (
                    <li key={j} className="fade-up mt-1 text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase first:mt-0" style={{ animationDelay: `${j * 50}ms` }}>
                      {l.text}
                    </li>
                  ) : (
                  <li key={j} className="fade-up" style={{ animationDelay: `${j * 50}ms` }}>
                    <div className="mb-1 flex gap-1.5 text-[12.5px] leading-snug">
                      <span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: TONE_VAR[l.tone ?? "slate"] }} />
                      <span>{l.text}</span>
                    </div>
                    {l.cite && <Cite c={l.cite} tone={l.tone === "rose" ? "rose" : "sky"} />}
                  </li>
                  ),
                )}
              </ul>
              <div className="mt-2 border-t border-[var(--line)] pt-1.5 text-[11px] text-ink-4">
                From: {t.a.basis} ·{" "}
                {t.by === "model" ? `answered by Claude (${t.model ?? "Sonnet"}${t.cached ? ", recorded answer" : ""}); every quote checked against the record` : "answered by rules (live AI is off)"}
              </div>
            </div>
            )}
          </div>
        ))}
        {turns.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED.filter((s) => !turns.some((t) => t.q === s)).slice(0, 3).map((s) => (
              <button key={s} onClick={() => ask(s)} className="rounded-full border border-[var(--line)] bg-white px-2.5 py-1 text-[11.5px] text-ink-2 transition hover:border-[var(--accent)] hover:text-ink">
                {s}
              </button>
            ))}
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="flex items-center gap-2 border-t border-[var(--line)] p-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <label htmlFor="ask-case" className="sr-only">
          Ask a question about this case
        </label>
        <input id="ask-case" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Why is the CT still open?" className="h-8 min-w-0 flex-1 rounded-md border border-[var(--line)] bg-white px-2.5 text-[12.5px] outline-none focus:border-[var(--accent)]" />
        <button type="submit" disabled={!q.trim()} className="btn btn-primary h-8 w-8 justify-center p-0 disabled:opacity-40" aria-label="Ask">
          <ArrowUp size={14} />
        </button>
      </form>
    </div>
  );
}
