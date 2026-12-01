"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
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

/**
 * Texte de l'article principal d'une news, déjà lu par la collecte (articles.content, 12 000 caractères au plus) :
 * le lire sur le site sans ouvrir la source. Aucun appel IA, rien de stocké en plus ; chargé seulement au clic.
 * Jamais pour une news en langue étrangère (règle du 28/11 : on ne montre pas le texte d'origine).
 */
export async function articleText(clusterId: number): Promise<ArticleText> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || clusterId <= 0) return { status: "none" };
  const supabase = db();
  const [{ data: c, error: e1 }, { data, error: e2 }] = await Promise.all([
    supabase.from("clusters").select("lang").eq("id", clusterId).maybeSingle(),
    supabase
      .from("articles")
      .select(
        "url, content, origin_name, mentions(sources(name, kind, reliability, lang))",
      )
      .eq("cluster_id", clusterId)
      .eq("content_status", "ok")
      .order("id"),
  ]);
  if (e1 || e2) return { status: "error" };
  if (!c || (c as { lang: string | null }).lang) return { status: "none" };
  const score = (a: Row) =>
    Math.max(
      -1,
      ...(a.mentions ?? [])
        .filter((m) => m.sources && m.sources.kind !== "x")
        .map((m) => m.sources!.reliability),
    );
  // Presse seulement, la rédaction la plus fiable d'abord, puis le texte le plus long
  const usable = ((data ?? []) as unknown as Row[])
    .filter((a) => a.content && a.content.trim().length >= 200 && score(a) >= 0)
    .filter(
      (a) =>
        !(a.mentions ?? []).some((m) => m.sources?.lang) &&
        !mostlyNonLatin(a.content!),
    )
    .sort(
      (a, b) => score(b) - score(a) || b.content!.length - a.content!.length,
    );
  // Le premier texte qui est vraiment le corps d'un article (ni menus du site, ni mur payant)
  let best: Row | undefined;
  let paragraphs: string[] = [];
  for (const a of usable) {
    const body = articleBody(a.content);
    // Un texte à peine plus long que l'extrait n'apporte rien
    if (body.ok && body.paragraphs.join(" ").length >= 800) {
      best = a;
      paragraphs = body.paragraphs;
      break;
    }
  }
  if (!best) return { status: "none" };
  const source =
    best.origin_name?.trim() ||
    (best.mentions ?? []).find((m) => m.sources && m.sources.kind !== "x")
      ?.sources?.name ||
    null;
  return { status: "ok", paragraphs, source, url: best.url };
}
