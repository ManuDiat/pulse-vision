"use client";
/**
 * Carte adaptative, sur tout le site (choix d'Emmanuel le 1/12/2026, après le labo) : une seule carte à trois crans.
 * Chaque cran a son propre contenu (demande d'Emmanuel le 1/12) : Résumé = le résumé ; Contexte = tout le reste (Pourquoi
 * ça compte, ce qui a changé depuis ta lecture, scores, sources) ; Lecture = le texte (version longue et sommaire, sinon
 * l'article lisible ici). Titre, infos, confiance et durée de vie restent visibles à tous les crans.
 * Le cran choisi est retenu par news sur l'appareil. Rien n'est généré ici : aucune IA.
 * Le suivi des goûts lit les crans comme l'ancienne carte : Contexte = « expand », Lecture = « open_long_fr ».
 */
import { Fragment, useCallback, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArticlePanel, ICON_BTN, LangSwitch } from "./CardText";
import { FeedbackButtons } from "./FeedbackButtons";
import Link from "next/link";
import { spaceFlags } from "@/lib/script";
import { IconArchive, IconClock, IconClose, IconExternal, IconInfo, IconKeyDate, IconLongRead, IconSources, IconTimeline } from "./Icons";
import { useReadLang } from "./ReadLang";
import { articleText, type ArticleText } from "@/app/article-text";
import { recordRead } from "@/app/labo-read";
import type { CardMemory, LongHead } from "./NewsCard";

type Lv = 1 | 2 | 3;

/** Confiance et durée de vie, calculées à l'affichage côté serveur (pas d'écart d'heure entre serveur et navigateur) */
export type CardSignals = {
  stamp: "Officiel" | "Rapporté" | "Rumeur";
  trustLine: string;
  spectre: { o: number; p: number; a: number; x: number };
  lifeText: string;
  lifeRatio: number;
  /** Durée de vie écoulée (la news sort du Fil) */
  expired: boolean;
  lifeTitle: string;
  /** « hier à 21:10 » : moment de la dernière lecture, si la news a changé depuis */
  readWhen: string | null;
};

type Props = {
  id: number;
  size: "lg" | "md";
  as: "h2" | "h3";
  href: string | undefined;
  title: string;
  excerpt: string | null;
  titleFr: string | null;
  summaryFr: string | null;
  originalIsFrench: boolean;
  translatedFrom: string | null;
  readId?: number;
  why: string | null;
  longFr: string | null;
  longHeads: LongHead[] | null;
  memory: CardMemory | null;
  verdict: number | null;
  verdictReason: string | null;
  signals: CardSignals;
  meta: ReactNode;
  /** Chronologie des sources (cran Contexte) */
  sources: ReactNode;
  /** Note sous les avis (news écartée par l'IA) */
  note?: ReactNode;
  /** Ce qui suit la carte (autres épisodes de l'affaire…) */
  children?: ReactNode;
  /** Carte ouverte par-dessus la page (clic sur le titre) : titre simple, bouton Fermer */
  onClose?: () => void;
};

/* ---------- Cran retenu par news, sur l'appareil ---------- */
const LV_KEY = "pv_cran";
const LV_MAX = 600;
function storedLv(id: number): Lv | null {
  try {
    const v = (JSON.parse(localStorage.getItem(LV_KEY) ?? "{}") as Record<string, number>)[id];
    return v === 1 || v === 2 || v === 3 ? v : null;
  } catch {
    return null;
  }
}
function storeLv(id: number, lv: Lv) {
  try {
    const m = JSON.parse(localStorage.getItem(LV_KEY) ?? "{}") as Record<string, number>;
    m[id] = lv;
    const keys = Object.keys(m);
    // Clés numériques rangées par id croissant : les plus anciennes news sortent d'abord
    for (const k of keys.slice(0, Math.max(0, keys.length - LV_MAX))) delete m[k];
    localStorage.setItem(LV_KEY, JSON.stringify(m));
  } catch {
    /* stockage indisponible : le cran ne dure que le temps de la page */
  }
}

/** Une carte ouverte au cran Contexte ou Lecture compte comme lue (choix d'Emmanuel le 1/12) après ce délai */
const READ_AFTER_MS = 3000;

const TITLE = { lg: "text-3xl/9 md:text-4xl/10 font-bold", md: "text-2xl/8 font-semibold" };
const paras = (t: string | null) =>
  (t ?? "")
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
const minutes = (t: string) => Math.max(1, Math.round(t.split(/\s+/).length / 220));
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

const STAMP = {
  Officiel: "border-fresh text-fresh",
  Rapporté: "border-line-strong text-fg",
  Rumeur: "border-dashed border-accent text-accent",
} as const;

export function CarteSite(props: Props) {
  const { id, size, as: H, href, originalIsFrench, translatedFrom, readId, why, longFr, longHeads, memory, signals } = props;
  const [title, excerpt, titleFr, summaryFr] = [spaceFlags(props.title), spaceFlags(props.excerpt), spaceFlags(props.titleFr), spaceFlags(props.summaryFr)];
  const uid = useId();
  // Langue de lecture globale (menu) par défaut ; la bascule de la carte la change pour cette carte seulement
  const global = useReadLang();
  const [override, setFr] = useState<boolean | null>(null);
  const fr = override ?? global === "fr";
  const canSwitch = !originalIsFrench && Boolean(titleFr || summaryFr);
  const french = fr || originalIsFrench;
  const showsFrTitle = fr && Boolean(titleFr);
  const shownTitle = showsFrTitle ? titleFr! : title;
  // En anglais : l'extrait de la source ; sans extrait (Hacker News, GitHub…), le résumé IA
  const shownText = french ? summaryFr || excerpt : excerpt || summaryFr;
  const isAiText = Boolean(shownText) && (shownText === summaryFr || Boolean(translatedFrom));
  const textLang = (french && isAiText) || originalIsFrench ? "fr" : translatedFrom ? "en" : undefined;
  const switcher = canSwitch ? <LangSwitch fr={fr} onChange={setFr} label={title} english={Boolean(translatedFrom)} /> : null;

  const longText = longFr?.trim() || null;
  // Article déjà lu par la collecte, lisible ici (jamais pour une langue étrangère)
  const canRead = Boolean(readId) && !translatedFrom;
  // Lecture : la version longue, à défaut l'article lisible ici
  const canLecture = Boolean(longText) || canRead;
  const inPanel = Boolean(props.onClose);
  // Chaque cran a son propre contenu (demande d'Emmanuel le 1/12) : on part du Résumé, sauf cran retenu sur l'appareil ;
  // ouverte par-dessus, la carte part toujours du Résumé
  const [lv, setLvState] = useState<Lv>(1);
  useEffect(() => {
    const s = storedLv(id);
    // La carte ouverte par-dessus démarre toujours au Résumé (demande d'Emmanuel)
    if (s && !inPanel) setLvState(s === 3 && !canLecture ? 2 : s);
  }, [id, canLecture, inPanel]);
  // Ouverture par-dessus (demande d'Emmanuel le 1/12) : un clic sur le titre
  const [open, setOpen] = useState(false);
  const closePanel = useCallback(() => setOpen(false), []);
  const setLv = (v: Lv) => {
    setLvState(v);
    storeLv(id, v);
  };

  // Mémoire figée à l'affichage : la lecture enregistrée pendant qu'on lit ne doit pas effacer l'encart
  const [mem] = useState(memory);
  const recorded = useRef(false);
  useEffect(() => {
    if (lv < 2 || recorded.current) return;
    const tm = setTimeout(() => {
      recorded.current = true;
      void recordRead(id).catch(() => {});
    }, READ_AFTER_MS);
    return () => clearTimeout(tm);
  }, [lv, id]);

  // Texte de l'article, chargé à la demande ; au cran Lecture sans version longue, il s'ouvre tout seul
  const [article, setArticle] = useState<ArticleText | null>(null);
  const [showArticle, setShowArticle] = useState(false);
  const [loading, startLoading] = useTransition();
  const articleId = useId();
  const load = () => {
    if (!article || article.status === "error") startLoading(async () => setArticle(await articleText(readId!).catch(() => ({ status: "error" }) as const)));
  };
  const toggleArticle = () => {
    const next = !showArticle;
    setShowArticle(next);
    if (next) load();
  };
  useEffect(() => {
    if (lv === 3 && !longText && canRead && !showArticle) {
      setShowArticle(true);
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lv, longText, canRead]);
  const sourceUrl = (article?.status === "ok" && article.url) || href;

  const long = paras(longText);
  const heads = (longHeads ?? []).filter((h) => h.at > 0 && h.at < long.length);
  const headAt = new Map(heads.map((h) => [h.at, h.t]));
  const sp = signals.spectre;
  const spTotal = sp.o + sp.p + sp.a + sp.x;

  const cran = (v: Lv, label: string, extra?: ReactNode) => {
    const off = v === 3 && !canLecture;
    const active = lv === v;
    return (
      <button
        type="button"
        disabled={off}
        onClick={() => setLv(v)}
        // Le suivi des goûts compte l'ouverture du Contexte et de la Lecture (un bouton déjà ouvert ne compte pas)
        data-ev={v === 2 ? "expand" : v === 3 ? (longText ? "open_long_fr" : "open_article_text") : undefined}
        aria-expanded={v === 1 ? undefined : lv === v}
        aria-pressed={active}
        title={off ? "Ni version longue ni article lisible ici pour cette news" : undefined}
        className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors motion-reduce:transition-none ${
          active ? "bg-accent font-semibold text-bg" : off ? "cursor-not-allowed text-subtle/60" : "text-muted hover:text-fg"
        }`}
      >
        {label}
        {extra}
      </button>
    );
  };

  // Archive (article payant) : aux crans Contexte et Lecture ; la source a son bouton dans la rangée des crans
  const links = sourceUrl ? (
    <div className="-ml-2 flex flex-wrap items-center gap-1">
      <a
        href={`https://archive.ph/newest/${sourceUrl}`}
        target="_blank"
        rel="noreferrer noopener"
        className={`${ICON_BTN} px-2 text-muted hover:bg-raised hover:text-fg`}
        title="Ouvrir dans une archive (utile pour un article payant)"
      >
        <IconArchive size={16} className="shrink-0" />
        Archive
      </a>
    </div>
  ) : null;

  return (
    <div className="flex flex-col">
      {open && (
        <CartePanel id={id} onClose={closePanel}>
          <CarteSite {...props} onClose={closePanel} />
        </CartePanel>
      )}
      {mem && signals.readWhen && (
        <button
          type="button"
          onClick={() => setLv(2)}
          title="Voir ce qui a changé (cran Contexte)"
          className="mb-1.5 inline-flex items-center gap-1.5 self-start text-left text-sm font-semibold text-fresh underline-offset-4 hover:underline"
        >
          <IconTimeline size={14} />
          Depuis ta lecture · {signals.readWhen} · voir ce qui a changé
        </button>
      )}
      <div className="flex items-start justify-between gap-6">
        <H className={`m-0 min-w-0 font-serif text-pretty ${TITLE[size]}`} lang={showsFrTitle || originalIsFrench ? "fr" : translatedFrom ? "en" : undefined}>
          {inPanel ? (
            shownTitle
          ) : (
            <button
              type="button"
              onClick={() => setOpen(true)}
              data-ev="expand"
              aria-expanded={open}
              aria-haspopup="dialog"
              title="Ouvrir la carte par-dessus la page"
              className="text-left text-fg decoration-accent/60 underline-offset-4 hover:underline"
            >
              {shownTitle}
            </button>
          )}
        </H>
        {switcher && <div className="hidden shrink-0 sm:block">{switcher}</div>}
      </div>
      <div className="mt-2 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0">{props.meta}</div>
        {/* Sur téléphone, Anglais | Français a sa propre rangée sous le titre */}
        {switcher && <div className="order-first sm:hidden">{switcher}</div>}
      </div>

      {/* Crans, puis en un coup d'œil la confiance et la durée de vie ; le contenu du cran choisi vient dessous */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div role="group" aria-label="Niveau de lecture" className="inline-flex items-center rounded-lg border border-control/60 bg-bg p-0.5">
          {cran(1, "Résumé")}
          {cran(2, "Contexte")}
          {cran(3, "Lecture", longText ? <small className={`text-xs ${lv === 3 ? "text-bg/80" : "text-subtle"}`}>{minutes(longText)} min</small> : null)}
        </div>
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="-mx-1 inline-flex min-h-9 items-center gap-1.5 rounded-md px-1 text-sm text-muted hover:text-fg"
            title="Lire sur le site de la source (nouvel onglet)"
          >
            <IconExternal size={15} className="shrink-0" />
            Source
          </a>
        )}
        <span className="inline-flex items-center gap-2" title={signals.trustLine}>
          <span className={`inline-flex items-center gap-1.5 rounded-md border-[1.5px] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${STAMP[signals.stamp]}`}>
            <IconSources size={13} />
            {signals.stamp}
          </span>
          {spTotal > 0 && (
            <span className="flex h-2 w-20 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
              {sp.o > 0 && <i className="block h-full bg-fresh" style={{ flex: sp.o }} />}
              {sp.p > 0 && <i className="block h-full bg-fg/80" style={{ flex: sp.p }} />}
              {sp.a > 0 && <i className="block h-full bg-control" style={{ flex: sp.a }} />}
              {sp.x > 0 && <i className="block h-full bg-accent" style={{ flex: Math.sqrt(sp.x) }} />}
            </span>
          )}
        </span>
        <span className="inline-flex items-center gap-2 text-sm text-muted" title={signals.lifeTitle}>
          <IconClock size={14} className="text-subtle" />
          {signals.lifeText}
          <span className="h-1 w-12 overflow-hidden rounded-full bg-line-strong" aria-hidden="true">
            <span className="block h-full rounded-full bg-muted" style={{ width: `${Math.round(signals.lifeRatio * 100)}%` }} />
          </span>
        </span>
      </div>

      {/* Résumé : le résumé seul */}
      {lv === 1 &&
        (shownText ? (
          <p className="m-0 mt-3 max-w-prose text-base/7 text-body" lang={textLang}>
            {isAiText && <span className="mr-2 text-xs font-semibold uppercase tracking-wider text-subtle">Résumé IA</span>}
            {shownText}
          </p>
        ) : (
          <p className="m-0 mt-3 text-sm text-subtle">Résumé en préparation au prochain tri.</p>
        ))}

      {/* Contexte : tout ce qui entoure la news, sans le résumé ni le texte */}
      {lv === 2 && (
        <div className="mt-4 flex max-w-prose flex-col gap-3">
          {why && (
            <div className="rounded-xl border border-line-strong bg-raised/50 px-4 py-3" lang="fr">
              <h4 className="m-0 mb-1 inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
                <IconInfo size={14} className="text-accent" />
                Pourquoi ça compte
              </h4>
              <p className="m-0 text-base/7 text-body">{why}</p>
            </div>
          )}
          {mem && (
            <div className="rounded-xl border border-fresh/40 bg-fresh-soft/40 px-4 py-3">
              <h4 className="m-0 mb-1 inline-flex items-center gap-1.5 text-sm font-semibold text-fresh">
                <IconTimeline size={14} />
                Ce qui a changé depuis ta lecture
              </h4>
              {mem.added.length > 0 && (
                <p className="m-0 text-base/7 text-body">
                  {mem.added.map((x, i) => (
                    <ins key={i} className="rounded-sm bg-fresh/15 px-0.5 text-fg no-underline">
                      {x}{" "}
                    </ins>
                  ))}
                </p>
              )}
              <p className="m-0 mt-1 text-sm text-subtle">
                {[
                  mem.newSources.length > 0 &&
                    `${plural(mem.newSources.length, "source ajoutée", "sources ajoutées")} (${mem.newSources.slice(0, 3).join(", ")}${mem.newSources.length > 3 ? "…" : ""})`,
                  mem.popTo !== mem.popFrom && `popularité ${mem.popFrom} → ${mem.popTo}`,
                  mem.longChanged && "version longue mise à jour",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          )}
          <p className="m-0 text-sm text-subtle">{signals.trustLine}</p>
          {links}
          {props.sources}
        </div>
      )}

      {/* Lecture : le texte seul (version longue et son sommaire, sinon l'article lisible ici) */}
      {lv === 3 && (
        <div className="mt-4 flex max-w-prose flex-col gap-3">
          {long.length > 0 && (
            <section lang="fr" aria-label="Version longue" className="flex flex-col gap-3 border-l-2 border-accent/40 pl-4 text-base/7 text-body">
              <span className="text-xs font-semibold uppercase tracking-wider text-subtle">
                Version longue rédigée par l&apos;IA d&apos;après l&apos;article · {minutes(longText!)} min
              </span>
              {heads.length > 1 && (
                <nav aria-label="Sommaire" className="rounded-xl border border-line px-4 py-2.5">
                  <ol className="m-0 grid list-decimal gap-1 pl-5 text-sm text-subtle">
                    {heads.map((h) => (
                      <li key={h.at}>
                        <button
                          type="button"
                          className="text-left text-body underline-offset-4 hover:text-fg hover:underline"
                          onClick={() => document.getElementById(`${uid}-h${h.at}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                        >
                          {h.t}
                        </button>
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              {long.map((p, i) => {
                const h = headAt.get(i);
                return (
                  <Fragment key={i}>
                    {h && (
                      <h5 id={`${uid}-h${i}`} className="m-0 mt-2 scroll-mt-20 text-base font-semibold text-fg">
                        {h}
                      </h5>
                    )}
                    <p className="m-0">{p}</p>
                  </Fragment>
                );
              })}
            </section>
          )}
          {canRead && longText && (
            <div className="-ml-2">
              <button
                type="button"
                onClick={toggleArticle}
                data-ev="open_article_text"
                aria-expanded={showArticle}
                aria-controls={articleId}
                className={`${ICON_BTN} px-2 font-medium ${showArticle ? "bg-raised text-fg" : "text-accent hover:bg-accent/10"}`}
              >
                <IconLongRead size={16} className="shrink-0" />
                {showArticle ? "Fermer l'article d'origine" : "Lire aussi l'article d'origine ici"}
              </button>
            </div>
          )}
          {showArticle && canRead && <ArticlePanel id={articleId} res={article} pending={loading} />}
          {links}
        </div>
      )}

      <div className="mt-4 flex flex-col gap-2">
        <FeedbackButtons clusterId={id} verdict={props.verdict} reason={props.verdictReason}>
          <Link
            href={`/frise?ajout=${id}#ajout`}
            data-ev="date_cle"
            title="Garder cette news dans la frise des dates clés"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-sm text-muted transition-colors hover:border-control hover:text-fg motion-reduce:transition-none"
          >
            <IconKeyDate size={16} />
            Date clé
          </Link>
        </FeedbackButtons>
        {props.note}
      </div>
      {props.children && !inPanel && <div className="mt-2">{props.children}</div>}
    </div>
  );
}

/** Fenêtre par-dessus la page : panneau à droite sur ordinateur, plein écran sur téléphone ; Échap ou le fond la ferment */
/** Place de la carte ouverte, à l'essai (Emmanuel hésite, 1/12) : au centre ou à droite, retenue sur l'appareil */
type Place = "centre" | "droite";
const PLACE_KEY = "pv_panneau";

function CartePanel({ id, onClose, children }: { id: number; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlaceState] = useState<Place>("droite");
  useEffect(() => {
    try {
      if (localStorage.getItem(PLACE_KEY) === "centre") setPlaceState("centre");
    } catch {
      /* stockage indisponible : à droite */
    }
  }, []);
  const setPlace = (p: Place) => {
    setPlaceState(p);
    try {
      localStorage.setItem(PLACE_KEY, p);
    } catch {
      /* choix non retenu */
    }
  };
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const back = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey, true);
      back?.focus?.();
    };
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[90]" role="presentation">
      <div className="absolute inset-0 bg-black/55" onClick={onClose} aria-hidden="true" />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Carte de la news"
        // data-cid : les crans et avis du panneau comptent pour le suivi des goûts comme sur la carte
        data-cid={id}
        className={`absolute inset-0 w-full overflow-y-auto bg-card px-5 py-4 shadow-2xl sm:px-7 ${
          place === "centre"
            ? "sm:inset-auto sm:left-1/2 sm:top-[4vh] sm:max-h-[92vh] sm:w-[min(760px,92vw)] sm:-translate-x-1/2 sm:rounded-2xl sm:border sm:border-line-strong"
            : "sm:left-auto sm:w-[min(720px,92vw)] sm:border-l sm:border-line-strong"
        }`}
      >
        <div className="mb-3 flex items-center justify-end gap-3">
          <div role="group" aria-label="Place de la carte (à l'essai)" className="hidden items-center rounded-lg border border-line p-0.5 text-xs sm:inline-flex">
            {(["centre", "droite"] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={place === p}
                onClick={() => setPlace(p)}
                className={`rounded-md px-2 py-1 ${place === p ? "bg-raised text-fg" : "text-muted hover:text-fg"}`}
              >
                {p === "centre" ? "Centre" : "Droite"}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} className={`${ICON_BTN} px-2 text-muted hover:bg-raised hover:text-fg`} data-autofocus>
            <IconClose size={18} />
            Fermer
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
