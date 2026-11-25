"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { CalendarDays, FileCheck2, HeartHandshake, Phone, ShieldCheck } from "lucide-react";
import type { Patient, PatientView } from "@/shared/types";
import { apiGet, useApi } from "@/ui/api";
import { fmtDate } from "@/ui/labels";
import { Avatar, Dropdown, Skeleton } from "./ui";

/** What the patient sees: requested AS the patient, so the server returns approved content only. */
export function PatientViewScreen() {
  const patients = useApi<Patient[]>("/api/patients");
  const [pid, setPid] = useState<string | null>(null);
  const [view, setView] = useState<PatientView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const chosen = pid ?? patients.data?.find((p) => p.id === "pat_rosa_delgado")?.id ?? patients.data?.[0]?.id ?? null;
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
  return (
    <div className="mx-auto max-w-[760px]">
      <div className="mb-4 flex items-center gap-2">
        <span className="text-[12px] text-ink-3">Preview as</span>
        <Dropdown
          value={chosen}
          width={230}
          options={(patients.data ?? []).map((x) => ({ value: x.id, label: x.name, icon: <Avatar id={x.id} name={x.name} size={18} /> }))}
          onChange={setPid}
        />
        <span className="ml-auto flex items-center gap-1.5 text-[11px] text-ink-3">
          <ShieldCheck size={12} className="text-emerald" /> Only clinician-approved content
        </span>
      </div>
      <div className="rise relative overflow-hidden rounded-[22px] border border-white/8 p-6" style={{ background: "linear-gradient(160deg, rgba(255,122,217,.10), rgba(45,226,195,.07) 55%, rgba(12,18,44,.7))" }}>
        <div className="absolute -top-20 -right-16 h-56 w-56 rounded-full opacity-30 blur-3xl" style={{ background: "var(--pink)" }} />
        {p && (
          <div className="relative mb-5 flex items-center gap-3">
            <Avatar id={p.id} name={p.name} size={44} />
            <div>
              <div className="font-serif text-[26px] leading-tight">Hello, {p.name.split(" ")[0]}</div>
              <div className="text-[13px] text-ink-2">Here is what comes next in your care.</div>
            </div>
          </div>
        )}
        {err && <div className="text-[13px] text-ink-2">{err}</div>}
        {!view && !err && <Skeleton className="h-40" />}
        {view && (
          <div className="relative flex flex-col gap-3">
            {view.nextSteps.length === 0 && (
              <div className="rounded-2xl border border-white/8 bg-white/[.03] p-5 text-[14px] text-ink-2">
                <HeartHandshake className="mb-2 text-pink" />
                You are all caught up. Your care team will reach out if anything new comes up.
              </div>
            )}
            {view.nextSteps.map((s, i) => (
              <div key={i} className="rise rounded-2xl border border-white/8 bg-white/[.035] p-4" style={{ "--i": i + 1 } as CSSProperties}>
                <div className="mb-1 text-[16px] font-semibold">{s.title}</div>
                <div className="mb-2 text-[13.5px] leading-relaxed text-ink-2">{s.why}</div>
                <div className="flex flex-wrap gap-2 text-[12.5px]">
                  {s.timing && (
                    <span className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1">
                      <CalendarDays size={13} className="text-teal" /> {s.timing}
                    </span>
                  )}
                  {s.appointment && (
                    <span className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1">
                      <CalendarDays size={13} className="text-sky" /> {fmtDate(s.appointment.at)} · {s.appointment.where}
                    </span>
                  )}
                </div>
                {s.instructions && <div className="mt-2 text-[13px] text-ink-2">{s.instructions}</div>}
              </div>
            ))}
            {view.documentsNeeded.length > 0 && (
              <div className="rounded-2xl border border-white/8 bg-white/[.03] p-4">
                <div className="mb-1.5 flex items-center gap-2 text-[14px] font-semibold">
                  <FileCheck2 size={15} className="text-amber" /> Please bring
                </div>
                <ul className="list-disc pl-5 text-[13px] text-ink-2">
                  {view.documentsNeeded.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[.03] p-4">
              <span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: "color-mix(in oklab, var(--pink) 18%, transparent)" }}>
                <Phone size={15} className="text-pink" />
              </span>
              <div>
                <div className="text-[13.5px] font-semibold">{view.contact.name}</div>
                <div className="text-[12.5px] text-ink-2">{view.contact.how}</div>
              </div>
            </div>
          </div>
        )}
      </div>
      <p className="mt-3 text-center text-[11px] text-ink-3">Fictional demo data. Nothing here is medical advice.</p>
    </div>
  );
}
