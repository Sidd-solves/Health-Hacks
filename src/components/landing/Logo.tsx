"use client";

import { animate, createDrawable, stagger } from "animejs";
import { useEffect, useRef } from "react";

/** CareThread mark: two threads that weave into a closed loop, drawing themselves on load. */
export function LogoMark({ size = 28, animated = true }: { size?: number; animated?: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!animated || !ref.current) return;
    const paths = createDrawable(ref.current.querySelectorAll(".draw"));
    animate(paths, { draw: ["0 0", "0 1"], duration: 1600, delay: stagger(220), ease: "inOutQuart" });
    animate(ref.current.querySelectorAll(".knot"), { scale: [0, 1], opacity: [0, 1], delay: 1300, duration: 900, ease: "outElastic(1, .5)" });
  }, [animated]);
  return (
    <svg ref={ref} width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <defs>
        <linearGradient id="ct-g1" x1="0" y1="0" x2="32" y2="32">
          <stop stopColor="#2de2c3" />
          <stop offset="0.5" stopColor="#4cc9ff" />
          <stop offset="1" stopColor="#a08cff" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="url(#ct-g1)" opacity="0.14" />
      <path className="draw" d="M6 20c4-10 8-10 10-4s6 6 10-4" stroke="url(#ct-g1)" strokeWidth="2.6" strokeLinecap="round" />
      <path className="draw" d="M6 12c4 10 8 10 10 4s6-6 10 4" stroke="#eef2ff" strokeOpacity=".85" strokeWidth="1.6" strokeLinecap="round" />
      <circle className="knot" cx="16" cy="16" r="2.4" fill="#3be48b" style={{ transformOrigin: "16px 16px" }} />
    </svg>
  );
}
