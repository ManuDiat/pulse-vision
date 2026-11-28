import type { Cluster } from "@/components/NewsCard";
import { BriefRow } from "@/components/Magnitude";
import { IconChevron } from "@/components/Icons";

/** Autres épisodes du même dossier, repliés sous la news mère */
export function Suites({ items }: { items: Cluster[] | undefined }) {
  if (!items?.length) return null;
  return (
    <details className="group mb-3 mt-1">
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 text-sm text-accent-fg hover:text-accent">
        <IconChevron size={15} className="transition group-open:rotate-180" />
        {items.length === 1 ? "1 autre épisode de l'affaire" : `${items.length} autres épisodes de l'affaire`}
      </summary>
      <div className="mt-1 rounded-xl border border-line bg-card px-4">
        {items.map((c) => (
          <BriefRow key={c.id} c={c} />
        ))}
      </div>
    </details>
  );
}
