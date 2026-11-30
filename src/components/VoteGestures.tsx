"use client";
import { useEffect, useRef, useState } from "react";
import { getVote, lastOp, onOpResult, onOpStart, restore, vote, type VoteState } from "@/lib/vote-store";
import { IconError, IconInteresting, IconNotForMe } from "./Icons";

/**
 * Voter sans viser un bouton, partout où une news est affichée (cartes et lignes d'En bref, qui portent data-cid) :
 * - au clavier, sur la carte qui a le focus : « + » ou « i » = plus comme ça, « - » ou « p » = moins ;
 *   jamais pendant une saisie, ni avec Ctrl, Cmd ou Alt (Ctrl K reste à la palette) ;
 * - au doigt, balayage horizontal d'une carte : vers la droite = plus, vers la gauche = moins, au-delà de 80 px ;
 *   un second doigt ou un geste interrompu annule sans voter. Coupé si l'appareil demande moins d'animations.
 * Un bandeau bref confirme le vote, avec « Annuler » : il remet l'état d'avant (verdict et raison), et n'est
 * retiré dès qu'une opération plus récente vise la même news (il deviendrait faux). Il passe en erreur si l'envoi échoue.
 */
const SWIPE_PX = 80;
const EDGE_PX = 24;
const TOAST_MS = 5000;

type Toast = { id: number; n: number; before: VoteState; after: VoteState; title?: string; status: "pending" | "ok" | "error" };

const titleOf = (card: HTMLElement) =>
  ((card.querySelector("h2, h3") ?? card.querySelector("summary .flex-1, a .flex-1"))?.textContent ?? "").replace(/\s*\(nouvel onglet\)\s*/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);

/** La news visée : la carte la plus proche, si ses boutons d'avis sont affichés (son état d'avis est connu) */
function cardAt(el: Element | null): { card: HTMLElement; id: number } | null {
  const card = el?.closest<HTMLElement>("main [data-cid]");
  const id = Number(card?.dataset.cid);
  if (!card || !Number.isSafeInteger(id) || !getVote(id)) return null;
  return { card, id };
}

export function VoteGestures() {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);

  // Bandeau : lié à une opération (vote au clavier ou au doigt), suit son résultat, s'efface seul
  useEffect(() => {
    const offStart = onOpStart((s) => {
      if (s.announce) {
        setToast({ id: s.id, n: s.n, before: s.before, after: s.after, title: s.title, status: "pending" });
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(function hide() {
          if (held.current) timer.current = window.setTimeout(hide, 1000);
          else setToast(null);
        }, TOAST_MS);
      } else setToast((t) => (t && t.id === s.id && t.n !== s.n ? null : t));
    });
    const offResult = onOpResult((r) => setToast((t) => (t && t.id === r.id && t.n === r.n ? { ...t, status: r.ok ? "ok" : "error" } : t)));
    return () => {
      offStart();
      offResult();
      window.clearTimeout(timer.current);
    };
  }, []);

  // Clavier : seulement la carte qui a le focus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const v = e.key === "+" || e.key === "i" || e.key === "I" ? 1 : e.key === "-" || e.key === "p" || e.key === "P" ? -1 : 0;
      if (!v) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='dialog'], [role='combobox']")) return;
      const active = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      const target = active ? cardAt(active) : null;
      if (!target) return;
      e.preventDefault();
      vote(target.id, v as 1 | -1, { announce: true, title: titleOf(target.card) });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Balayage
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let g: { card: HTMLElement; id: number; x: number; y: number; dx: number; mode: "?" | "x" | "no" } | null = null;
    const reset = (card: HTMLElement, animate: boolean) => {
      card.style.transition = animate ? "transform .18s ease-out" : "";
      card.style.transform = "";
      delete card.dataset.swipe;
      if (animate) window.setTimeout(() => (card.style.transition = ""), 200);
    };
    /** Geste abandonné (second doigt, interruption du système) : la carte revient, aucun vote */
    const cancel = () => {
      if (g?.mode === "x") reset(g.card, true);
      g = null;
    };
    const onStart = (e: TouchEvent) => {
      if (g || e.touches.length !== 1) {
        cancel();
        return;
      }
      if (reduce.matches) return;
      const p = e.touches[0];
      // Les bords de l'écran servent au retour arrière du navigateur ; les zones qui défilent en largeur gardent leur geste
      if (p.clientX < EDGE_PX || p.clientX > window.innerWidth - EDGE_PX) return;
      const t = e.target as Element | null;
      if (t?.closest("input, textarea, select, [data-noswipe], .overflow-x-auto")) return;
      const hit = cardAt(t);
      if (hit) g = { ...hit, x: p.clientX, y: p.clientY, dx: 0, mode: "?" };
    };
    const onMove = (e: TouchEvent) => {
      if (!g || g.mode === "no") return;
      if (e.touches.length !== 1) return cancel();
      const p = e.touches[0];
      const dx = p.clientX - g.x;
      const dy = p.clientY - g.y;
      if (g.mode === "?") {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        g.mode = Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "no";
        if (g.mode === "no") return;
      }
      g.dx = dx;
      const shown = Math.max(-120, Math.min(120, dx * 0.6));
      g.card.style.transition = "";
      g.card.style.transform = `translateX(${shown}px)`;
      if (Math.abs(dx) >= SWIPE_PX) g.card.dataset.swipe = dx > 0 ? "plus" : "moins";
      else delete g.card.dataset.swipe;
    };
    const onEnd = (e: TouchEvent) => {
      if (!g) return;
      // Un doigt reste posé : le geste n'est pas fini proprement
      if (e.touches.length) return cancel();
      const { card, id, dx, mode } = g;
      g = null;
      if (mode !== "x") return;
      reset(card, true);
      if (Math.abs(dx) >= SWIPE_PX) vote(id, dx > 0 ? 1 : -1, { announce: true, title: titleOf(card) });
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", cancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", cancel);
    };
  }, []);

  const canUndo = toast !== null && lastOp(toast.id) === toast.n && toast.status !== "error";
  const undo = () => {
    if (!toast || !canUndo) return;
    restore(toast.id, toast.before);
    setToast(null);
  };

  const label = !toast ? "" : toast.after.verdict === 1 ? "Plus comme ça" : toast.after.verdict === -1 ? "Moins comme ça" : "Avis retiré";
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 h-0">
      {toast && (
        <div
          className="pv-toast pointer-events-auto absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-xl border border-line-strong bg-raised px-4 py-2.5 text-sm text-fg shadow-lg shadow-black/40"
          data-status={toast.status}
          onPointerEnter={() => (held.current = true)}
          onPointerLeave={() => (held.current = false)}
          onFocus={() => (held.current = true)}
          onBlur={() => (held.current = false)}
        >
          {toast.status === "error" ? (
            <IconError size={16} className="shrink-0 text-rose-300" />
          ) : toast.after.verdict === 1 ? (
            <IconInteresting size={16} className="shrink-0 fill-fresh/25 text-fresh" />
          ) : (
            <IconNotForMe size={16} className="shrink-0 text-muted" />
          )}
          <span className="min-w-0 flex-1">
            <span className={`font-semibold ${toast.status === "error" ? "text-rose-300" : ""}`}>
              {toast.status === "error" ? `${label} : non enregistré, réessaie` : label}
            </span>
            {toast.title && <span className="block truncate text-xs text-muted">{toast.title}</span>}
          </span>
          {canUndo && (
            <button type="button" onClick={undo} className="min-h-9 shrink-0 rounded-md px-2 text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
              Annuler
            </button>
          )}
        </div>
      )}
    </div>
  );
}
