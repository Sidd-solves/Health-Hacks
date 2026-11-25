import { CHAPTERS, type ChapterId } from "./chapters";

/**
 * Shared, frame-rate state. Written by the scroll driver once per frame,
 * read by the WebGL engine and the DOM overlays. Never triggers React renders.
 */
export const W = {
  /** story time: chapter index + progress inside it (0 → CHAPTERS.length) */
  S: 0,
  /** smoothed S used by the camera (lags slightly for weight) */
  Ss: 0,
  /** raw sticky progress per chapter: <0 before, 0..1 pinned, >1 after */
  t: Object.fromEntries(CHAPTERS.map((c) => [c.id, -1])) as Record<ChapterId, number>,
  /** how dim the 3D world should be for reading (0 = full scene, 1 = black) */
  dim: 0,
  /** white flash amount for transitions */
  flash: 0,
  /** current chapter index */
  ch: 0,
  /** pointer, -1..1 */
  mx: 0,
  my: 0,
  /** calm = prefers-reduced-motion */
  calm: false,
  mobile: false,
  /** screen-space positions of 3D anchors for HTML callouts, keyed by name */
  anchors: {} as Record<string, { x: number; y: number; visible: boolean; d?: number }>,
  /** smoothed scroll velocity (px/frame), drives lens and camera reactions */
  vel: 0,
  /** records passed in the tunnel, for the live counter */
  passed: 0,
  ready: false,
};

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a: number, b: number, v: number) => {
  const x = clamp((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** 0→1 over [a,b], then 1→0 over [c,d] */
export const band = (v: number, a: number, b: number, c: number, d: number) => smooth(a, b, v) * (1 - smooth(c, d, v));
