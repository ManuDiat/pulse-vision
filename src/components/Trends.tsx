import Link from "next/link";
import { IconFollow, IconTrendDown, IconTrendUp, CategoryIcon } from "./Icons";
import { formatWeek, type Mover, type Trends, type WeekPoint } from "@/lib/trends";

// « news » est invariable
const news = (n: number) => `${n} news`;
const round = (x: number) => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x)).toLocaleString("fr-FR");

/** Phrase en chiffres bruts : pas de pourcentage, trompeur sur de petits nombres. */
function compare(m: Mover) {
  if (m.avg === 0) return `${news(m.n)}, aucune les semaines d'avant`;
  return `${news(m.n)}, contre ${round(m.avg)} en moyenne avant`;
}

function MoverRow({ m, topicSlug }: { m: Mover; topicSlug?: string }) {
  const href = m.dimension === "topic" ? (topicSlug ? `/fil?sujet=${encodeURIComponent(topicSlug)}` : null) : `/fil?cat=${encodeURIComponent(m.key)}&periode=72h`;
  const icon = m.dimension === "topic" ? <IconFollow size={16} className="text-subtle" /> : <CategoryIcon slug={m.key} size={16} className="text-subtle" />;
  const name = <span className="font-semibold text-fg">{m.label}</span>;
  return (
    <li className="flex items-start gap-2.5 py-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0 text-sm text-muted">
        {href ? (
          <Link href={href} className="font-semibold text-fg underline decoration-line-strong underline-offset-4 hover:decoration-accent">
            {m.label}
          </Link>
        ) : (
          name
        )}
        <span className="block">{compare(m)}</span>
      </span>
    </li>
  );
}

/** Bloc du Briefing : ce qui monte et ce qui baisse la semaine dernière. */
export function TrendsSection({ t, topicSlugs, id, titleClass }: { t: Trends; topicSlugs: Map<string, string>; id: string; titleClass: string }) {
  const head = (
    <div className="flex flex-col gap-1">
      <h2 id={`h-${id}`} className={titleClass}>Tendances de la semaine</h2>
      {t.lastWeek && t.ready && (
        <p className="m-0 text-sm text-subtle">
          Semaine du {formatWeek(t.lastWeek)}, comparée aux semaines précédentes
          {t.lastPartial ? ". Collecte incomplète cette semaine-là, chiffres à prendre avec prudence." : "."}
        </p>
      )}
    </div>
  );
  if (!t.ready) {
    return (
      <section id={id} aria-labelledby={`h-${id}`} className="flex scroll-mt-24 flex-col gap-3">
        {head}
        <p className="m-0 rounded-xl border border-dashed border-line-strong px-5 py-4 text-sm text-muted">
          Il faut trois semaines complètes de collecte pour comparer.
          {t.readyFrom ? ` Les premières tendances arriveront vers le ${formatWeek(t.readyFrom)}.` : ""}
        </p>
      </section>
    );
  }
  const col = (title: string, Icon: typeof IconTrendUp, list: Mover[], empty: string) => (
    <div className="flex-1">
      <h3 className="m-0 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
        <Icon size={16} className="text-accent" />
        {title}
      </h3>
      {list.length ? (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {list.map((m) => (
            <MoverRow key={`${m.dimension}:${m.key}`} m={m} topicSlug={topicSlugs.get(m.key)} />
          ))}
        </ul>
      ) : (
        <p className="m-0 py-2.5 text-sm text-subtle">{empty}</p>
      )}
    </div>
  );
  return (
    <section id={id} aria-labelledby={`h-${id}`} className="flex scroll-mt-24 flex-col gap-4">
      {head}
      <div className="flex flex-col gap-6 rounded-xl border border-line p-5 sm:flex-row sm:gap-8">
        {col("En hausse", IconTrendUp, t.up, "Rien de net en hausse.")}
        {col("En baisse", IconTrendDown, t.down, "Rien de net en baisse.")}
      </div>
    </section>
  );
}

/** Petite courbe des semaines terminées. Les semaines à collecte incomplète sont en pointillé. */
export function Sparkline({ points, label }: { points: WeekPoint[]; label: string }) {
  if (points.length < 2) {
    return (
      <p className="m-0 text-sm text-subtle">
        {points.length === 1
          ? `${news(points[0].n)} la semaine du ${formatWeek(points[0].week)}. La courbe s'affichera après deux semaines complètes.`
          : "La courbe par semaine s'affichera après deux semaines complètes de collecte."}
      </p>
    );
  }
  const W = 240;
  const H = 48;
  const pad = 4;
  const max = Math.max(1, ...points.map((p) => p.n));
  const x = (i: number) => pad + (i * (W - 2 * pad)) / (points.length - 1);
  const y = (n: number) => H - pad - (n * (H - 2 * pad)) / max;
  const segs = points.slice(1).map((p, i) => ({
    d: `M${x(i)},${y(points[i].n)}L${x(i + 1)},${y(p.n)}`,
    partial: p.partial || points[i].partial,
  }));
  const last = points.at(-1)!;
  const summary = points.map((p) => `semaine du ${formatWeek(p.week)} : ${p.n}`).join(", ");
  return (
    <figure className="m-0 flex items-center gap-3">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}, news par semaine : ${summary}`} className="h-auto w-40 shrink-0 overflow-visible sm:w-60">
        {segs.map((s, i) => (
          <path key={i} d={s.d} fill="none" stroke="var(--color-accent)" strokeWidth={1.5} strokeLinecap="round" strokeDasharray={s.partial ? "3 3" : undefined} />
        ))}
        {points.map((p, i) => (
          <circle key={p.week} cx={x(i)} cy={y(p.n)} r={i === points.length - 1 ? 3 : 1.75} fill={p.partial ? "var(--color-bg)" : "var(--color-accent)"} stroke="var(--color-accent)" strokeWidth={1.25}>
            <title>{`Semaine du ${formatWeek(p.week)} : ${news(p.n)}${p.partial ? " (collecte incomplète)" : ""}`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="text-sm text-muted">
        <span className="font-semibold text-fg">{news(last.n)}</span>
        <span className="block text-subtle">semaine du {formatWeek(last.week)}</span>
        <span className="block text-subtle">courbe sur {points.length} semaines</span>
      </figcaption>
    </figure>
  );
}
