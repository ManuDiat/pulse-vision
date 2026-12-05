/**
 * Bloc « En attente de tri », commun au Briefing, au Fil et à l'Accueil : les news arrivées depuis le dernier tri,
 * en lignes dépliables (même carte adaptative que « En bref »), avec l'heure du prochain tri.
 */
import Link from "next/link";
import { IconChevron } from "./Icons";
import { TierTitle } from "./Magnitude";
import { BriefList, type CardCtx } from "./TierCards";
import { formatTime } from "./CollectStatus";
import type { Pending } from "@/lib/pending";

/** Lignes visibles avant « Voir les suivantes » */
const SHOWN = 8;
const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";

export function PendingBlock({ p, ctx, moreHref, className = "" }: { p: Pending; ctx: CardCtx; moreHref: string; className?: string }) {
  if (p.total === 0) return null;
  const at = formatTime(new Date(p.next));
  const hiddenRest = p.total - p.items.length - p.foreign;
  return (
    <section id="en-attente" aria-label="En attente de tri" className={`flex scroll-mt-24 flex-col ${className}`}>
      <TierTitle note={`${p.total} arrivée${p.total > 1 ? "s" : ""} depuis le dernier tri ; prochain tri à ${at}`}>En attente de tri</TierTitle>
      <p className="m-0 mb-2 text-sm text-subtle">
        Version brute : titre et extrait de l&apos;article, les plus reprises d&apos;abord. Pas encore de résumé, de note ni de filtre anti-promo.
      </p>
      {p.error ? (
        <p className="m-0 text-sm text-muted">Ces news n&apos;ont pas pu être chargées pour l&apos;instant.</p>
      ) : (
        p.items.length > 0 && <BriefList items={p.items.slice(0, SHOWN)} ctx={ctx} />
      )}
      {p.items.length > SHOWN && (
        <details className="group mt-2">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm text-accent-fg hover:text-accent [&::-webkit-details-marker]:hidden">
            <IconChevron size={15} className="transition group-open:rotate-180" />
            <span className="group-open:hidden">Voir les {p.items.length - SHOWN} suivantes</span>
            <span className="hidden group-open:inline">Replier</span>
          </summary>
          <BriefList items={p.items.slice(SHOWN)} ctx={ctx} className="mt-2" />
        </details>
      )}
      {(p.foreign > 0 || hiddenRest > 0) && (
        <p className="m-0 mt-2 text-sm text-subtle">
          {[
            p.foreign > 0 ? `${p.foreign} news étrangère${p.foreign > 1 ? "s" : ""} traduite${p.foreign > 1 ? "s" : ""} au prochain tri` : null,
            hiddenRest > 0 ? `${hiddenRest} autre${hiddenRest > 1 ? "s" : ""} moins reprise${hiddenRest > 1 ? "s" : ""}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          {hiddenRest > 0 && (
            <>
              {" · "}
              <Link href={moreHref} className={link}>
                Toutes dans le fil
              </Link>
            </>
          )}
        </p>
      )}
    </section>
  );
}
