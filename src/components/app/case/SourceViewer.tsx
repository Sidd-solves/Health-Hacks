"use client";
import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { FileText, X } from "lucide-react";
import type { Citation, Document } from "@/shared/types";
import { DOC_TYPE, TONE_VAR, fmtDate, type Tone } from "@/ui/labels";
import { Chip } from "../ui";
import { useCase } from "./context";
import { hiddenMask } from "@/ui/recordText";

/** Every passage of this document that CareThread cites anywhere in the case, with its meaning color. */
function citedSpans(docId: string, state: ReturnType<typeof useCase>["state"]): { c: Citation; tone: Tone }[] {
  const out: { c: Citation; tone: Tone }[] = [];
  const push = (cs: Citation[] | undefined, tone: Tone) => cs?.forEach((c) => c.documentId === docId && out.push({ c, tone }));
  state.concerns.forEach((x) => push(x.citations, "violet"));
  state.orders.forEach((x) => push(x.citations, "sky"));
  state.results.forEach((x) => push(x.summaryCitations, "teal"));
  state.findings.forEach((x) => {
    push(x.citations, "teal");
    push(x.recommendation?.citations, "amber");
  });
  state.tasks.forEach((t) => t.evidence.forEach((e) => push(e.citations, e.supports === "completion" ? "emerald" : e.supports === "against" ? "slate" : "amber")));
  state.barriers.forEach((b) => push(b.citations, "orange"));
  state.appointments.forEach((a) => push(a.citations, "sky"));
  return out;
}

export function SourceViewer({ doc, plain = false, onClose }: { doc: Document | null; plain?: boolean; onClose?: () => void }) {
  const { state, active, activeTone } = useCase();
  const scroller = useRef<HTMLDivElement>(null);

  const pieces = useMemo(() => {
    if (!doc) return [];
    const spans = plain ? [] : citedSpans(doc.id, state);
    if (active && active.documentId === doc.id) spans.push({ c: active, tone: activeTone });
    // Non-overlapping segments; the active citation wins where spans overlap.
    const marks = new Array<{ tone: Tone; active: boolean } | null>(doc.text.length).fill(null);
    for (const s of spans) {
      const isActive = active?.documentId === doc.id && s.c.start === active.start && s.c.end === active.end;
      for (let i = Math.max(0, s.c.start); i < Math.min(doc.text.length, s.c.end); i++) if (!marks[i] || isActive) marks[i] = { tone: s.tone, active: isActive };
    }
    const hide = hiddenMask(doc.text); // demo tag line: kept in the record, not shown
    const out: { text: string; mark: { tone: Tone; active: boolean } | null }[] = [];
    let i = 0;
    while (i < doc.text.length) {
      const m = marks[i];
      const h = hide[i];
      let j = i + 1;
      while (j < doc.text.length && hide[j] === h && JSON.stringify(marks[j]) === JSON.stringify(m)) j++;
      if (!h) out.push({ text: doc.text.slice(i, j), mark: m });
      i = j;
    }
    return out;
  }, [doc, state, active, activeTone, plain]);

  useEffect(() => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(".cite-mark.active");
    if (box && el) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2, behavior: "smooth" }); // only this pane scrolls
  }, [active, doc?.id]);

  if (!doc)
    return (
      <div className="grid h-full place-items-center p-6 text-center text-[12px] text-ink-3">
        <div>
          <FileText className="mx-auto mb-2 text-ink-4" size={22} />
          Click any quote to see it highlighted in the original record.
        </div>
      </div>
    );
  const t = DOC_TYPE[doc.type];
  return (
    <div key={doc.id} className="fade flex h-full min-h-0 flex-col">
      <div className="flex items-start gap-2 border-b border-[var(--line)] px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            <Chip tone={t.tone}>{t.label}</Chip>
            <span className="text-[11px] text-ink-3">{fmtDate(doc.occurredAt ?? doc.documentedAt)}</span>
          </div>
          <div className="truncate text-[13px] font-semibold">{doc.title}</div>
          <div className="truncate text-[11px] text-ink-3">{[doc.author, doc.organization ?? doc.source.name].filter(Boolean).join(" · ")}</div>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-ink-3 hover:text-ink">
            <X size={14} />
          </button>
        )}
      </div>
      {doc.issues.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b border-[var(--line)] bg-amber-50/50 px-3.5 py-2">
          {doc.issues.map((x, i) => (
            <Chip key={i} tone={x.kind === "embedded_instructions_ignored" ? "violet" : "orange"} title={x.message}>
              {x.message.slice(0, 70)}
            </Chip>
          ))}
        </div>
      )}
      <div ref={scroller} className="scroll-thin relative min-h-0 flex-1 overflow-auto bg-[var(--surface-2)] px-4 py-3 font-mono text-[11.5px] leading-[1.7] whitespace-pre-wrap text-ink-2">
        {pieces.map((p, i) =>
          p.mark ? (
            <mark key={i} className={`cite-mark ${p.mark.active ? "active" : ""}`} style={{ "--c": TONE_VAR[p.mark.tone] } as CSSProperties}>
              {p.text}
            </mark>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </div>
    </div>
  );
}
