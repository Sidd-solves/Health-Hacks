"use client";
/**
 * Three small panels on a follow-up:
 * - GuidelineCard: which published guideline usually governs this kind of finding (reference only).
 * - DoneChecklist: the closure conditions as a checklist, each ticked only by a record.
 * - BestChannel: where an escalation should go next, picked by plain rules (never "resend the alert").
 */
import { useState } from "react";
import { BookOpen, Check, CircleDashed, Compass, MessageCircle, X } from "lucide-react";
import type { CaseState, Duration, Task, Timing } from "@/shared/types";
import { fmtDate, relDays } from "@/ui/labels";
import { timingWords } from "@/ui/timing";
import { compareToGuideline, guidelineFor } from "@/ui/guidelines";
import { isClosed, lateness } from "@/ui/data";
import { Chip } from "../ui";

const toDays = (d: Duration) => d.value * (d.unit === "days" ? 1 : d.unit === "weeks" ? 7 : d.unit === "months" ? 30.4 : 365);
function windowDays(t: Timing): [number, number] | null {
  if (t.kind !== "interval") return null;
  return [toDays(t.min), toDays(t.max ?? t.min)];
}

export function GuidelineCard({ text, timing, compact = false }: { text: string; timing?: Timing; compact?: boolean }) {
  const g = guidelineFor(text);
  if (!g) return null;
  const cmp = timing ? compareToGuideline(g, windowDays(timing)) : null;
  return (
    <div className="rounded-md border border-[var(--line)] px-2.5 py-2" style={{ boxShadow: "inset 3px 0 0 var(--sky)" }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <BookOpen size={12} className="text-[var(--sky)]" />
        <span className="text-[12px] font-semibold">{g.name}</span>
        <span className="text-[11px] text-ink-4">{g.year}</span>
        {cmp && (
          <Chip tone={cmp === "matches" ? "emerald" : "amber"}>
            {cmp === "matches" ? "Report matches the guideline" : cmp === "sooner" ? "Report asks sooner than the guideline" : "Report allows longer than the guideline"}
          </Chip>
        )}
      </div>
      <div className="mt-0.5 text-[12px] leading-snug text-ink-2">{g.rule}</div>
      {!compact && <div className="mt-0.5 text-[11px] text-ink-4">Reference only. CareThread tracks the report&apos;s own words{timing ? ` (${timingWords(timing)})` : ""}.</div>}
    </div>
  );
}

type Item = { label: string; ok: boolean | null; note?: string };

export function DoneChecklist({ task, state }: { task: Task; state: CaseState }) {
  const proof = task.evidence.filter((e) => e.supports === "completion");
  const partial = task.evidence.filter((e) => e.supports === "partial");
  const against = task.evidence.filter((e) => e.supports === "against");
  const proofDoc = proof[0] ? state.documents.find((d) => d.id === proof[0].documentId) : undefined;
  const verified = task.outcome === "verified";
  const decided = task.outcome === "declined" || task.outcome === "deferred" || task.outcome === "replaced";
  const order = task.orderId ? state.orders.find((o) => o.id === task.orderId) : undefined;
  const result = order ? state.results.find((r) => r.orderId === order.id) : undefined;
  let items: Item[];
  switch (task.kind) {
    case "missing_result":
      items = [
        { label: `${/consult/i.test(task.title) ? "Consult note" : "Result"} arrived`, ok: !!result || proof.length > 0, note: result ? state.documents.find((d) => d.id === result.documentId)?.title : undefined },
        { label: "Linked to this order", ok: !!result },
        { label: "A clinician reviewed it", ok: !!result?.reviewedBy || verified },
      ];
      break;
    case "clarification":
      items = [
        { label: "Written order or signed note names it", ok: proof.length > 0 || verified },
        { label: "Or a clinician documents it is not needed", ok: decided ? true : null },
      ];
      break;
    case "result_review":
      items = [{ label: "A clinician marked the result reviewed", ok: verified }];
      break;
    default:
      items = [
        { label: "A later record shows it was performed", ok: proof.length > 0 || verified, note: proofDoc ? `${proofDoc.title}, ${fmtDate(proofDoc.occurredAt)}` : partial.length ? "Only part of it so far" : undefined },
        { label: "Same exam, same body part and side", ok: proof.length > 0 || verified ? true : partial.length ? false : null },
        { label: "Not just scheduled, canceled or for something else", ok: proof.length > 0 || verified ? true : null, note: against.length ? `${against.length} record${against.length > 1 ? "s" : ""} rejected as proof` : undefined },
        { label: "A clinician verified it", ok: verified },
      ];
  }
  if (decided) items.push({ label: `Closed by a clinician's decision (${task.outcome})`, ok: true, note: task.decision?.note });
  const done = items.filter((i) => i.ok).length;
  return (
    <div className="rounded-md bg-[var(--surface-2)] px-2.5 py-2">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[12px] font-semibold">Done when</span>
        <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)]">
          <span className="bar-grow block h-full rounded-full bg-[var(--emerald)]" style={{ width: `${(done / items.length) * 100}%` }} />
        </span>
        <span className="text-[11px] tabular-nums text-ink-3">
          {done}/{items.length}
        </span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {items.map((it, i) => (
          <li key={i} className="flex items-start gap-1.5 text-[12px] leading-snug">
            <span className="mt-px shrink-0">
              {it.ok === true ? <Check size={13} className="text-[var(--emerald)]" /> : it.ok === false ? <X size={13} className="text-[var(--orange)]" /> : <CircleDashed size={13} className="text-ink-4" />}
            </span>
            <span className={it.ok ? "text-ink" : "text-ink-2"}>
              {it.label}
              {it.note && <span className="text-ink-3"> · {it.note}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Where the next escalation should go, and why the other channels were skipped. */
export function BestChannel({ task, state }: { task: Task; state: CaseState }) {
  if (isClosed(task.outcome) || task.outcome === "evidence_found") return null;
  const now = state.asOf;
  const late = lateness(task, now) ?? 0;
  const upcoming = state.appointments
    .filter((a) => a.status === "scheduled" && a.scheduledFor && a.scheduledFor > now)
    .sort((a, b) => (a.scheduledFor ?? "").localeCompare(b.scheduledFor ?? ""))[0];
  const finding = task.recommendationOf ? state.findings.find((f) => f.id === task.recommendationOf) : undefined;
  const report = finding ? state.documents.find((d) => d.id === finding.citations[0]?.documentId) : undefined;
  const radiologist = report?.type === "imaging_report" && report.author;
  const owned = task.owner.state === "acknowledged" || task.owner.state === "assigned";
  const told = state.actions.filter((a) => a.taskId === task.id && a.state !== "rejected").length;
  const options: { key: string; label: string; why: string; ok: boolean }[] = [
    {
      key: "visit",
      label: upcoming ? `Add it to the visit on ${fmtDate(upcoming.scheduledFor)}${upcoming.department ? ` (${upcoming.department})` : ""}` : "Add it to the next booked visit",
      why: upcoming ? `already booked in ${Math.max(0, relDays(now, upcoming.scheduledFor!))} days; no new appointment needed` : "no future visit is booked",
      ok: !!upcoming,
    },
    {
      key: "owner",
      label: "Get a named owner to accept it",
      why: owned ? `${task.owner.name} already accepted it` : task.owner.name ? `${task.owner.name} is only suggested` : "nobody is named",
      ok: !owned,
    },
    {
      key: "radiologist",
      label: radiologist ? `Copy ${report!.author} (reporting radiologist)` : "Copy the reporting radiologist",
      why: radiologist ? "they wrote the recommendation and hear it is still open" : "no imaging report behind this follow-up",
      ok: !!radiologist && late > 0,
    },
    {
      key: "leader",
      label: "Clinical quality lead",
      why: late > 90 ? `${late} days past the window` : `only when more than 90 days late (${late > 0 ? `${late} now` : "not late yet"})`,
      ok: late > 90,
    },
  ];
  const best = options.find((o) => o.ok);
  return (
    <div className="border-t border-[var(--line)] px-2.5 py-2">
      <div className="mb-1 flex items-center gap-1.5">
        <Compass size={12} className="text-[var(--accent)]" />
        <span className="text-[12px] font-semibold">Best next channel</span>
        <span className="text-[11px] text-ink-3">never resends an alert that already went unanswered{told ? ` (${told} sent or proposed)` : ""}</span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {options.map((o) => (
          <li key={o.key} className="flex items-start gap-1.5 text-[12px] leading-snug">
            <span className="mt-px shrink-0">{o === best ? <Check size={13} className="text-[var(--emerald)]" /> : <CircleDashed size={13} className="text-ink-4" />}</span>
            <span className={o === best ? "font-medium text-ink" : "text-ink-3"}>
              {o.label} <span className="font-normal text-ink-3">· {o.why}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const CHECKIN_DAYS = [2, 7, 14];
const HELP: { kind: string; label: string; note: string }[] = [
  { kind: "transportation", label: "Need a ride", note: "Patient replied to a check-in text: needs a ride." },
  { kind: "financial", label: "Cost", note: "Patient replied to a check-in text: worried about cost." },
  { kind: "insurance", label: "Insurance", note: "Patient replied to a check-in text: waiting on insurance approval." },
  { kind: "no_appointment", label: "Times don't work", note: "Patient replied to a check-in text: the appointment times don't work." },
  { kind: "patient_preference", label: "Want to wait", note: "Patient replied to a check-in text: wants to put it off for now." },
];

/**
 * Text check-ins (simulated): a short series asks whether the follow-up is booked. "Booked" is the
 * patient's word, never proof; "something's in the way" records a real patient-reported barrier.
 */
export function CheckInPanel({ task, state, onBarrier }: { task: Task; state: CaseState; onBarrier: (kind: string, note: string) => Promise<unknown> }) {
  const key = `ct-checkin-${task.id}`;
  const [sched, setSched] = useState<{ start: string; replies: Record<number, string> } | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      return null;
    }
  });
  const [helpFor, setHelpFor] = useState<number | null>(null);
  const save = (v: typeof sched) => {
    setSched(v);
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {}
  };
  const first = state.patient.name.split(" ")[0];
  const what = task.title.replace(/\s*\(.*\)\s*$/, "").replace(/^(Said in the visit, never ordered|Result not received|Consult not received):\s*/i, "");
  const clinic = state.patient.careTeam.find((m) => m.role === "clinician")?.team ?? "your clinic";
  if (!sched)
    return (
      <div className="fade rounded-md border border-[var(--line)] p-2.5">
        <div className="mb-1 text-[12.5px] font-semibold">Text check-ins</div>
        <div className="mb-2 text-[12px] text-ink-2">
          Three short texts on day {CHECKIN_DAYS.join(", ")} ask {first} whether {what.toLowerCase()} is booked. A reply of &ldquo;something&apos;s in the way&rdquo; shows up on the worklist as a barrier.
        </div>
        <button className="btn btn-primary h-8" onClick={() => save({ start: state.asOf, replies: {} })}>
          <MessageCircle size={13} /> Schedule check-ins (simulated)
        </button>
      </div>
    );
  return (
    <div className="fade rounded-md border border-[var(--line)] p-2.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[12.5px] font-semibold">Text check-ins</span>
        <Chip tone="pink">simulated · nothing is sent</Chip>
        <button className="btn btn-ghost ml-auto h-6 text-[11px]" onClick={() => save(null)}>
          Stop
        </button>
      </div>
      <ol className="flex flex-col gap-2">
        {CHECKIN_DAYS.map((d, i) => {
          const at = new Date(new Date(sched.start).getTime() + d * 86_400_000).toISOString();
          const reply = sched.replies[i];
          // A later text goes out only after every earlier one got "not yet".
          if (CHECKIN_DAYS.slice(0, i).some((_, k) => sched.replies[k] !== "2")) return null;
          return (
            <li key={d} className="flex flex-col gap-1">
              <span className="mono text-[10.5px] text-ink-4">Day {d} · {fmtDate(at)}</span>
              <span className="w-fit max-w-[85%] rounded-2xl rounded-bl-sm bg-[var(--surface-3)] px-3 py-1.5 text-[12px]">
                Hi {first}, it&apos;s {clinic}. Is your {what.toLowerCase()} booked? Reply 1 = booked, 2 = not yet, 3 = something&apos;s in the way.
              </span>
              {reply ? (
                <>
                  <span className="ml-auto w-fit rounded-2xl rounded-br-sm px-3 py-1.5 text-[12px] text-white" style={{ background: "var(--pink)" }}>
                    {reply === "1" ? "1" : reply === "2" ? "2" : `3 · ${reply}`}
                  </span>
                  <span className="text-[11.5px] text-ink-3">
                    {reply === "1"
                      ? "The patient says it's booked. That is their word, not proof: the loop stays open until a record shows it."
                      : reply === "2"
                        ? `Not yet. ${i < CHECKIN_DAYS.length - 1 ? `Next text on day ${CHECKIN_DAYS[i + 1]}.` : "Last text sent: the coordinator calls instead."}`
                        : "Recorded as a patient-reported barrier. It shows on the worklist and in \"Patients told us\"."}
                  </span>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10.5px] text-ink-4">Patient replies:</span>
                  <button className="btn h-6 text-[11px]" onClick={() => save({ ...sched, replies: { ...sched.replies, [i]: "1" } })}>
                    1 Booked
                  </button>
                  <button className="btn h-6 text-[11px]" onClick={() => save({ ...sched, replies: { ...sched.replies, [i]: "2" } })}>
                    2 Not yet
                  </button>
                  <button className="btn h-6 text-[11px]" onClick={() => setHelpFor(helpFor === i ? null : i)}>
                    3 In the way
                  </button>
                  {helpFor === i &&
                    HELP.map((h) => (
                      <button
                        key={h.kind}
                        className="btn h-6 text-[11px]"
                        style={{ borderColor: "var(--orange)" }}
                        onClick={async () => {
                          setHelpFor(null);
                          await onBarrier(h.kind, h.note);
                          save({ ...sched, replies: { ...sched.replies, [i]: h.label } });
                        }}
                      >
                        {h.label}
                      </button>
                    ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
