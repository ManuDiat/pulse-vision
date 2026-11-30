/**
 * Données communes aux vues : les news d'une période, classées (ampleur, pertinence, rédactions),
 * avec les noms de leurs dossiers. Les vues chargent ensuite en entier les seules news qu'elles affichent.
 */
import { shownNewsTitle, type ReadLang, type TitleFields } from "@/lib/readlang";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LIGHT_SELECT, chunks, fetchPaged, rankRows, type LightRow, type Ranked } from "@/lib/tiers";

export const VIEW_PERIODS = { "1h": ["1 h", 1], "4h": ["4 h", 4], "6h": ["6 h", 6], "12h": ["12 h", 12], "24h": ["24 h", 24], "72h": ["3 jours", 72], "7j": ["7 jours", 168] } as const;
export type ViewPeriod = keyof typeof VIEW_PERIODS;

/**
 * Filtres communs à toutes les vues (déjà validés). `theme`, `suivi` et `acteur` peuvent contenir plusieurs
 * valeurs séparées par des virgules (« llm,outils ») : lire avec themesOf / suivisOf / acteursOf.
 */
export type ViewBase = { periode?: string; theme?: string; suivi?: string; acteur?: string };
const listOf = (v: string | undefined) => (v ? v.split(",").filter(Boolean) : []);
/** Thèmes choisis (vide = tous) */
export const themesOf = (base: ViewBase) => listOf(base.theme);
/** Sujets suivis choisis (slugs, vide = tous) */
export const suivisOf = (base: ViewBase) => listOf(base.suivi);
/** Acteurs repérés choisis (slugs, vide = tous) */
export const acteursOf = (base: ViewBase) => listOf(base.acteur);
/** Lien vers une vue en gardant la période et le thème ; les valeurs sont encodées */
export function viewHref(base: ViewBase, v: string, extra: Record<string, string | number | undefined> = {}): string {
  const qs = new URLSearchParams();
  qs.set("v", v);
  for (const [k, val] of Object.entries({ ...base, ...extra })) if (val !== undefined && val !== "") qs.set(k, String(val));
  return `/vues?${qs.toString()}`;
}

/** `shown` : titre à afficher selon la langue de lecture (title_fr reste la base des calculs sur les mots) */
export type ViewRow = Ranked & { kind: string | null; x_views: number | null; x_count: number | null; shown: string | null; lang: string | null };
export type ViewData = { rows: ViewRow[]; dossiers: Map<number, string>; error: { message: string } | null };

/**
 * Liens news ↔ sujets suivis, par lots de news et paginés (une news peut être dans plusieurs sujets :
 * un lot peut dépasser les 1 000 lignes que renvoie la base d'un coup).
 */
export async function topicLinks(
  supabase: SupabaseClient,
  clusterIds: number[],
  topicIds: number[],
): Promise<{ links: { cluster_id: number; topic_id: number }[]; error: { message: string } | null }> {
  const links: { cluster_id: number; topic_id: number }[] = [];
  if (!clusterIds.length || !topicIds.length) return { links, error: null };
  for (const part of chunks(clusterIds)) {
    const { data, error } = await fetchPaged<{ cluster_id: number; topic_id: number }>(
      (from, to) => supabase.from("cluster_topics").select("cluster_id, topic_id").in("topic_id", topicIds).in("cluster_id", part).order("cluster_id").order("topic_id").range(from, to),
      part.length * topicIds.length + 1000,
    );
    if (error) return { links, error };
    links.push(...data);
  }
  return { links, error: null };
}

/**
 * `themes` : thèmes gardés (vide = tous). `topicIds` et `actors` : sujets suivis et acteurs repérés ; une news est
 * gardée si elle parle d'au moins un d'entre eux (union), puis seulement dans les thèmes choisis.
 */
export async function loadViewData(
  supabase: SupabaseClient,
  hours: number,
  themes: string[] = [],
  topicIds: number[] = [],
  mode: ReadLang = "vo",
  actors: ((title: string) => boolean)[] = [],
): Promise<ViewData> {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  // Sujets seuls : jointure en base. Avec des acteurs (reconnus dans le titre), on filtre après lecture.
  const joinTopics = topicIds.length > 0 && actors.length === 0;
  const { data, error } = await fetchPaged<LightRow & TitleFields & { kind: string | null; scored_at: string | null; x_views: number | null; x_count: number | null }>((from, to) => {
    let q = supabase
      .from("clusters")
      .select(`${LIGHT_SELECT}, kind, scored_at, x_views, x_count, title, title_full, title_en, lang${joinTopics ? ", ft:cluster_topics!inner(topic_id)" : ""}`)
      .gte("first_at", since)
      .gt("source_count", 0)
      .eq("x_only", false)
      .not("scored_at", "is", null)
      .or("kind.is.null,kind.neq.depot")
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (themes.length === 1) q = q.eq("category", themes[0]);
    else if (themes.length > 1) q = q.in("category", themes);
    if (joinTopics) q = topicIds.length === 1 ? q.eq("ft.topic_id", topicIds[0]) : q.in("ft.topic_id", topicIds);
    return q.order("first_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  });
  if (error) return { rows: [], dossiers: new Map(), error };
  let usable = data.filter((c) => c.scored_at && c.kind !== "depot");
  if (actors.length) {
    const inTopic = new Set<number>();
    if (topicIds.length) {
      const { links, error: linkError } = await topicLinks(supabase, usable.map((c) => c.id), topicIds);
      if (linkError) return { rows: [], dossiers: new Map(), error: linkError };
      for (const l of links) inTopic.add(l.cluster_id);
    }
    usable = usable.filter((c) => {
      const t = c.title_fr ?? c.title ?? "";
      return inTopic.has(c.id) || actors.some((test) => test(t));
    });
  }
  const ranked = await rankRows(supabase, usable, hours);
  if (ranked.error) return { rows: [], dossiers: new Map(), error: ranked.error };
  const extra = new Map(usable.map((c) => [c.id, c]));
  const rows = ranked.rows.map((r) => {
    const e = extra.get(r.id);
    return { ...r, kind: e?.kind ?? null, x_views: e?.x_views ?? null, x_count: e?.x_count ?? null, shown: e ? shownNewsTitle(e, mode) : r.title_fr, lang: e?.lang ?? null };
  });
  const dossiers = new Map<number, string>();
  const ids = [...new Set(rows.map((r) => r.dossier_id).filter((d): d is number => d != null))];
  for (const part of chunks(ids)) {
    const { data: ds } = await supabase.from("dossiers").select("id, title_fr").in("id", part);
    for (const d of (ds ?? []) as { id: number; title_fr: string | null }[]) if (d.title_fr?.trim()) dossiers.set(d.id, d.title_fr);
  }
  // Dossier encore sans titre : il prend celui de sa news la plus importante (plus de « Dossier sans nom »)
  for (const r of [...rows].sort((a, b) => b.weight - a.weight)) {
    if (r.dossier_id != null && !dossiers.has(r.dossier_id)) {
      const name = (r.shown ?? r.title_fr)?.trim();
      if (name) dossiers.set(r.dossier_id, name);
    }
  }
  return { rows, dossiers, error: null };
}

/**
 * Une ligne par affaire : dans les vues qui listent « les news les plus importantes », les épisodes d'un même
 * dossier (ex. vingt articles sur l'affaire Jensen Huang) se replient sous le plus important, comme dans le Fil.
 * Renvoie les `n` premières têtes dans l'ordre de `cmp`, avec le nombre d'autres épisodes de la période (`more`).
 */
export function topByAffair<T extends ViewRow>(rows: T[], n: number, cmp: (a: T, b: T) => number): { r: T; more: number }[] {
  const sorted = [...rows].sort(cmp);
  const seen = new Map<number, { r: T; more: number }>();
  const out: { r: T; more: number }[] = [];
  for (const r of sorted) {
    if (r.dossier_id != null) {
      const head = seen.get(r.dossier_id);
      if (head) {
        head.more++;
        continue;
      }
    }
    const it = { r, more: 0 };
    if (r.dossier_id != null) seen.set(r.dossier_id, it);
    if (out.length < n) out.push(it);
  }
  return out;
}
