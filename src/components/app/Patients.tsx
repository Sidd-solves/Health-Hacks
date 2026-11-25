"use client";
import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { ArrowUpRight, BadgeCheck } from "lucide-react";
import type { Patient, WorklistRow } from "@/shared/types";
import { useApi } from "@/ui/api";
import { DUE, TONE_VAR, fmtDate } from "@/ui/labels";
import { Avatar, Chip, Ring, Skeleton } from "./ui";

export function Patients() {
  const patients = useApi<Patient[]>("/api/patients");
  const wl = useApi<WorklistRow[]>("/api/worklist");
  const byPatient = useMemo(() => {
    const m = new Map<string, WorklistRow[]>();
    for (const r of wl.data ?? []) m.set(r.patientId, [...(m.get(r.patientId) ?? []), r]);
    return m;
  }, [wl.data]);
  if (!patients.data) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-[120px]" />)}</div>;
  const list = [...patients.data].sort((a, b) => {
    const score = (p: Patient) => (byPatient.get(p.id) ?? []).filter((r) => r.due.state === "overdue").length * 10 + (byPatient.get(p.id) ?? []).filter((r) => !r.categories.includes("resolved")).length;
    return score(b) - score(a);
  });
  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-3 flex items-baseline gap-2">
        <h1 className="text-[18px] font-semibold">Patients</h1>
        <span className="text-[12px] text-ink-3">{list.length} fictional patients</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {list.map((p, i) => {
          const rows = byPatient.get(p.id) ?? [];
          const open = rows.filter((r) => !r.categories.includes("resolved"));
          const worst = open.find((r) => r.due.state === "overdue") ?? open[0];
          const big = i < 2 && open.length > 0;
          return (
            <Link
              key={p.id}
              href={`/app/cases/${p.id}`}
              className={`panel lift rise group relative overflow-hidden p-3 ${big ? "sm:col-span-2" : ""}`}
              style={{ "--i": Math.min(i, 16) } as CSSProperties}
            >
              {worst && <span className="absolute -top-10 -right-10 h-28 w-28 rounded-full opacity-25 blur-2xl" style={{ background: TONE_VAR[DUE[worst.due.state].tone] }} />}
              <div className="relative flex items-center gap-2.5">
                <Avatar id={p.id} name={p.name} size={big ? 38 : 30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold">{p.name}</div>
                  <div className="text-[11px] text-ink-3">DOB {fmtDate(p.dob)}</div>
                </div>
                <Ring value={rows.length - open.length} max={Math.max(1, rows.length)} tone={open.length ? "amber" : "emerald"} size={36}>
                  {open.length ? <span className="text-amber">{open.length}</span> : <BadgeCheck size={14} className="text-emerald" />}
                </Ring>
              </div>
              <div className="relative mt-2.5 min-h-[34px]">
                {worst ? (
                  <>
                    <div className={`text-[12px] leading-snug text-ink-2 ${big ? "" : "line-clamp-2"}`}>{worst.title}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <Chip tone={DUE[worst.due.state].tone}>{DUE[worst.due.state].label}</Chip>
                      {big && worst.whyInList && <span className="text-[11px] text-ink-3">{worst.whyInList.split(";")[0]}</span>}
                    </div>
                  </>
                ) : (
                  <div className="text-[12px] text-emerald">Nothing unfinished. No alert raised.</div>
                )}
              </div>
              <ArrowUpRight size={14} className="absolute top-3 right-3 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
