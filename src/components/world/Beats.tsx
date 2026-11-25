"use client";

import type { CSSProperties, ReactNode } from "react";
import type { ChapterId } from "./chapters";

/**
 * A caption that lives inside one slice of a chapter's progress.
 * at = [fade-in start, fully in, fade-out start, gone]. Use 9 for "never leaves".
 * The Driver animates opacity / lift / blur every frame, in sync with the camera.
 */
export function Beat({
  ch,
  at,
  mode = "rise",
  className = "",
  style,
  children,
}: {
  ch: ChapterId;
  at: [number, number, number, number];
  mode?: "rise" | "scatter";
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div data-beat={ch} data-at={at.join(",")} data-mode={mode} className={className} style={{ opacity: 0, visibility: "hidden", willChange: "transform, opacity, filter", ...style }}>
      {children}
    </div>
  );
}

/** Splits a line into words that can fly apart on the way out (Beat mode="scatter"). */
export function Words({ text, className = "" }: { text: string; className?: string }) {
  const words = text.split(" ");
  return (
    <span className={className}>
      {words.map((w, i) => (
        <span key={i} data-w={((i * 0.618 + 0.13) % 1).toFixed(3)} className="inline-block whitespace-pre" style={{ willChange: "transform, filter" }}>
          {w}
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}

export function Kicker({ children, color }: { children: ReactNode; color: string }) {
  return (
    <div className="flex items-center gap-2 font-mono text-[10.5px] tracking-[0.2em]" style={{ color }}>
      <span className="h-px w-6" style={{ background: color }} />
      {children}
    </div>
  );
}
