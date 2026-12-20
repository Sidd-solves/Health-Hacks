"use client";
import { useEffect, useState } from "react";
import { Bus, CalendarDays, FileWarning, Hourglass, CheckCircle2, CircleDollarSign, Clock3, Languages, PhoneOff, ClipboardList, Lock, MessageSquare, Phone, Volume2 } from "lucide-react";
import { guessSpeech, say } from "./case/PatientComms";
import Link from "next/link";
import type { CaseState, Patient, PatientView } from "@/shared/types";
import { apiGet, apiPost, useApi, useSession } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { Avatar, Dropdown, Skeleton } from "./ui";

/** What the patient sees: requested AS the patient, so the server returns clinician-approved content only. */
export function PatientViewScreen() {
  const patients = useApi<Patient[]>("/api/patients");
  const [pid, setPid] = useState<string | null>(null);
  const [view, setView] = useState<PatientView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  /** How many approved next steps each patient can see, asked AS that patient (same server filter). */
  const [shared, setShared] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    const list = patients.data;
    if (!list?.length) return;
    let live = true;
    Promise.all(list.map((x) => apiGet<PatientView>(`/api/patient-view/${x.id}`, { kind: "patient", patientId: x.id }).then((v) => [x.id, v.nextSteps.length] as const).catch(() => [x.id, 0] as const))).then((pairs) => {
      if (live) setShared(Object.fromEntries(pairs));
    });
    return () => {
      live = false;
    };
  }, [patients.data]);
  const firstShared = patients.data?.find((x) => (shared?.[x.id] ?? 0) > 0)?.id;
  const chosen = pid ?? (shared ? (firstShared ?? patients.data?.find((p) => p.id === "pat_rosa_delgado")?.id ?? patients.data?.[0]?.id ?? null) : null);
  useEffect(() => {
    if (!chosen) return;
    let live = true;
    apiGet<PatientView>(`/api/patient-view/${chosen}`, { kind: "patient", patientId: chosen })
      .then((v) => {
        if (!live) return;
        setView(v);
        setErr(null);
      })
      .catch((e) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [chosen]);
  const p = patients.data?.find((x) => x.id === chosen);
  const cs = useApi<CaseState>(chosen ? `/api/cases/${chosen}` : null);
  const openTasks = (cs.data?.tasks ?? []).filter((t) => !["verified", "declined", "replaced", "deferred"].includes(t.outcome));
  const approvedCount = (cs.data?.actions ?? []).filter((a) => a.kind === "patient_explanation" && ["approved", "sent", "delivered", "acknowledged"].includes(a.state)).length;
  const patientSaid = (cs.data?.barriers ?? []).filter((b) => b.provenance === "patient_reported" && b.status !== "addressed").length;
  return (
    <div className="mx-auto max-w-[1280px]">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="page-head">
          <h1 className="text-[18px] font-semibold tracking-tight">Patient view</h1>
          <p className="text-[12px] text-ink-3">Exactly what the patient sees in their portal. The server only sends what a clinician approved.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[12px] text-ink-3">Preview as</span>
          <Dropdown value={chosen} width={260} options={[...(patients.data ?? [])].sort((a, b) => (shared?.[b.id] ?? 0) - (shared?.[a.id] ?? 0)).map((x) => ({ value: x.id, label: (shared?.[x.id] ?? 0) > 0 ? `${x.name} · ${shared![x.id]} shared` : x.name, icon: <Avatar id={x.id} name={x.name} size={18} /> }))} onChange={setPid} />
        </div>
      </div>

      <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_320px]">
        {/* the portal itself */}
        <div data-tour="portal" className="card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-[var(--line)] px-5 py-4">
            {p && <Avatar id={p.id} name={p.name} size={40} />}
            <div>
              <div className="text-[18px] font-semibold">{p ? `Hello, ${p.name.split(" ")[0]}` : "Hello"}</div>
              <div className="text-[13px] text-ink-3">Your next steps from your care team</div>
            </div>
          </div>
          <div className="p-5">
            {err && <div className="text-[13px] text-ink-2">{err}</div>}
            {!view && !err && <Skeleton className="h-40" />}
            {view && (
              <div className="flex flex-col gap-4">
                {view.nextSteps.length === 0 ? (
                  <div className="flex items-start gap-3 rounded-lg border border-[var(--line)] bg-[var(--surface-2)] p-4">
                    <MessageSquare size={20} className="mt-0.5 shrink-0 text-sky" />
                    <div>
                      <div className="text-[15px] font-semibold">Your care team has not shared any next steps here yet</div>
                      <div className="text-[13.5px] leading-relaxed text-ink-2">This does not mean everything is done. When your care team shares a next step, it will appear here in plain words. If you have questions about your care, contact your clinic.</div>
                    </div>
                  </div>
                ) : (
                  view.nextSteps.map((s, i) => (
                    <div key={i} className="rounded-lg border border-[var(--line)] p-4">
                      <div className="mb-1 flex items-start gap-2">
                        <span className="flex-1 text-[15.5px] font-semibold">{s.title}</span>
                        <button className="btn btn-ghost h-7" onClick={() => say(`${s.title}. ${s.why}`, guessSpeech(s.why))} title="Read it aloud">
                          <Volume2 size={14} /> Listen
                        </button>
                      </div>
                      <div className="mb-2 text-[14px] leading-relaxed text-ink-2">{s.why}</div>
                      <div className="flex flex-wrap gap-2 text-[13px] text-ink-2">
                        {s.timing && (
                          <span className="flex items-center gap-1.5">
                            <CalendarDays size={14} className="text-ink-3" /> {s.timing}
                          </span>
                        )}
                        {s.appointment && (
                          <span className="flex items-center gap-1.5">
                            <CalendarDays size={14} className="text-ink-3" /> {fmtDate(s.appointment.at)}, {s.appointment.where}
                          </span>
                        )}
                      </div>
                      {s.instructions && <div className="mt-2 text-[13.5px] text-ink-2">{s.instructions}</div>}
                      {s.taskId && chosen && <SomethingInTheWay patientId={chosen} taskId={s.taskId} />}
                    </div>
                  ))
                )}
                {view.documentsNeeded.length > 0 && (
                  <div className="rounded-lg border border-[var(--line)] p-4">
                    <div className="mb-1.5 flex items-center gap-2 text-[15px] font-semibold">
                      <ClipboardList size={16} className="text-ink-3" /> Please bring
                    </div>
                    <ul className="list-disc pl-5 text-[14px] text-ink-2">
                      {view.documentsNeeded.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="flex items-center gap-3 rounded-lg border border-[var(--line)] p-4">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--surface-3)]">
                    <Phone size={15} className="text-ink-2" />
                  </span>
                  <div>
                    <div className="text-[14px] font-semibold">{view.contact.name}</div>
                    <div className="text-[13px] text-ink-2">{view.contact.how}</div>
                  </div>
                  <span className="btn ml-auto opacity-60" title="Demo only">
                    <MessageSquare size={13} /> Send a message
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* why it looks like this */}
        <div className="card p-4 text-[12.5px] text-ink-2">
          <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Lock size={14} className="text-ink-3" /> What the patient never sees
          </div>
          <ul className="flex flex-col gap-2">
            <li>AI interpretations and drafts a clinician has not approved.</li>
            <li>Incidental findings before a clinician has decided how to discuss them.</li>
            <li>Internal notes, owner assignments, escalations.</li>
          </ul>
          <div className="mt-3 border-t border-[var(--line)] pt-3 text-[12px] text-ink-3">The request is made as the patient, so the server filters it. The demo role switch cannot unlock more.</div>
          {cs.data && (
            <div className="mt-3 rounded-md border border-[var(--line)] bg-[var(--surface-2)] p-2.5 text-[12px]">
              <div className="mb-1 font-semibold text-ink">Staff note</div>
              {openTasks.length ? (
                <>
                  {patientSaid > 0 && (
                    <div className="mb-1.5 rounded bg-blue-50 px-1.5 py-1 text-violet">
                      {patientSaid} barrier{patientSaid > 1 ? "s" : ""} reported by {p?.name.split(" ")[0]}, now on the staff worklist.
                    </div>
                  )}
                  {p?.name.split(" ")[0]} has {openTasks.length} open follow-up{openTasks.length > 1 ? "s" : ""}; {approvedCount} explanation{approvedCount === 1 ? "" : "s"} approved so far. Nothing reaches the patient until a clinician approves the wording.
                  <Link href={`/app/cases/${chosen}`} className="mt-1.5 block font-medium text-[var(--accent)] hover:underline">
                    Write one: open the case → Explain to patient
                  </Link>
                </>
              ) : (
                "No open follow-ups for this patient."
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const REASONS = [
  { kind: "transportation", label: "I need a ride", icon: Bus, note: "I don't have a way to get there." },
  { kind: "financial", label: "Cost worries me", icon: CircleDollarSign, note: "I'm worried about what this will cost." },
  { kind: "no_appointment", label: "The times don't work", icon: Clock3, note: "The appointment times don't work for me." },
  { kind: "referral_not_received", label: "Nobody called me", icon: PhoneOff, note: "Nobody has called me to set this up." },
  { kind: "language", label: "I need an interpreter", icon: Languages, note: "I need help in my language." },
  { kind: "insurance", label: "Waiting on insurance", icon: FileWarning, note: "My insurance hasn't approved it yet." },
  { kind: "patient_preference", label: "I'd rather wait", icon: Hourglass, note: "I want to put this off for now." },
] as const;

/** The patient's side of the loop: one tap records a patient-reported barrier the staff worklist shows. */
function SomethingInTheWay({ patientId, taskId }: { patientId: string; taskId: string }) {
  const { bump } = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (sent)
    return (
      <div role="status" className="fade-up mt-3 flex items-start gap-2 rounded-md bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">
        <CheckCircle2 size={15} className="mt-0.5 shrink-0" /> Thanks. Your care team can see “{sent}” and will reach out to help.
      </div>
    );
  return (
    <div className="mt-3">
      {!open ? (
        <button className="text-[13px] font-medium text-[var(--accent)] hover:underline" onClick={() => setOpen(true)} aria-expanded={false}>
          Something making this hard?
        </button>
      ) : (
        <div className="fade-up">
          <div className="mb-1.5 text-[13px] font-medium">What&apos;s getting in the way?</div>
          <div className="flex flex-wrap gap-1.5">
            {REASONS.map((r) => (
              <button
                key={r.kind}
                disabled={!!busy}
                className="btn h-8 transition hover:-translate-y-px disabled:opacity-50"
                onClick={async () => {
                  setBusy(r.kind);
                  setErr(null);
                  try {
                    await apiPost("/api/barriers", { kind: "patient", patientId }, { taskId, kind: r.kind, note: r.note, patientId });
                    setSent(r.label);
                    bump();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : String(e));
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                <r.icon size={14} className="text-ink-3" /> {busy === r.kind ? "Sending…" : r.label}
              </button>
            ))}
          </div>
          {err && <div role="alert" className="mt-1.5 text-[12.5px] text-rose">{err}</div>}
        </div>
      )}
    </div>
  );
}
