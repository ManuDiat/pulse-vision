"use client";
import { useEffect, useRef } from "react";

/** Remet son parent à l'écran s'il en est sorti (ex. un bloc plus haut s'est replié pendant la navigation). */
export function ScrollHere() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.8) el.scrollIntoView({ block: "start" });
  }, []);
  return <span ref={ref} hidden />;
}
