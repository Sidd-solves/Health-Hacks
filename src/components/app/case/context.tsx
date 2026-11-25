"use client";
import { createContext, useContext, type CSSProperties } from "react";
import { Quote } from "lucide-react";
import type { CaseState, Citation } from "@/shared/types";
import { TONE_VAR, type Tone } from "@/ui/labels";

export interface CaseCtx {
  state: CaseState;
  patientId: string;
  /** The citation shown in the source viewer (click-to-source). */
  active: Citation | null;
  setActive: (c: Citation | null, tone?: Tone) => void;
  activeTone: Tone;
  /** Viewing an earlier version (time travel): writes are disabled. */
  readOnly: boolean;
}

export const CaseContext = createContext<CaseCtx | null>(null);
export function useCase(): CaseCtx {
  const c = useContext(CaseContext);
  if (!c) throw new Error("useCase outside case");
  return c;
}

/** A clickable quote: every AI statement points at its source passage. */
export function Cite({ c, tone = "sky", full = false }: { c: Citation; tone?: Tone; full?: boolean }) {
  const { setActive, active, state } = useCase();
  const doc = state.documents.find((d) => d.id === c.documentId);
  const on = active?.documentId === c.documentId && active.start === c.start;
  return (
    <button
      type="button"
      onClick={() => setActive(c, tone)}
      title={`From: ${doc?.title ?? "source document"}. Click to see it in the record.`}
      className={`group inline-flex max-w-full items-start gap-1.5 rounded-md border px-1.5 py-0.5 text-left text-[11.5px] leading-snug transition-all hover:-translate-y-px ${on ? "text-ink" : "text-ink-2"}`}
      style={
        {
          borderColor: `color-mix(in oklab, ${TONE_VAR[tone]} ${on ? 60 : 22}%, transparent)`,
          background: `color-mix(in oklab, ${TONE_VAR[tone]} ${on ? 18 : 7}%, transparent)`,
          boxShadow: on ? `0 0 14px -4px ${TONE_VAR[tone]}` : undefined,
        } as CSSProperties
      }
    >
      <Quote size={10} className="mt-[3px] shrink-0" style={{ color: TONE_VAR[tone] }} />
      <span className={full ? "" : "line-clamp-2"}>{c.quote}</span>
    </button>
  );
}
