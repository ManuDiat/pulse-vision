"use client";
import { useState, useTransition, type ReactNode } from "react";
import { setFeedback, setFeedbackReason } from "@/app/actions";
import { REASONS, isReason, type Reason } from "@/lib/reasons";
import { IconCheck, IconError, IconInteresting, IconNotForMe } from "./Icons";
import { useDismiss } from "./Dismissable";

export function FeedbackButtons({
  clusterId,
  verdict,
  reason: initialReason,
  children,
}: {
  clusterId: number;
  verdict: number | null;
  reason?: string | null;
  children?: ReactNode;
}) {
  const [pending, start] = useTransition();
  // État local : après « Pas pour moi », la page n'est pas rechargée (la carte reste pour choisir une raison)
  const [current, setCurrent] = useState(verdict);
  const [reason, setReason] = useState<Reason | null>(isReason(initialReason) ? initialReason : null);
  const [error, setError] = useState<string | null>(null);
  const dismiss = useDismiss();
  // Si la page est rechargée avec un autre état (autre onglet), on reprend celui de la base
  const [seen, setSeen] = useState({ verdict, initialReason });
  if (seen.verdict !== verdict || seen.initialReason !== initialReason) {
    setSeen({ verdict, initialReason });
    setCurrent(verdict);
    setReason(isReason(initialReason) ? initialReason : null);
  }
  const apply = (state?: { verdict: number | null; reason: Reason | null }) => {
    if (!state) return;
    setCurrent(state.verdict);
    setReason(state.reason);
  };

  const click = (v: 1 | -1) =>
    start(async () => {
      setError(null);
      const before = { current, reason };
      setCurrent(current === v ? null : v);
      setReason(null);
      const undo = (msg: string) => {
        setCurrent(before.current);
        setReason(before.reason);
        setError(msg);
      };
      try {
        const res = await setFeedback(clusterId, v);
        if (!res.ok) undo(res.error ?? "Échec");
        else apply(res.state);
      } catch {
        undo("Avis non enregistré, réessaie");
      }
    });

  const pick = (r: Reason) =>
    start(async () => {
      setError(null);
      const before = reason;
      setReason(reason === r ? null : r);
      try {
        const res = await setFeedbackReason(clusterId, r);
        if (!res.ok) {
          setReason(before);
          setError(res.error ?? "Échec");
        } else {
          apply(res.state);
          // Raison choisie : la news se replie (le temps de voir la coche)
          if (res.state?.verdict === -1 && res.state.reason === r && dismiss) window.setTimeout(() => dismiss.hide(r), 450);
        }
      } catch {
        setReason(before);
        setError("Raison non enregistrée, réessaie");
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
    <>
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
        <button type="button" disabled={pending} onClick={() => click(-1)} aria-pressed={current === -1} aria-expanded={current === -1} aria-controls={`raisons-${clusterId}`} className={btn(current === -1, "no")}>
          <IconNotForMe size={16} className={current === -1 ? "fill-fg/15" : ""} />
          Pas pour moi
        </button>
        {children}
      </div>
      {current === -1 && (
        <div id={`raisons-${clusterId}`} role="group" aria-label="Pourquoi pas pour toi ? Facultatif" className="flex w-full basis-full flex-wrap items-center gap-2 rounded-lg bg-raised/60 px-3 py-2">
          <span className="text-sm text-subtle">
            Pourquoi ? <span className="text-subtle/80">(facultatif)</span>
          </span>
          {REASONS.map((r) => {
            const on = reason === r.key;
            return (
              <button
                key={r.key}
                type="button"
                disabled={pending}
                onClick={() => pick(r.key)}
                aria-pressed={on}
                className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none disabled:opacity-50 ${
                  on ? "border-accent/60 bg-accent/10 font-semibold text-fg" : "border-line-strong text-muted hover:border-control hover:text-fg"
                }`}
              >
                {on && <IconCheck size={14} className="text-accent" />}
                {r.label}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
