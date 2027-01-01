"use server";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { readArticle, type ArticleText } from "@/lib/article-read";

export type { ArticleText };

/**
 * Texte de l'article principal d'une news, déjà lu par la collecte (articles.content, 12 000 caractères au plus) :
 * le lire sur le site sans ouvrir la source. Aucun appel IA, rien de stocké en plus ; chargé seulement au clic.
 * Jamais pour une news en langue étrangère (règle du 28/11 : on ne montre pas le texte d'origine).
 */
export async function articleText(clusterId: number): Promise<ArticleText> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || clusterId <= 0) return { status: "none" };
  return readArticle(db(), clusterId);
}
