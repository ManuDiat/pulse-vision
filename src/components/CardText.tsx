"use client";
import { useState } from "react";

type Props = {
  href: string | undefined;
  title: string;
  excerpt: string | null;
  titleFr: string | null;
  summaryFr: string | null;
  size?: "lg" | "md" | "sm";
  /** Phrase « Pourquoi ça compte » (en français) */
  why?: string | null;
  /** N'afficher « Pourquoi ça compte » qu'en mode français (le fil reste dans la langue d'origine) */
  whyOnlyInFr?: boolean;
  /** Ligne d'infos sous le titre (badges, catégorie, âge, sources) */
  meta?: React.ReactNode;
  /** Reste de la ligne d'actions, après le bouton de langue */
  children?: React.ReactNode;
};

const TITLE = {
  lg: "text-2xl md:text-3xl font-bold leading-tight",
  md: "text-xl md:text-2xl font-bold leading-snug",
  sm: "text-lg font-semibold leading-snug",
};

/** Titre et texte dans la langue d'origine, avec bascule vers la version française. */
export function CardText({ href, title, excerpt, titleFr, summaryFr, size = "md", why, whyOnlyInFr, meta, children }: Props) {
  const [fr, setFr] = useState(false);
  const hasFr = Boolean(titleFr || summaryFr);
  const showWhy = Boolean(why) && (!whyOnlyInFr || fr);
  const shownTitle = fr ? titleFr || title : title;
  // Sans extrait fourni par la source (Hacker News, GitHub…), on montre le résumé IA
  const shownText = fr ? summaryFr : excerpt || summaryFr;
  const isAiText = fr || (!excerpt && !!summaryFr);

  return (
    <div className="flex flex-col gap-2.5">
      <h2 className={`m-0 font-serif ${TITLE[size]}`}>
        {href ? (
          <a href={href} target="_blank" rel="noreferrer noopener" className="text-fg hover:text-accent-fg">
            {shownTitle}
          </a>
        ) : (
          shownTitle
        )}
      </h2>
      {meta}
      {shownText && (
        <p className="m-0 text-[15px] leading-relaxed text-body">
          {isAiText && <span className="mr-1.5 text-xs font-semibold uppercase tracking-wide text-subtle">Résumé IA</span>}
          {shownText}
        </p>
      )}
      {showWhy && (
        <p className="m-0 text-[15px] leading-relaxed text-body">
          <strong className="font-semibold text-fg">Pourquoi ça compte : </strong>
          {why}
        </p>
      )}
      {(hasFr || children) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-[13px] text-subtle">
          {hasFr && (
            <button
              type="button"
              onClick={() => setFr(!fr)}
              aria-pressed={fr}
              className="min-h-9 font-medium text-accent hover:text-accent-fg"
            >
              {fr ? "Voir l'original" : "Passer en FR"}
            </button>
          )}
          {children}
        </div>
      )}
    </div>
  );
}
