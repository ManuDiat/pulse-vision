"use client";
import { useOptimistic, useState, useTransition } from "react";
import { setFeedback } from "@/app/actions";
import { IconError, IconInteresting, IconNotForMe } from "./Icons";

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
  return (
    <div className="flex flex-wrap items-center gap-2">
      {error && (
        <span role="alert" className="inline-flex items-center gap-1.5 text-sm text-rose-300">
          <IconError size={16} />
          {error}
        </span>
      )}
      <button type="button" disabled={pending} onClick={() => click(1)} aria-pressed={current === 1} className={btn(current === 1, "yes")}>
        <IconInteresting size={16} className={current === 1 ? "fill-fresh/25" : ""} />
        Intéressant
      </button>
      <button type="button" disabled={pending} onClick={() => click(-1)} aria-pressed={current === -1} className={btn(current === -1, "no")}>
        <IconNotForMe size={16} className={current === -1 ? "fill-fg/15" : ""} />
        Pas pour moi
      </button>
    </div>
  );
}
