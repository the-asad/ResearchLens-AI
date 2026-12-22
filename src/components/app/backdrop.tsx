"use client";

import { useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import "./backdrop.css";

/*
 * What lies on the desk behind the work: paper discs, faint page outlines and a few evidence marks on a
 * thread. It drifts very slowly on large screens. The reader can stop it, and reduced motion always does.
 */
const KEY = "researchlens-still";
const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const useStill = () => useSyncExternalStore(subscribe, read, () => true);

export function Backdrop() {
  const still = useStill();
  return (
    <div className="backdrop" data-still={still} aria-hidden>
      <span className="bd-disc bd-1" /><span className="bd-disc bd-2" /><span className="bd-disc bd-3" /><span className="bd-ring" />
      <span className="bd-page bd-p1"><i /><i /><i /><i /></span><span className="bd-page bd-p2"><i /><i /><i /><i /></span>
      <svg className="bd-thread" viewBox="0 0 420 300" fill="none"><path d="M12 40h110c16 0 16 70 32 70h120c16 0 16 96 32 96h96" /><circle cx="12" cy="40" r="5" /><circle cx="214" cy="110" r="4" /><circle cx="408" cy="206" r="6" /></svg>
    </div>
  );
}

export function BackdropToggle() {
  const still = useStill();
  const toggle = () => {
    try {
      localStorage.setItem(KEY, still ? "0" : "1");
    } catch {
      // Without storage the choice cannot be kept.
    }
    listeners.forEach((f) => f());
  };
  return <button type="button" className="bd-toggle" onClick={toggle} aria-label={still ? "Play background motion" : "Pause background motion"} title={still ? "Play background motion" : "Pause background motion"}>{still ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}</button>;
}
