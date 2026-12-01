import { requireAuth } from "@/lib/session";
import { loadStatut } from "@/lib/statut";
import { loadChrono } from "@/lib/chrono-server";
import { DEFAULT_STYLE, isStyleId } from "@/lib/statut-types";
import { StatutApp } from "@/components/statut/StatutApp";

export const dynamic = "force-dynamic";

/**
 * Statut vivant de la chaîne (collecte, comptes X, empreintes, tri IA) : données réelles lues à chaque
 * affichage, actualisées chaque minute par la page. Style choisi dans l'adresse : ?style=s5 (Moniteur) ou s6 (Chronographe).
 */
export default async function StatutPage({ searchParams }: { searchParams: Promise<{ style?: string | string[] }> }) {
  await requireAuth();
  const [data, sp, chrono] = await Promise.all([loadStatut(), searchParams, loadChrono()]);
  const style = isStyleId(sp.style) ? sp.style : DEFAULT_STYLE;
  return <StatutApp data={data} initialStyle={style} chrono={chrono} />;
}
