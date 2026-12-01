import "server-only";
import { db } from "@/lib/supabase";
import { requireAuth } from "@/lib/session";
import { describe } from "@/components/NewsCard";
import { LIGHT_SELECT, fetchPaged, foldDossiers, loadFull, rankRows, type LightRow } from "@/lib/tiers";
import { getCategories } from "@/lib/shared-reads";
import { getReadLang } from "@/lib/readlang-server";
import { colorOf } from "@/components/BubbleMap";
import { toNews, type LaboNews, type LaboTheme } from "@/lib/labo";

/** Fenêtres du tri rapide, au choix d'Emmanuel (1/12) ; 48 h par défaut */
export const TRI_WINDOWS = [12, 24, 48, 168] as const;
export const TRI_HOURS = 48;
export const triHours = (v: string | undefined): number => ((TRI_WINDOWS as readonly number[]).includes(Number(v)) ? Number(v) : TRI_HOURS);
const TRI_MAX = 400;

export type TriData = { now: number; news: LaboNews[]; themes: LaboTheme[]; error: string | null };

/**
 * News proposées par la page Tri : visibles, notées, des dernières 48 h, sans avis déjà donné, une par dossier,
 * les plus récentes d'abord. Le tri lui-même retire celles déjà triées sur l'appareil et celles dont la durée de vie
 * est écoulée.
 */
export async function loadTri(hours: number = TRI_HOURS): Promise<TriData> {
  await requireAuth();
  const supabase = db();
  const now = Date.now();
  const sinceIso = new Date(now - hours * 3600_000).toISOString();
  type Row = LightRow & { kind: string | null; scored_at: string | null };
  const [rowsRes, catsRes, readLang] = await Promise.all([
    fetchPaged<Row>((from, to) =>
      supabase
        .from("clusters")
        .select(`${LIGHT_SELECT}, kind, scored_at`)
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
    getCategories(),
    getReadLang(),
  ]);
  const cats = ((catsRes.data ?? []) as { slug: string; name: string }[]).filter((c) => c.slug);
  const themes: LaboTheme[] = cats.map((c) => ({ slug: c.slug, name: c.name, color: colorOf(c.slug) }));
  const known = new Set(themes.map((t) => t.slug));
  const usable = rowsRes.data.filter((r) => r.kind !== "depot");
  const ranked = await rankRows(supabase, usable, hours);
  const { heads } = foldDossiers(ranked.rows);
  const chosen = heads.sort((a, b) => Date.parse(b.first_at) - Date.parse(a.first_at) || b.id - a.id).slice(0, TRI_MAX);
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
  return { now, news, themes, error: rowsRes.error?.message ?? ranked.error?.message ?? error?.message ?? null };
}
