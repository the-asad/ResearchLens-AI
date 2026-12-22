"use client";

import { useEffect } from "react";

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Two things follow the scroll position, forwards and backwards:
 * - `[data-scene]` plays when it comes into view, and is rewound (`data-s="wait"`) once it is below the fold again.
 * - `[data-progress]` carries `--p`, 0 to 1, while the reader passes it; its lines are drawn with it.
 * Everything renders finished. Only what is still below the fold is rewound, so nothing flashes and nothing
 * is hidden without JavaScript or with reduced motion.
 */
export function SceneController() {
  useEffect(() => {
    if (prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting) el.dataset.s = "play";
          else if (e.boundingClientRect.top > window.innerHeight * 0.7) el.dataset.s = "wait";
        }
      },
      { rootMargin: "0px 0px -24% 0px" },
    );
    const scenes = Array.from(document.querySelectorAll<HTMLElement>("[data-scene]"));
    for (const el of scenes) {
      if (el.getBoundingClientRect().top >= window.innerHeight * 0.76) el.dataset.s = "wait";
      io.observe(el);
    }
    const lines = Array.from(document.querySelectorAll<HTMLElement>("[data-progress]"));
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      const rects = lines.map((el) => el.getBoundingClientRect());
      lines.forEach((el, i) => {
        const p = (vh * 0.84 - rects[i].top) / Math.max(rects[i].height * 0.8, vh * 0.36);
        const v = Math.max(0, Math.min(1, p)).toFixed(3);
        if (el.style.getPropertyValue("--p") !== v) el.style.setProperty("--p", v);
      });
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(raf);
      for (const el of scenes) delete el.dataset.s;
      for (const el of lines) el.style.removeProperty("--p");
    };
  }, []);
  return null;
}
