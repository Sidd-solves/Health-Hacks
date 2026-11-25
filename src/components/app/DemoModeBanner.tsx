"use client";
import { FlaskConical } from "lucide-react";
import { useModelMode } from "@/ui/data";

/** Honest notice: without an AI model, only the fictional sample records are read. */
export function DemoModeBanner({ what }: { what: string }) {
  const mode = useModelMode();
  if (mode !== "demo") return null;
  return (
    <div className="card fade mb-3 flex items-start gap-2.5 border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-[12.5px] text-ink-2">
      <FlaskConical size={14} className="mt-0.5 shrink-0 text-amber" />
      <span>
        <b className="font-semibold text-ink">Demo mode: no AI model is connected yet.</b> The fictional sample records are read with pre-written, correct answers. {what} is saved to the case, but nothing reads it until an API key is added.
      </span>
    </div>
  );
}
