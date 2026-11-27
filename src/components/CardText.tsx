"use client";
import { useId, useState } from "react";

type Props = {
  href: string | undefined;
  title: string;
  excerpt: string | null;
  titleFr: string | null;
  summaryFr: string | null;
  /** L'article d'origine est déjà en français : pas de bascule VO / FR */
  originalIsFrench: boolean;
  size?: "lg" | "md" | "sm";
  /** Niveau du titre dans la page (h2 sous une rubrique h1, h3 sous un thème…) */
  as?: "h2" | "h3" | "h4";
  /** Phrase « Pourquoi ça compte » (en français) */
  why?: string | null;
  /** « always » : toujours affichée (une du Briefing) ; « fr » : seulement en lecture française */
  whyMode?: "always" | "fr";
  /** Ligne d'infos sous le titre */
  meta?: React.ReactNode;
  /** Bas de carte (scores, détails, avis) */
  children?: React.ReactNode;
};

const TITLE = {
  lg: "text-3xl/9 md:text-4xl/10 font-bold",
  md: "text-2xl/8 font-semibold",
  sm: "text-xl/7 font-semibold",
};

/** Contrôle segmenté VO | FR : deux radios natifs, navigation aux flèches, sélection visible. */
function LangSwitch({ fr, onChange, label }: { fr: boolean; onChange: (fr: boolean) => void; label: string }) {
  const name = useId();
  const seg = (active: boolean) =>
    `inline-flex min-h-9 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-md px-2.5 text-xs font-semibold tracking-wide transition-colors motion-reduce:transition-none ${
      active ? "bg-accent text-bg" : "text-muted hover:text-fg"
    } peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent`;
  return (
    <fieldset className="inline-flex shrink-0 rounded-lg border border-control/60 bg-bg p-0.5">
      <legend className="sr-only">Langue de lecture : {label}</legend>
      {[
        { value: false, short: "VO", long: "Version originale" },
        { value: true, short: "FR", long: "Français" },
      ].map((o) => (
        <label key={o.short} className="relative">
          <input
            type="radio"
            name={name}
            className="peer sr-only"
            checked={fr === o.value}
            onChange={() => onChange(o.value)}
            aria-label={o.long}
          />
          <span className={seg(fr === o.value)} aria-hidden="true">
            {o.short}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Titre, infos et texte d'un sujet, dans la langue d'origine avec bascule vers le français. */
export function CardText(props: Props) {
  const { href, title, excerpt, titleFr, summaryFr, originalIsFrench, size = "md", as: H = "h2", why, whyMode = "fr", meta, children } = props;
  const [fr, setFr] = useState(false);
  const canSwitch = !originalIsFrench && Boolean(titleFr || summaryFr);
  const french = fr || originalIsFrench;
  const shownTitle = fr ? titleFr || title : title;
  // En VO : l'extrait de la source ; sans extrait (Hacker News, GitHub…), le résumé IA
  const shownText = french ? summaryFr || excerpt : excerpt || summaryFr;
  const isAiText = Boolean(shownText) && shownText === summaryFr;
  const showWhy = Boolean(why) && (whyMode === "always" || french);

  return (
    <div className="flex flex-col">
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <H className={`m-0 min-w-0 font-serif text-pretty ${TITLE[size]}`} lang={fr ? "fr" : undefined}>
          {href ? (
            <a href={href} target="_blank" rel="noreferrer noopener" className="text-fg decoration-accent/60 underline-offset-4 hover:underline">
              {shownTitle}
            </a>
          ) : (
            shownTitle
          )}
        </H>
        {canSwitch && <LangSwitch fr={fr} onChange={setFr} label={title} />}
      </div>
      {meta && <div className="mt-2">{meta}</div>}
      {shownText && (
        <p className="m-0 mt-3 max-w-prose text-base/7 text-body" lang={isAiText ? "fr" : undefined}>
          {isAiText && <span className="mr-2 text-xs font-semibold uppercase tracking-wider text-subtle">Résumé IA</span>}
          {shownText}
        </p>
      )}
      {showWhy && (
        <p className="m-0 mt-2 max-w-prose text-base/7 text-body" lang="fr">
          <span className="font-semibold text-fg">Pourquoi ça compte : </span>
          {why}
        </p>
      )}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
