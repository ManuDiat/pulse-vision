/** Regroupe des news classées en ronds pour la carte : un rond par dossier, sinon par news seule. */
import type { Bubble } from "@/components/BubbleMap";
import type { Magnitude } from "@/lib/magnitude";
import type { Ranked } from "@/lib/tiers";

export const RANK: Record<Magnitude, number> = { majeure: 2, notable: 1, mineure: 0 };

/** Un rond par dossier présent dans la période, sinon par news seule */
export function toBubbles(
  rows: Ranked[],
  dossierNames: Map<number, string>,
  shown: Set<number> | null,
  max: number,
  hrefOf?: (id: number) => string,
  /** Lien d'un épisode absent de la liste sous la carte (Briefing) */
  fallbackOf?: (id: number) => string,
): Bubble[] {
  const itemHref = (id: number) => (hrefOf ? hrefOf(id) : shown?.has(id) ? `#n-${id}` : fallbackOf ? fallbackOf(id) : "#bref");
  const groups = new Map<string, Ranked[]>();
  for (const r of rows) {
    const key = r.dossier_id != null ? `d${r.dossier_id}` : `n${r.id}`;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  // Titre affiché : celui de la langue de lecture quand la ligne le porte (vues, Briefing), sinon le français
  const label = (i: Ranked) => (i as Ranked & { shown?: string | null }).shown?.trim() || i.title_fr?.trim() || "";
  const all = [...groups.entries()].map(([key, items]) => {
    const sorted = [...items].sort((a, b) => RANK[b.m] - RANK[a.m] || b.weight - a.weight || b.forMe - a.forMe);
    const top = sorted[0];
    return {
      key,
      name: (key.startsWith("d") && dossierNames.get(top.dossier_id!)) || sorted.map(label).find(Boolean) || "Sans titre",
      category: top.category,
      magnitude: top.m,
      weight: top.weight,
      // Vers un épisode affiché dans la liste, sinon vers « En bref »
      href: (() => {
        if (hrefOf) return hrefOf(top.id);
        const target = sorted.find((i) => shown?.has(i.id));
        return target ? `#n-${target.id}` : "#bref";
      })(),
      editors: Math.max(...sorted.map((i) => i.editors)),
      items: sorted.map((i) => ({ id: i.id, title: label(i), weight: i.weight, editors: i.editors, href: itemHref(i.id) })),
      forMe: top.forMe,
    };
  });
  // D'abord les affaires qui comptent, dans le même ordre que « À la une » : confirmées par au moins
  // 2 rédactions, puis par priorité (fraîcheur, monde, toi), un peu plus haut quand l'affaire a plusieurs
  // épisodes. Avant le 2/12 l'ampleur seule décidait : une grosse news fraîche (Amazon Ergo) restait sans rond.
  const confirmedOf = (b: (typeof all)[number]) => (b.editors >= 2 ? 1 : 0);
  const order = (a: (typeof all)[number], b: (typeof all)[number]) =>
    RANK[b.magnitude] - RANK[a.magnitude] ||
    confirmedOf(b) - confirmedOf(a) ||
    b.forMe + Math.min(b.items.length, 5) * 2 - (a.forMe + Math.min(a.items.length, 5) * 2) ||
    b.weight - a.weight;
  const strong = all.filter((b) => b.magnitude !== "mineure").sort(order);
  const filler = all.filter((b) => b.magnitude === "mineure").sort((a, b) => b.forMe - a.forMe);
  return [...strong, ...filler.slice(0, Math.max(0, 6 - strong.length))].slice(0, max);
}
