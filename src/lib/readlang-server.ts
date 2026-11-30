import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { READ_LANG_COOKIE, TITLE_EXTRA, parseReadLang, shownNewsTitle, type ReadLang, type TitleFields } from "@/lib/readlang";

/** Langue de lecture choisie dans le menu (cookie), lue côté serveur */
export async function getReadLang(): Promise<ReadLang> {
  return parseReadLang((await cookies()).get(READ_LANG_COOKIE)?.value);
}

/**
 * Ajoute à chaque news chargée par une vue son titre affiché (`shown`) dans la langue de lecture.
 * La requête doit avoir lu title_fr et TITLE_EXTRA. Les lignes sont complétées sur place.
 */
export async function withShown<T extends TitleFields>(rows: T[]): Promise<(T & { shown: string | null })[]> {
  const mode = await getReadLang();
  for (const r of rows) (r as T & { shown: string | null }).shown = shownNewsTitle(r, mode);
  return rows as (T & { shown: string | null })[];
}

/**
 * Même chose pour des news chargées sans leurs champs de titre (grosses requêtes sur 30 jours) :
 * on ne lit les titres que des seules news affichées, par paquets. Les lignes sont complétées sur place.
 */
export async function fillShown<T extends { id: number; shown?: string | null }>(supabase: SupabaseClient, rows: T[]): Promise<T[]> {
  const mode = await getReadLang();
  const ids = [...new Set(rows.map((r) => r.id))];
  const got = new Map<number, string | null>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("clusters").select(`id, title_fr, ${TITLE_EXTRA}`).in("id", ids.slice(i, i + 200));
    for (const c of (data ?? []) as (TitleFields & { id: number })[]) got.set(c.id, shownNewsTitle(c, mode));
  }
  for (const r of rows) if (got.has(r.id)) r.shown = got.get(r.id) ?? null;
  return rows;
}
