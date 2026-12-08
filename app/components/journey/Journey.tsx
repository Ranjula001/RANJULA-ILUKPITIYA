"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { Hum } from "../hum";
import { createMotionStats, startJourney, type SceneSpec } from "./engine";

const MUTE_KEY = "journey-hum-muted";

const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.150.1/build/three.min.js";

function loadThree(): Promise<any> {
  const w = window as any;
  if (w.THREE) return Promise.resolve(w.THREE);
  if (!w.__journeyThree) {
    w.__journeyThree = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = THREE_URL;
      s.async = true;
      s.onload = () => resolve(w.THREE);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return w.__journeyThree;
}

export type Stage = {
  id: string;
  scene: SceneSpec;
  /** which side the copy sits on (desktop) */
  side: "left" | "right" | "bottom" | "center";
  content: ReactNode;
};

/* Each stage gets two screens of scroll: one to hold, one to travel to the next. */
const SCREENS_PER_STAGE = 2;

export default function Journey({ stages, nav }: { stages: Stage[]; nav: { label: string; index: number }[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRefs = useRef<(HTMLElement | null)[]>([]);
  const navRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const barRef = useRef<HTMLDivElement>(null);
  const cueRef = useRef<HTMLDivElement>(null);
  const loaderRef = useRef<HTMLDivElement>(null);
  const uRef = useRef(0);
  const humRef = useRef<Hum | null>(null);
  // written by the particle engine every frame, read by the sound
  const motionRef = useRef(createMotionStats());
  const rootRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const goRef = useRef<(index: number) => void>(() => {});
  const barsRef = useRef<(HTMLSpanElement | null)[]>([]);
  // on by default; "waiting" = the browser is holding audio until a click/tap
  const [sound, setSound] = useState<"on" | "off" | "waiting">("on");

  const S = stages.length;

  // Smoothed scroll position in "stages", plus copy fade-in/out per stage.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    // One "screen" of scroll. On phones window.innerHeight changes as the
    // address bar slides in and out; following it would make the journey jump,
    // so only take a new height on a real resize (rotation, window resize).
    let screenH = window.innerHeight;
    let screenW = window.innerWidth;
    const sizeSpacer = () => {
      if (spacerRef.current) spacerRef.current.style.height = `${((S - 1) * SCREENS_PER_STAGE + 1) * screenH}px`;
    };
    sizeSpacer();
    const onResize = () => {
      const h = window.innerHeight;
      const w = window.innerWidth;
      if (w === screenW && Math.abs(h - screenH) < 160) return;
      const u = uRef.current;
      screenH = h;
      screenW = w;
      sizeSpacer();
      window.scrollTo(0, u * screenH * SCREENS_PER_STAGE); // stay on the same scene
    };
    window.addEventListener("resize", onResize);
    goRef.current = (index: number) =>
      window.scrollTo({ top: index * screenH * SCREENS_PER_STAGE, behavior: "smooth" });

    const target = () => Math.min(Math.max(window.scrollY / (screenH * SCREENS_PER_STAGE), 0), S - 1);
    uRef.current = target();

    // When a scroll or flick stops part-way through a transition, glide on to
    // the next scene (or back to the end of this one) instead of hanging in
    // the middle of the black hole.
    let lastY = window.scrollY;
    let dir = 1;
    let touching = false;
    let idle = 0;
    const settle = () => {
      if (touching) return;
      const u = target();
      const k = Math.floor(u);
      const frac = u - k;
      if (k >= S - 1 || frac < 0.45 || frac > 0.97) return;
      const to = dir > 0 ? k + 1 : k + 0.4;
      window.scrollTo({ top: to * screenH * SCREENS_PER_STAGE, behavior: "smooth" });
    };
    const onScroll = () => {
      const y = window.scrollY;
      if (y !== lastY) dir = y > lastY ? 1 : -1;
      lastY = y;
      window.clearTimeout(idle);
      idle = window.setTimeout(settle, 220);
    };
    const onTouchStart = () => {
      touching = true;
      window.clearTimeout(idle);
    };
    const onTouchEnd = () => {
      touching = false;
      window.clearTimeout(idle);
      idle = window.setTimeout(settle, 350); // leave room for momentum
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });

    const lastO: number[] = [];
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const goal = target();
      uRef.current += (goal - uRef.current) * Math.min(1, dt * 5);
      if (Math.abs(goal - uRef.current) < 0.0005) uRef.current = goal;
      const u = uRef.current;

      stageRefs.current.forEach((el, i) => {
        if (!el) return;
        const d = u - i;
        // fade in as the particles finish assembling, fade out as they tear away
        const inn = smooth(-0.22, -0.02, d);
        const out = 1 - smooth(0.32, 0.55, d);
        const o = Math.min(inn, out);
        if (lastO[i] !== undefined && Math.abs(lastO[i] - o) < 0.001) return; // nothing to repaint
        lastO[i] = o;
        el.style.opacity = o.toFixed(3);
        el.style.transform = `translate3d(0, ${((d > 0 ? -1 : 1) * (1 - o) * 48).toFixed(1)}px, 0) scale(${(0.97 + 0.03 * o).toFixed(3)})`;
        const vis = o > 0.02;
        el.style.visibility = vis ? "visible" : "hidden";
        el.style.pointerEvents = o > 0.6 ? "auto" : "none";
        el.setAttribute("aria-hidden", vis ? "false" : "true");
      });

      // nav: highlight the group we're in
      const current = Math.round(u);
      let active = 0;
      nav.forEach((n, j) => {
        if (current >= n.index) active = j;
      });
      navRefs.current.forEach((b, j) => b?.classList.toggle("is-active", j === active));
      if (barRef.current) barRef.current.style.transform = `scaleY(${(u / Math.max(S - 1, 1)).toFixed(4)})`;
      if (cueRef.current) cueRef.current.style.opacity = String(Math.max(0, 1 - u * 4));
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(idle);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [S, nav]);

  // Ambient hum: on by default. Browsers only allow audio after the visitor
  // interacts, so it starts on the first click, tap or key press.
  useEffect(() => {
    const hum = new Hum();
    humRef.current = hum;
    // dev-only handle for inspecting the sound in the console
    if (process.env.NODE_ENV !== "production") (window as any).__hum = hum;
    let muted = false;
    try {
      muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      /* storage blocked: default to on */
    }
    const gestures = ["pointerdown", "keydown", "touchend"] as const;
    const begin = (e: Event) => {
      gestures.forEach((g) => window.removeEventListener(g, begin));
      // a click on the sound button itself is handled by its own toggle
      if (muted || (e.target as Element | null)?.closest?.(".j-sound")) return;
      hum.start().then(() => setSound("on")).catch(() => {});
    };
    gestures.forEach((g) => window.addEventListener(g, begin, { passive: true }));

    // Try to start straight away. Browsers that allow autoplay will play now;
    // the rest stay silent until the first interaction, and the toggle says so.
    let blockedTimer = 0;
    if (muted) {
      void Promise.resolve().then(() => setSound("off"));
    } else {
      hum.start().then(() => setSound("on")).catch(() => {});
      blockedTimer = window.setTimeout(() => {
        if (!hum.running) setSound("waiting");
      }, 600);
    }

    let raf = 0;
    let lastStage = -1;
    const levels = [0, 0, 0, 0];
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const u = uRef.current;
      hum.setDepth(u / Math.max(S - 1, 1));
      hum.setMotion(motionRef.current);
      const stage = Math.round(u);
      if (stage !== lastStage) {
        if (lastStage !== -1) hum.tick();
        lastStage = stage;
      }
      hum.levels(levels);
      barsRef.current.forEach((b, i) => {
        if (b) b.style.transform = `scaleY(${(0.15 + Math.min(levels[i] * 1.6, 0.85)).toFixed(3)})`;
      });
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(blockedTimer);
      gestures.forEach((g) => window.removeEventListener(g, begin));
      hum.destroy();
      humRef.current = null;
    };
  }, [S]);

  const toggleSound = () => {
    const hum = humRef.current;
    if (!hum) return;
    if (hum.playing && hum.running) {
      hum.stop();
      setSound("off");
      try {
        localStorage.setItem(MUTE_KEY, "1");
      } catch {}
    } else {
      hum.start().then(() => setSound("on")).catch(() => {});
      try {
        localStorage.removeItem(MUTE_KEY);
      } catch {}
    }
  };

  // The WebGL scene.
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    loadThree()
      .then((THREE) => {
        if (disposed || !canvasRef.current) return;
        cleanup = startJourney(
          THREE,
          canvasRef.current,
          stages.map((s) => s.scene),
          () => uRef.current,
          () => loaderRef.current?.classList.add("is-done"),
          motionRef.current,
        );
      })
      .catch((err) => {
        // no WebGL2 / float textures, or three.js didn't load: show the static version
        console.warn("Journey: particles unavailable, using the static version", err);
        loaderRef.current?.classList.add("is-done");
        rootRef.current?.classList.add("is-static");
      });
    return () => {
      disposed = true;
      cleanup();
    };
    // stages are static content from the server page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (index: number) => goRef.current(index);

  return (
    <div className="journey" ref={rootRef}>
      <canvas className="j-canvas" ref={canvasRef} aria-hidden="true" />
      <div
        className="j-spacer"
        ref={spacerRef}
        style={{ height: `${((S - 1) * SCREENS_PER_STAGE + 1) * 100}vh` }}
      />

      {stages.map((s, i) => (
        <section
          key={s.id}
          id={s.id}
          className={`j-stage j-${s.side}`}
          ref={(el) => {
            stageRefs.current[i] = el;
          }}
          style={i === 0 ? undefined : { opacity: 0, visibility: "hidden" }}
        >
          <div className="j-stage-inner">{s.content}</div>
        </section>
      ))}

      <nav className="j-rail" aria-label="Sections">
        <div className="j-rail-track" aria-hidden="true">
          <div className="j-rail-bar" ref={barRef} />
        </div>
        {nav.map((n, j) => (
          <button
            key={n.label}
            type="button"
            ref={(el) => {
              navRefs.current[j] = el;
            }}
            onClick={() => go(n.index)}
          >
            <span>{n.label}</span>
            <i aria-hidden="true" />
          </button>
        ))}
      </nav>

      <div className="j-cue" ref={cueRef} aria-hidden="true">
        <span>Scroll to enter</span>
        <i />
      </div>

      <button
        type="button"
        className={`j-sound is-${sound}`}
        onClick={toggleSound}
        aria-pressed={sound !== "off"}
        aria-label={sound === "on" ? "Turn ambient sound off" : "Turn ambient sound on"}
      >
        <span className="j-sound-bars" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              ref={(el) => {
                barsRef.current[i] = el;
              }}
            />
          ))}
        </span>
        <span className="j-sound-label">
          {sound === "on" ? "Sound on" : sound === "off" ? "Sound off" : "Sound on · tap anywhere"}
        </span>
      </button>

      <div className="j-loader" ref={loaderRef} aria-hidden="true">
        <span>Assembling particles</span>
      </div>
    </div>
  );
}

function smooth(a: number, b: number, x: number) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}
