"use client";
import { useOptimistic, useState, useTransition } from "react";
import { setFeedback } from "@/app/actions";

export function FeedbackButtons({ clusterId, verdict }: { clusterId: number; verdict: number | null }) {
  const [pending, start] = useTransition();
  const [current, setCurrent] = useOptimistic(verdict);
  const [error, setError] = useState<string | null>(null);

  const click = (v: 1 | -1) =>
    start(async () => {
      setError(null);
      setCurrent(current === v ? null : v);
      try {
        const res = await setFeedback(clusterId, v);
        if (!res.ok) setError(res.error ?? "Échec");
      } catch {
        setError("Avis non enregistré, réessaie");
      }
    });

  const btn = (active: boolean, tone: "yes" | "no") =>
    `inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors motion-reduce:transition-none disabled:opacity-50 ${
      active
        ? tone === "yes"
          ? "border-fresh/50 bg-fresh-soft font-semibold text-fresh"
          : "border-control bg-raised font-semibold text-fg"
        : "border-line-strong text-muted hover:border-control hover:text-fg"
    }`;
  const check = (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5">
      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {error && (
        <span role="alert" className="text-sm text-rose-300">
          {error}
        </span>
      )}
      <button type="button" disabled={pending} onClick={() => click(1)} aria-pressed={current === 1} className={btn(current === 1, "yes")}>
        {current === 1 && check}
        Intéressant
      </button>
      <button type="button" disabled={pending} onClick={() => click(-1)} aria-pressed={current === -1} className={btn(current === -1, "no")}>
        {current === -1 && check}
        Pas pour moi
      </button>
    </div>
  );
}
