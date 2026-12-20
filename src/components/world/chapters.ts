/**
 * The CareThread story. Scroll = the timeline of one fictional case.
 * Each chapter owns one color (its meaning) and a date on the case clock.
 */
export type ChapterId =
  | "hook"
  | "scatter"
  | "gap"
  | "unravel"
  | "reveal"
  | "how"
  | "features"
  | "proof"
  | "honest"
  | "cta";

export const CHAPTERS: { id: ChapterId; n: string; title: string; color: string; date: string; content?: boolean }[] = [
  { id: "hook", n: "01", title: "The problem", color: "#ffb547", date: "2026-03-09" },
  { id: "scatter", n: "02", title: "Why it gets lost", color: "#9fb4d8", date: "2026-03-12" },
  { id: "gap", n: "03", title: "How often", color: "#ff5c7a", date: "2026-05-20", content: true },
  { id: "unravel", n: "04", title: "How it slips", color: "#ff8a3d", date: "2026-09-15" },
  { id: "reveal", n: "05", title: "What it is", color: "#4cc9ff", date: "2026-09-16" },
  { id: "how", n: "06", title: "How it works", color: "#a08cff", date: "2026-09-18", content: true },
  { id: "features", n: "07", title: "What it does", color: "#2de2c3", date: "2026-10-01", content: true },
  { id: "proof", n: "08", title: "Closed with proof", color: "#3be48b", date: "2026-10-22" },
  { id: "honest", n: "09", title: "Built honest", color: "#eef2ff", date: "2026-10-22", content: true },
  { id: "cta", n: "10", title: "Try it", color: "#4cc9ff", date: "2026-10-22" },
];

export const COLOR = {
  concern: "#a08cff",
  test: "#4cc9ff",
  result: "#2de2c3",
  followup: "#ffb547",
  barrier: "#ff8a3d",
  verified: "#3be48b",
  missed: "#ff5c7a",
  ice: "#c9d6ee",
};
