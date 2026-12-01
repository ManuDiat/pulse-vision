"use client";
/**
 * Pièces communes du labo : lignes de news, panneau de lecture, sections (Fil, Sujets, Questions, Archives,
 * Réglages). Chaque mode d'accueil les réutilise, pour que le site reste le même quel que soit le mode.
 */
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Aperture, ArrowLeft, Clock, ExternalLink, Layers, MessageCircleQuestion, Pin, Route, X } from "lucide-react";
import type { LaboData, LaboNews } from "@/lib/labo";
import { LangFlag } from "@/components/Flags";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { ReadLangSwitch } from "@/components/ReadLang";
import { MODES, type ModeKey, type SectionKey } from "./modes";
import { CardPrefSwitch, CarteAdaptive, useCardPref } from "./CarteAdaptive";
import { lifeOf } from "./signaux";
import { PileALire } from "./Quadrant";

export const SW = 1.5;
export const AMBER = "#f0bc70";

export function ago(ms: number, now: number): string {
  const min = Math.round((now - ms) / 60000);
  if (min < 60) return `il y a ${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  if (h < 48) return "hier";
  return `il y a ${Math.round(h / 24)} j`;
}
export const hm = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" });
export const dayLabel = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
export const plural = (n: number, w: string, p = `${w}s`) => `${n.toLocaleString("fr-FR")} ${n > 1 ? p : w}`;

export function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

export const themeOf = (d: LaboData, slug: string) => d.themes.find((t) => t.slug === slug) ?? { slug, name: "Autre", color: "#8e97a8" };

/** Contexte passé à chaque mode et à chaque section */
export type Ctx = {
  d: LaboData;
  /** News arrivées depuis l'ouverture de la page (repères ambre après un rafraîchissement) */
  arrived: Set<number>;
  reading: number | null;
  open: (id: number) => void;
  close: () => void;
  section: SectionKey;
  go: (s: SectionKey) => void;
  mode: ModeKey;
  setMode: (m: ModeKey) => void;
};

export const byNews = (d: LaboData) => new Map(d.news.map((n) => [n.id, n]));

export function Flag({ n }: { n: Pick<LaboNews, "flag"> }) {
  return n.flag ? <LangFlag lang={n.flag} /> : null;
}

/** Une ligne de news : point du thème, titre, méta ; un clic ouvre la lecture */
export function Row({ n, c, noTheme = false, fade }: { n: LaboNews; c: Ctx; noTheme?: boolean; fade?: number }) {
  const t = themeOf(c.d, n.theme);
  const fresh = n.isNew || c.arrived.has(n.id);
  return (
    <button type="button" className={`lb-row${fresh ? " nw" : ""}${c.reading === n.id ? " on" : ""}`} style={fade !== undefined ? { opacity: fade } : undefined} onClick={() => c.open(n.id)}>
      <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
      <span className="lb-row-t">
        <b>{n.title}</b>
        <small>
          {fresh && <span className="nwl">Nouveau</span>}
          <span className="lb-src">
            <Flag n={n} />
            {n.source ?? "Source"}
            {n.sources > 1 ? ` +${n.sources - 1}` : ""}
          </span>
          {!noTheme && <span>{t.name}</span>}
          <span>{ago(n.firstAt, c.d.now)}</span>
        </small>
      </span>
      <span className="lb-sc" title="Importance (sur 100)">{n.score}</span>
    </button>
  );
}

export function Feed({ items, c, empty = "Rien ici pour le moment.", noTheme, perime }: { items: LaboNews[]; c: Ctx; empty?: string; noTheme?: boolean; perime?: boolean }) {
  const [cardPref] = useCardPref();
  const [showGone, setShowGone] = useState(false);
  // Péremption (carte adaptative) : une news pâlit à mesure que sa durée de vie s'écoule, puis sort du fil
  const peremption = !!perime && cardPref === "adaptative";
  const lives = useMemo(() => (peremption ? new Map(items.map((n) => [n.id, lifeOf(n, c.d.now)])) : null), [peremption, items, c.d.now]);
  if (!items.length) return <p className="lb-empty">{empty}</p>;
  const gone = lives ? items.filter((n) => lives.get(n.id)!.expired && c.reading !== n.id) : [];
  const shown = gone.length && !showGone ? items.filter((n) => !gone.includes(n)) : items;
  return (
    <div className="lb-feed">
      {shown.map((n) => {
        const l = lives?.get(n.id);
        return <Row key={n.id} n={n} c={c} noTheme={noTheme} fade={l ? (l.expired ? 0.4 : 0.55 + 0.45 * Math.min(1, l.ratio * 1.6)) : undefined} />;
      })}
      {gone.length > 0 && (
        <button type="button" className="lb-gone" onClick={() => setShowGone((v) => !v)} aria-expanded={showGone}>
          {showGone ? "Masquer les news sorties du fil" : `${gone.length} news sortie${gone.length > 1 ? "s" : ""} du fil (durée de vie écoulée)`}
        </button>
      )}
    </div>
  );
}

const MAG: Record<string, string> = { majeure: "Majeure", notable: "Notable", mineure: "Mineure" };

/** Panneau de lecture commun : en volet (la plupart des modes) ou dans un plan du mode (Optique) */
export function Reader({ n, c, back = "Retour", kicker }: { n: LaboNews; c: Ctx; back?: string; kicker?: ReactNode }) {
  const [cardPref] = useCardPref();
  const [tab, setTab] = useState<"sum" | "long">("sum");
  const t = themeOf(c.d, n.theme);
  const near = useMemo(
    () =>
      c.d.news
        .filter((x) => x.id !== n.id && ((n.dossierId != null && x.dossierId === n.dossierId) || x.topicIds.some((id) => n.topicIds.includes(id))))
        .sort((a, b) => b.priority - a.priority)
        .slice(0, 3),
    [c.d.news, n],
  );
  // Carte adaptative (à l'essai dans le labo, choix dans le menu des modes ou les Réglages)
  if (cardPref === "adaptative") return <CarteAdaptive n={n} c={c} back={back} />;
  const q = c.d.questions.find((x) => x.hits.includes(n.id));
  const topics = c.d.topics.filter((x) => n.topicIds.includes(x.id));
  const paras = (tab === "long" && n.long ? n.long : n.summary ?? "")
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <article className="lb-rd" aria-labelledby={`rd-${n.id}`}>
      <div className="lb-rd-top">
        <button type="button" className="lb-rd-back" onClick={c.close}>
          <ArrowLeft size={15} strokeWidth={SW} aria-hidden="true" />
          {back}
        </button>
        <button type="button" className="lb-ib" onClick={c.close} aria-label="Fermer la lecture">
          <X size={18} strokeWidth={SW} aria-hidden="true" />
        </button>
      </div>
      <div className="lb-rd-meta">
        <span className="m th">
          <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
          {t.name}
        </span>
        <span className="m">
          <Clock size={14} strokeWidth={SW} aria-hidden="true" />
          {ago(n.firstAt, c.d.now)}
        </span>
        <span className="m">
          <Flag n={n} />
          {n.source}
          {n.sources > 1 ? ` +${n.sources - 1}` : ""}
        </span>
        {(n.isNew || c.arrived.has(n.id)) && <span className="lb-chip nw">Nouveau</span>}
        {kicker && <span className="m">{kicker}</span>}
      </div>
      <h2 id={`rd-${n.id}`}>{n.title}</h2>
      {n.foreignLang && (
        <p className="lb-rd-trad">
          <LangFlag lang={n.foreignLang} />
          Traduit par l&apos;IA, jamais le texte d&apos;origine
        </p>
      )}
      <div className="lb-rd-metr">
        <div>
          Importance
          <b>
            {n.score}
            <small> /100</small>
          </b>
        </div>
        <div>
          Ampleur
          <b>{MAG[n.magnitude]}</b>
        </div>
        <div>
          Pour toi
          <b>
            {n.relevance ?? "–"}
            <small> /100</small>
          </b>
        </div>
      </div>
      {n.long && (
        <div className="lb-rd-tabs" role="tablist" aria-label="Longueur du texte">
          <button type="button" role="tab" aria-selected={tab === "sum"} onClick={() => setTab("sum")}>
            Résumé
          </button>
          <button type="button" role="tab" aria-selected={tab === "long"} onClick={() => setTab("long")}>
            Version longue
          </button>
        </div>
      )}
      <div className="lb-rd-text">{paras.length ? paras.map((p, i) => <p key={i}>{p}</p>) : <p className="lb-empty">Résumé en préparation au prochain tri.</p>}</div>
      {(n.why || topics.length || q) && (
        <div className="lb-rd-why">
          <Aperture size={16} strokeWidth={SW} aria-hidden="true" />
          <span>
            {n.why && <>{n.why} </>}
            {topics.length > 0 && (
              <>
                Tu suis <b>{topics.map((x) => x.name).join(", ")}</b>.{" "}
              </>
            )}
            {q && <>La question « {q.text} » cite cette news.</>}
          </span>
        </div>
      )}
      <div className="lb-rd-acts">
        <FeedbackButtons clusterId={n.id} verdict={n.verdict} />
        {n.href && (
          <a className="lb-btn sm" href={n.href} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={15} strokeWidth={SW} aria-hidden="true" />
            Lire l&apos;article
          </a>
        )}
      </div>
      {n.articles.length > 0 && (
        <section className="lb-rd-sec">
          <h3>
            <Layers size={14} strokeWidth={SW} aria-hidden="true" />
            {plural(n.sources, "source")} · {plural(n.articles.length, "article")} rapprochés
          </h3>
          {n.articles.map((a, i) => (
            <div key={i} className="lb-rd-src">
              {a.flag ? <LangFlag lang={a.flag} /> : <span className="lb-dot sm" aria-hidden="true" />}
              <span>
                {a.url && !a.flag ? (
                  <a href={a.url} target="_blank" rel="noopener noreferrer" className="serif">
                    {a.title}
                  </a>
                ) : (
                  <span className="serif">{a.title}</span>
                )}
                <small>
                  {a.source}
                  {a.lead ? " · article de référence" : ""}
                </small>
              </span>
            </div>
          ))}
        </section>
      )}
      {near.length > 0 && (
        <section className="lb-rd-sec">
          <h3>
            <Route size={14} strokeWidth={SW} aria-hidden="true" />
            Proches
          </h3>
          <div className="lb-bleed">
            <Feed items={near} c={c} />
          </div>
        </section>
      )}
    </article>
  );
}

function Spark({ v }: { v: number[] }) {
  const mx = Math.max(...v, 1);
  const w = 96;
  const pts = v.map((x, i) => `${(i / Math.max(1, v.length - 1)) * w},${26 - (x / mx) * 22 - 1}`).join(" ");
  return (
    <svg className="lb-spark" viewBox={`0 0 ${w} 28`} aria-hidden="true">
      <polyline points={pts} fill="none" stroke="#cfd5df" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const STATUS: Record<string, string> = { ouverte: "Pas encore de réponse", partielle: "Réponse partielle", repondue: "Répondue" };

/** Contenu d'une section, commun à tous les modes */
export function SectionBody({ c, theme, onTheme }: { c: Ctx; theme?: string | null; onTheme?: (t: string | null) => void }) {
  const { d } = c;
  const [day, setDay] = useState(0);
  const [topic, setTopic] = useState<number | null>(null);
  const news = d.news;
  switch (c.section) {
    case "fil": {
      const items = [...news].filter((n) => !theme || n.theme === theme).sort((a, b) => b.firstAt - a.firstAt);
      return (
        <>
          {onTheme && (
            <div className="lb-chips" role="group" aria-label="Thème">
              <button type="button" className="lb-btn sm" aria-pressed={!theme} onClick={() => onTheme(null)}>
                Tous
              </button>
              {d.themes.map((t) => (
                <button key={t.slug} type="button" className="lb-btn sm" aria-pressed={theme === t.slug} onClick={() => onTheme(t.slug)}>
                  <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
                  {t.name}
                </button>
              ))}
            </div>
          )}
          <PileALire c={c} />
          <Feed items={items} c={c} perime />
        </>
      );
    }
    case "sujets": {
      if (!d.topics.length)
        return (
          <p className="lb-empty">
            Aucun sujet suivi. <Link href="/reglages?onglet=sujets">Crée-en un dans les Réglages</Link>.
          </p>
        );
      const sel = d.topics.find((t) => t.id === topic);
      if (sel)
        return (
          <>
            <button type="button" className="lb-btn sm ghost" onClick={() => setTopic(null)}>
              <ArrowLeft size={14} strokeWidth={SW} aria-hidden="true" />
              Tous les sujets
            </button>
            <h3 className="lb-h3">{sel.name}</h3>
            <Feed items={news.filter((n) => n.topicIds.includes(sel.id)).sort((a, b) => b.firstAt - a.firstAt)} c={c} empty="Pas de news chargée pour ce sujet cette semaine." />
            <Link className="lb-more" href={`/fil?sujet=${encodeURIComponent(sel.slug)}`}>
              Tout le fil de ce sujet
            </Link>
          </>
        );
      return (
        <div className="lb-cards">
          {[...d.topics]
            .sort((a, b) => b.fresh - a.fresh || b.count - a.count)
            .map((t) => (
              <button key={t.id} type="button" className="lb-card lb-su" onClick={() => setTopic(t.id)}>
                <span className="lb-su-h">
                  <Pin size={15} strokeWidth={SW} aria-hidden="true" />
                  {t.name}
                  {t.fresh > 0 && <span className="lb-chip nw">{plural(t.fresh, "nouveau", "nouveaux")}</span>}
                </span>
                <Spark v={t.spark} />
                <small>{plural(t.count, "news")} cette semaine</small>
              </button>
            ))}
        </div>
      );
    }
    case "questions": {
      if (!d.questions.length)
        return (
          <p className="lb-empty">
            Aucune question suivie. <Link href="/questions">Pose ta première question</Link>.
          </p>
        );
      const byId = byNews(d);
      return (
        <div className="lb-cards">
          {d.questions.map((q) => {
            const moved = q.progressAt !== null && q.progressAt > d.since;
            const pieces = q.hits.map((id) => byId.get(id)).filter((x): x is LaboNews => !!x).slice(0, 4);
            return (
              <div key={q.id} className={`lb-card lb-q${moved ? " chg" : ""}`}>
                <h4>
                  <MessageCircleQuestion size={16} strokeWidth={SW} aria-hidden="true" />
                  {q.text}
                </h4>
                <p className="serif">{q.summary ?? "Pas encore de réponse : la question attend ses premières news."}</p>
                {q.open && <p className="lb-q-open">Reste ouvert : {q.open}</p>}
                <div className="lb-q-meta">
                  <span className={`lb-chip${moved ? " nw" : ""}`}>{moved ? "A avancé depuis ta visite" : STATUS[q.status] ?? q.status}</span>
                  {q.progressAt && <span>mise à jour {ago(q.progressAt, d.now)}</span>}
                </div>
                {pieces.length > 0 && (
                  <div className="lb-bleed">
                    <Feed items={pieces} c={c} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }
    case "archives": {
      const mx = Math.max(...d.days.map((x) => x.count ?? 0), 1);
      const sel = d.days[day];
      const start = Date.parse(`${sel.day}T00:00:00+04:00`);
      const items = news.filter((n) => n.firstAt >= start && n.firstAt < start + 24 * 3600_000).sort((a, b) => b.score - a.score);
      return (
        <>
          <div className="lb-days" role="group" aria-label="Jours">
            {d.days.map((x, i) => (
              <button key={x.day} type="button" className="lb-day" aria-pressed={i === day} onClick={() => setDay(i)} title={x.count === null ? `Compte inconnu le ${dayLabel(x.day)}` : `${plural(x.count, "news")} le ${dayLabel(x.day)}`}>
                <span className="bar" style={{ height: 6 + ((x.count ?? 0) / mx) * 44 }} />
                <span>{i === 0 ? "Auj." : dayLabel(x.day).split(" ").slice(1, 2).join(" ")}</span>
                <b>{x.count ?? "?"}</b>
              </button>
            ))}
          </div>
          <h3 className="lb-h3">{dayLabel(sel.day)}</h3>
          <Feed items={items.slice(0, 12)} c={c} empty="Les news de ce jour ne sont plus dans la sélection du labo : ouvre la journée complète." />
          <Link className="lb-more" href={`/archives/jour/${sel.day}`}>
            Toute la journée du {dayLabel(sel.day)}
          </Link>
          <Link className="lb-more" href="/archives">
            Recherche dans les archives
          </Link>
        </>
      );
    }
    case "reglages":
      return (
        <div className="lb-set">
          <div className="lb-set-row">
            <span>
              Mode d&apos;accueil
              <small>Change la vue d&apos;ensemble ; le reste du site ne bouge pas</small>
            </span>
          </div>
          <div className="lb-modes">
            {MODES.map((m) => (
              <button key={m.key} type="button" className="lb-mode" aria-pressed={c.mode === m.key} disabled={!m.ready} onClick={() => c.setMode(m.key)}>
                <b>
                  {m.name}
                  <span className="lb-chip">{m.origin}</span>
                  {!m.ready && <span className="lb-chip soon">bientôt</span>}
                </b>
                <small>{m.line}</small>
              </button>
            ))}
          </div>
          <div className="lb-set-row">
            <span>
              Carte de news
              <small>Adaptative : trois crans, fil de tes suivis, origine et reprises</small>
            </span>
            <CardPrefSwitch />
          </div>
          <div className="lb-set-row">
            <span>
              Langue de lecture
              <small>Réglage de tout le site, les langues étrangères restent traduites</small>
            </span>
            <ReadLangSwitch compact />
          </div>
          <div className="lb-set-row">
            <span>
              Mouvement
              <small>Suit le réglage « animations réduites » de l&apos;appareil</small>
            </span>
          </div>
          <div className="lb-set-row">
            <span>
              Rythme
              <small>Collecte chaque heure à :39, tri à :59 ; la page se met à jour seule</small>
            </span>
          </div>
          <Link className="lb-more" href="/statut">
            État de la collecte et du tri sur la page Statut
          </Link>
          <Link className="lb-more" href="/reglages">
            Sources, thèmes et sujets dans les Réglages du site
          </Link>
        </div>
      );
    default:
      return null;
  }
}

export const SECTION_INTRO: Record<SectionKey, string> = {
  ensemble: "",
  fil: "Tout ce qui est passé par le tri cette semaine, du plus récent au plus ancien.",
  sujets: "Tes sujets suivis, leur volume de la semaine et leurs news.",
  questions: "Tes questions permanentes et les news qui y répondent.",
  archives: "Les quatorze derniers jours, jour par jour.",
  reglages: "Le mode d'accueil du labo et quelques repères.",
};
