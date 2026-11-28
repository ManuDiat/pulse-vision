/**
 * Vues du lot 13 : comprendre l'ordre des news (galerie 4). Composants serveur, aucune donnée nouvelle : tout se lit
 * dans les news de la période et leur priorité (forMe : poids de la news × fraîcheur), celle qui range le Fil.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { at, dur, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { byPriority } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const fmt = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
/** Les news dans l'ordre du Fil (priorité, puis départages) */
const ranked = (rows: ViewRow[]) => [...rows].sort(byPriority);
const Line = ({ r, base, rank, note }: { r: ViewRow; base: ViewBase; rank?: number; note?: React.ReactNode }) => (
  <li className="border-b border-line last:border-b-0">
    <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <span className="flex min-w-0 items-baseline gap-2">
        {rank != null && <span className="w-7 shrink-0 text-right text-xs tabular-nums text-subtle">{rank}</span>}
        <Dot slug={r.category} />
        {title(r)}
      </span>
      {note && <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{note}</span>}
    </Link>
  </li>
);

// 137. Place des ex æquo : les news de même priorité arrondie, et ce qui les départage
export function ExAequoView({ rows, scope, base }: ViewProps) {
  const list = ranked(rows).slice(0, 80);
  if (list.length < 2) return <Empty>Pas assez de news {scope}.</Empty>;
  const rankOf = new Map(list.map((r, i) => [r.id, i + 1]));
  const groups = new Map<number, ViewRow[]>();
  for (const r of list) {
    const k = Math.round(r.forMe);
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  const ties = [...groups.entries()].filter(([, g]) => g.length > 1).sort((a, b) => b[0] - a[0]);
  // Ce qui a départagé deux news voisines du groupe
  const why = (a: ViewRow, b: ViewRow) =>
    a.forMe !== b.forMe ? `priorité exacte ${fmt(a.forMe)} contre ${fmt(b.forMe)}` : a.weight !== b.weight ? "poids" : a.editors !== b.editors ? "nombre de rédactions" : a.popularity !== b.popularity ? "popularité" : "ordre d'arrivée";
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Parmi les 80 premières news {scope} rangées par priorité (l&apos;ordre de base du Fil, avant ses étages), celles dont la priorité arrondie à l&apos;unité est la même : {ties.length ? `${plural(ties.length, "groupe")} d'ex æquo` : "aucun groupe"}. Dans un groupe, l&apos;ordre
        suit la priorité exacte, puis le poids, le nombre de rédactions, la popularité et enfin l&apos;ordre d&apos;arrivée ; la note dit ce qui a placé chaque news sous la précédente.
      </p>
      {ties.map(([k, g]) => (
        <section key={k} className="flex flex-col">
          <TierTitle note={`${g.length} news, rangs ${rankOf.get(g[0].id)} à ${rankOf.get(g[g.length - 1].id)}`}>Priorité {k}</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.map((r, i) => (
              <Line key={r.id} r={r} base={base} rank={rankOf.get(r.id)} note={i === 0 ? "tête du groupe" : `sous la précédente : ${why(g[i - 1], r)}`} />
            ))}
          </ul>
        </section>
      ))}
      {!ties.length && <p className="m-0 text-sm text-muted">Toutes les priorités arrondies sont différentes : l&apos;ordre n&apos;a pas eu besoin de départage.</p>}
    </div>
  );
}

// 138. Dossiers envahissants : combien de places chaque dossier prend dans les premiers titres
export function EnvahissantsView({ rows, dossiers, scope, base }: ViewProps) {
  const TOP = 30;
  const list = ranked(rows).slice(0, TOP);
  if (!list.length) return <Empty>Aucune news {scope}.</Empty>;
  const by = new Map<number, ViewRow[]>();
  for (const r of list) {
    if (r.dossier_id == null) continue;
    const g = by.get(r.dossier_id);
    if (g) g.push(r);
    else by.set(r.dossier_id, [r]);
  }
  const heavy = [...by.entries()].filter(([, g]) => g.length > 1).sort((a, b) => b[1].length - a[1].length || a[0] - b[0]);
  const taken = heavy.reduce((s, [, g]) => s + g.length - 1, 0);
  const rankOf = new Map(list.map((r, i) => [r.id, i + 1]));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les {list.length} premières news {scope} rangées par priorité (l&apos;ordre de base du Fil, avant ses étages), regroupées par dossier : un dossier qui a plusieurs épisodes dans ce haut de liste prend des places à d&apos;autres sujets.{" "}
        {heavy.length ? `${plural(heavy.length, "dossier")} y ont plusieurs épisodes, soit ${plural(taken, "place")} de plus qu'un épisode chacun.` : "Aucun dossier n'y a plus d'un épisode."}
      </p>
      <div className="flex flex-wrap gap-1" aria-hidden="true">
        {list.map((r) => {
          const d = r.dossier_id != null && (by.get(r.dossier_id)?.length ?? 0) > 1;
          return <span key={r.id} className={`size-4 rounded-sm ${d ? "bg-accent" : "bg-line-strong/60"}`} title={title(r)} />;
        })}
      </div>
      {heavy.map(([id, g]) => (
        <section key={id} className="flex flex-col">
          <TierTitle note={`${g.length} places sur ${list.length}`}>{dossiers.get(id) ?? "Dossier sans nom"}</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.map((r) => (
              <Line key={r.id} r={r} base={base} rank={rankOf.get(r.id)} note={<MagnitudeBadge m={r.m} />} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// 142. Avis par dossier : dans un dossier, tes avis dans l'ordre de publication
export function AvisDossierView({ rows, dossiers, scope, params, base }: ViewProps) {
  const by = new Map<number, ViewRow[]>();
  for (const r of rows) {
    if (r.dossier_id == null) continue;
    const g = by.get(r.dossier_id);
    if (g) g.push(r);
    else by.set(r.dossier_id, [r]);
  }
  const voted = [...by.entries()]
    .filter(([, g]) => g.length > 1 && g.some((r) => r.verdict != null))
    .sort((a, b) => b[1].filter((r) => r.verdict != null).length - a[1].filter((r) => r.verdict != null).length || b[1].length - a[1].length || a[0] - b[0]);
  if (!voted.length) return <Empty>Aucun dossier {scope} n&apos;a d&apos;avis de ta part sur ses épisodes.</Empty>;
  const asked = params.dossier ? Number(params.dossier) : null;
  const [curId, cur] = voted.find(([id]) => id === asked) ?? voted[0];
  const eps = [...cur].sort((a, b) => t(a) - t(b) || a.id - b.id);
  const yes = eps.filter((r) => r.verdict === 1).length;
  const no = eps.filter((r) => r.verdict === -1).length;
  const mark = (v: number | null) => (v === 1 ? { txt: "Intéressant", cls: "text-accent-fg" } : v === -1 ? { txt: "Pas pour moi", cls: "text-[#FF9F8A]" } : { txt: "sans avis", cls: "text-subtle" });
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les dossiers {scope} où tu as donné au moins un avis, et pour l&apos;un d&apos;eux ses épisodes dans l&apos;ordre d&apos;apparition avec ton avis : on voit si ton intérêt s&apos;use au fil de l&apos;affaire.
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {voted.slice(0, 12).map(([id, g]) => (
          <li key={id}>
            <Link href={viewHref(base, "avis-dossier", { dossier: id })} aria-current={id === curId ? "true" : undefined} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${id === curId ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"}`}>
              {dossiers.get(id) ?? "Dossier sans nom"} ({g.filter((r) => r.verdict != null).length}/{g.length})
            </Link>
          </li>
        ))}
      </ul>
      {voted.length > 12 && <p className="m-0 text-xs text-subtle">12 dossiers proposés sur {voted.length}.</p>}
      <section className="flex flex-col">
        <TierTitle note={`${eps.length} épisodes · ${yes} Intéressant · ${no} Pas pour moi`}>{dossiers.get(curId) ?? "Dossier sans nom"}</TierTitle>
        <ol className="m-0 flex list-none flex-col p-0">
          {eps.map((r) => {
            const m = mark(r.verdict);
            return (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="w-20 shrink-0 text-xs text-subtle">{at(r.first_at)}</span>
                    {title(r)}
                  </span>
                  <span className={`pl-22 text-xs sm:shrink-0 sm:pl-0 ${m.cls}`}>{m.txt}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

// 144. Fraîcheur sacrifiée : pour chaque news de tête, combien de news plus récentes attendent plus bas
export function FraicheurView({ rows, scope, base }: ViewProps) {
  const list = ranked(rows);
  if (!list.length) return <Empty>Aucune news {scope}.</Empty>;
  const head = list.slice(0, 10);
  const now = Date.now();
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les 10 premières news {scope} rangées par priorité (l&apos;ordre de base du Fil, avant ses étages), avec leur âge et le nombre de news plus récentes rangées plus bas : ce que la tête de liste fait attendre. Une news ancienne en tête avec beaucoup de news fraîches
        sous elle, c&apos;est le poids qui l&apos;emporte sur la fraîcheur.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {head.map((r, i) => {
          const below = list.slice(i + 1).filter((x) => t(x) > t(r));
          const big = below.filter((x) => x.m !== "mineure").length;
          return (
            <Line
              key={r.id}
              r={r}
              base={base}
              rank={i + 1}
              note={
                <>
                  il y a {dur(now - t(r))} · {below.length ? `${below.length} plus récente${below.length > 1 ? "s" : ""} plus bas${big ? `, dont ${big} majeure${big > 1 ? "s" : ""} ou notable${big > 1 ? "s" : ""}` : ""}` : "aucune plus récente plus bas"}
                </>
              }
            />
          );
        })}
      </ul>
    </div>
  );
}
