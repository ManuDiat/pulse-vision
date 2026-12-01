"use client";
/**
 * Carte adaptative du labo (choix d'Emmanuel le 1/12/2026, conçue avec Codex) : une seule carte à trois crans
 * (Résumé, Contexte, Lecture), un encart Épisode pour les sujets suivis et un rail qui montre l'origine puis
 * les reprises (Écho). Le cran choisi est retenu par news sur l'appareil. Rien n'est généré ici : aucune IA.
 * L'encart Mémoire (ce qui a changé depuis ta lecture) viendra au 2e lot, il demande une donnée nouvelle.
 */
import "./carte.css";
import { Fragment, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Archive, ArrowLeft, BookOpen, Bookmark, ExternalLink, History, Hourglass, Info, ShieldCheck, X } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { LangFlag } from "@/components/Flags";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { SW, ago, hm, plural, themeOf, type Ctx } from "./parts";
import { lifeOf, lifeText, trustOf } from "./signaux";
import { recordRead } from "@/app/labo-read";

/* ---------- Préférence « carte actuelle | adaptative », par appareil ---------- */
export type CardPref = "actuelle" | "adaptative";
const PREF_KEY = "pv_labo_carte";
const PREF_EVENT = "pv-labo-carte";
function readPref(): CardPref {
  try {
    return localStorage.getItem(PREF_KEY) === "adaptative" ? "adaptative" : "actuelle";
  } catch {
    return "actuelle";
  }
}
function subscribePref(cb: () => void) {
  window.addEventListener(PREF_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(PREF_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
export function useCardPref(): [CardPref, (p: CardPref) => void] {
  const pref = useSyncExternalStore(subscribePref, readPref, () => "actuelle" as CardPref);
  const set = (p: CardPref) => {
    try {
      localStorage.setItem(PREF_KEY, p);
    } catch {
      /* stockage indisponible : la préférence ne dure que le temps de la page */
    }
    window.dispatchEvent(new Event(PREF_EVENT));
  };
  return [pref, set];
}

/** Interrupteur compact, pour le menu de modes et la section Réglages */
export function CardPrefSwitch() {
  const [pref, setPref] = useCardPref();
  return (
    <div className="lb-ac-sw" role="group" aria-label="Carte de news">
      {(["actuelle", "adaptative"] as const).map((p) => (
        <button key={p} type="button" aria-pressed={pref === p} onClick={() => setPref(p)}>
          {p === "actuelle" ? "Actuelle" : "Adaptative"}
        </button>
      ))}
    </div>
  );
}

/* ---------- Cran retenu par news ---------- */
type Lv = 1 | 2 | 3;
const LV_KEY = "pv_labo_cran";
const LV_MAX = 400;
function storedLv(id: number): Lv | null {
  try {
    const m = JSON.parse(localStorage.getItem(LV_KEY) ?? "{}") as Record<string, number>;
    const v = m[id];
    return v === 1 || v === 2 || v === 3 ? v : null;
  } catch {
    return null;
  }
}
function storeLv(id: number, lv: Lv) {
  try {
    const m = JSON.parse(localStorage.getItem(LV_KEY) ?? "{}") as Record<string, number>;
    delete m[id];
    m[id] = lv;
    const keys = Object.keys(m);
    // Les clés numériques sont rangées par id croissant : les plus anciennes news sortent d'abord
    for (const k of keys.slice(0, Math.max(0, keys.length - LV_MAX))) delete m[k];
    localStorage.setItem(LV_KEY, JSON.stringify(m));
  } catch {
    /* stockage indisponible */
  }
}

/** Seuil « pour toi » à partir duquel une news compte comme majeure dans la carte */
const MAJOR_RELEVANCE = 80;
const isMajor = (n: LaboNews) => n.magnitude === "majeure" || (n.relevance ?? 0) >= MAJOR_RELEVANCE;

const paras = (t: string | null) =>
  (t ?? "")
    .split(/\n{2,}|\n/)
    .map((p) => p.trim())
    .filter(Boolean);

/** Minutes de lecture, ~220 mots par minute */
const minutes = (t: string) => Math.max(1, Math.round(t.split(/\s+/).length / 220));

function Ring({ v, label, dim }: { v: number | null; label: string; dim?: boolean }) {
  const C = 2 * Math.PI * 20;
  const pct = v == null ? 0 : Math.max(0, Math.min(100, v));
  return (
    <div className="lb-ac-ring">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="20" fill="none" stroke="#2a2f38" strokeWidth="4" strokeDasharray={v == null ? "3 3" : undefined} />
        {v != null && (
          <circle
            cx="24"
            cy="24"
            r="20"
            fill="none"
            stroke={dim ? "#8e949e" : "#e8e6e1"}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - pct / 100)}
            transform="rotate(-90 24 24)"
          />
        )}
      </svg>
      <div>
        <b className="tn">{v == null ? "–" : v}</b>
        {label}
      </div>
    </div>
  );
}

type Episode = { n: LaboNews; current: boolean };

/** « hier à 21:10 », « aujourd'hui à 09:05 » ou « lun. 30 nov. » (heure locale d'Emmanuel) */
function readWhen(ms: number, now: number): string {
  const day = (x: number) => new Date(x).toLocaleDateString("sv-SE", { timeZone: "Asia/Dubai" });
  if (day(ms) === day(now)) return `aujourd'hui à ${hm(ms)}`;
  if (day(ms) === day(now - 86_400_000)) return `hier à ${hm(ms)}`;
  return new Date(ms).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "short", day: "numeric", month: "short" });
}

/** Une carte ouverte au cran Contexte ou Lecture compte comme lue (choix d'Emmanuel le 1/12) après ce délai */
const READ_AFTER_MS = 3000;

/** Nom du média dans l'Écho : un lien vers l'article, sauf langue étrangère (jamais le texte d'origine) */
function Outlet({ a }: { a: LaboNews["articles"][number] }) {
  return a.url && !a.flag ? (
    <a href={a.url} target="_blank" rel="noopener noreferrer">
      {a.source}
    </a>
  ) : (
    <span>{a.source}</span>
  );
}

export function CarteAdaptive({ n, c, back = "Retour" }: { n: LaboNews; c: Ctx; back?: string }) {
  const uid = useId();
  const t = themeOf(c.d, n.theme);
  const major = isMajor(n);
  const longText = n.long?.trim() || null;

  // Épisode : le sujet suivi le plus fourni qui contient la news, une ligne par dossier, dans l'ordre des dates
  const episode = useMemo(() => {
    const topics = c.d.topics.filter((x) => n.topicIds.includes(x.id));
    if (!topics.length) return null;
    let best: { name: string; list: Episode[]; pos: number } | null = null;
    for (const tp of topics) {
      const seen = new Set<string>();
      const list: Episode[] = [];
      for (const x of [...c.d.news].filter((x) => x.topicIds.includes(tp.id)).sort((a, b) => a.firstAt - b.firstAt)) {
        const key = x.id === n.id ? `n${x.id}` : x.dossierId != null ? `d${x.dossierId}` : `n${x.id}`;
        if (x.id !== n.id && (seen.has(key) || (n.dossierId != null && x.dossierId === n.dossierId))) continue;
        seen.add(key);
        list.push({ n: x, current: x.id === n.id });
      }
      const pos = list.findIndex((e) => e.current);
      if (pos >= 0 && (!best || list.length > best.list.length)) best = { name: tp.name, list, pos };
    }
    return best;
  }, [c.d.news, c.d.topics, n]);

  // Mémoire figée à l'ouverture : la lecture enregistrée pendant qu'on lit ne doit pas effacer l'encart
  const [mem] = useState(n.memory);
  // Cran de départ : une majeure, une news d'un fil suivi ou une news qui a changé s'ouvre au Contexte, les autres au Résumé
  // Chaque cran a son propre contenu (demande d'Emmanuel le 1/12) : on part toujours du Résumé, sauf cran retenu
  const [lv, setLvState] = useState<Lv>(1);
  // Le cran retenu sur cet appareil prend la main après le premier rendu (pas de localStorage côté serveur)
  useEffect(() => {
    const s = storedLv(n.id);
    if (s) setLvState(s === 3 && !longText ? 2 : s);
  }, [n.id, longText]);
  const setLv = (v: Lv) => {
    setLvState(v);
    storeLv(n.id, v);
  };
  // Lecture : au cran Contexte ou Lecture, une fois par ouverture, après quelques secondes à l'écran
  const recorded = useRef(false);
  useEffect(() => {
    if (lv < 2 || recorded.current) return;
    const tm = setTimeout(() => {
      recorded.current = true;
      void recordRead(n.id).catch(() => {});
    }, READ_AFTER_MS);
    return () => clearTimeout(tm);
  }, [lv, n.id]);
  const life = lifeOf(n, c.d.now);
  const trust = trustOf(n);
  const trustTotal = trust.officiel + trust.presse + trust.agregateur + trust.x;

  // Écho : l'origine (l'article le plus ancien, à défaut celui de référence) puis les reprises datées
  const echo = useMemo(() => {
    const arts = [...n.articles];
    const dated = arts.filter((a) => a.at != null).sort((a, b) => a.at! - b.at!);
    const origin = dated[0] ?? arts.find((a) => a.lead) ?? arts[0] ?? null;
    const rest = [...dated.filter((a) => a !== origin), ...arts.filter((a) => a.at == null && a !== origin)];
    // Un même média ne compte qu'une fois
    const names = new Set(origin ? [origin.source] : []);
    const reprises = rest.filter((a) => (names.has(a.source) ? false : (names.add(a.source), true)));
    return { origin, reprises };
  }, [n.articles]);

  const summary = paras(n.summary);
  const long = paras(longText);
  // Sommaire : seulement des intertitres qui tombent sur un paragraphe existant
  const heads = (n.longHeads ?? []).filter((h) => h.at > 0 && h.at < long.length);
  const headAt = new Map(heads.map((h) => [h.at, h.t]));
  const sourceUrl = n.href;
  const archiveUrl = sourceUrl ? `https://archive.ph/newest/${sourceUrl}` : null;
  const fresh = n.isNew || c.arrived.has(n.id);
  const labels: Record<Lv, string> = { 1: "Résumé", 2: "Contexte", 3: "Lecture" };
  // Fenêtre du fil : deux épisodes avant, celui-ci, et le suivant s'il existe
  const epShown = episode && episode.list.length > 1 ? episode.list.slice(Math.max(0, episode.pos - 2), episode.pos + 2) : [];
  const after = episode ? episode.list.length - 1 - episode.pos - (episode.pos + 1 < episode.list.length ? 1 : 0) : 0;

  return (
    <div className="lb-acw">
      <article className={`lb-ac ${major ? "major" : "minor"}`} data-lv={lv} aria-labelledby={`ac-${n.id}`}>
        <div className="lb-rd-top">
          <button type="button" className="lb-rd-back" onClick={c.close}>
            <ArrowLeft size={15} strokeWidth={SW} aria-hidden="true" />
            {back}
          </button>
          <button type="button" className="lb-ib" onClick={c.close} aria-label="Fermer la lecture">
            <X size={18} strokeWidth={SW} aria-hidden="true" />
          </button>
        </div>

        <header className="lb-ac-head">
          {mem && (
            <button type="button" className="lb-ac-tag mem" onClick={() => setLv(2)} title="Voir ce qui a changé (cran Contexte)">
              <History size={14} strokeWidth={SW} aria-hidden="true" />
              Depuis ta lecture · {readWhen(mem.readAt, c.d.now)} · voir ce qui a changé
            </button>
          )}
          {episode && (
            <div className="lb-ac-tag">
              <Bookmark size={14} strokeWidth={SW} aria-hidden="true" />
              Dans tes suivis · {episode.name}
              {episode.list.length > 1 && (
                <span className="sub">
                  {" "}
                  · épisode {episode.pos + 1} sur {episode.list.length} cette semaine
                </span>
              )}
            </div>
          )}
          <h2 id={`ac-${n.id}`}>{n.title}</h2>
          <div className="lb-ac-meta">
            <span className="th">
              <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
              {t.name}
            </span>
            <span>{ago(n.firstAt, c.d.now)}</span>
            {n.source && (
              <span className="src">
                {n.flag && <LangFlag lang={n.flag} />}
                {n.source}
                {n.sources > 1 && <span className="sub"> +{n.sources - 1}</span>}
              </span>
            )}
            {fresh && <span className="lb-chip nw">Nouveau</span>}
          </div>
          {n.foreignLang && (
            <p className="lb-ac-trad">
              <LangFlag lang={n.foreignLang} />
              Traduit par l&apos;IA, jamais le texte d&apos;origine
            </p>
          )}
        </header>

        <aside className="lb-ac-rail">
          <fieldset className="lb-ac-crans">
            <legend>Niveau de lecture</legend>
            {([1, 2, 3] as const).map((v) => {
              const off = v === 3 && !longText;
              return (
                <label key={v} className={off ? "off" : undefined} title={off ? "Pas de version longue pour cette news" : undefined}>
                  <input type="radio" name={`cran-${uid}`} value={v} checked={lv === v} disabled={off} onChange={() => setLv(v)} />
                  {labels[v]}
                  {v === 3 && <small>{longText ? `${minutes(longText)} min` : "aucune"}</small>}
                </label>
              );
            })}
          </fieldset>
          <div className="lb-ac-trust" title={trust.line}>
            <span className={`lb-ac-stamp ${trust.stamp === "Officiel" ? "ok" : trust.stamp === "Rumeur" ? "rum" : ""}`}>
              <ShieldCheck size={13} strokeWidth={SW} aria-hidden="true" />
              {trust.stamp}
            </span>
            {trustTotal > 0 && (
              <span className="lb-ac-spectre" aria-label={trust.line}>
                {trust.officiel > 0 && <i className="o" style={{ flex: trust.officiel }} />}
                {trust.presse > 0 && <i className="p" style={{ flex: trust.presse }} />}
                {trust.agregateur > 0 && <i className="a" style={{ flex: trust.agregateur }} />}
                {/* Les posts X comptent moins qu'un média : racine carrée */}
                {trust.x > 0 && <i className="x" style={{ flex: Math.sqrt(trust.x) }} />}
              </span>
            )}
            {lv === 2 && <small>{trust.line}</small>}
          </div>
          <div className="lb-ac-life" title={`Durée de vie d'une ${life.kindLabel} : ${Math.round(life.total)} h, relancée à chaque reprise`}>
            <span>
              <Hourglass size={13} strokeWidth={SW} aria-hidden="true" />
              {lifeText(life)}
            </span>
            <span className="g">
              <i style={{ width: `${Math.round(life.ratio * 100)}%` }} />
            </span>
          </div>
          {lv === 2 && (
            <div className="lb-ac-rings">
              <Ring v={n.relevance} label="Pour toi" />
              <Ring v={n.popularity > 0 ? n.popularity : null} label={n.popularity > 0 ? "Popularité" : "pas encore reprise"} dim />
            </div>
          )}
          {lv === 2 && echo.origin && (
            <div className="lb-ac-echo">
              <span className="h">Origine</span>
              <div className="o">
                {echo.origin.flag ? <LangFlag lang={echo.origin.flag} /> : <i aria-hidden="true" />}
                <Outlet a={echo.origin} />
                {echo.origin.at != null && <small className="tn">{hm(echo.origin.at)}</small>}
              </div>
              {echo.reprises.length > 0 && <span className="h">Reprises</span>}
              {echo.reprises.slice(0, 5).map((a, i) => (
                <div key={i}>
                  {a.flag ? <LangFlag lang={a.flag} /> : <i aria-hidden="true" />}
                  <Outlet a={a} />
                  {a.at != null && <small className="tn">{hm(a.at)}</small>}
                </div>
              ))}
              {echo.reprises.length > 5 && <span className="more">+ {plural(echo.reprises.length - 5, "autre reprise", "autres reprises")}</span>}
              {n.xCount > 0 && (
                <div className="x">
                  <i aria-hidden="true" />
                  <span>{plural(n.xCount, "post X", "posts X")}</span>
                </div>
              )}
            </div>
          )}
        </aside>

        <div className="lb-ac-body">
          <div className="lb-ac-ctx">
            {lv === 1 && (
              <div className="lb-ac-sum">{summary.length ? summary.map((p, i) => <p key={i}>{p}</p>) : <p className="lb-empty">Résumé en préparation au prochain tri.</p>}</div>
            )}
            {lv === 2 && n.why && (
              <div className="lb-ac-box">
                <h4>
                  <Info size={14} strokeWidth={SW} aria-hidden="true" />
                  Pourquoi ça compte
                </h4>
                <p>{n.why}</p>
              </div>
            )}
          </div>

          {lv === 2 && mem && (
            <div className="lb-ac-box mem">
              <h4>
                <History size={14} strokeWidth={SW} aria-hidden="true" />
                Ce qui a changé
              </h4>
              {mem.added.length > 0 && (
                <p>
                  {mem.added.map((x, i) => (
                    <ins key={i}>{x} </ins>
                  ))}
                </p>
              )}
              <p className="lb-ac-note">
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

          {lv === 2 && epShown.length > 0 && (
            <div className="lb-ac-box">
              <h4>
                <Bookmark size={14} strokeWidth={SW} aria-hidden="true" />
                Le fil de {episode!.name}
              </h4>
              <ol className="lb-ac-eps">
                {epShown.map((e) => (
                  <li key={e.n.id} className={e.current ? "now" : undefined}>
                    <small className="tn">{e.current ? "cette news" : ago(e.n.firstAt, c.d.now)}</small>
                    {e.current ? (
                      <span>{e.n.title}</span>
                    ) : (
                      <button type="button" onClick={() => c.open(e.n.id)}>
                        {e.n.title}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {after > 0 && <p className="lb-ac-note">+ {plural(after, "autre épisode plus récent", "autres épisodes plus récents")}</p>}
            </div>
          )}

          {lv === 3 && long.length > 0 && (
            <section className="lb-ac-long" aria-label="Version longue">
              <h4>
                <BookOpen size={14} strokeWidth={SW} aria-hidden="true" />
                Version longue <span className="fr">FR</span> · {minutes(longText!)} min
              </h4>
              {heads.length > 1 && (
                <nav className="lb-ac-toc" aria-label="Sommaire">
                  <ol>
                    {heads.map((h) => (
                      <li key={h.at}>
                        <button type="button" onClick={() => document.getElementById(`lb-ac-h-${n.id}-${h.at}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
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
                      <h5 id={`lb-ac-h-${n.id}-${i}`} className="lb-ac-inter">
                        {h}
                      </h5>
                    )}
                    <p>{p}</p>
                  </Fragment>
                );
              })}
            </section>
          )}

          <div className="lb-ac-acts">
            <FeedbackButtons clusterId={n.id} verdict={n.verdict} />
            {sourceUrl && (
              <a className="lb-btn sm ghost" href={sourceUrl} target="_blank" rel="noopener noreferrer" title="Ouvrir la source">
                <ExternalLink size={15} strokeWidth={SW} aria-hidden="true" />
                Source
              </a>
            )}
            {archiveUrl && lv >= 2 && (
              <a className="lb-btn sm ghost" href={archiveUrl} target="_blank" rel="noopener noreferrer" title="Ouvrir la page dans archive.ph">
                <Archive size={15} strokeWidth={SW} aria-hidden="true" />
                Archive
              </a>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
