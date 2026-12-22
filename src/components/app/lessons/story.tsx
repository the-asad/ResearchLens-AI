"use client";

import { useEffect } from "react";

/** Matches the media query in lessons.css: room for a held stage beside its captions. */
const PINNED = "(min-width: 1320px) and (min-height: 700px)";

/**
 * Drives every `[data-story]` on the page from the scroll position, forwards and backwards.
 *
 * A story has beats, `[data-at="0…n"]`. A held story (`data-hold`) stays in view while the reader scrolls and
 * its beats arrive one at a time; any other story shows each beat as it is reached. Beats that have not come
 * yet carry `data-on="false"`, which is the only thing the styles hide, so without JavaScript or with reduced
 * motion every story simply stands finished.
 */
export function Stories() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const stories = Array.from(document.querySelectorAll<HTMLElement>("[data-story]")).map((root) => ({
      root,
      beats: Array.from(root.querySelectorAll<HTMLElement>("[data-at]")),
      line: root.querySelector<HTMLElement>("[data-line]"),
    }));
    const wide = window.matchMedia(PINNED);
    const set = (el: HTMLElement, key: string, value: string) => {
      if (el.dataset[key] !== value) el.dataset[key] = value;
    };
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      for (const { root, beats, line } of stories) {
        const r = root.getBoundingClientRect();
        if (root.dataset.hold !== undefined && wide.matches) {
          const n = Math.max(...beats.map((b) => Number(b.dataset.at))) + 1;
          const p = -r.top / Math.max(1, r.height - vh);
          const step = Math.max(0, Math.min(n - 1, Math.floor(p * (n + 0.6))));
          set(root, "step", String(step));
          for (const b of beats) {
            const at = Number(b.dataset.at);
            set(b, "on", String(at <= step));
            set(b, "now", String(at === step));
          }
          if (line) line.style.transform = `scaleY(${step / (n - 1)})`;
          continue;
        }
        delete root.dataset.step;
        // Read first, then write: positions must not be measured between style changes.
        const tops = beats.map((b) => b.getBoundingClientRect().top);
        beats.forEach((b, i) => {
          set(b, "on", String(tops[i] < vh * 0.84));
          delete b.dataset.now;
        });
        if (line) {
          const l = line.parentElement!.getBoundingClientRect();
          line.style.transform = `scaleY(${Math.max(0, Math.min(1, (vh * 0.72 - l.top) / Math.max(1, l.height)))})`;
        }
      }
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    // Opening a row or choosing another example changes where everything below it sits.
    const ro = new ResizeObserver(queue);
    ro.observe(document.body);
    return () => {
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      ro.disconnect();
      cancelAnimationFrame(raf);
      for (const { root, beats, line } of stories) {
        delete root.dataset.step;
        for (const b of beats) {
          delete b.dataset.on;
          delete b.dataset.now;
        }
        if (line) line.style.transform = "";
      }
    };
  }, []);
  return null;
}
