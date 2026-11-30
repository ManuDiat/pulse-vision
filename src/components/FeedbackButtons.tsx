"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { REASONS, type Reason } from "@/lib/reasons";
import { getVote, lastOp, onOpStart, pickReason, useVote, vote, whenDone } from "@/lib/vote-store";
import { IconCheck, IconError, IconInteresting, IconNotForMe } from "./Icons";
import { useDismiss } from "./Dismissable";

/**
 * Avis en un geste : « Plus comme ça » (1) et « Moins comme ça » (−1). Le clic s'affiche tout de suite et la
 * page n'est pas rechargée ; recliquer annule. Après « Moins comme ça », la raison reste proposée, facultative.
 * Raccourcis (VoteGestures) : + ou i, - ou p sur la carte qui a le focus.
 */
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
  const state = useVote(clusterId, verdict, initialReason);
  const current = state.verdict;
  const dismiss = useDismiss();
  const fold = useRef<number | undefined>(undefined);

  // Repli programmé après une raison : annulé dès qu'une autre opération vise la news, et au démontage
  useEffect(() => {
    const off = onOpStart((s) => {
      if (s.id === clusterId) window.clearTimeout(fold.current);
    });
    return () => {
      off();
      window.clearTimeout(fold.current);
    };
  }, [clusterId]);

  const pick = async (r: Reason) => {
    const n = pickReason(clusterId, r);
    if (!n || !(await whenDone(clusterId, n))) return;
    // Raison enregistrée et rien de plus récent depuis : la news se replie (le temps de voir la coche)
    const s = getVote(clusterId);
    if (dismiss && lastOp(clusterId) === n && s?.verdict === -1 && s.reason === r) fold.current = window.setTimeout(() => dismiss.hide(r), 450);
  };

  const btn = (active: boolean, tone: "yes" | "no") =>
    `inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors motion-reduce:transition-none ${
      active
        ? tone === "yes"
          ? "border-fresh/50 bg-fresh-soft font-semibold text-fresh"
          : "border-control bg-raised font-semibold text-fg"
        : "border-line-strong text-muted hover:border-control hover:text-fg"
    }`;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {state.error && (
          <span role="alert" className="inline-flex items-center gap-1.5 text-sm text-rose-300">
            <IconError size={16} />
            {state.error}
          </span>
        )}
        <button type="button" onClick={() => vote(clusterId, 1)} aria-pressed={current === 1} aria-keyshortcuts="+ i" title="Plus comme ça (touche + ou i)" className={btn(current === 1, "yes")}>
          <IconInteresting size={16} className={current === 1 ? "fill-fresh/25" : ""} />
          Plus comme ça
        </button>
        <button
          type="button"
          onClick={() => vote(clusterId, -1)}
          aria-pressed={current === -1}
          aria-expanded={current === -1}
          aria-controls={`raisons-${clusterId}`}
          aria-keyshortcuts="- p"
          title="Moins comme ça (touche - ou p)"
          className={btn(current === -1, "no")}
        >
          <IconNotForMe size={16} className={current === -1 ? "fill-fg/15" : ""} />
          Moins comme ça
        </button>
        {children}
      </div>
      {current === -1 && (
        <div id={`raisons-${clusterId}`} role="group" aria-label="Pourquoi moins comme ça ? Facultatif" className="flex w-full basis-full flex-wrap items-center gap-2 rounded-lg bg-raised/60 px-3 py-2">
          <span className="text-sm text-subtle">
            Pourquoi ? <span className="text-subtle/80">(facultatif)</span>
          </span>
          {REASONS.map((r) => {
            const on = state.reason === r.key;
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => pick(r.key)}
                aria-pressed={on}
                className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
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

/**
 * Les deux mêmes avis en version compacte (icônes seules, 36 px), pour une ligne d'En bref : toujours visibles,
 * un clic suffit. La raison facultative reste dans la carte dépliée.
 */
export function QuickVote({ clusterId, verdict, reason, title }: { clusterId: number; verdict: number | null; reason?: string | null; title?: string }) {
  const state = useVote(clusterId, verdict, reason);
  const current = state.verdict;
  const what = title ? ` : ${title}` : "";
  const base =
    "inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  return (
    <span className="relative inline-flex shrink-0 items-center gap-1" role="group" aria-label="Ton avis">
      <button
        type="button"
        onClick={() => vote(clusterId, 1)}
        aria-pressed={current === 1}
        aria-label={`Plus comme ça${what}`}
        aria-keyshortcuts="+ i"
        title="Plus comme ça (+ ou i)"
        className={`${base} ${current === 1 ? "border-fresh/50 bg-fresh-soft text-fresh" : "border-transparent text-subtle hover:border-line-strong hover:text-fg"}`}
      >
        <IconInteresting size={16} className={current === 1 ? "fill-fresh/25" : ""} />
      </button>
      <button
        type="button"
        onClick={() => vote(clusterId, -1)}
        aria-pressed={current === -1}
        aria-label={`Moins comme ça${what}`}
        aria-keyshortcuts="- p"
        title="Moins comme ça (- ou p)"
        className={`${base} ${current === -1 ? "border-control bg-raised text-fg" : "border-transparent text-subtle hover:border-line-strong hover:text-fg"}`}
      >
        <IconNotForMe size={16} className={current === -1 ? "fill-fg/15" : ""} />
      </button>
      {state.error && (
        // Sous les boutons, au bout de la ligne : visible sans décaler le titre
        <span role="alert" className="absolute right-0 top-full z-10 inline-flex items-center gap-1 whitespace-nowrap rounded bg-card px-1 text-xs text-rose-300">
          <IconError size={12} />
          {state.error}
        </span>
      )}
    </span>
  );
}
