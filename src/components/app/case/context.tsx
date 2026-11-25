"use client";
import { createContext, useContext } from "react";
import { Quote } from "lucide-react";
import type { CaseState, Citation } from "@/shared/types";
import type { Tone } from "@/ui/labels";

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

/** A clickable quote: every AI statement points at its exact source passage. */
export function Cite({ c, tone = "sky", full = false }: { c: Citation; tone?: Tone; full?: boolean }) {
  const { setActive, active, state } = useCase();
  const doc = state.documents.find((d) => d.id === c.documentId);
  const on = active?.documentId === c.documentId && active.start === c.start;
  return (
    <button
      type="button"
      onClick={() => setActive(c, tone)}
      title={`Open in ${doc?.title ?? "the source record"}`}
      className={`group flex w-full max-w-full items-start gap-1.5 rounded-md border px-2 py-1 text-left text-[12px] leading-snug transition-colors ${on ? "border-amber-300 bg-amber-50 text-ink" : "border-[var(--line)] bg-[var(--surface-2)] text-ink-2 hover:border-[var(--line-2)] hover:bg-white"}`}
    >
      <Quote size={10} className="mt-[3px] shrink-0 text-ink-4" />
      <span className={`min-w-0 flex-1 ${full ? "" : "line-clamp-2"}`}>{c.quote}</span>
      {doc && <span className="hidden shrink-0 pl-1 text-[10.5px] text-ink-4 group-hover:inline">{doc.title.slice(0, 28)}</span>}
    </button>
  );
}
