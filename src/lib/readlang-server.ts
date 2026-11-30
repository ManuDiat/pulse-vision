import { cookies } from "next/headers";
import { READ_LANG_COOKIE, parseReadLang, shownNewsTitle, type ReadLang, type TitleFields } from "@/lib/readlang";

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
