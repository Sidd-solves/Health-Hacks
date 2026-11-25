"use client";
import type { CSSProperties, ReactNode } from "react";
import { CalendarCheck2, CalendarX2, ClipboardList, FlaskConical, Lightbulb, MessageCircleHeart, ScanSearch, Target } from "lucide-react";
import type { CaseState, Citation } from "@/shared/types";
import { TONE_VAR, fmtDate, type Tone } from "@/ui/labels";
import { Chip } from "../ui";
import { Cite, useCase } from "./context";

interface Node {
  key: string;
  date?: string;
  tone: Tone;
  icon: ReactNode;
  kind: string;
  title: string;
  sub?: ReactNode;
  cites: Citation[];
  flag?: ReactNode;
}

const CONCERN_STATUS: Record<string, string> = {
  suspected: "Suspected",
  investigating: "Being investigated",
  established: "Established",
  previously_considered: "Previously considered",
  not_pursued: "Not pursued",
  unclear: "Status unclear",
};

/** The case story in time order, rebuilt from the engine's linked facts. */
export function buildThread(s: CaseState): Node[] {
  const docDate = (id?: string) => {
    const d = s.documents.find((x) => x.id === id);
    return d?.occurredAt ?? d?.documentedAt ?? d?.receivedAt;
  };
  const nodes: Node[] = [];
  for (const c of s.concerns)
    nodes.push({ key: c.id, date: docDate(c.citations[0]?.documentId), tone: "violet", icon: <Target size={13} />, kind: "Concern", title: c.label, sub: <Chip tone="violet">{CONCERN_STATUS[c.status]}</Chip>, cites: c.citations.slice(0, 1) });
  for (const o of s.orders)
    nodes.push({
      key: o.id,
      date: o.orderedAt ?? docDate(o.citations[0]?.documentId),
      tone: "sky",
      icon: <ClipboardList size={13} />,
      kind: o.kind === "referral" || o.kind === "consult" ? "Referral" : "Ordered",
      title: o.label,
      sub: <span className="text-[11px] text-ink-3">{o.reason ? `Reason: ${o.reason}` : "Reason not documented"}</span>,
      cites: o.citations.slice(0, 1),
    });
  for (const a of s.appointments) {
    const against = s.tasks.some((t) => t.evidence.some((e) => e.documentId === a.documentId && e.supports === "against"));
    nodes.push({
      key: a.id,
      date: a.scheduledFor ?? docDate(a.documentId),
      tone: a.status === "canceled" || a.status === "no_show" ? "orange" : "sky",
      icon: a.status === "canceled" || a.status === "no_show" ? <CalendarX2 size={13} /> : <CalendarCheck2 size={13} />,
      kind: `Appointment · ${a.status.replace("_", " ")}`,
      title: a.purpose ? `For: ${a.purpose}` : "Purpose not documented",
      sub: a.department ? <span className="text-[11px] text-ink-3">{a.department}</span> : undefined,
      cites: a.citations.slice(0, 1),
      flag: against ? <Chip tone="slate">Not the follow-up</Chip> : undefined,
    });
  }
  for (const r of s.results) {
    const linked = r.orderId ?? s.edges.find((e) => e.kind === "result_of" && e.from === r.id && e.status === "accepted")?.to;
    const order = s.orders.find((o) => o.id === linked);
    const doc = s.documents.find((d) => d.id === r.documentId);
    const completes = s.tasks.find((t) => t.evidence.some((e) => e.documentId === r.documentId && e.supports === "completion") && t.kind === "follow_up_recommendation");
    nodes.push({
      key: r.id,
      date: docDate(r.documentId),
      tone: completes ? "emerald" : "teal",
      icon: <FlaskConical size={13} />,
      kind: "Result",
      title: doc?.title ?? "Result",
      sub: (
        <span className="text-[11px] text-ink-3">
          {completes ? (
            <>
              Shows completion of <b className="text-emerald">{completes.title.split(" (")[0]}</b>
            </>
          ) : order ? (
            <>
              Answers <b className="text-sky">{order.label}</b>
              {r.orderMatch && r.orderMatch.level !== "high" ? ` (match: ${r.orderMatch.level})` : ""}
            </>
          ) : (
            "Not linked to an order"
          )}
          {r.reviewedBy ? " · reviewed" : ""}
        </span>
      ),
      cites: r.summaryCitations.slice(0, 1),
    });
  }
  for (const f of s.findings) {
    if (!f.recommendation && !f.noFollowUpNeeded) continue;
    nodes.push({
      key: f.id,
      date: docDate(f.citations[0]?.documentId),
      tone: f.recommendation ? "amber" : "emerald",
      icon: f.recommendation ? <Lightbulb size={13} /> : <ScanSearch size={13} />,
      kind: f.recommendation ? (f.incidental ? "Incidental finding · follow-up recommended" : "Follow-up recommended") : "No follow-up needed",
      title: f.recommendation?.text ?? f.description,
      sub: f.recommendation ? <span className="text-[11px] text-ink-3">About: {f.description}</span> : undefined,
      cites: (f.recommendation?.citations ?? f.citations).slice(0, 1),
    });
  }
  for (const d of s.documents.filter((x) => x.type === "patient_message")) {
    const b = s.barriers.find((x) => x.citations.some((c) => c.documentId === d.id));
    nodes.push({ key: d.id, date: docDate(d.id), tone: "pink", icon: <MessageCircleHeart size={13} />, kind: "Patient message", title: d.title, sub: b ? <Chip tone="orange">Barrier: {b.kind.replace(/_/g, " ")}</Chip> : undefined, cites: b?.citations.slice(0, 1) ?? [] });
  }
  return nodes.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
}

export function Thread() {
  const { state } = useCase();
  const nodes = buildThread(state);
  return (
    <div className="relative pl-5">
      <div className="absolute top-2 bottom-2 left-[9px] w-[2px] overflow-hidden rounded-full bg-white/6">
        <div className="h-full w-full origin-top" style={{ background: "linear-gradient(180deg, var(--violet), var(--sky), var(--teal), var(--amber))", animation: "grow-y 1.4s cubic-bezier(.16,1,.3,1) both" }} />
      </div>
      <style>{`@keyframes grow-y{from{transform:scaleY(0)}}`}</style>
      {nodes.map((n, i) => (
        <div key={n.key} className="rise relative mb-2.5" style={{ "--i": i } as CSSProperties}>
          <span
            className="absolute top-2.5 -left-[19px] grid h-[18px] w-[18px] place-items-center rounded-full"
            style={{ color: TONE_VAR[n.tone], background: "var(--night)", boxShadow: `0 0 0 1.5px ${TONE_VAR[n.tone]}, 0 0 12px -2px ${TONE_VAR[n.tone]}` }}
          >
            <span className="scale-[.8]">{n.icon}</span>
          </span>
          <div className="panel lift p-2.5" style={{ borderColor: `color-mix(in oklab, ${TONE_VAR[n.tone]} 18%, transparent)` }}>
            <div className="mb-0.5 flex items-center gap-2 text-[10.5px] font-semibold tracking-wide uppercase" style={{ color: TONE_VAR[n.tone] }}>
              {n.kind}
              <span className="ml-auto font-normal tracking-normal text-ink-3 normal-case">{n.date ? fmtDate(n.date) : "Date not documented"}</span>
            </div>
            <div className="text-[12.5px] leading-snug font-medium">{n.title}</div>
            {(n.sub || n.flag) && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {n.sub}
                {n.flag}
              </div>
            )}
            {n.cites.length > 0 && (
              <div className="mt-1.5 flex flex-col gap-1">
                {n.cites.map((c, j) => (
                  <Cite key={j} c={c} tone={n.tone} />
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
