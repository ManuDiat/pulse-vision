import "server-only";
import { cache } from "react";
import { db } from "@/lib/supabase";

// Lectures faites à la fois par le layout (menu) et par les pages : cache() de React les partage
// au sein d'une même requête, une seule lecture au lieu de deux.

export type Category = { slug: string; name: string };

/** Thèmes actifs, dans l'ordre du menu */
export const getCategories = cache(async (): Promise<{ data: Category[]; error: { message: string } | null }> => {
  const { data, error } = await db().from("categories").select("slug, name").eq("active", true).order("position");
  return { data: (data ?? []) as Category[], error };
});

/** Nombre de sources actives en erreur à la dernière collecte (pastille de « Réglages », état de la veille) */
export const countFailingSources = cache(async (): Promise<{ count: number | null; error: { message: string } | null }> => {
  const { count, error } = await db().from("sources").select("id", { count: "exact", head: true }).eq("active", true).eq("last_status", "error");
  return { count, error };
});
