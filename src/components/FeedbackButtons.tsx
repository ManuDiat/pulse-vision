"use client";
import { useOptimistic, useTransition } from "react";
import { setFeedback } from "@/app/actions";

export function FeedbackButtons({ clusterId, verdict }: { clusterId: number; verdict: number | null }) {
  const [pending, start] = useTransition();
  const [current, setCurrent] = useOptimistic(verdict);

  const click = (v: 1 | -1) =>
    start(async () => {
      setCurrent(current === v ? null : v);
      await setFeedback(clusterId, v);
    });

  const base = "rounded-md border px-2 py-1 text-xs transition disabled:opacity-50";
  return (
    <div className="flex gap-1.5">
      <button
        disabled={pending}
        onClick={() => click(1)}
        title="Intéressant"
        className={`${base} ${current === 1 ? "border-emerald-500 bg-emerald-500/15 text-emerald-300" : "border-neutral-800 text-neutral-400 hover:border-neutral-600"}`}
      >
        👍 Intéressant
      </button>
      <button
        disabled={pending}
        onClick={() => click(-1)}
        title="Pas intéressant"
        className={`${base} ${current === -1 ? "border-rose-500 bg-rose-500/15 text-rose-300" : "border-neutral-800 text-neutral-400 hover:border-neutral-600"}`}
      >
        👎
      </button>
    </div>
  );
}
