/**
 * Étages communs au Fil et au Briefing : la même carte (NewsCard), le même encadré « À la une »,
 * les mêmes lignes « En bref » dépliables. Une page ne fabrique plus sa propre version d'une news.
 */
import type { ReactNode } from "react";
import { NewsCard, type Cluster } from "./NewsCard";
import { BriefRow, MagnitudeBadge } from "./Magnitude";
import { Suites } from "./Suites";
import type { Magnitude } from "@/lib/magnitude";
import type { TopicMap } from "@/lib/topics";

/** Ce qu'il faut pour dessiner une carte : noms des thèmes, sujets suivis, « Nouveau » depuis la visite précédente */
export type CardCtx = { cats: Map<string, string>; topics?: TopicMap; isNew?: (c: Cluster) => boolean };

/** Carte d'une news avec le contexte de la page */
export function Card({ c, ctx, size, children }: { c: Cluster; ctx: CardCtx; size?: "lg" | "md"; children?: ReactNode }) {
  return (
    <NewsCard c={c} categoryName={c.category ? ctx.cats.get(c.category) : undefined} isNew={ctx.isNew?.(c)} topics={ctx.topics} size={size}>
      {children}
    </NewsCard>
  );
}

/** Une news d'« À la une » : encadré ambre, badge Majeure, autres épisodes repliés. `lead` : la n°1, en grand. */
export function UneCard({ c, ctx, suites, lead }: { c: Cluster; ctx: CardCtx; suites?: Cluster[]; lead?: boolean }) {
  return (
    <div
      id={`n-${c.id}`}
      className={`relative mb-3 scroll-mt-24 rounded-xl border border-line-strong border-l-[3px] border-l-accent bg-card px-4 sm:px-5 [&>article]:border-b-0 [&>article]:pb-4 [&>article]:pt-4 ${lead ? "md:px-8" : ""}`}
    >
      <div className="pt-4">
        <MagnitudeBadge m="majeure" />
      </div>
      <Card c={c} ctx={ctx} size={lead ? "lg" : "md"} />
      <Suites items={suites} ctx={ctx} />
    </div>
  );
}

/** Une news de « Pour toi » ou « Notables ». `m` : affiche le badge d'ampleur (utile quand l'étage mélange les ampleurs). */
export function TierCard({ c, ctx, m, suites }: { c: Cluster; ctx: CardCtx; m?: Magnitude; suites?: Cluster[] }) {
  return (
    <div id={`n-${c.id}`} className="scroll-mt-24">
      {m && (
        <div className="pt-5">
          <MagnitudeBadge m={m} />
        </div>
      )}
      <div className={m ? "[&>article]:pt-2" : undefined}>
        <Card c={c} ctx={ctx} />
      </div>
      <Suites items={suites} ctx={ctx} />
    </div>
  );
}

/** Lignes « En bref » : un clic déplie la carte complète */
export function BriefList({ items, ctx, className = "" }: { items: Cluster[]; ctx: CardCtx; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-card px-4 ${className}`}>
      {items.map((c) => (
        <BriefRow key={c.id} c={c} anchor>
          <Card c={c} ctx={ctx} />
        </BriefRow>
      ))}
    </div>
  );
}
