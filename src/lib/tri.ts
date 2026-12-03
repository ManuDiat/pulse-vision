import "server-only";
import { nextNotationAt } from "@/components/statut/model";
import { db } from "@/lib/supabase";
import { requireAuth } from "@/lib/session";
import { describe } from "@/components/NewsCard";
import { LIGHT_SELECT, fetchPaged, foldDossiers, loadFull, rankRows, byPriority, type LightRow, type Ranked } from "@/lib/tiers";
import { getCategories } from "@/lib/shared-reads";
import { getReadLang } from "@/lib/readlang-server";
import { colorOf } from "@/components/BubbleMap";
import { toNews, type LaboNews, type LaboTheme } from "@/lib/labo";

/** Fenêtres du tri rapide, au choix d'Emmanuel (1/12) ; 48 h par défaut */
export const TRI_WINDOWS = [12, 24, 48, 168] as const;
export const TRI_HOURS = 48;
export const triHours = (v: string | undefined): number => ((TRI_WINDOWS as readonly number[]).includes(Number(v)) ? Number(v) : TRI_HOURS);

/** Une news de la période pas encore chargée : juste de quoi savoir si elle est encore en vie */
export type TriLight = { id: number; firstAt: number; latestAt: number; kind: string | null; magnitude: string | null };
export type TriData = {
  now: number;
  news: LaboNews[];
  rest: TriLight[];
  themes: LaboTheme[];
  error: string | null;
  /** News de la période pas encore notées : elles rejoignent le tri après le prochain passage (null si le compte a échoué) */
  pending: number | null;
  /** Départ du prochain tri IA (ms) */
  nextAt: number;
};

/**
 * Premier lot chargé en entier ; les suivants arrivent pendant le tri (loadTriBatch), par TRI_BATCH.
 * 30 et non plus 120 (vitesse, 01/12) : la page arrivait avec 120 news complètes, soit un envoi lourd à préparer et à lire.
 */
export const TRI_FIRST = 30;
export { TRI_BATCH } from "@/lib/tri-config";
type Row = LightRow & { kind: string | null; scored_at: string | null };
const ROW_SELECT = `${LIGHT_SELECT}, kind, scored_at`;

async function themesOf(): Promise<LaboTheme[]> {
  const catsRes = await getCategories();
  return ((catsRes.data ?? []) as { slug: string; name: string }[]).filter((c) => c.slug).map((c) => ({ slug: c.slug, name: c.name, color: colorOf(c.slug) }));
}

/** News complètes du tri, dans l'ordre des lignes classées données */
async function fullNews(supabase: ReturnType<typeof db>, chosen: Ranked[], themes: LaboTheme[], now: number): Promise<{ news: LaboNews[]; error: string | null }> {
  const readLang = await getReadLang();
  const known = new Set(themes.map((t) => t.slug));
  const { byId, error } = await loadFull(
    supabase,
    chosen.map((r) => r.id),
  );
  const news: LaboNews[] = [];
  for (const r of chosen) {
    const c = byId.get(r.id);
    if (!c) continue;
    const d = describe(c);
    // Jamais le texte d'origine d'une langue étrangère : la news attend sa traduction
    if (d.awaitingTranslation) continue;
    news.push(toNews(c, r, d, readLang, now - 24 * 3600_000, known, new Map()));
  }
  return { news, error: error?.message ?? null };
}

/**
 * News proposées par la page Tri : visibles, notées, de la période choisie, sans avis déjà donné, une par dossier,
 * les plus importantes d'abord. Les TRI_FIRST premières sont chargées en entier, les autres à la demande pendant le tri.
 * Le tri lui-même retire celles déjà triées sur l'appareil et celles dont la durée de vie est écoulée.
 */
export async function loadTri(hours: number = TRI_HOURS): Promise<TriData> {
  await requireAuth();
  const supabase = db();
  const now = Date.now();
  const sinceIso = new Date(now - hours * 3600_000).toISOString();
  const [rowsRes, themes, pendingRes] = await Promise.all([
    fetchPaged<Row>((from, to) =>
      supabase
        .from("clusters")
        .select(ROW_SELECT)
        .gt("source_count", 0)
        .eq("x_only", false)
        .is("verdict", null)
        .is("ai_hidden", null)
        .gte("first_at", sinceIso)
        .not("scored_at", "is", null)
        .order("first_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    ),
    themesOf(),
    // News pas encore notées : seulement comptées, elles n'ont ni note ni traduction pour le tri
    supabase
      .from("clusters")
      .select("id", { count: "exact", head: true })
      .gt("source_count", 0)
      .eq("x_only", false)
      .is("verdict", null)
      .gte("first_at", sinceIso)
      .is("scored_at", null)
      .then((r) => r),
  ]);
  const usable = rowsRes.data.filter((r) => r.kind !== "depot");
  const ranked = await rankRows(supabase, usable, hours);
  const { heads } = foldDossiers(ranked.rows);
  // Les plus importantes pour toi d'abord (choix d'Emmanuel le 1/12) : même priorité que le Fil et le Briefing
  const all = heads.sort(byPriority);
  const kindOf = new Map(usable.map((r) => [r.id, r.kind]));
  const rest: TriLight[] = all
    .slice(TRI_FIRST)
    .map((r) => ({ id: r.id, firstAt: Date.parse(r.first_at), latestAt: Date.parse(r.first_at), kind: kindOf.get(r.id) ?? null, magnitude: r.m }));
  const { news, error } = await fullNews(supabase, all.slice(0, TRI_FIRST), themes, now);
  return {
    now,
    news,
    rest,
    themes,
    error: rowsRes.error?.message ?? ranked.error?.message ?? error,
    pending: pendingRes.error ? null : (pendingRes.count ?? 0),
    nextAt: nextNotationAt(now),
  };
}

/** Lot suivant du tri : les news demandées, chargées en entier (au plus 100) */
export async function loadTriBatch(ids: number[], hours: number): Promise<LaboNews[]> {
  await requireAuth();
  const supabase = db();
  const want = ids.filter((x) => Number.isInteger(x) && x > 0).slice(0, 100); // TRI_BATCH demandées, 100 acceptées au plus
  if (!want.length) return [];
  const { data, error } = await supabase.from("clusters").select(ROW_SELECT).in("id", want);
  if (error || !data) return [];
  const ranked = await rankRows(supabase, data as unknown as Row[], hours);
  const order = new Map(want.map((id, i) => [id, i]));
  const rows = ranked.rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const { news } = await fullNews(supabase, rows, await themesOf(), Date.now());
  return news;
}
