"use client";
/**
 * Kiosque : une news toutes les 10 secondes, en grand. Commandes avant la carte : précédente, pause/reprise, suivante.
 * La rotation s'arrête dès que le focus entre dans le kiosque ou qu'on navigue à la main (reprise explicite), et
 * pendant le survol. Sans rotation automatique si moins d'animations est demandé (navigation manuelle).
 */
import Link from "next/link";
import { useEffect, useState } from "react";

export type KioskItem = { id: number; title: string; theme: string; color: string; magnitude: string; when: string; summary: string | null; href: string };

export function Kiosk({ items, seconds = 10 }: { items: KioskItem[]; seconds?: number }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  // null tant que la préférence n'est pas lue : pas d'animation avant
  const [reduced, setReduced] = useState<boolean | null>(null);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const many = items.length > 1;
  const auto = reduced === false && !paused && !hover && many;
  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(() => setI((x) => (x + 1) % items.length), seconds * 1000);
    return () => clearTimeout(id);
  }, [auto, i, items.length, seconds]);
  if (!items.length) return null;
  const cur = items[i % items.length];
  const go = (d: number) => {
    const n = (i + d + items.length) % items.length;
    setPaused(true);
    setI(n);
    setAnnounce(`Actualité ${n + 1} sur ${items.length} : ${items[n].title}`);
  };
  const btn =
    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-line-strong px-4 text-sm text-body hover:border-accent/50 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  return (
    <div className="flex flex-col gap-4" onFocus={(e) => {
        if (!(e.target as HTMLElement).dataset.toggle) setPaused(true);
      }} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {many && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => go(-1)} className={btn}>
              Précédente
            </button>
            {reduced === false && (
              <button type="button" data-toggle="1" onClick={() => setPaused((p) => !p)} className={btn}>
                {paused ? "Reprendre" : "Mettre en pause"}
              </button>
            )}
            <button type="button" onClick={() => go(1)} className={btn}>
              Suivante
            </button>
          </div>
          <p className="m-0 text-sm tabular-nums text-muted">
            {(i % items.length) + 1} / {items.length}
            {reduced ? " · navigation manuelle (moins d'animations demandé)" : paused ? " · en pause" : ""}
          </p>
        </div>
      )}
      <p role="status" className="sr-only">
        {announce}
      </p>
      <article className="flex min-h-[22rem] flex-col justify-between gap-6 rounded-2xl border border-line bg-[radial-gradient(ellipse_at_30%_20%,#1b1f27_0%,#0c0e12_75%)] p-6 sm:p-10">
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
      <style>{`@keyframes kiosk-bar { from { transform: scaleX(0) } to { transform: scaleX(1) } }`}</style>
    </div>
  );
}
