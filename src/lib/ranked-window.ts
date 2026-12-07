import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/supabase";
import { SHORT_CACHE_SECONDS } from "@/lib/cached";
import { TITLE_EXTRA } from "@/lib/readlang";
import { LIGHT_SELECT, fetchPaged, rankInputs, rankWith, type LightRow, type RankInputs, type Ranked } from "@/lib/tiers";

/**
 * Classement gardé en mémoire (vitesse du site, 03/12, accord d'Emmanuel) : le Briefing, le Fil (tri Importance)
 * et l'Accueil relisaient toutes les news de la période et refaisaient le classement à chaque ouverture
 * (1 à 4 s selon la page, même base au calme). Les news ne changent qu'à la collecte (toutes les heures) :
 * on garde 2 minutes les lignes légères et les lectures du classement (rédactions, sujets suivis, goûts).
 *
 * Tes avis restent appliqués à chaque visite : les avis actuels de la période sont relus (lecture courte),
 * puis la page filtre et classe sans autre lecture. Seul l'effet d'un nouveau vote sur tes goûts attend
 * le prochain calcul (2 minutes au plus). Une lecture ratée n'est jamais gardée : l'appelant relit alors comme avant.
 *
 * Seulement jusqu'à 24 h : au-delà, la période dépasse la taille qu'une entrée de mémoire peut garder (2 Mo).
 */
export const RANKED_MAX_HOURS = 24;

/**
 * Âge maximal d'une période gardée (07/12). Passé 2 minutes, la mémoire de Next sert quand même l'ancienne valeur
 * et ne la recalcule qu'en arrière-plan. Après une nuit sans onglet ouvert, la valeur gardée avait plusieurs heures :
 * une fois retirées les news sorties de la période, il ne restait rien, et le Briefing affichait « 0 news » jusqu'au
 * clic suivant. Au-delà de cet âge, on relit directement (comme avant la mémoire) pendant que la mémoire se refait.
 */
const MAX_AGE_MS = 10 * 60_000;

export type WindowRow = LightRow & {
  kind: string | null;
  scored_at: string | null;
  ai_hidden: string | null;
  first_seen_at: string;
  title: string | null;
  title_full: string | null;
  title_en: string | null;
  lang: string | null;
};
const WINDOW_SELECT = `${LIGHT_SELECT}, kind, scored_at, ai_hidden, first_seen_at, ${TITLE_EXTRA}`;

type Stored = {
  since: string;
  /** Heure de la lecture gardée (ms) */
  at: number;
  rows: WindowRow[];
  editors: [number, number][];
  topicIds: [number, number[]][];
  taste: { themes: [string, number][] | null; scores: [number, number][]; embed: boolean };
};

/** Toutes les news (articles de presse, hors posts X seuls) apparues sur la période, avec ou sans avis, et leurs lectures de classement */
const windowCached = unstable_cache(
  async (hours: number, category: string | null, topicId: number | null): Promise<Stored> => {
    const supabase = db();
    const since = new Date(Date.now() - hours * 3600_000).toISOString();
    const join = topicId != null ? ", ft:cluster_topics!inner(topic_id)" : "";
    const { data: rows, error } = await fetchPaged<WindowRow>((from, to) => {
      let q = supabase
        .from("clusters")
        .select(`${WINDOW_SELECT}${join}` as typeof WINDOW_SELECT)
        .gte("first_at", since)
        .gt("source_count", 0)
        .eq("x_only", false);
      if (category) q = q.eq("category", category);
      if (topicId != null) q = q.eq("ft.topic_id", topicId);
      return q.order("first_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
    });
    if (error) throw new Error(error.message);
    // La jointure des sujets n'a servi qu'à filtrer : on ne la garde pas
    const clean = rows.map((r) => {
      const o = { ...r } as WindowRow & { ft?: unknown };
      delete o.ft;
      return o as WindowRow;
    });
    const scored = clean.filter((r) => r.scored_at).map((r) => r.id);
    const { inputs, error: rankError } = await rankInputs(supabase, scored);
    if (!inputs) throw new Error(rankError?.message ?? "lecture du classement");
    return {
      since,
      at: Date.now(),
      rows: clean,
      editors: [...inputs.editors],
      topicIds: [...inputs.topicIds],
      taste: { themes: inputs.taste.themes ? [...inputs.taste.themes] : null, scores: [...inputs.taste.scores], embed: inputs.taste.embed },
    };
  },
  ["classement-v1"],
  { revalidate: SHORT_CACHE_SECONDS, tags: ["memoire-courte"] },
);

export type RankedWindow = {
  /** News de la période, avis à jour ; filtrées selon hideDisliked */
  rows: WindowRow[];
  /** Classe des lignes de la période (sans lecture) ; periodHours règle la fraîcheur (par défaut la période) */
  rank: (light: LightRow[], periodHours?: number) => Ranked[];
};

/**
 * La période (jusqu'à 24 h) gardée en mémoire, avec les avis relus maintenant.
 * hideDisliked : écarte « Pas pour moi » et les news masquées par l'IA, sauf « Intéressant » (comme le filtre des pages).
 * Renvoie null si la période est trop longue ou si une lecture rate : la page relit alors comme avant.
 */
export async function rankedWindow(opts: {
  hours: number;
  category?: string | null;
  topicId?: number | null;
  hideDisliked?: boolean;
}): Promise<RankedWindow | null> {
  const { hours, category = null, topicId = null, hideDisliked = true } = opts;
  if (hours > RANKED_MAX_HOURS) return null;
  let stored: Stored;
  try {
    stored = await windowCached(hours, category, topicId);
  } catch (e) {
    console.error("rankedWindow", e instanceof Error ? e.message : e);
    return null;
  }
  // Valeur gardée trop vieille (ou d'avant ce correctif, sans heure) : lecture directe, la mémoire se refait en arrière-plan
  if (typeof stored.at !== "number" || Date.now() - stored.at > MAX_AGE_MS) return null;
  // Avis actuels de la période : quelques dizaines de lignes. Une news sans ligne ici n'a plus d'avis.
  const { data: verdicts, error } = await db().from("clusters").select("id, verdict").gte("first_at", stored.since).not("verdict", "is", null);
  if (error) return null;
  const now = new Map(((verdicts ?? []) as { id: number; verdict: number }[]).map((v) => [v.id, v.verdict]));
  const cutoff = Date.now() - hours * 3600_000;
  const rows = stored.rows
    // La période glisse : une news sortie de la fenêtre depuis la mise en mémoire n'y est plus
    .filter((r) => Date.parse(r.first_at) >= cutoff)
    .map((r) => {
      const verdict = now.get(r.id) ?? null;
      return verdict === r.verdict ? r : { ...r, verdict };
    })
    .filter((r) => !hideDisliked || r.verdict === 1 || (r.verdict === null && r.ai_hidden === null));
  const inputs: RankInputs = {
    editors: new Map(stored.editors),
    topicIds: new Map(stored.topicIds),
    taste: { themes: stored.taste.themes ? new Map(stored.taste.themes) : null, scores: new Map(stored.taste.scores), embed: stored.taste.embed },
  };
  return { rows, rank: (light, periodHours = hours) => rankWith(light, inputs, periodHours) };
}
