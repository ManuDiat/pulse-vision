"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { readChoices, writeChoices, STORE_EVENT, type Choice } from "@/components/labo/Quadrant";
import { CardPeek } from "@/app/(app)/vues/CardPeek";
import { IconClose, IconLongRead, IconSort } from "./Icons";
import { ICON_BTN } from "./CardText";

/** Choix du tri rapide, relus quand ils changent (dans cet onglet ou un autre) */
export function useTriChoices(): Record<string, Choice> {
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  useEffect(() => {
    const sync = () => setChoices(readChoices());
    sync();
    window.addEventListener(STORE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(STORE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return choices;
}

/** Retire une news d'une pile du tri (elle ne revient plus dans le tri) */
export const dropFromPile = (id: number) => writeChoices({ ...readChoices(), [id]: { d: "passer", at: Date.now() } });

/**
 * En haut du Fil (demande d'Emmanuel le 1/12) : le bouton « Trier » vers la page Tri rapide, et la pile « À lire »
 * remplie par le tri. Un clic sur un titre ouvre la carte par-dessus (CardPeek) et retire la news de la pile.
 */
export function TriFil() {
  const choices = useTriChoices();
  const [h, setH] = useState<string | null>(null);
  useEffect(() => {
    try {
      setH(localStorage.getItem("pv_tri_h"));
    } catch {
      /* période par défaut */
    }
  }, []);
  const pile = Object.entries(choices)
    .filter(([, v]) => v.d === "lire" && v.t)
    .sort((a, b) => b[1].at - a[1].at)
    .map(([id, v]) => ({ id: Number(id), t: v.t! }));
  return (
    <div className="flex flex-col gap-3">
      <Link
        href={`/tri?go=1${h ? `&h=${h}` : ""}`}
        className="inline-flex min-h-9 w-fit items-center gap-2 rounded-lg border border-line-strong px-3 text-sm text-fg transition-colors hover:border-control motion-reduce:transition-none"
      >
        <IconSort size={16} />
        Trier les news
      </Link>
      {pile.length > 0 && (
        <section aria-label="À lire, depuis le tri rapide" className="rounded-xl border border-line bg-card/60 px-4 py-3">
          <h2 className="m-0 mb-1 inline-flex items-center gap-2 text-sm font-semibold text-fg">
            <IconLongRead size={16} className="text-accent" />À lire, depuis le tri ({pile.length})
          </h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {pile.slice(0, 5).map((n) => (
              <li key={n.id} className="flex items-center gap-2 border-b border-line/60 py-1 last:border-b-0">
                <a href={`/vues?v=loupe&news=${n.id}`} data-peek={n.id} onClick={() => dropFromPile(n.id)} className="min-w-0 flex-1 truncate text-sm text-body hover:text-fg">
                  {n.t}
                </a>
                <button type="button" onClick={() => dropFromPile(n.id)} className={`${ICON_BTN} text-subtle hover:text-fg`} aria-label={`Retirer « ${n.t} » de la pile`}>
                  <IconClose size={14} />
                </button>
              </li>
            ))}
          </ul>
          {pile.length > 5 && (
            <Link href="/tri" className="text-xs text-muted underline-offset-4 hover:text-fg hover:underline">
              + {pile.length - 5} autres sur la page Tri rapide
            </Link>
          )}
        </section>
      )}
      {/* Hors de la pile : la carte ouverte reste affichée même quand la pile se vide */}
      <CardPeek />
    </div>
  );
}
