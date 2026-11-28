"use client";
/**
 * Kiosque : une news toutes les 10 secondes, en grand. Pause, précédente, suivante ; la touche Espace met en pause.
 * Sans défilement automatique si l'utilisateur a demandé moins d'animations (il reste les boutons).
 */
import Link from "next/link";
import { useEffect, useState } from "react";

export type KioskItem = { id: number; title: string; theme: string; color: string; magnitude: string; when: string; summary: string | null; href: string };

export function Kiosk({ items, seconds = 10 }: { items: KioskItem[]; seconds?: number }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const auto = !paused && !reduced && items.length > 1;
  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(() => setI((x) => (x + 1) % items.length), seconds * 1000);
    return () => clearTimeout(id);
  }, [auto, i, items.length, seconds]);
  if (!items.length) return null;
  const cur = items[i % items.length];
  const go = (d: number) => setI((x) => (x + d + items.length) % items.length);
  const btn = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-line-strong px-4 text-sm text-body hover:border-accent/50 hover:text-fg";
  return (
    <div
      className="flex flex-col gap-4"
      onKeyDown={(e) => {
        if (e.key === " " && e.target === e.currentTarget) {
          e.preventDefault();
          setPaused((p) => !p);
        }
      }}
    >
      <article className="flex min-h-[22rem] flex-col justify-between gap-6 rounded-2xl border border-line bg-[radial-gradient(ellipse_at_30%_20%,#1b1f27_0%,#0c0e12_75%)] p-6 sm:p-10" aria-live={auto ? "off" : "polite"}>
        <div className="flex flex-col gap-4">
          <p className="m-0 flex flex-wrap items-center gap-2 text-xs uppercase tracking-wide text-subtle">
            <span className="inline-block size-2.5 rounded-full" style={{ background: cur.color }} aria-hidden="true" />
            {cur.theme} · {cur.magnitude} · {cur.when}
          </p>
          <h2 className="m-0 font-serif text-3xl font-semibold leading-tight text-fg sm:text-5xl">
            <Link href={cur.href} className="hover:text-accent">
              {cur.title}
            </Link>
          </h2>
          {cur.summary && <p className="m-0 line-clamp-4 max-w-3xl text-lg leading-relaxed text-body">{cur.summary}</p>}
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
          {auto && <div key={i} className="h-full origin-left bg-accent" style={{ animation: `kiosk-bar ${seconds}s linear forwards` }} />}
        </div>
      </article>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button type="button" onClick={() => go(-1)} className={btn} aria-label="News précédente">
            Précédente
          </button>
          <button type="button" onClick={() => setPaused((p) => !p)} className={btn} aria-pressed={paused} disabled={reduced}>
            {paused || reduced ? "Lecture" : "Pause"}
          </button>
          <button type="button" onClick={() => go(1)} className={btn} aria-label="News suivante">
            Suivante
          </button>
        </div>
        <p className="m-0 text-sm tabular-nums text-muted">
          {(i % items.length) + 1} / {items.length}
          {reduced ? " · défilement automatique coupé (moins d'animations demandé)" : ""}
        </p>
      </div>
      <style>{`@keyframes kiosk-bar { from { transform: scaleX(0) } to { transform: scaleX(1) } }`}</style>
    </div>
  );
}
