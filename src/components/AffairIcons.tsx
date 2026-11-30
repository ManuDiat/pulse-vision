import Link from "next/link";
import { IconCase, IconTimeline } from "@/components/Icons";

/**
 * Infobulle maison, sans script : visible au survol et au focus clavier. `side` choisit le côté du texte.
 * Le texte est aussi le nom accessible de l'élément (aria-label posé par l'appelant).
 */
export function Tip({ text, children, side = "top", className = "" }: { text: string; children: React.ReactNode; side?: "top" | "bottom"; className?: string }) {
  return (
    <span className={`group/tip relative inline-flex ${className}`}>
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute left-1/2 z-30 w-max max-w-64 -translate-x-1/2 rounded-md border border-line-strong bg-raised px-2 py-1 text-xs font-normal text-fg opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 motion-reduce:transition-none ${
          side === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5"
        }`}
      >
        {text}
      </span>
    </span>
  );
}

const btn =
  "inline-flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-accent-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none";

/**
 * Les deux gestes sur une affaire, partout pareils (remplacent « Ouvrir l'affaire » et « Voir toute l'affaire dans la loupe ») :
 * - Aperçu : ouvre la carte de la news par-dessus la page (CardPeek repère le lien vers la loupe) ;
 * - Chronologie : va dans la loupe, épisode par épisode (data-no-peek : vraie navigation).
 * `loupe` : lien vers la loupe de la news (/vues?v=loupe&news=…). Sans `peek`, seule la chronologie est montrée.
 */
export function AffairIcons({ loupe, title, peek = true, side = "top" }: { loupe: string; title?: string; peek?: boolean; side?: "top" | "bottom" }) {
  const of = title ? ` : ${title}` : "";
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      {peek && (
        <Tip text="Aperçu de l'affaire" side={side}>
          <Link href={loupe} aria-label={`Aperçu de l'affaire${of}`} className={btn}>
            <IconCase size={16} />
          </Link>
        </Tip>
      )}
      <Tip text="Chronologie dans la loupe" side={side}>
        <Link href={loupe} data-no-peek aria-label={`Chronologie dans la loupe${of}`} className={btn}>
          <IconTimeline size={16} />
        </Link>
      </Tip>
    </span>
  );
}

/** Titre coupé (line-clamp, truncate) : le titre entier s'affiche au survol et au focus clavier */
export function FullTitle({ text, children, className = "" }: { text: string; children: React.ReactNode; className?: string }) {
  return (
    <span className={`group/ft relative block min-w-0 ${className}`}>
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 hidden w-max max-w-72 rounded-lg border border-line-strong bg-raised px-2.5 py-1.5 text-xs/5 font-normal text-fg shadow-[0_12px_30px_rgba(0,0,0,.5)] group-hover/ft:block group-focus-within/ft:block"
      >
        {text}
      </span>
    </span>
  );
}
