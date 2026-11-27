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
        setError("Session expirée, reconnecte-toi");
      }
    });

  const base = "min-h-9 rounded-lg border px-3 text-[13px] transition disabled:opacity-50";
  return (
    <div className="flex items-center gap-2">
      {error && <span className="text-xs text-rose-400">{error}</span>}
      <button
        type="button"
        disabled={pending}
        onClick={() => click(1)}
        aria-pressed={current === 1}
        className={`${base} ${current === 1 ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-200" : "border-line-strong bg-card text-fg hover:border-subtle"}`}
      >
        Intéressant
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => click(-1)}
        aria-pressed={current === -1}
        className={`${base} ${current === -1 ? "border-rose-400/60 bg-rose-400/15 text-rose-200" : "border-line-strong bg-card text-muted hover:border-subtle"}`}
      >
        Pas pour moi
      </button>
    </div>
  );
}
