"use client";
/**
 * Péremption sur le site (choix d'Emmanuel le 1/12/2026) : chaque carte porte sa durée de vie restante (--pv-fade,
 * data-expired, posés par NewsCard). Dans le Fil (mode "hide"), les cartes pâlissent puis les périmées sortent, avec un
 * lien pour les réafficher ; dans le Briefing (mode "fade"), elles pâlissent seulement. Ailleurs, rien ne change.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

export function Peremption({ mode, className, children }: { mode: "hide" | "fade" | "off"; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(0);
  useEffect(() => {
    if (mode !== "hide" || !ref.current) return;
    const el = ref.current;
    const count = () => setGone(el.querySelectorAll("article[data-expired]").length);
    count();
    // Le fil change sans recharger la page (filtres, pages) : on recompte
    const mo = new MutationObserver(count);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [mode]);
  const cls = mode === "off" ? "" : mode === "fade" || shown ? "pv-perime" : "pv-perime pv-perime-hide";
  return (
    <div ref={ref} className={`${className ?? ""} ${cls}`}>
      {children}
      {mode === "hide" && gone > 0 && (
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-expanded={shown}
          className="self-center text-sm text-subtle underline-offset-4 hover:text-fg hover:underline"
        >
          {shown ? "Masquer les news sorties du fil" : `${gone} news sortie${gone > 1 ? "s" : ""} du fil (durée de vie écoulée) : les afficher`}
        </button>
      )}
    </div>
  );
}
