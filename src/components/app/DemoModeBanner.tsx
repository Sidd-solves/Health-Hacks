"use client";
import { FlaskConical } from "lucide-react";
import { AI_MODE_TEXT, useModelMode } from "@/ui/data";

/** Honest notice, same words everywhere: what the AI can and can't do in this deployment. */
export function DemoModeBanner({ what }: { what: string }) {
  const mode = useModelMode();
  if (!mode || mode === "live") return null;
  return (
    <div className="card fade mb-3 flex items-start gap-2.5 border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-[12.5px] text-ink-2">
      <FlaskConical size={14} className="mt-0.5 shrink-0 text-amber" />
      <span>
        <b className="font-semibold text-ink">{AI_MODE_TEXT[mode]}</b> {what} is saved to the case and held with a clear notice until live analysis is on.
      </span>
    </div>
  );
}
