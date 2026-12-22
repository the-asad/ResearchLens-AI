"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

type Point = [number, number];

/** Orthogonal polyline with small round corners: the look of every line ResearchLens draws. */
function roundedPath(points: Point[], radius = 14) {
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    const inLen = Math.hypot(x - px, y - py);
    const outLen = Math.hypot(nx - x, ny - y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 1) {
      d += `L${x} ${y}`;
      continue;
    }
    d += `L${x - ((x - px) / inLen) * r} ${y - ((y - py) / inLen) * r}Q${x} ${y} ${x + ((nx - x) / outLen) * r} ${y + ((ny - y) / outLen) * r}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last[0]} ${last[1]}`;
}

/**
 * Draws a line between two real elements inside `root`, measured from the page so it stays attached at
 * every width. `side`: right edge → left edge. `drop`: out of the left edge, then down onto the target.
 * When the target sits below the source (phones), `side` runs down the outer margin and
 * `drop` becomes a short vertical run.
 */
export function Connector({ root, from, to, route = "side", drawKey, className = "" }: {
  root: RefObject<HTMLElement | null>;
  from: string;
  to: string;
  route?: "side" | "drop";
  /** Changing this redraws the line. */
  drawKey?: string | number;
  className?: string;
}) {
  const [line, setLine] = useState<{ d: string; dots: [Point, Point] } | null>(null);
  const key = `${from}|${to}|${drawKey ?? ""}`;
  const frame = useRef(0);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        const a = el.querySelector(from);
        const b = el.querySelector(to);
        if (!a || !b) return;
        const o = el.getBoundingClientRect();
        // Inline text can wrap: anchor to its first line only.
        const A = a.getClientRects()[0];
        const B = b.getClientRects()[0];
        if (!A || !B) return;
        const at = (x: number, y: number): Point => [Math.round(x - o.left), Math.round(y - o.top)];
        let pts: Point[];
        if (route === "drop") {
          const x = Math.max(B.left + 28, Math.min(A.left - 40, B.right - 40));
          pts = x < A.left - 8 ? [at(A.left - 2, A.top + A.height / 2), at(x, A.top + A.height / 2), at(x, B.top)] : [at(A.left + 16, a.getBoundingClientRect().bottom + 2), at(A.left + 16, B.top)];
        } else if (B.left > A.right + 16) {
          const mid = A.right + (B.left - A.right) * 0.55;
          pts = [at(A.right + 4, A.top + A.height / 2), at(mid, A.top + A.height / 2), at(mid, B.top + B.height / 2), at(B.left - 5, B.top + B.height / 2)];
        } else {
          // Narrow layouts: travel down the page margin so the line never crosses text.
          const x = o.left - 11;
          pts = [at(A.left - 3, A.top + A.height / 2), at(x, A.top + A.height / 2), at(x, B.top + B.height / 2), at(B.left - 5, B.top + B.height / 2)];
        }
        setLine({ d: roundedPath(pts), dots: [pts[0], pts[pts.length - 1]] });
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // An end that was still sliding into place when first measured is measured again once it arrives.
    const settled = (e: TransitionEvent) => { if (e.propertyName === "transform") measure(); };
    el.addEventListener("transitionend", settled);
    let live = true;
    document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
      ro.disconnect();
      el.removeEventListener("transitionend", settled);
      cancelAnimationFrame(frame.current);
    };
  }, [root, from, to, route, drawKey]);
  if (!line) return null;
  return (
    <svg className={`trace ${className}`} aria-hidden>
      <g key={key}>
        <path d={line.d} pathLength={1} />
        <circle cx={line.dots[0][0]} cy={line.dots[0][1]} r="3.5" />
        <circle className="end" cx={line.dots[1][0]} cy={line.dots[1][1]} r="3.5" />
      </g>
    </svg>
  );
}
