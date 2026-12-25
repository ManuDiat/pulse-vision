"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconClose, IconTimeline } from "@/components/Icons";
import { Tip } from "@/components/AffairIcons";
import { NewsCard } from "@/components/NewsCard";
import { peekCard, type PeekResult } from "./peek";

/**
 * Dans les vues, un clic sur une news ouvre la carte complète du site (la même que dans le Fil et le Briefing)
 * par-dessus la vue, sans changer de page. Repère les liens vers la loupe d'une news (?v=loupe&news=<id>)
 * et les liens marqués data-peek="<id>". Ctrl/Cmd/Maj-clic ou clic du milieu gardent le lien d'origine.
 */
export function CardPeek() {
  const dialog = useRef<HTMLDialogElement>(null);
  const asked = useRef(0);
  const [state, setState] = useState<{ id: number; loupe: string; result: PeekResult | null } | null>(null);

  const load = useCallback((id: number, loupe: string) => {
    const n = ++asked.current;
    setState({ id, loupe, result: null });
    peekCard(id)
      .then((result) => {
        if (n === asked.current) setState((s) => (s ? { ...s, result } : s));
      })
      .catch(() => {
        if (n === asked.current) setState((s) => (s ? { ...s, result: { status: "error" } } : s));
      });
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | SVGAElement | null;
      if (!a || a.closest("[data-no-peek]")) return;
      let id: number | null = null;
      let loupe: string;
      const here = new URL(window.location.href);
      if (a.dataset.peek) {
        id = Number(a.dataset.peek);
        const u = new URL("/vues", here);
        u.searchParams.set("v", "loupe");
        for (const k of ["periode", "theme", "suivi", "acteur"]) {
          const val = here.searchParams.get(k);
          if (val) u.searchParams.set(k, val);
        }
        u.searchParams.set("news", String(id));
        loupe = u.pathname + u.search;
      } else {
        // getAttribute : dans un SVG (carte en ronds), a.href n'est pas un texte
        const u = new URL(a.getAttribute("href")!, here);
        if (u.origin !== here.origin || u.pathname !== "/vues" || u.searchParams.get("v") !== "loupe") return;
        id = Number(u.searchParams.get("news"));
        loupe = u.pathname + u.search;
      }
      if (!Number.isInteger(id) || id <= 0) return;
      e.preventDefault();
      if (!dialog.current?.open) dialog.current?.showModal();
      load(id, loupe);
    };
    // Phase de capture : passe avant les liens Next, qui ne naviguent plus quand le clic est déjà pris
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [load]);

  const close = () => dialog.current?.close();

  return (
    <dialog
      ref={dialog}
      data-no-peek
      aria-label="Carte de la news"
      onClose={() => {
        asked.current++;
        setState(null);
      }}
      onClick={(e) => {
        // Clic sur le fond sombre : fermer
        if (e.target === dialog.current) close();
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-xl border border-line-strong bg-bg p-0 text-fg backdrop:bg-black/70"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-bg px-4 py-2 sm:px-6">
        {state ? (
          <Tip text="Chronologie dans la loupe" side="bottom">
            <a href={state.loupe} aria-label="Chronologie de l'affaire dans la loupe" className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-accent-fg">
              <IconTimeline size={18} />
            </a>
          </Tip>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={close}
          aria-label="Fermer"
          className="inline-flex size-10 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-fg"
        >
          <IconClose size={18} />
        </button>
      </div>
      <div className="px-4 sm:px-6 [&_article]:border-b-0">
        {state && !state.result && <p className="m-0 py-10 text-center text-sm text-subtle">Chargement de la carte…</p>}
        {state?.result?.status === "missing" && (
          <p className="m-0 py-10 text-center text-sm text-subtle">
            Cette news n&apos;est plus affichée (écartée ou retirée).{" "}
            <a href={state.loupe} className="text-accent-fg underline">
              Ouvrir la loupe
            </a>
          </p>
        )}
        {state?.result?.status === "error" && (
          <p role="alert" className="m-0 py-10 text-center text-sm text-subtle">
            La carte n&apos;a pas pu être chargée.{" "}
            <button type="button" onClick={() => load(state.id, state.loupe)} className="text-accent-fg underline">
              Réessayer
            </button>
          </p>
        )}
        {state?.result?.status === "ok" && (
          <NewsCard
            c={state.result.c}
            categoryName={state.result.categoryName ?? undefined}
            topics={new Map(state.result.topics.map((t) => [t.id, t]))}
          />
        )}
      </div>
    </dialog>
  );
}
