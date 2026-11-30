import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryIcon, IconArchive, IconEmpty, IconError, IconExternal, IconInteresting, IconPrev } from "@/components/Icons";
import { isDay, readArchiveDay } from "@/lib/archive";
import { formatDay } from "@/lib/milestones";
import { getCategories } from "@/lib/shared-reads";
import { requireAuth } from "@/lib/session";

export const dynamic = "force-dynamic";

const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) : "";

/** Un jour complet, relu dans l'archive froide (dépôt privé GitHub) : toutes les news du jour avec leur résumé. */
export default async function ArchiveDay({ params }: { params: Promise<{ day: string }> }) {
  // Le layout vérifie aussi la session, mais en parallèle de la page : on la vérifie avant de lire l'archive
  await requireAuth();
  const { day } = await params;
  if (!isDay(day)) notFound();
  const [r,{ data: categories }] = await Promise.all([readArchiveDay(day), getCategories()]);
  const catName = new Map(categories.map((c) => [c.slug, c.name]));
  const shown = r.ok ? r.news.filter((n) => !n.hidden || n.verdict === 1) : [];
  const hidden = r.ok ? r.news.length - shown.length : 0;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link href="/archives?periode=tout" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-fg">
          <IconPrev size={16} />
          Archives
        </Link>
        <p className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-widest text-accent">
          <IconArchive size={16} />
          Archive froide
        </p>
        <h1 className="m-0 font-serif text-4xl font-bold">{formatDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h1>
        {r.ok && (
          <p className="m-0 text-sm text-muted">
            {shown.length} news ce jour-là (heure UTC){hidden ? `, ${hidden} écartée${hidden > 1 ? "s" : ""} par le tri non affichée${hidden > 1 ? "s" : ""}` : ""}. Copie figée le{" "}
            {r.exportedAt ? new Date(r.exportedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "?"}.
          </p>
        )}
      </header>

      {!r.ok && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-line-strong bg-card px-5 py-4 text-sm text-body">
          <IconError size={18} className="mt-0.5 shrink-0 text-accent" />
          <span>
            {r.message}{" "}
            {r.reason === "not_configured" && "Les fiches de mémoire longue restent visibles dans les Archives."}{" "}
            <Link href="/archives?periode=tout" className={link}>Revenir aux archives</Link>
          </span>
        </div>
      )}

      {r.ok && shown.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
          <IconEmpty size={24} className="text-subtle" />
          <p className="m-0">{r.news.length ? "Toutes les news de ce jour ont été écartées par le tri." : "Aucune news ce jour-là."}</p>
        </div>
      )}

      {shown.length > 0 && (
        <ol className="m-0 flex list-none flex-col divide-y divide-line p-0">
          {shown.map((n) => (
            <li key={n.id} className="flex flex-col gap-1.5 py-4">
              <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
                <time dateTime={n.first_at ?? undefined} className="tabular-nums">{time(n.first_at)}</time>
                {n.category && (
                  <span className="inline-flex items-center gap-1">
                    <CategoryIcon slug={n.category} size={14} />
                    {catName.get(n.category) ?? n.category}
                  </span>
                )}
                {n.verdict === 1 && (
                  <span className="inline-flex items-center gap-1 text-accent">
                    <IconInteresting size={14} />
                    Intéressant
                  </span>
                )}
              </p>
              <h2 className="m-0 font-serif text-lg/7 font-semibold text-fg">
                {n.url ? (
                  <a href={n.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:decoration-accent">
                    {n.title}
                    <IconExternal size={14} className="ml-1.5 inline align-baseline text-subtle" />
                  </a>
                ) : (
                  n.title
                )}
              </h2>
              {n.summary && <p className="m-0 text-sm/6 text-body">{n.summary}</p>}
              {n.sources.length > 0 && <p className="m-0 text-xs text-muted">{n.sources.join(" · ")}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
