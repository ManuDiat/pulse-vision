"use client";
import { useState } from "react";

type Props = {
  href: string | undefined;
  title: string;
  excerpt: string | null;
  titleFr: string | null;
  summaryFr: string | null;
};

/** Titre et extrait dans la langue d'origine, avec bascule vers la version française. */
export function CardText({ href, title, excerpt, titleFr, summaryFr }: Props) {
  const [fr, setFr] = useState(false);
  const hasFr = Boolean(titleFr || summaryFr);
  const shownTitle = fr ? titleFr || title : title;
  // Sans extrait fourni par la source (Hacker News, GitHub…), on montre le résumé IA
  const shownText = fr ? summaryFr : excerpt || summaryFr;

  return (
    <div>
      <h2 className="text-base font-semibold leading-snug">
        <a href={href} target="_blank" rel="noreferrer noopener" className="hover:text-violet-300">
          {shownTitle}
        </a>
      </h2>
      {shownText && <p className="mt-1.5 text-sm leading-relaxed text-neutral-300">{shownText}</p>}
      {hasFr && (
        <button
          type="button"
          onClick={() => setFr(!fr)}
          aria-pressed={fr}
          className="mt-1.5 text-xs text-violet-300 hover:text-violet-200"
        >
          {fr ? "Voir l'original" : "Passer en FR"}
        </button>
      )}
    </div>
  );
}
