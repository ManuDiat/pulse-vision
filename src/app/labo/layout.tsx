import { requireAuth } from "@/lib/session";
import { ReadLangProvider } from "@/components/ReadLang";
import { getReadLang } from "@/lib/readlang-server";

/**
 * Labo du site vivant (1/12/2026) : une deuxième entrée du site, plein écran, branchée sur les vraies news.
 * Le site actuel ne change pas ; ce qui plaît à l'usage passera ensuite dans le site principal.
 * La visite n'est pas comptée ici (pas de Tracker) : les « Nouveau » du site principal restent intacts.
 */
export default async function LaboLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await requireAuth();
  const readLang = await getReadLang();
  return <ReadLangProvider value={readLang}>{children}</ReadLangProvider>;
}
