"use client";

import { useEffect, useRef } from "react";

/** Exact age from a birth date, as calendar years, months and days. */
export function ageParts(dob: Date, now = new Date()) {
  let y = now.getFullYear() - dob.getFullYear();
  let m = now.getMonth() - dob.getMonth();
  let d = now.getDate() - dob.getDate();
  if (d < 0) {
    m -= 1;
    d += new Date(now.getFullYear(), now.getMonth(), 0).getDate(); // days in the previous month
  }
  if (m < 0) {
    y -= 1;
    m += 12;
  }
  return { y, m, d };
}

// Counts up to the age on load. Digits are written straight to the DOM so the
// server render and the first client render match.
export default function AgeTicker({ dob }: { dob: string }) {
  const yRef = useRef<HTMLSpanElement>(null);
  const mRef = useRef<HTMLSpanElement>(null);
  const dRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const [yy, mm, dd] = dob.split("-").map(Number);
    const { y, m, d } = ageParts(new Date(yy, mm - 1, dd));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const dur = reduce ? 0 : 1800;
    let raf = 0;
    const pad = (n: number) => String(Math.round(n)).padStart(2, "0");
    const tick = (now: number) => {
      const t = dur ? Math.min((now - start) / dur, 1) : 1;
      const e = 1 - Math.pow(1 - t, 4);
      if (yRef.current) yRef.current.textContent = pad(y * e);
      if (mRef.current) mRef.current.textContent = pad(m * e);
      if (dRef.current) dRef.current.textContent = pad(d * e);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dob]);

  return (
    <div className="age" aria-label="Age in years, months and days">
      <div>
        <span ref={yRef} className="age-num">--</span>
        <span className="age-unit">years</span>
      </div>
      <div>
        <span ref={mRef} className="age-num">--</span>
        <span className="age-unit">months</span>
      </div>
      <div>
        <span ref={dRef} className="age-num">--</span>
        <span className="age-unit">days</span>
      </div>
    </div>
  );
}
