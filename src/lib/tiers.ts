/**
 * Étages d'importance, communs au Fil (tri « Importance ») et au Briefing :
 * À la une (news majeures), Pour toi (dans les goûts d'Emmanuel), Notables, puis En bref.
 * On classe d'abord des lignes légères, puis on ne charge en entier que les news affichées.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLUSTER_SELECT, type Cluster } from "@/components/NewsCard";
import { magnitudeOf, magnitudeWeight, type Magnitude } from "@/lib/magnitude";
import { halfLifeFor, priorityOf, weightOf } from "@/lib/priority";
import { getRising } from "@/lib/rising-server";
import { getReadLang } from "@/lib/readlang-server";
import { loadMemories } from "@/lib/memory";

export const LIGHT_SELECT = "id, relevance, popularity, first_at, scope, consequence, verdict, category, title_fr, dossier_id, press_reliability";
export type LightRow = {
  id: number;
  relevance: number | null;
  popularity: number;
  first_at: string;
  scope: number | null;
  consequence: number | null;
  verdict: number | null;
  category: string | null;
  title_fr: string | null;
  dossier_id: number | null;
  press_reliability: number | null;
};
/**
 * weight : poids de l'ampleur (taille des ronds) ; heft : poids de la news sans la fraîcheur (src/lib/priority.ts) ;
 * forMe : la priorité, qui range tous les étages.
 */
/** taste : note de goût par empreintes de sens (−1 à 1), lue seulement quand elle est activée ; null sinon */
export type Ranked = LightRow & { m: Magnitude; weight: number; heft: number; forMe: number; editors: number; followed: boolean; topicIds: number[]; taste: number | null };

/** Période par défaut du Briefing, partagée avec la lecture de Beyond (src/lib/beyond.ts) */
export const BRIEFING_HOURS = 24;
/** Les dépôts de code bruts restent dans le fil ; les news pas encore notées attendent leur résumé */
export const inBriefing = (c: { scored_at: string | null; kind: string | null }) => !!c.scored_at && c.kind !== "depot";

export type TierLimits = { une: number; pourToi: number; pourToiMinRelevance: number; notables: number; brief: number };
/**
 * Étages du Briefing, partagés avec la lecture de Beyond.
 * Pour toi : pertinence ≥ 58, soit au moins « dans ses thèmes » et « un fait nouveau clair » (fit 2, value 2)
 */
export const BRIEFING_LIMITS: TierLimits = { une: 4, pourToi: 5, pourToiMinRelevance: 58, notables: 8, brief: 40 };
/** Ronds de la carte : plus sur une semaine */
export const BUBBLES_MAX = { short: 9, week: 12 };
/** Pépites X : posts X sans article de presse, choisis d'abord selon tes goûts */
export const GEMS_COUNT = 5;
/** suites : autres épisodes du même dossier, repliés sous la news mère (la plus prioritaire du dossier sur la période) */
export type Tiers = { une: Cluster[]; pourToi: Cluster[]; notables: Cluster[]; brief: Cluster[]; briefTotal: number; mag: Map<number, Magnitude>; suites: Map<number, Cluster[]> };

/** PostgREST : une liste d'ids trop longue dépasse la taille d'une URL, on découpe */
export const chunks = <T,>(xs: T[], n = 250): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/**
 * Tri « Pour moi » : surtout la pertinence, puis la reprise et la fraîcheur (demi-vie 6 h).
 * Une news pas encore notée reçoit une pertinence neutre pour ne pas disparaître.
 */
export function forMeScore(c: { relevance: number | null; popularity: number; first_at: string }): number {
  const ageHours = Math.max(0, (Date.now() - new Date(c.first_at).getTime()) / 3600_000);
  const fresh = 100 * 0.5 ** (ageHours / 6);
  return 0.6 * (c.relevance ?? 60) + 0.25 * c.popularity + 0.15 * fresh;
}

/**
 * Nombre de rédactions indépendantes de chaque news, rangé dans `into`.
 * Lu dans clusters.editors, rempli à la collecte (migration 0069) : rapide. Pour une news dont la colonne
 * est vide (ou si la colonne n'existe pas encore), secours par la vue cluster_editors, recalculée à la volée.
 * Une liste de plus de 250 ids est découpée par l'appelant (taille d'URL).
 */
export async function readEditors(supabase: SupabaseClient, ids: number[], into: Map<number, number>): Promise<{ message: string } | null> {
  if (!ids.length) return null;
  const missing = new Set(ids);
  const stored = await supabase.from("clusters").select("id, editors").in("id", ids);
  if (!stored.error)
    for (const r of (stored.data ?? []) as { id: number; editors: number | null }[])
      if (r.editors != null) {
        into.set(r.id, r.editors);
        missing.delete(r.id);
      }
  if (!missing.size) return null;
  const { data, error } = await supabase.from("cluster_editors").select("cluster_id, editors").in("cluster_id", [...missing]);
  for (const r of (data ?? []) as { cluster_id: number; editors: number }[]) into.set(r.cluster_id, r.editors);
  return error;
}

/** Ce que le classement lit en base pour chaque news : rédactions, sujets suivis, goûts (src/lib/ranked-window.ts les garde en mémoire) */
export type RankInputs = { editors: Map<number, number>; topicIds: Map<number, number[]>; taste: Awaited<ReturnType<typeof tasteBonus>> };

/** Ajoute l'ampleur, les poids et la priorité à des lignes légères. periodHours : la période regardée (fraîcheur). */
export async function rankRows(supabase: SupabaseClient, light: LightRow[], periodHours = 24): Promise<{ rows: Ranked[]; error: { message: string } | null }> {
  const { inputs, error } = await rankInputs(supabase, light.map((c) => c.id));
  if (!inputs) return { rows: [], error };
  return { rows: rankWith(light, inputs, periodHours), error: null };
}

/** Lectures du classement (rédactions, sujets suivis, goûts) pour ces news ; une lecture ratée renvoie l'erreur */
export async function rankInputs(supabase: SupabaseClient, ids: number[]): Promise<{ inputs: RankInputs | null; error: { message: string } | null }> {
  const editors = new Map<number, number>();
  /** Sujets suivis de chaque news (vide : aucun) ; followed = au moins un */
  const topicIds = new Map<number, number[]>();
  // Une lecture ratée ne doit pas passer pour « aucune rédaction » : on renvoie l'erreur.
  // Le bonus de goût est lu en même temps (une lecture ratée le désactive seulement)
  const [aux, taste] = await Promise.all([
    Promise.all(
      chunks(ids).flatMap((part) => [
        readEditors(supabase, part, editors),
        supabase
          .from("cluster_topics")
          .select("cluster_id, topic_id")
          .in("cluster_id", part)
          .then(({ data, error }) => {
            for (const r of (data ?? []) as { cluster_id: number; topic_id: number }[]) {
              const t = topicIds.get(r.cluster_id);
              if (t) t.push(r.topic_id);
              else topicIds.set(r.cluster_id, [r.topic_id]);
            }
            return error;
          }),
      ]),
    ),
    tasteBonus(supabase, ids),
  ]);
  const error = aux.find(Boolean) ?? null;
  if (error) return { inputs: null, error };
  return { inputs: { editors, topicIds, taste }, error: null };
}

/** Classement sans lecture : à partir des lignes légères et des lectures déjà faites (rankInputs) */
export function rankWith(light: LightRow[], { editors, topicIds, taste }: RankInputs, periodHours = 24): Ranked[] {
  const halfLife = halfLifeFor(periodHours);
  const now = Date.now();
  return light.map((raw) => {
    // Bonus appris de la navigation (si activé) : de −5 à +10 points sur « Toi », selon le thème ;
    // note de goût par empreintes (si activée) : de −8 à +8 points
    const t = taste.scores.get(raw.id) ?? null;
    const bonus =
      raw.relevance == null
        ? 0
        : (taste.themes && raw.category ? taste.themes.get(raw.category) ?? 0 : 0) + (taste.embed && t !== null ? Math.round(TASTE_EMBED_POINTS * t) : 0);
    const c = bonus ? { ...raw, relevance: Math.max(0, Math.min(100, raw.relevance! + bonus)) } : raw;
    const ed = editors.get(c.id) ?? 0;
    const followed = topicIds.has(c.id);
    const input = { ...c, editors: ed, pressReliability: c.press_reliability, followed };
    return {
      ...c,
      editors: ed,
      followed,
      topicIds: topicIds.get(c.id) ?? [],
      taste: t,
      m: magnitudeOf(c.scope, c.consequence, ed),
      weight: magnitudeWeight(c.scope, c.consequence, ed),
      heft: weightOf(input),
      forMe: priorityOf(input, halfLife, now),
    };
  });
}

/** Effet maximal de la note de goût par empreintes sur la pertinence, une fois activée */
export const TASTE_EMBED_POINTS = 8;

/**
 * Ce que le site a appris des goûts, lu à chaque classement :
 * - themes : bonus par thème appris de la navigation (migration 0036), si app_config.taste_bonus vaut 'on', ou 'auto'
 *   (migration 0070 : actif seulement à partir de 200 gestes, taste_bonus_auto renvoie rien avant) ;
 * - scores : note de goût par empreintes de sens de chaque news (migration 0056), calculée seulement quand
 *   app_config.taste_embed vaut 'on' ; à l'essai, seul l'aperçu de Réglages > Apprentissage la calcule.
 * Les interrupteurs sont lus d'abord : rien n'est calculé pour rien. Une lecture ratée laisse l'ordre tel quel.
 */
export async function tasteBonus(
  supabase: SupabaseClient,
  ids: number[] = [],
): Promise<{ themes: Map<string, number> | null; scores: Map<number, number>; embed: boolean }> {
  const { data: flags } = await supabase.from("app_config").select("key, value").in("key", ["taste_bonus", "taste_embed"]);
  const list = (flags ?? []) as { key: string; value: string }[];
  const on = new Set(list.filter((f) => f.value === "on").map((f) => f.key));
  const auto = list.some((f) => f.key === "taste_bonus" && f.value === "auto");
  const embed = on.has("taste_embed");
  const [scored, affinity] = await Promise.all([
    embed ? tasteScores(supabase, ids) : null,
    on.has("taste_bonus") ? supabase.rpc("taste_affinity") : auto ? supabase.rpc("taste_bonus_auto") : null,
  ]);
  const scores = scored ?? new Map<number, number>();
  const themes =
    affinity && !affinity.error && Array.isArray(affinity.data)
      ? new Map((affinity.data as { category: string; bonus: number }[]).filter((r) => r.bonus).map((r) => [r.category, r.bonus]))
      : null;
  return { themes, scores, embed };
}

/** Note de goût de chaque news, 1000 à la fois : au-delà, Supabase coupe la réponse et les autres news restaient sans note (vue 7 jours) */
async function tasteScores(supabase: SupabaseClient, ids: number[]): Promise<Map<number, number>> {
  const scores = new Map<number, number>();
  for (const part of chunks(ids, 1000)) {
    const { data, error } = await supabase.rpc("taste_scores", { p_ids: part });
    if (error || !Array.isArray(data)) continue;
    for (const r of data as { cluster_id: number; taste: number }[]) if (Number.isFinite(r.taste)) scores.set(r.cluster_id, r.taste);
  }
  return scores;
}

/** Charge en entier les news demandées, dans l'ordre donné */
export async function loadFull(supabase: SupabaseClient, ids: number[]): Promise<{ byId: Map<number, Cluster>; error: { message: string } | null }> {
  const byId = new Map<number, Cluster>();
  // Signal « Ça monte » : une lecture par requête (cache), lancée en parallèle des news
  const rising = getRising();
  for (const part of chunks(ids, 120)) {
    const r = await supabase.from("clusters").select(CLUSTER_SELECT).in("id", part);
    if (r.error) return { byId, error: r.error };
    for (const c of (r.data ?? []) as unknown as Cluster[]) byId.set(c.id, c);
  }
  const up = await rising;
  for (const c of byId.values()) c.rising = up.get(c.id) ?? null;
  // Mémoire de la carte : ce qui a changé depuis la dernière lecture (rien si la lecture échoue)
  try {
    const mems = await loadMemories(supabase, [...byId.values()], await getReadLang());
    for (const [id, m] of mems) {
      const c = byId.get(id);
      if (c) c.memory = m.memory;
    }
  } catch {
    /* hors requête (pas de cookie) ou table absente : cartes sans Mémoire */
  }
  return { byId, error: null };
}

/** Priorité, puis à égalité la plus importante pour le monde (ampleur), puis la plus reprise */
export const byPriority = (a: Ranked, b: Ranked) =>
  b.forMe - a.forMe || b.weight - a.weight || b.editors - a.editors || b.popularity - a.popularity || b.id - a.id;
/** Reprise minimale pour compter comme confirmée : au moins 2 rédactions indépendantes */
export const CONFIRMED_EDITORS = 2;
const confirmed = (c: Ranked) => (c.editors >= CONFIRMED_EDITORS ? 1 : 0);
/** Les news confirmées d'abord, puis par priorité */
export const byConfirmed = (a: Ranked, b: Ranked) => confirmed(b) - confirmed(a) || byPriority(a, b);
const byDate = (a: Ranked, b: Ranked) => Date.parse(b.first_at) - Date.parse(a.first_at) || b.id - a.id;
/** Suites repliées sous une news mère : 3 au plus */
const SUITES_MAX = 3;

/**
 * Une news par dossier dans les étages : la plus prioritaire de la période. Les autres épisodes sont repliés dessous.
 * Sans dossier, chaque news reste seule (les doublons, eux, sont fusionnés par la notation).
 */
export function foldDossiers(rows: Ranked[]): { heads: Ranked[]; suites: Map<number, Ranked[]> } {
  const byDossier = new Map<number, Ranked[]>();
  const heads: Ranked[] = [];
  for (const r of rows) {
    if (r.dossier_id == null) heads.push(r);
    else {
      const g = byDossier.get(r.dossier_id);
      if (g) g.push(r);
      else byDossier.set(r.dossier_id, [r]);
    }
  }
  const suites = new Map<number, Ranked[]>();
  for (const items of byDossier.values()) {
    // Une news majeure reste la tête de son dossier, pour ne jamais disparaître de « À la une »
    const [head, ...rest] = [...items].sort((a, b) => Number(b.m === "majeure") - Number(a.m === "majeure") || byPriority(a, b));
    heads.push(head);
    if (rest.length) suites.set(head.id, rest.sort(byDate));
  }
  return { heads, suites };
}

/** Répartit des news classées en étages (ids dans l'ordre d'affichage), sans rien lire */
export function pickTiers(all: Ranked[], lim: TierLimits) {
  const { heads: rows, suites: folded } = foldDossiers(all);
  const taken = new Set<number>();
  const take = (xs: Ranked[], max: number) => {
    const out = xs.filter((c) => !taken.has(c.id)).slice(0, max);
    for (const c of out) taken.add(c.id);
    return out.map((c) => c.id);
  };
  // À la une : seulement les news au badge Majeure, rangées par priorité ; une majeure reprise par une
  // seule rédaction passe après celles que d'autres ont confirmées (demande d'Emmanuel du 2/12)
  const une = take(rows.filter((c) => c.m === "majeure").sort(byConfirmed), lim.une);
  const pourToi = take(
    rows.filter((c) => c.verdict === 1 || (c.relevance ?? 0) >= lim.pourToiMinRelevance || c.followed).sort(byPriority),
    lim.pourToi,
  );
  const notables = take(rows.filter((c) => c.m !== "mineure").sort(byPriority), lim.notables);
  const rest = rows.filter((c) => !taken.has(c.id)).sort(byDate);
  return { une, pourToi, notables, briefIds: rest.slice(0, lim.brief).map((c) => c.id), briefTotal: rest.length, folded };
}

/** Répartit des news classées en étages, puis charge celles qui seront affichées */
export async function buildTiers(supabase: SupabaseClient, all: Ranked[], lim: TierLimits): Promise<{ tiers: Tiers | null; error: { message: string } | null }> {
  const { une, pourToi, notables, briefIds, briefTotal, folded } = pickTiers(all, lim);
  // Suites des news affichées en carte (pas des brèves d'une ligne)
  const suiteIds = new Map<number, number[]>();
  for (const id of [...une, ...pourToi, ...notables]) {
    const s = folded.get(id);
    if (s) suiteIds.set(id, s.slice(0, SUITES_MAX).map((c) => c.id));
  }
  const { byId, error } = await loadFull(supabase, [...une, ...pourToi, ...notables, ...briefIds, ...[...suiteIds.values()].flat()]);
  if (error) return { tiers: null, error };
  const get = (xs: number[]) => xs.map((id) => byId.get(id)).filter((c): c is Cluster => !!c);
  const mag = new Map(all.map((c) => [c.id, c.m]));
  const suites = new Map([...suiteIds.entries()].map(([id, xs]) => [id, get(xs)]));
  return { tiers: { une: get(une), pourToi: get(pourToi), notables: get(notables), brief: get(briefIds), briefTotal, mag, suites }, error: null };
}

/**
 * Lit toutes les lignes d'une requête par pages de 1000 (plafond de lignes de Supabase),
 * dans un ordre stable fourni par l'appelant, jusqu'à `max` lignes.
 */
export async function fetchPaged<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  max = 6000,
  size = 1000,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; from < max; from += size) {
    const { data, error } = await page(from, Math.min(from + size, max) - 1);
    if (error) return { data: out, error };
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < size) break;
  }
  return { data: out, error: null };
}
