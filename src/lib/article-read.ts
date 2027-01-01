import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mostlyNonLatin } from "@/lib/script";
import { articleBody } from "@/lib/article-quality";

export type ArticleText =
  | {
      status: "ok";
      paragraphs: string[];
      source: string | null;
      url: string | null;
    }
  | { status: "none" }
  | { status: "error" };

type Row = {
  url: string | null;
  content: string | null;
  origin_name: string | null;
  mentions:
    | {
        sources: {
          name: string;
          kind: string;
          reliability: number;
          lang: string | null;
        } | null;
      }[]
    | null;
};

/** Lecture sans contrôle de session : à l'appelant de la faire (action du site) ou d'avoir sa clé (Beyond) */
export async function readArticle(supabase: SupabaseClient, clusterId: number): Promise<ArticleText> {
  const [{ data: c, error: e1 }, { data, error: e2 }] = await Promise.all([
    supabase.from("clusters").select("lang").eq("id", clusterId).maybeSingle(),
    supabase
      .from("articles")
      .select(ROW_SELECT)
      .eq("cluster_id", clusterId)
      .eq("content_status", "ok")
      .order("id"),
  ]);
  if (e1 || e2) return { status: "error" };
  if (!c || (c as { lang: string | null }).lang) return { status: "none" };
  return choisir((data ?? []) as unknown as Row[]);
}

/**
 * Plusieurs news à la fois (Beyond), en quelques requêtes au lieu de deux par news. À l'appelant de ne donner que des
 * news sans langue étrangère. Un paquet raté laisse ses news sans texte.
 */
export async function readArticles(supabase: SupabaseClient, ids: number[], parPaquet = 20): Promise<Map<number, ArticleText>> {
  const paquets = Array.from({ length: Math.ceil(ids.length / parPaquet) }, (_, i) => ids.slice(i * parPaquet, (i + 1) * parPaquet));
  const out = new Map<number, ArticleText>();
  await Promise.all(
    paquets.map(async (paquet) => {
      try {
        const { data, error } = await supabase.from("articles").select(`cluster_id, ${ROW_SELECT}`).in("cluster_id", paquet).eq("content_status", "ok").order("id");
        if (error) return console.error("articles", error.message);
        const rows = (data ?? []) as unknown as (Row & { cluster_id: number })[];
        // Plafond de lignes de Supabase atteint : la fin manque peut-être, on relit news par news
        if (rows.length >= 1000) for (const id of paquet) out.set(id, await readArticle(supabase, id));
        else for (const id of paquet) out.set(id, choisir(rows.filter((r) => r.cluster_id === id)));
      } catch (e) {
        console.error("articles", e instanceof Error ? e.message : e);
      }
    }),
  );
  return out;
}

const ROW_SELECT = "url, content, origin_name, mentions(sources(name, kind, reliability, lang))";

function choisir(rows: Row[]): ArticleText {
  const score = (a: Row) => Math.max(-1, ...(a.mentions ?? []).filter((m) => m.sources && m.sources.kind !== "x").map((m) => m.sources!.reliability));
  // Presse seulement, la rédaction la plus fiable d'abord, puis le texte le plus long
  const usable = rows
    .filter((a) => a.content && a.content.trim().length >= 200 && score(a) >= 0)
    .filter((a) => !(a.mentions ?? []).some((m) => m.sources?.lang) && !mostlyNonLatin(a.content!))
    .sort((a, b) => score(b) - score(a) || b.content!.length - a.content!.length);
  // Le premier texte qui est vraiment le corps d'un article (ni menus du site, ni mur payant)
  let best: Row | undefined;
  let paragraphs: string[] = [];
  for (const a of usable) {
    const body = articleBody(a.content);
    // Un texte à peine plus long que l'extrait n'apporte rien
    if (body.ok && body.paragraphs.join(" ").length >= 800) {
      best = a;
      // L'ensemble est latin, mais un passage cité peut ne pas l'être : jamais affiché (règle du 28/11)
      paragraphs = body.paragraphs.filter((p) => !mostlyNonLatin(p));
      break;
    }
  }
  if (!best) return { status: "none" };
  const source = best.origin_name?.trim() || (best.mentions ?? []).find((m) => m.sources && m.sources.kind !== "x")?.sources?.name || null;
  return { status: "ok", paragraphs, source, url: best.url };
}
