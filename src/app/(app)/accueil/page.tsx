import { LangText } from "@/components/ReadLang";
import { TITLE_EXTRA, type TitleFields, shownSummary } from "@/lib/readlang";
import { withShown, getReadLang } from "@/lib/readlang-server";
import Link from "next/link";
import { cookies } from "next/headers";
import { db } from "@/lib/supabase";
import { NewsCard, describe, type Cluster } from "@/components/NewsCard";
import { countFailingSources, getCategories } from "@/lib/shared-reads";
import { getTopics, topicMap, type TopicMap } from "@/lib/topics";
import { IconChevron, IconEmpty, IconError } from "@/components/Icons";
import { CollectAlerts, PipelineStatus, formatTime, getCollectStatus, getPipelineStatus } from "@/components/CollectStatus";
import { loadPending } from "@/lib/pending";
import { PendingBlock } from "@/components/PendingBlock";
import type { CardCtx } from "@/components/TierCards";
import { VISIT_LAST, VISIT_PREV, previousVisit } from "@/lib/visit";
import { BubbleMap, colorOf } from "@/components/BubbleMap";
import { toBubbles } from "@/lib/bubbles";
import { Dismissable } from "@/components/Dismissable";
import { serverChrono } from "@/lib/server-chrono";
import { rankedWindow as loadRankedWindow } from "@/lib/ranked-window";
import { LIGHT_SELECT, byPriority, chunks, fetchPaged, foldDossiers, loadFull, rankRows, type LightRow, type Ranked } from "@/lib/tiers";
import { parseExtra } from "@/components/ViewsStatut";
import { viewHref } from "@/lib/viewdata";
import { ACCUEIL_SIGNALS, loadSignals } from "@/lib/signals";
import { SignalList } from "@/components/Signals";
import { STATUS_LABEL, loadQuestions } from "@/lib/questions";
import { getRising } from "@/lib/rising-server";
import { risingLabel } from "@/lib/rising";
import { shownTitle } from "@/lib/foreign";
import { IconTrendUp } from "@/components/Icons";

export const dynamic = "force-dynamic";

/**
 * Accueil (v1, 29/11/2026, maquette du doc de propositions) : répond à « quoi de neuf pour moi depuis ma dernière visite ? ».
 * - À lire d'abord : les news nouvelles qui comptent pour toi (Nouveau) et les affaires déjà vues qui ont bougé (A bougé),
 *   avec une phrase « ce qui est neuf » ou « ce qui a changé ». Un clic déplie la carte complète.
 * - Le reste, par thème : une ligne par thème, le nombre de news et combien sont pour toi.
 * - À côté : la carte du jour, l'état de la veille, les échéances à venir et tes suivis.
 * Rien n'est généré ici : tout vient de la notation, et les signaux précoces de la base (migration 0046). Questions, duel et promesses viendront ensuite.
 */

/** Sans visite précédente (ou visite trop ancienne), on regarde les dernières 24 h ; au plus 7 jours */
const DEFAULT_HOURS = 24;
const MAX_HOURS = 168;
/** « Pour toi » : même seuil que le Briefing (au moins dans ses thèmes, avec un fait nouveau clair) */
const FOR_ME = 58;
const FIRST_MAX = { nouveau: 6, bouge: 3 };
const SHOWN_FIRST = 6;
/** Une affaire a bougé si au moins 2 nouvelles sources l'ont reprise depuis ta visite (1 suffit pour une majeure ou un suivi) */
const MOVED_MIN_SOURCES = 2;
const DEADLINE_DAYS = 14;
/** Bloc « Ça monte » : 5 news au plus, une par événement */
const RISING_SHOWN = 5;
/** Les échéances de news hors de tes goûts (un salon local, une journée de coworking) restent dans les vues */
const DEADLINE_MIN_RELEVANCE = 45;

/** Première phrase d'un texte, raccourcie */
function firstSentence(text: string | null | undefined, max = 200): string | null {
  if (!text) return null;
  const m = text.match(/^.{20,}?[.!?](\s|$)/);
  const s = (m ? m[0] : text).trim();
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s;
}

/** « il y a 9 h », « il y a 2 jours » */
function sinceLabel(ms: number): string {
  const h = Math.max(1, Math.round(ms / 3600_000));
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} jours`;
}

/** Sources (par nom) qui ont repris la news après `since` et pas avant */
function newSources(c: Cluster, since: number): string[] {
  const before = new Set<string>();
  const after = new Set<string>();
  for (const a of c.articles ?? [])
    for (const m of a.mentions ?? []) {
      const name = a.origin_name || m.sources?.name;
      if (!name) continue;
      (new Date(m.first_seen_at ?? 0).getTime() > since ? after : before).add(name);
    }
  return [...after].filter((n) => !before.has(n));
}

type Item = { c: Cluster; kind: "nouveau" | "bouge"; note: string };

/** Une ligne de « À lire d'abord » : étiquette, titre, ce qui est neuf ; un clic déplie la carte */
function FirstRow({ item, category, topics }: { item: Item; category?: string; topics: TopicMap }) {
  const { c, kind, note } = item;
  const d = describe(c);
  // Source étrangère pas encore traduite : rien plutôt que le texte d'origine
  if (d.awaitingTranslation) return null;
  const tag =
    kind === "nouveau" ? (
      <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-accent/50 bg-accent-soft px-2.5 text-xs font-semibold text-accent-fg">Nouveau</span>
    ) : (
      <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-line-strong px-2.5 text-xs font-semibold text-body">A bougé</span>
    );
  return (
    <Dismissable clusterId={c.id}>
      <details data-cid={c.id} className="group/first border-b border-line last:border-b-0">
        <summary className="flex cursor-pointer list-none items-start gap-3 py-4 [&::-webkit-details-marker]:hidden">
          <span className="w-20 shrink-0 pt-0.5">{tag}</span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="font-serif text-lg/7 font-semibold text-fg"><LangText vo={d.title} fr={d.originalIsFrench ? d.title : c.title_fr} /></span>
            <span className="text-sm text-muted">{note}</span>
          </span>
          <IconChevron size={16} className="mt-1.5 shrink-0 text-subtle transition group-open/first:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="pb-4 pl-0 sm:pl-[92px] [&>article]:border-b-0">
          <NewsCard c={c} categoryName={category} topics={topics} />
        </div>
      </details>
    </Dismissable>
  );
}

type RisingRow = { id: number; title: string; title_fr: string | null; title_en: string | null; lang: string | null; event_id: number | null };
type RisingItem = { id: number; vo: string; fr: string | null; label: string };

/** « Ça monte » (0064, sans IA) : news visibles, une par événement, titre étranger seulement traduit. Panne : bloc masqué. */
async function loadRisingBlock(supabase: ReturnType<typeof db>): Promise<RisingItem[]> {
  const up = await getRising();
  if (!up.size) return [];
  const { data, error } = await supabase
    .from("clusters")
    .select("id, title, title_fr, title_en, lang, event_id")
    .in("id", [...up.keys()].slice(0, 60))
    .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
  if (error) return [];
  const rows = new Map(((data ?? []) as RisingRow[]).map((r) => [r.id, r]));
  const out: RisingItem[] = [];
  const events = new Set<number>();
  // Ordre de la fonction SQL : le plus de nouveaux médias d'abord
  for (const r of up.values()) {
    const c = rows.get(r.cluster_id);
    if (!c) continue;
    if (c.event_id != null) {
      if (events.has(c.event_id)) continue;
      events.add(c.event_id);
    }
    const shown = shownTitle(c.title, c.lang, { lang: c.lang, title_en: c.title_en });
    if (!shown) continue;
    out.push({ id: c.id, vo: shown.text, fr: c.title_fr, label: risingLabel(r) });
    if (out.length >= RISING_SHOWN) break;
  }
  return out;
}

export default async function Accueil() {
  const chrono = serverChrono("/accueil");
  const supabase = db();
  const now = Date.now();
  const jar = await cookies();
  const prevVisit = previousVisit(now, jar.get(VISIT_LAST)?.value, jar.get(VISIT_PREV)?.value);
  const sinceMs = prevVisit !== null && now - prevVisit <= MAX_HOURS * 3600_000 ? prevVisit : now - DEFAULT_HOURS * 3600_000;
  const knownVisit = prevVisit !== null && sinceMs === prevVisit;
  const since = new Date(sinceMs).toISOString();
  const hours = Math.max(1, (now - sinceMs) / 3600_000);
  const weekAgo = new Date(now - 7 * 24 * 3600_000).toISOString();
  const dayAgoMs = now - 24 * 3600_000;
  // Une seule lecture couvre la visite et les 24 h de la carte du jour
  const windowStart = new Date(Math.min(sinceMs, dayAgoMs)).toISOString();
  const periodLabel = knownVisit ? "depuis ta visite" : "sur les dernières 24 h";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const visible = <Q extends { gt: any; or: any; eq: any }>(q: Q): Q =>
    q.gt("source_count", 0).eq("x_only", false).or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");

  type Row = LightRow & { kind: string | null; scored_at: string | null };
  const win = sinceMs >= dayAgoMs ? await chrono.time("memoire", loadRankedWindow({ hours: 24 })) : null;
  const [windowRes, movedRes, lateRes, catsRes, status, topicList, failingRes, extraRes, signalRes, questionRes, pipeline] = await Promise.all([
    // Nouvelles depuis ta visite (et sur 24 h pour la carte) : gardées en mémoire 2 minutes quand la fenêtre fait 24 h
    // (visite de moins de 24 h), avis relus maintenant ; sinon lecture directe comme avant
    (win
      ? Promise.resolve({ data: win.rows as Row[], error: null })
      : fetchPaged<Row>((from, to) =>
          visible(supabase.from("clusters").select(`${LIGHT_SELECT}, kind, scored_at, ${TITLE_EXTRA}`))
            .gte("first_at", windowStart)
            .order("first_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        )),
    // Déjà là avant ta visite, mais reprises depuis (7 jours au plus)
    fetchPaged<Row>(
      (from, to) =>
        visible(supabase.from("clusters").select(`${LIGHT_SELECT}, kind, scored_at, ${TITLE_EXTRA}`))
          .lt("first_at", since)
          .gte("first_at", weekAgo)
          .gt("latest_at", since)
          .not("scored_at", "is", null)
          .order("latest_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      2000,
    ),
    // Arrivées avant ta visite mais triées après : tu ne les as pas encore vues (72 h au plus)
    fetchPaged<Row>(
      (from, to) =>
        visible(supabase.from("clusters").select(`${LIGHT_SELECT}, kind, scored_at, ${TITLE_EXTRA}`))
          .lt("first_at", since)
          .gte("first_at", new Date(sinceMs - 72 * 3600_000).toISOString())
          .gt("scored_at", since)
          .order("scored_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      1000,
    ),
    getCategories(),
    getCollectStatus(),
    getTopics(),
    countFailingSources(),
    // Échéances : news des 30 derniers jours, assez pertinentes, qui annoncent une date ; les plus pertinentes d'abord
    supabase
      .from("clusters")
      .select("id, relevance, deadlines:ai_extra->deadlines")
      .gte("first_at", new Date(now - 30 * 24 * 3600_000).toISOString())
      .gte("relevance", DEADLINE_MIN_RELEVANCE)
      .not("ai_extra->deadlines", "is", null)
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
      .order("relevance", { ascending: false })
      .order("id", { ascending: false })
      .limit(2000),
    // Signaux précoces (idée 18) : 24 h, sans appel IA ; une lecture ratée masque seulement le bloc
    chrono.time("signaux", loadSignals(supabase, ACCUEIL_SIGNALS.hours, ACCUEIL_SIGNALS)),
    // Questions suivies (idée 14) : sans historique, une lecture ratée masque seulement le bloc
    chrono.time("questions", loadQuestions(supabase, { withHits: false })),
    // Témoins des étapes : collecte, comptes X, empreintes, notation
    chrono.time("temoins", getPipelineStatus().catch(() => [])),
  ]);
  const error = windowRes.error ?? movedRes.error ?? lateRes.error ?? extraRes.error;
  // Les émetteurs rarement repris restent dans la vue, pas à l'accueil
  const signals = signalRes.signals;
  // « Ça monte » : même lecture (cache) que les badges des cartes
  const risingPromise = loadRisingBlock(supabase);
  // Questions qui ont avancé depuis ta visite ; sinon le bloc rappelle seulement combien sont suivies
  const questions = questionRes.questions;
  const advanced = questions.filter((q) => q.progressAt !== null && q.progressAt > sinceMs);
  const cats = (catsRes.data ?? []) as { slug: string; name: string }[];
  const catName = new Map(cats.map((c) => [c.slug, c.name]));
  const tMap = topicMap(topicList);

  const usable = windowRes.data.filter((c) => c.kind !== "depot");
  const fresh = usable.filter((c) => Date.parse(c.first_at) >= sinceMs);
  const pending = fresh.filter((c) => !c.scored_at).length;
  const lateIds = new Set(lateRes.data.map((c) => c.id));
  // La fenêtre lue couvre aussi les 24 h de la carte : une news « arrivée avant ta visite, triée après » peut déjà y être.
  // Sans ce filtre, elle était classée deux fois et s'affichait en double dans « À lire d'abord ».
  const windowIds = new Set(usable.map((c) => c.id));
  const late = lateRes.data.filter((c) => c.kind !== "depot" && !windowIds.has(c.id));
  const moved = movedRes.data.filter((c) => c.kind !== "depot" && !lateIds.has(c.id));
  chrono.step("lectures");
  const [rankedWindow, rankedMoved] = await Promise.all([
    win
      ? rankRows(supabase, late, hours).then((r) => ({ rows: [...win.rank(usable.filter((c) => c.scored_at), hours), ...r.rows], error: r.error }))
      : rankRows(supabase, [...usable.filter((c) => c.scored_at), ...late], hours),
    rankRows(supabase, moved, hours),
  ]);
  chrono.step("classement");
  const rankedFresh = { rows: rankedWindow.rows.filter((r) => Date.parse(r.first_at) >= sinceMs || lateIds.has(r.id)) };

  // Nouveau : pour toi (pertinence, « Intéressant », suivi) ou majeure ; une news par dossier
  const forMe = (r: Ranked) => r.verdict === 1 || (r.relevance ?? 0) >= FOR_ME || r.followed;
  const { heads } = foldDossiers(rankedFresh.rows);
  const nouveauRanked = heads.filter((r) => forMe(r) || r.m === "majeure").sort(byPriority).slice(0, FIRST_MAX.nouveau * 2);
  const movedCandidates = rankedMoved.rows
    .filter((r) => forMe(r) || r.m !== "mineure")
    .sort(byPriority)
    .slice(0, 40);

  // Carte du jour : les affaires des dernières 24 h ; les noms de leurs dossiers sont lus en même temps que les news complètes
  const dayRows = rankedWindow.rows.filter((r) => Date.parse(r.first_at) >= dayAgoMs);
  const dossierIds = [...new Set(dayRows.map((r) => r.dossier_id).filter((d): d is number => d != null))];
  const loadDossierNames = async () => {
    const out = new Map<number, string>();
    await Promise.all(
      chunks(dossierIds).map(async (part) => {
        // Noms des dossiers : accessoires, une panne ne doit pas empêcher l'affichage de l'accueil
        try {
          const { data: ds } = await supabase.from("dossiers").select("id, title_fr").in("id", part);
          for (const d of (ds ?? []) as { id: number; title_fr: string }[]) out.set(d.id, d.title_fr);
        } catch {}
      }),
    );
    return out;
  };
  const [{ byId, error: fullError }, names, waiting] = await Promise.all([
    loadFull(supabase, [...nouveauRanked, ...movedCandidates].map((r) => r.id)),
    loadDossierNames(),
    // News arrivées depuis ta visite et pas encore triées : version brute, sans appel IA
    loadPending(supabase, fresh),
  ]);

  chrono.step("news_completes");
  // Le « Ce qui est neuf » suit la langue de lecture du menu (anglais en VO)
  const readLang = await getReadLang();
  const rising = await risingPromise;
  const nouveau: Item[] = nouveauRanked
    .map((r) => byId.get(r.id))
    .filter((c): c is Cluster => !!c && !describe(c).awaitingTranslation)
    .slice(0, FIRST_MAX.nouveau)
    .map((c) => ({ c, kind: "nouveau" as const, note: `Ce qui est neuf : ${firstSentence(shownSummary(c, readLang, describe(c).excerpt)) ?? "résumé en préparation"}` }));
  // Un dossier déjà montré en « Nouveau » ne revient pas en « A bougé »
  const seenDossiers = new Set(nouveau.map((i) => rankedFresh.rows.find((r) => r.id === i.c.id)?.dossier_id).filter((d) => d != null));
  const bouge: Item[] = [];
  for (const r of movedCandidates) {
    const c = byId.get(r.id);
    if (!c || describe(c).awaitingTranslation) continue;
    if (r.dossier_id != null && seenDossiers.has(r.dossier_id)) continue;
    const added = newSources(c, sinceMs);
    const min = r.m === "majeure" || r.followed ? 1 : MOVED_MIN_SOURCES;
    if (added.length < min) continue;
    const who = added.slice(0, 3).join(", ") + (added.length > 3 ? ` et ${added.length - 3} autres` : "");
    bouge.push({ c, kind: "bouge", note: `Ce qui a changé : reprise par ${added.length} nouvelle${added.length > 1 ? "s" : ""} source${added.length > 1 ? "s" : ""} ${periodLabel} (${who})` });
    if (bouge.length >= FIRST_MAX.bouge) break;
  }
  const first = [...nouveau, ...bouge];
  const firstIds = new Set(first.map((i) => i.c.id));

  // Le reste, par thème : toutes les news nouvelles hors « À lire d'abord »
  const byTheme = new Map<string, { total: number; mine: number }>();
  for (const r of rankedFresh.rows) {
    if (firstIds.has(r.id)) continue;
    const k = r.category ?? "autre";
    const t = byTheme.get(k) ?? { total: 0, mine: 0 };
    t.total += 1;
    if (forMe(r)) t.mine += 1;
    byTheme.set(k, t);
  }
  const themes = [...byTheme.entries()].sort((a, b) => b[1].mine - a[1].mine || b[1].total - a[1].total);

  // Carte du jour (dayRows et names lus plus haut)
  await withShown(dayRows as (Ranked & TitleFields)[]);
  chrono.done();
  const bubbles = toBubbles(dayRows, names, null, 7, (id) => viewHref({ periode: "24h" }, "loupe", { news: id }));

  // Échéances des 14 prochains jours (date au jour près), sans doublon
  const today = new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  const horizon = new Date(now + DEADLINE_DAYS * 24 * 3600_000).toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  const seen = new Set<string>();
  const deadlines = ((extraRes.data ?? []) as { id: number; relevance: number | null; deadlines: unknown }[])
    .flatMap((r) => (parseExtra({ deadlines: r.deadlines })?.deadlines ?? []).map((dl) => ({ ...dl, id: r.id, relevance: r.relevance ?? 0 })))
    .filter((dl) => dl.date.length === 10 && dl.date >= today && dl.date <= horizon)
    .sort((a, b) => a.date.localeCompare(b.date) || b.relevance - a.relevance)
    .filter((dl) => {
      const k = `${dl.date}|${dl.what.toLowerCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 5);
  const dayLabel = (iso: string) => {
    const n = Math.round((Date.parse(iso) - Date.parse(today)) / 86400_000);
    if (n === 0) return "Aujourd'hui";
    if (n === 1) return "Demain";
    return new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
  };

  // Tes suivis : news nouvelles par sujet (sujets de chaque news déjà lus par rankRows)
  const perTopic = new Map<number, number>();
  for (const r of rankedFresh.rows) for (const t of r.topicIds) perTopic.set(t, (perTopic.get(t) ?? 0) + 1);
  const topicRows = topicList.map((t) => ({ t, n: perTopic.get(t.id) ?? 0 })).sort((a, b) => b.n - a.n);

  // Le fil n'a que des périodes fixes : on prend la plus courte qui couvre la visite
  const FIL_PERIODS = [["1h", 1, "1 h"], ["4h", 4, "4 h"], ["6h", 6, "6 h"], ["12h", 12, "12 h"], ["24h", 24, "24 h"], ["72h", 72, "72 h"], ["7j", 168, "7 jours"]] as const;
  const [filPeriod, , filLabel] = FIL_PERIODS.find(([, h]) => h >= hours) ?? FIL_PERIODS[FIL_PERIODS.length - 1];
  const dateLine = new Date(now).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" });
  const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
  const railTitle = "m-0 text-xs font-semibold uppercase tracking-widest text-subtle";
  const railBox = "flex flex-col gap-3 rounded-xl border border-line bg-card p-5";
  const failing = failingRes.error ? null : failingRes.count ?? 0;
  const nothingForMe = first.length === 0;
  const pendingCtx: CardCtx = { cats: catName, topics: tMap };
  const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 lg:flex-row lg:gap-12">
      <div className="flex min-w-0 max-w-3xl flex-1 flex-col gap-10">
        <CollectAlerts s={status} />

        <header className="flex flex-col gap-3">
          <p className="m-0 text-sm font-semibold uppercase tracking-widest text-accent">{dateLine}</p>
          <h1 className="m-0 font-serif text-4xl/10 font-bold md:text-5xl/[52px]">
            {knownVisit ? `Depuis ta dernière visite, ${sinceLabel(now - sinceMs)}` : "Les dernières 24 heures"}
          </h1>
          <p className="m-0 text-base text-muted">
            {[
              plural(nouveau.length, "nouveauté") + " pour toi",
              plural(bouge.length, "affaire") + ` qui ${bouge.length > 1 ? "ont" : "a"} bougé`,
              `${fresh.length} news triées`,
              pending > 0 ? `${pending} en attente de tri` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </header>

        {(error || fullError) && (
          <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
            <IconError size={18} className="text-rose-300" />
            L&apos;accueil n&apos;a pas pu être chargé en entier. <Link href="/accueil" className="font-semibold underline underline-offset-4">Réessayer</Link>
          </div>
        )}

        <section aria-labelledby="h-first" className="flex flex-col gap-2">
          <h2 id="h-first" className="m-0 font-sans text-lg/7 font-semibold text-fg">À lire d&apos;abord</h2>
          {nothingForMe ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">
              <IconEmpty size={24} className="text-subtle" />
              <p className="m-0">Rien d&apos;important pour toi {knownVisit ? "depuis ta dernière visite" : "sur les dernières 24 h"}. Le reste est rangé par thème plus bas.</p>
            </div>
          ) : (
            <>
              <p className="m-0 text-sm text-muted">Un clic sur une ligne déplie le résumé, les sources et les boutons de vote.</p>
              <div className="flex flex-col">
                {first.slice(0, SHOWN_FIRST).map((i) => (
                  <FirstRow key={i.c.id} item={i} category={i.c.category ? catName.get(i.c.category) : undefined} topics={tMap} />
                ))}
              </div>
              {first.length > SHOWN_FIRST && (
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm text-accent [&::-webkit-details-marker]:hidden">
                    <span className="group-open:hidden">Voir les {first.length - SHOWN_FIRST} autres</span>
                    <span className="hidden group-open:inline">Masquer</span>
                  </summary>
                  <div className="flex flex-col">
                    {first.slice(SHOWN_FIRST).map((i) => (
                      <FirstRow key={i.c.id} item={i} category={i.c.category ? catName.get(i.c.category) : undefined} topics={tMap} />
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </section>

        {nothingForMe && <PendingBlock p={waiting} ctx={pendingCtx} moreHref={`/fil?periode=${filPeriod}&tri=recent`} />}

        {rising.length > 0 && (
          <section aria-labelledby="h-monte" className="flex flex-col gap-2">
            <h2 id="h-monte" className="m-0 inline-flex items-center gap-2 font-sans text-lg/7 font-semibold text-fg">
              <IconTrendUp size={18} className="text-accent" />
              Ça monte
            </h2>
            <p className="m-0 text-sm text-muted">De plus en plus de médias distincts reprennent ces news ces 3 dernières heures.</p>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {rising.map((r) => (
                <li key={r.id} className="flex flex-col gap-0.5">
                  <Link href={viewHref({ periode: "24h" }, "loupe", { news: r.id })} className="text-body hover:text-fg">
                    <LangText vo={r.vo} fr={r.fr} />
                  </Link>
                  <span className="text-xs text-muted">{r.label}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {signals.length > 0 && (
          <section aria-labelledby="h-signaux" className="flex flex-col gap-2">
            <h2 id="h-signaux" className="m-0 font-sans text-lg/7 font-semibold text-fg">Signaux précoces</h2>
            <p className="m-0 text-sm text-muted">
              Sortis ces dernières 24 h avant toutes les rédactions, chez des sources dont les annonces sont souvent reprises ensuite.
            </p>
            <SignalList signals={signals} compact />
            <Link href={viewHref({ periode: "24h" }, "signaux")} className="text-sm text-accent hover:underline">
              Voir tous les signaux et le bilan des sources
            </Link>
          </section>
        )}

        {themes.length > 0 && (
          <section aria-labelledby="h-themes" className="flex flex-col gap-2">
            <h2 id="h-themes" className="m-0 font-sans text-lg/7 font-semibold text-fg">Le reste, par thème</h2>
            <p className="m-0 text-sm text-muted">Les news {periodLabel} hors « À lire d&apos;abord ». Un thème ouvre le fil sur {filLabel}, la période la plus proche.</p>
            <ul className="m-0 flex list-none flex-col p-0">
              {themes.map(([slug, t]) => {
                const row = (
                  <>
                    <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: colorOf(slug === "autre" ? null : slug) }} aria-hidden="true" />
                    <span className="min-w-0 flex-1">{catName.get(slug) ?? "Sans thème"}</span>
                    <span className="text-sm tabular-nums text-subtle">{plural(t.total, "news", "news")}</span>
                    <span className={`w-24 text-right text-sm ${t.mine ? "font-semibold text-accent" : "text-subtle"}`}>{t.mine ? `${t.mine} pour toi` : "rien pour toi"}</span>
                  </>
                );
                return (
                  <li key={slug} className="border-b border-line last:border-b-0">
                    {slug === "autre" ? (
                      <div className="flex min-h-12 items-center gap-3 text-body">{row}</div>
                    ) : (
                      <Link href={`/fil?periode=${filPeriod}&cat=${encodeURIComponent(slug)}`} className="flex min-h-12 items-center gap-3 text-body hover:text-fg">
                        {row}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="m-0 text-sm">
              <Link href="/" className={link}>Le briefing complet</Link> · <Link href={`/fil?periode=${filPeriod}`} className={link}>Tout le fil</Link>
            </p>
          </section>
        )}

        {!nothingForMe && <PendingBlock p={waiting} ctx={pendingCtx} moreHref={`/fil?periode=${filPeriod}&tri=recent`} />}
      </div>

      <aside className="flex w-full flex-col gap-5 lg:w-80 lg:shrink-0">
        {bubbles.length > 0 && (
          <section aria-labelledby="h-carte" className={railBox}>
            <h2 id="h-carte" className={railTitle}>Carte du jour</h2>
            <div className="overflow-hidden rounded-lg bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]">
              <BubbleMap bubbles={bubbles} width={400} height={360} label="Carte des affaires des dernières 24 h" />
            </div>
            <Link href="/" className={`text-sm ${link}`}>La carte en grand dans le briefing</Link>
          </section>
        )}

        <section aria-labelledby="h-etat" className={railBox}>
          <h2 id="h-etat" className={railTitle}>État de la veille</h2>
          {/* Dernier passage réussi de chaque étape ; plus de 2 h sans passage : couleur d'alerte et horloge */}
          <PipelineStatus stages={pipeline} />
          <ul className="m-0 flex list-none flex-col gap-1.5 border-t border-line p-0 pt-3 text-sm text-body">
            <li>
              {pending > 0 ? (
                <a href="#en-attente" className={link}>
                  {pending} news en attente du prochain tri, à {formatTime(new Date(waiting.next))}
                </a>
              ) : (
                "Tri à jour"
              )}
            </li>
            <li>
              {failing === null ? (
                "État des sources indisponible"
              ) : failing > 0 ? (
                <Link href="/reglages?filtre=erreur" className={link}>
                  {plural(failing, "source")} en erreur
                </Link>
              ) : (
                "Aucune source en erreur"
              )}
            </li>
          </ul>
        </section>

        {deadlines.length > 0 && (
          <section aria-labelledby="h-dates" className={railBox}>
            <h2 id="h-dates" className={railTitle}>Échéances à venir</h2>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
              {deadlines.map((dl) => (
                <li key={`${dl.date}-${dl.id}-${dl.what}`} className="flex gap-3">
                  <span className="w-20 shrink-0 font-semibold text-accent">{dayLabel(dl.date)}</span>
                  <Link href={viewHref({ periode: "7j" }, "loupe", { news: dl.id })} className="min-w-0 flex-1 text-body hover:text-fg">
                    {dl.what.charAt(0).toUpperCase() + dl.what.slice(1)}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {questions.length > 0 && (
          <section aria-labelledby="h-questions" className={railBox}>
            <h2 id="h-questions" className={railTitle}>Tes questions</h2>
            {advanced.length ? (
              <ul className="m-0 flex list-none flex-col gap-3 p-0 text-sm">
                {advanced.slice(0, 3).map((q) => (
                  <li key={q.id} className="flex flex-col gap-0.5">
                    <Link href="/questions" className="font-semibold text-body hover:text-fg">
                      {q.text}
                    </Link>
                    <span className="text-xs text-accent">{STATUS_LABEL[q.status]}</span>
                    {q.summary && <span className="text-muted">{firstSentence(q.summary, 160)}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted">Rien de neuf {periodLabel} sur tes {plural(questions.length, "question")}.</p>
            )}
            <Link href="/questions" className={`text-sm ${link}`}>
              {advanced.length > 3 ? `Voir les ${advanced.length} questions qui ont avancé` : "Voir mes questions"}
            </Link>
          </section>
        )}

        {topicRows.length > 0 && (
          <section aria-labelledby="h-suivis" className={railBox}>
            <h2 id="h-suivis" className={railTitle}>Dans tes suivis</h2>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
              {topicRows.map(({ t, n }) => (
                <li key={t.id}>
                  <Link href={`/fil?sujet=${encodeURIComponent(t.slug)}`} className="flex justify-between gap-3 text-body hover:text-fg">
                    <span>{t.name}</span>
                    <span className={n ? "font-semibold text-accent" : "text-subtle"}>{n ? plural(n, "nouvelle") : "rien de neuf"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}
