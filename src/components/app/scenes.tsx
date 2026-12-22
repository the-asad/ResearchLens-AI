"use client";

import { useEffect } from "react";

const seen = new WeakSet<Element>();

/**
 * Plays each `[data-scene]` once, when it is first scrolled into view. Everything renders in its finished
 * state; only scenes still below the fold are rewound, so nothing is hidden without JavaScript or with
 * reduced motion. A page that is left and reopened does not play again.
 */
export function Scenes() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        seen.add(e.target);
        (e.target as HTMLElement).dataset.s = "play";
        io.unobserve(e.target);
      }
    }, { rootMargin: "0px 0px -18% 0px" });
    const mine = Array.from(document.querySelectorAll<HTMLElement>("[data-scene]")).filter((el) => !seen.has(el) && !el.dataset.s);
    for (const el of mine) {
      if (el.getBoundingClientRect().top < window.innerHeight * 0.82) {
        seen.add(el);
        continue;
      }
      el.dataset.s = "wait";
      io.observe(el);
    }
    return () => {
      io.disconnect();
      for (const el of mine) if (el.dataset.s === "wait") delete el.dataset.s;
    };
  }, []);
  return null;
}
