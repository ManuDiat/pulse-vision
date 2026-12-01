"use client";
import { useId, useState, useTransition } from "react";
import { LangFlag } from "./Flags";
import { IconExternal, IconLanguage } from "./Icons";
import { useReadLang } from "./ReadLang";
import { articleText, type ArticleText } from "@/app/article-text";

type Props = {
  href: string | undefined;
  title: string;
  excerpt: string | null;
  titleFr: string | null;
  summaryFr: string | null;
  /** L'article d'origine est déjà en français : pas de bascule VO / FR */
  originalIsFrench: boolean;
  /**
   * Source en langue étrangère (ja, zh, ko, de…) : `title` et `excerpt` sont alors la traduction
   * anglaise, montrée par défaut ; la bascule devient EN | FR, avec le drapeau de la langue d'origine.
   * Le texte d'origine n'est jamais affiché.
   */
  translatedFrom?: string | null;
  /** News dont le texte de l'article est déjà en base : bouton « Lire l'article ici », chargé au clic */
  readId?: number;
  /** Drapeau à montrer (langue traduite, ou fr / en-US / en-GB / en-IN pour une news lue dans sa langue) */
  flag?: string | null;
  size?: "lg" | "md" | "sm";
  /** Niveau du titre dans la page (h2 sous une rubrique h1, h3 sous un thème…) */
  as?: "h2" | "h3" | "h4";
  /** Phrase « Pourquoi ça compte » (en français) */
  why?: string | null;
  /** « always » : toujours affichée (une du Briefing) ; « fr » : seulement en lecture française */
  whyMode?: "always" | "fr";
  /** Version longue en français, lisible sur place (le lien vers la source reste) */
  longFr?: string | null;
  /** Carte compacte : une phrase d'aperçu, le reste derrière « Lire la suite » */
  compact?: boolean;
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

/** Première phrase d'un texte, pour l'aperçu des cartes compactes. */
function firstSentence(text: string, max = 200): string {
  const m = text.match(/^.{30,}?[.!?](\s|$)/);
  const s = (m ? m[0] : text).trim();
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s;
}

/** Contrôle segmenté VO | FR : deux radios natifs, navigation aux flèches, sélection visible. */
function LangSwitch({
  fr,
  onChange,
  label,
  english,
}: {
  fr: boolean;
  onChange: (fr: boolean) => void;
  label: string;
  english?: boolean;
}) {
  const name = useId();
  const seg = (active: boolean) =>
    `inline-flex min-h-9 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-md px-2.5 text-xs font-semibold tracking-wide transition-colors motion-reduce:transition-none ${
      active ? "bg-accent text-bg" : "text-muted hover:text-fg"
    } peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent`;
  return (
    <fieldset
      data-ev-lang
      className="m-0 inline-flex shrink-0 items-center rounded-lg border border-control/60 bg-bg p-0.5"
    >
      <legend className="sr-only">Langue de lecture : {label}</legend>
      <IconLanguage size={16} className="mx-1.5 text-muted" />
      {[
        english
          ? { value: false, short: "EN", long: "Traduction anglaise" }
          : { value: false, short: "VO", long: "Version originale" },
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
  const {
    href,
    title,
    excerpt,
    titleFr,
    summaryFr,
    originalIsFrench,
    translatedFrom,
    flag: flagCode,
    readId,
    size = "md",
    as: H = "h2",
    why,
    whyMode = "fr",
    longFr,
    compact,
    meta,
    children,
  } = props;
  // Langue de lecture globale (menu) par défaut ; la bascule de la carte la change pour cette carte seulement
  const global = useReadLang();
  const [override, setFr] = useState<boolean | null>(null);
  const fr = override ?? global === "fr";
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  // Texte de l'article déjà lu par la collecte (anglais ou français), chargé au premier « Lire la suite »
  const canRead = Boolean(readId) && !translatedFrom;
  const [article, setArticle] = useState<ArticleText | null>(null);
  const [loading, startLoading] = useTransition();
  const articleId = useId();
  const textId = useId();
  const longId = useId();
  const longMinutes = longFr
    ? Math.max(1, Math.round(longFr.split(/\s+/).length / 220))
    : 0;
  const canSwitch = !originalIsFrench && Boolean(titleFr || summaryFr);
  const french = fr || originalIsFrench;
  const showsFrTitle = fr && Boolean(titleFr);
  const shownTitle = showsFrTitle ? titleFr! : title;
  // En VO : l'extrait de la source ; sans extrait (Hacker News, GitHub…), le résumé IA
  const shownText = french ? summaryFr || excerpt : excerpt || summaryFr;
  const isAiText =
    Boolean(shownText) && (shownText === summaryFr || Boolean(translatedFrom));
  const textLang =
    (french && isAiText) || originalIsFrench
      ? "fr"
      : translatedFrom
        ? "en"
        : undefined;
  // « Pourquoi ça compte » n'existe qu'en français (le traduire coûterait de la notation) : en VO il reste
  // affiché, marqué « en français », comme la version longue (choix proposé le 1er décembre)
  void whyMode;
  const showWhy = Boolean(why);
  const frTag = french ? null : (
    <span
      className="mr-1.5 rounded border border-line-strong px-1 py-px align-[1px] text-[10px] font-semibold uppercase tracking-wider text-subtle"
      title="Rédigé en français par l'IA"
    >
      FR
    </span>
  );
  // Aperçu : la première phrase ; « Lire la suite » ouvre le texte complet et le « Pourquoi ça compte »
  const preview = compact && shownText ? firstSentence(shownText) : shownText;
  // « Lire la suite » ouvre tout : résumé, « Pourquoi ça compte », texte de l'article s'il est lisible ici,
  // sinon les liens vers la source et vers une archive (articles payants)
  const hasMore =
    (Boolean(compact) && ((shownText && preview !== shownText) || showWhy)) ||
    canRead ||
    Boolean(href);
  const expanded = !compact || open;
  const articleOk = open && article?.status === "ok";
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && canRead && (!article || article.status === "error"))
      startLoading(async () =>
        setArticle(
          await articleText(readId!).catch(
            () => ({ status: "error" }) as const,
          ),
        ),
      );
  };
  const flagLang = translatedFrom ?? flagCode;
  const flag = flagLang ? <LangFlag lang={flagLang} /> : null;
  const switcher =
    canSwitch || flag ? (
      <div className="flex items-center gap-2">
        {flag}
        {canSwitch && (
          <LangSwitch
            fr={fr}
            onChange={setFr}
            label={title}
            english={Boolean(translatedFrom)}
          />
        )}
      </div>
    ) : null;

  return (
    <div className="flex flex-col">
      <div className="flex items-start justify-between gap-6">
        <H
          className={`m-0 min-w-0 font-serif text-pretty ${TITLE[size]}`}
          lang={
            showsFrTitle || originalIsFrench
              ? "fr"
              : translatedFrom
                ? "en"
                : undefined
          }
        >
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              className="group/t text-fg decoration-accent/60 underline-offset-4 hover:underline"
            >
              {shownTitle}
              <IconExternal
                size={14}
                className="ml-1.5 inline-block -translate-y-px align-baseline text-subtle group-hover/t:text-accent"
              />
              <span className="sr-only"> (nouvel onglet)</span>
            </a>
          ) : (
            shownTitle
          )}
        </H>
        {switcher && <div className="hidden sm:block">{switcher}</div>}
      </div>
      {(meta || switcher) && (
        <div className="mt-2 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="min-w-0">{meta}</div>
          {/* Sur téléphone, VO | FR a sa propre rangée sous le titre, pour ne pas chevaucher la ligne d'infos */}
          {switcher && <div className="order-first sm:hidden">{switcher}</div>}
        </div>
      )}
      {/* Une fois l'article ouvert, son début remplace l'extrait (même texte) ; un résumé IA reste */}
      {preview && !(articleOk && !isAiText) && (
        <p
          id={textId}
          className="m-0 mt-3 max-w-prose text-base/7 text-body"
          lang={textLang}
        >
          {isAiText && (
            <span className="mr-2 text-xs font-semibold uppercase tracking-wider text-subtle">
              Résumé IA
            </span>
          )}
          {expanded ? shownText : preview}
        </p>
      )}
      {showWhy && expanded && (
        <p className="m-0 mt-2 max-w-prose text-base/7 text-body" lang="fr">
          {frTag}
          <span className="font-semibold text-fg">Pourquoi ça compte : </span>
          {why}
        </p>
      )}
      {open &&
        (canRead ? (
          <ArticlePanel
            id={articleId}
            res={article}
            pending={loading}
            href={href}
          />
        ) : (
          href && <SourceLinks id={articleId} href={href} />
        ))}
      {hasMore && (
        <button
          type="button"
          onClick={toggle}
          data-ev={canRead ? "open_article_text" : "expand"}
          aria-expanded={open}
          aria-controls={open ? articleId : textId}
          className="mt-1 inline-flex min-h-9 w-fit items-center gap-1 text-sm text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent"
        >
          {open ? "Réduire" : "Lire la suite"}
        </button>
      )}
      {longFr && (
        <>
          <button
            type="button"
            onClick={() => setLong(!long)}
            data-ev="open_long_fr"
            aria-expanded={long}
            aria-controls={long ? longId : undefined}
            className="mt-1 inline-flex min-h-9 w-fit items-center gap-1 text-sm text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent"
          >
            {!long && frTag}
            {long
              ? "Fermer la version longue"
              : `Version longue (${longMinutes} min)`}
          </button>
          {long && (
            <div
              id={longId}
              lang="fr"
              className="mt-2 flex max-w-prose flex-col gap-3 border-l-2 border-accent/40 pl-4 text-base/7 text-body"
            >
              <span className="text-xs font-semibold uppercase tracking-wider text-subtle">
                Version longue rédigée par l&apos;IA d&apos;après l&apos;article
              </span>
              {longFr
                .split(/\n\s*\n/)
                .map((p) => p.trim())
                .filter(Boolean)
                .map((p, i) => (
                  <p key={i} className="m-0">
                    {p}
                  </p>
                ))}
              {href && (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="w-fit text-sm text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent"
                >
                  Lire l&apos;article d&apos;origine
                  <span className="sr-only"> (nouvel onglet)</span>
                </a>
              )}
            </div>
          )}
        </>
      )}
      {children && <div className={hasMore ? "mt-2" : "mt-4"}>{children}</div>}
    </div>
  );
}

/**
 * Texte de l'article sous « Lire la suite » : celui que la collecte a déjà lu, dans sa langue d'origine
 * (anglais ou français), sans menus ni mur payant. Aucun appel IA. Sans texte utilisable, rien de plus
 * que l'extrait et le lien vers la source.
 */
function ArticlePanel({
  id,
  res,
  pending,
  href,
}: {
  id: string;
  res: ArticleText | null;
  pending: boolean;
  href: string | undefined;
}) {
  if (pending || !res)
    return (
      <span id={id} aria-busy="true" className="mt-3 text-sm text-muted">
        Chargement de l&apos;article…
      </span>
    );
  if (res.status === "error")
    return (
      <span id={id} className="mt-3 text-sm text-muted">
        Le texte de l&apos;article n&apos;a pas pu être chargé. Réduis puis
        rouvre pour réessayer.
      </span>
    );
  if (res.status === "none")
    return href ? (
      <SourceLinks
        id={id}
        href={href}
        note="Le texte complet n'est pas lisible ici (article payant ou page illisible)."
      />
    ) : null;
  const words = res.paragraphs.join(" ").split(/\s+/).length;
  return (
    <div
      id={id}
      className="mt-3 flex max-w-prose flex-col gap-3 border-l-2 border-line-strong pl-4 text-base/7 text-body"
    >
      <span className="text-xs font-semibold uppercase tracking-wider text-subtle">
        Article{res.source ? ` · ${res.source}` : ""} ·{" "}
        {Math.max(1, Math.round(words / 220))} min
      </span>
      {res.paragraphs.map((p, i) => (
        <p key={i} className="m-0 [overflow-wrap:anywhere]">
          {p}
        </p>
      ))}
      {(res.url || href) && <SourceLinks href={(res.url ?? href)!} />}
    </div>
  );
}

const LINK =
  "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";

/**
 * Liens vers l'article : la source, et sa dernière copie sur archive.ph (choix d'Emmanuel, 1er décembre),
 * pour un article payant. Ouverts dans un nouvel onglet ; le site ne va rien chercher dans l'archive.
 */
function SourceLinks({
  id,
  href,
  note,
}: {
  id?: string;
  href: string;
  note?: string;
}) {
  return (
    <p
      id={id}
      className="m-0 mt-3 flex max-w-prose flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted"
    >
      {note && <span className="w-full">{note}</span>}
      <a href={href} target="_blank" rel="noreferrer noopener" className={LINK}>
        Lire sur le site de la source
        <span className="sr-only"> (nouvel onglet)</span>
      </a>
      <span aria-hidden="true">·</span>
      <a
        href={`https://archive.ph/newest/${href}`}
        target="_blank"
        rel="noreferrer noopener"
        className={LINK}
      >
        Ouvrir dans une archive
        <span className="sr-only"> (archive.ph, nouvel onglet)</span>
      </a>
    </p>
  );
}
