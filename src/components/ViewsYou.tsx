/**
 * Vues du lot 6 : toi et explorer (galerie 3). Composants serveur, à partir des news classées de la période ;
 * l'accord avec les avis relit aussi les news écartées (« pas pour moi »), masquées des autres vues.
 * Les réglages passent par l'URL (listes fermées).
 */
import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { CLUSTER_SELECT, NewsCard, type Cluster } from "@/components/NewsCard";
import { dossiersOf, t, title, word } from "@/components/ViewsTime";
import { WIDE_ACTORS, wordIndex } from "@/components/ViewsLinks";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const rowLink = "flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg";
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
const tag = "inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-0.5 text-xs text-muted";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const forMe = (r: ViewRow) => (r.relevance ?? 0) >= 58 || r.verdict === 1;
const themeName = (cats: ViewProps["cats"], slug: string | null) => cats.find((c) => c.slug === slug)?.name ?? "Non classé";
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;

function NewsLine({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
        <span className="flex min-w-0 items-baseline gap-2">
          <Dot slug={r.category} />
          <span className="min-w-0">{title(r)}</span>
        </span>
        <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{note ?? <MagnitudeBadge m={r.m} />}</span>
      </Link>
    </li>
  );
}
function Ranked({ list, base, note }: { list: ViewRow[]; base: ViewBase; note?: (r: ViewRow, i: number) => React.ReactNode }) {
  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {list.map((r, i) => (
        <NewsLine key={r.id} r={r} base={base} note={note?.(r, i)} />
      ))}
    </ol>
  );
}

// 1. Accord avec mes avis : les scores de pertinence correspondent-ils à tes « Intéressant » et « Pas pour moi » ?
type Avis = { id: number; title_fr: string | null; category: string | null; relevance: number | null; verdict: number; verdict_reason: string | null } & TitleFields & { shown?: string | null };
const BUCKETS = [
  { name: "70 et plus", lo: 70, hi: 101 },
  { name: "58 à 69", lo: 58, hi: 70 },
  { name: "40 à 57", lo: 40, hi: 58 },
  { name: "moins de 40", lo: 0, hi: 40 },
] as const;
export async function AccordView({ supabase, cats, base }: ViewProps) {
  const since = new Date(Date.now() - 30 * 24 * H).toISOString();
  const { data, error } = await fetchPaged<Avis>((from, to) =>
    supabase
      .from("clusters")
      .select(`id, title_fr, category, relevance, verdict, verdict_reason, ${TITLE_EXTRA}`)
      .not("verdict", "is", null)
      .not("relevance", "is", null)
      .gte("verdict_at", since)
      .order("verdict_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
  );
  if (error) return <Empty>Tes avis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const avis = await withShown(data);
  if (!avis.length) return <Empty>Aucun avis donné sur une news notée ces 30 derniers jours.</Empty>;
  const yes = avis.filter((a) => a.verdict === 1);
  const no = avis.filter((a) => a.verdict === -1);
  // Seul « Pas mon goût » apprend les goûts ; les autres motifs de « Pas pour moi » ne disent rien de la pertinence
  const taste = no.filter((a) => a.verdict_reason === "gout");
  const noReason = no.filter((a) => !a.verdict_reason).length;
  const surprises = taste.filter((a) => (a.relevance ?? 0) >= 70).sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0));
  const missed = yes.filter((a) => (a.relevance ?? 0) < 58).sort((a, b) => (a.relevance ?? 0) - (b.relevance ?? 0));
  const good = yes.filter((a) => (a.relevance ?? 0) >= 58).length + taste.filter((a) => (a.relevance ?? 0) < 58).length;
  const judged = yes.length + taste.length;
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        Tes avis des 30 derniers jours sur des news notées, quelle que soit la période choisie : {yes.length} « Plus comme ça » et {no.length} « Moins comme ça », dont {taste.length} « Pas mon goût »
        {noReason ? ` et ${noReason} sans motif` : ""}. Seuls « Plus comme ça » et « Pas mon goût » parlent de tes goûts ; les autres sont mis à part.
        {judged > 0
          ? ` Accord rétrospectif : la pertinence actuelle (recalculée depuis tes avis) va dans ton sens pour ${Math.round((good / judged) * 100)} % de ces ${judged} avis (seuil « pour toi » : 58).`
          : " Aucun avis comparable pour l'instant."}
      </p>
      <div className="relative w-full overflow-x-auto rounded-xl border border-line">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Avis par tranche de pertinence</caption>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="p-2 sm:p-3 font-medium">
                Pertinence
              </th>
              <th scope="col" className="p-2 sm:p-3 text-right font-medium">
                Plus comme ça
              </th>
              <th scope="col" className="p-2 sm:p-3 text-right font-medium">
                Pas mon goût
              </th>
              <th scope="col" className="hidden p-3 font-medium sm:table-cell">
                <span className="sr-only">Répartition</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {BUCKETS.map((b) => {
              const y = yes.filter((a) => (a.relevance ?? 0) >= b.lo && (a.relevance ?? 0) < b.hi).length;
              const n = taste.filter((a) => (a.relevance ?? 0) >= b.lo && (a.relevance ?? 0) < b.hi).length;
              return (
                <tr key={b.name} className="border-t border-line">
                  <th scope="row" className="p-2 text-left font-normal text-body sm:p-3">
                    {b.name}
                  </th>
                  <td className="p-2 text-right tabular-nums text-fg sm:p-3">{y}</td>
                  <td className="p-2 text-right tabular-nums text-fg sm:p-3">{n}</td>
                  <td className="hidden w-1/3 p-3 sm:table-cell" aria-hidden="true">
                    {y + n > 0 && (
                      <span className="flex h-2 overflow-hidden rounded-full bg-line">
                        <span className="bg-accent" style={{ width: `${(y / (y + n)) * 100}%` }} />
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <section className="flex flex-col">
          <TierTitle note={String(surprises.length)}>Notées haut, pas ton goût</TierTitle>
          {surprises.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {surprises.slice(0, 10).map((a) => (
                <li key={a.id} className="flex items-baseline justify-between gap-3 border-b border-line py-2 text-sm last:border-b-0">
                  <span className="flex min-w-0 items-baseline gap-2 text-body">
                    <Dot slug={a.category} />
                    {(a.shown ?? a.title_fr) ?? "Sans titre"}
                  </span>
                  <span className="shrink-0 tabular-nums text-subtle">{a.relevance}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 py-3 text-sm text-muted">{taste.length ? "Aucune : rien de noté 70 ou plus ne t'a déplu." : "Aucun « Pas mon goût » pour comparer."}</p>
          )}
        </section>
        <section className="flex flex-col">
          <TierTitle note={String(missed.length)}>Notées bas, et pourtant intéressantes</TierTitle>
          {missed.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {missed.slice(0, 10).map((a) => (
                <li key={a.id} className="border-b border-line last:border-b-0">
                  <Link href={loupe(base, a.id)} className={`${rowLink} text-sm`}>
                    <span className="flex min-w-0 items-baseline gap-2">
                      <Dot slug={a.category} />
                      {(a.shown ?? a.title_fr) ?? "Sans titre"}
                    </span>
                    <span className="shrink-0 tabular-nums text-subtle">{a.relevance}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 py-3 text-sm text-muted">{yes.length ? "Aucune : tout ce que tu as aimé est noté 58 ou plus." : "Aucun « Plus comme ça » pour comparer."}</p>
          )}
        </section>
      </div>
      <p className="m-0 text-xs text-subtle">Thèmes de tes avis : {[...new Set(avis.map((a) => themeName(cats, a.category)))].join(", ")}.</p>
    </div>
  );
}

// 2. Avis en suspens : les news qui comptent sans avis, à compléter en un geste
export function SuspensView({ rows, scope, base }: ViewProps) {
  const list = rows.filter((r) => r.verdict == null && (r.m !== "mineure" || (r.relevance ?? 0) >= 58)).sort((a, b) => (b.relevance ?? -1) - (a.relevance ?? -1) || byImportance(a, b));
  if (!list.length) return <Empty>Aucune news importante sans avis {scope}. Tout est à jour.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "news")} {scope} majeures, notables ou pertinentes pour toi n&apos;ont pas encore d&apos;avis. Les plus pertinentes d&apos;abord. « Plus comme ça » et « Pas mon goût » affinent le tri « Pour moi » ; les autres motifs servent à nettoyer.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 25).map((r) => (
          <li key={r.id} className="flex flex-col gap-2 border-b border-line py-3 last:border-b-0 md:flex-row md:items-center md:justify-between md:gap-4">
            <Link href={loupe(base, r.id)} className="flex min-w-0 items-baseline gap-2 text-body hover:text-fg">
              <Dot slug={r.category} />
              <span className="min-w-0">{title(r)}</span>
            </Link>
            <span className="flex flex-wrap items-center gap-3 md:shrink-0">
              <span className="text-xs tabular-nums text-subtle">{r.relevance != null ? `pertinence ${r.relevance}` : "pas notée"}</span>
              <FeedbackButtons clusterId={r.id} verdict={r.verdict} />
            </span>
          </li>
        ))}
      </ul>
      {list.length > 25 && <p className="m-0 text-sm text-subtle">25 affichées sur {list.length}.</p>}
    </div>
  );
}

// 3. Recherche par exemple : à partir d'une news que tu as aimée, les news qui lui ressemblent
export function ExempleView({ rows, scope, params, base }: ViewProps) {
  const liked = rows.filter((r) => r.verdict === 1).sort((a, b) => t(b) - t(a));
  const seeds = (liked.length ? liked : [...rows].filter(forMe).sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0) || byImportance(a, b))).slice(0, 8);
  const seed = seeds.find((r) => String(r.id) === params.news) ?? seeds[0];
  if (!seed) return <Empty>Aucune news aimée ni pertinente {scope} pour servir d&apos;exemple.</Empty>;
  const { words, index } = wordIndex(rows);
  const mine = words.get(seed.id) ?? new Set<string>();
  const actors = WIDE_ACTORS.filter((a) => a.test(seed.title_fr ?? ""));
  // Ressemblance : mots peu courants partagés (pondérés par leur rareté), acteurs communs, même thème
  const scored = rows
    .filter((r) => r.id !== seed.id)
    .map((r) => {
      const shared = [...(words.get(r.id) ?? [])].filter((w) => mine.has(w));
      const sharedActors = actors.filter((a) => a.test(r.title_fr ?? ""));
      const score = shared.reduce((s, w) => s + 1 / Math.log2(1 + (index.get(w)?.length ?? 1)), 0) + sharedActors.length * 0.8 + (seed.category != null && r.category === seed.category ? 0.3 : 0) + (r.dossier_id != null && r.dossier_id === seed.dossier_id ? 0.5 : 0);
      return { r, score, shared, sharedActors };
    })
    .filter((x) => x.score >= 1)
    .sort((a, b) => b.score - a.score || byImportance(a.r, b.r));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {liked.length ? `Choisis une news que tu as trouvée intéressante ${scope}` : `Tu n'as pas encore d'avis « Plus comme ça » ${scope} : les exemples sont les news les plus pertinentes pour toi`}. On cherche celles qui partagent ses mots peu courants ou ses acteurs ; le même dossier et le même thème ajoutent un peu, mais ne suffisent pas seuls.
      </p>
      <nav aria-label="News d'exemple" className="flex flex-col gap-1">
        {seeds.map((r) => (
          <Link key={r.id} href={viewHref(base, "exemple", { news: r.id })} aria-current={r.id === seed.id ? "true" : undefined} className={`rounded-lg border px-3 py-2 text-sm ${r.id === seed.id ? "border-accent/50 bg-accent-soft text-fg" : "border-line text-muted hover:text-fg"}`}>
            {title(r)}
          </Link>
        ))}
      </nav>
      <section className="flex flex-col">
        <TierTitle note={plural(scored.length, "news")}>Ressemblent à l&apos;exemple</TierTitle>
        {scored.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {scored.slice(0, 15).map(({ r, shared, sharedActors }) => (
              <NewsLine key={r.id} r={r} base={base} note={[...sharedActors.map((a) => a.name), ...shared].slice(0, 3).join(", ") || (r.dossier_id === seed.dossier_id ? "même dossier" : "même thème")} />
            ))}
          </ul>
        ) : (
          <p className="m-0 py-3 text-sm text-muted">Rien ne lui ressemble assez {scope}.</p>
        )}
      </section>
    </div>
  );
}

// 4. Ma courbe de goûts : la pertinence moyenne que l'IA donne à chaque thème, et tes avis
export function GoutsView({ rows, cats, scope }: ViewProps) {
  const themes = cats
    .map((c) => {
      const items = rows.filter((r) => r.category === c.slug && r.relevance != null);
      const avg = items.length ? items.reduce((s, r) => s + (r.relevance ?? 0), 0) / items.length : null;
      const all = rows.filter((r) => r.category === c.slug);
      return { ...c, n: items.length, total: all.length, avg, mine: all.filter(forMe).length, yes: all.filter((r) => r.verdict === 1).length };
    })
    .filter((c) => c.total)
    .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
  if (!themes.length) return <Empty>Aucune news notée {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Ce que la notation a appris de tes goûts, thème par thème {scope} : la pertinence moyenne qu&apos;elle donne, la part de news au-dessus du seuil « pour toi » (58) et tes « Plus comme ça ».</p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {themes.map((c) => (
          <li key={c.slug} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5">
            <span className="flex items-center gap-2 text-body">
              <Dot slug={c.slug} />
              {c.name}
            </span>
            <span className="text-right font-serif text-xl font-semibold tabular-nums text-fg">{c.avg == null ? "—" : Math.round(c.avg)}</span>
            <span className="relative h-2 rounded-full bg-line" aria-hidden="true">
              <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${c.avg ?? 0}%`, background: colorOf(c.slug) }} />
              <span className="absolute inset-y-[-3px] w-px bg-fg/60" style={{ left: "58%" }} />
            </span>
            <span className="text-right text-xs text-subtle">
              {Math.round((c.mine / c.total) * 100)} % pour toi · {c.yes} intér. · {c.n} notées
            </span>
          </li>
        ))}
      </ul>
      <p className="m-0 text-xs text-subtle">Le trait vertical marque le seuil « pour toi » (58). La moyenne porte sur les news notées ; « pour toi » compte aussi tes « Plus comme ça ». Les news « Moins comme ça » ne sont pas là.</p>
    </div>
  );
}

// 5. Retrait simulé : la sélection sans l'affaire dominante
export function RetraitView({ rows, dossiers, scope, base }: ViewProps) {
  const ds = dossiersOf(rows, dossiers)
    .map((d) => ({ ...d, heft: d.items.reduce((s, i) => s + i.heft, 0) }))
    .sort((a, b) => b.heft - a.heft);
  const big = ds[0];
  if (!big) return <Empty>Aucun dossier {scope} : rien à retirer.</Empty>;
  const all = [...rows].sort(byImportance);
  const with10 = all.slice(0, 10);
  const without = all.filter((r) => r.dossier_id !== big.id).slice(0, 10);
  const share = with10.filter((r) => r.dossier_id === big.id).length;
  const entering = without.filter((r) => !with10.includes(r));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        L&apos;affaire la plus lourde {scope} (somme des poids de ses news) est <span className="font-semibold text-fg">{big.name}</span> ({plural(big.items.length, "news")}). Dans le classement habituel (ampleur, puis poids avec fraîcheur), elle prend {share} des {with10.length} premières places. Sans elle, {entering.length ? `${plural(entering.length, "news")} entrent dans la sélection` : "aucune news n'entre"}.
      </p>
      <div className="grid gap-8 md:grid-cols-2">
        <section className="flex flex-col">
          <TierTitle>Les 10 premières</TierTitle>
          <Ranked list={with10} base={base} note={(r) => (r.dossier_id === big.id ? <span className="text-accent">l&apos;affaire</span> : <MagnitudeBadge m={r.m} />)} />
        </section>
        <section className="flex flex-col">
          <TierTitle>Sans l&apos;affaire</TierTitle>
          <Ranked list={without} base={base} note={(r) => (entering.includes(r) ? <span className="text-accent">remonte</span> : <MagnitudeBadge m={r.m} />)} />
        </section>
      </div>
    </div>
  );
}

// 6. Sélections croisées : ce qui compte pour le monde mais pas pour toi, et l'inverse
export function CroiseesView({ rows, scope, base }: ViewProps) {
  const world = rows.filter((r) => r.m === "majeure");
  const me = rows.filter(forMe);
  const both = world.filter(forMe).sort(byImportance);
  const worldOnly = world.filter((r) => !forMe(r)).sort(byImportance);
  const meOnly = me.filter((r) => r.m !== "majeure").sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0));
  if (!world.length && !me.length) return <Empty>Ni majeure ni news pour toi {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(world.length, "majeure")} et {plural(me.length, "news")} pour toi (pertinence 58 ou plus, ou « Plus comme ça ») {scope} ; {both.length} sont les deux à la fois.
      </p>
      <div className="grid gap-8 md:grid-cols-3">
        <section className="flex flex-col">
          <TierTitle note={`${Math.min(12, worldOnly.length)} sur ${worldOnly.length}`}>Majeures hors de ta sélection</TierTitle>
          {worldOnly.length ? <Ranked list={worldOnly.slice(0, 12)} base={base} note={(r) => (r.relevance != null ? `pert. ${r.relevance}` : "pertinence inconnue")} /> : <p className="m-0 py-3 text-sm text-muted">Aucune.</p>}
        </section>
        <section className="flex flex-col">
          <TierTitle note={`${Math.min(12, both.length)} sur ${both.length}`}>Les deux</TierTitle>
          {both.length ? <Ranked list={both.slice(0, 12)} base={base} /> : <p className="m-0 py-3 text-sm text-muted">Aucune.</p>}
        </section>
        <section className="flex flex-col">
          <TierTitle note={`${Math.min(12, meOnly.length)} sur ${meOnly.length}`}>Pour toi, pas majeures</TierTitle>
          {meOnly.length ? <Ranked list={meOnly.slice(0, 12)} base={base} note={(r) => (r.relevance != null ? `pert. ${r.relevance}` : "plus comme ça")} /> : <p className="m-0 py-3 text-sm text-muted">Aucune.</p>}
        </section>
      </div>
    </div>
  );
}

// 7. Couverture minimale : quelques news qui couvrent tous tes sujets suivis et tous les thèmes
export async function CouvertureView({ supabase, rows, cats, scope, base }: ViewProps) {
  const { data: topics, error } = await supabase.from("topics").select("id, name").order("name");
  const topicName = new Map(((topics ?? []) as { id: number; name: string }[]).map((tp) => [tp.id, tp.name]));
  const topicsOf = new Map<number, number[]>();
  let failed = Boolean(error);
  if (!failed && topicName.size) {
    for (const part of chunks(rows.map((r) => r.id))) {
      const { data, error: e } = await fetchPaged<{ cluster_id: number; topic_id: number }>((from, to) =>
        supabase.from("cluster_topics").select("cluster_id, topic_id").in("cluster_id", part).order("cluster_id").order("topic_id").range(from, to),
      );
      if (e) {
        failed = true;
        break;
      }
      for (const row of data) topicsOf.set(row.cluster_id, [...(topicsOf.get(row.cluster_id) ?? []), row.topic_id]);
    }
  }
  // Une lecture partielle des sujets fausserait la sélection : en cas d'erreur, seuls les thèmes comptent
  if (failed) topicsOf.clear();
  const keysOf = (r: ViewRow) => [...new Set([...(r.category ? [`t:${r.category}`] : []), ...(topicsOf.get(r.id) ?? []).filter((id) => topicName.has(id)).map((id) => `s:${id}`)])];
  const universe = new Set(rows.flatMap(keysOf));
  if (!universe.size) return <Empty>{rows.length ? `Aucune news ${scope} n'a de thème ni de sujet suivi.` : `Aucune news ${scope}.`}{failed ? " Tes sujets suivis n'ont pas pu être lus." : ""}</Empty>;
  // Glouton : à chaque tour, la news qui couvre le plus de sujets encore non couverts (à égalité, la plus importante)
  const left = new Set(universe);
  const picked: { r: ViewRow; adds: string[] }[] = [];
  const pool = [...rows].sort(byImportance);
  while (left.size && picked.length < 12) {
    let best: { r: ViewRow; adds: string[] } | null = null;
    for (const r of pool) {
      const adds = keysOf(r).filter((k) => left.has(k));
      if (adds.length && (!best || adds.length > best.adds.length)) best = { r, adds };
    }
    if (!best) break;
    picked.push(best);
    for (const k of best.adds) left.delete(k);
  }
  const label = (k: string) => (k.startsWith("t:") ? themeName(cats, k.slice(2)) : (topicName.get(Number(k.slice(2))) ?? "Sujet"));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(picked.length, "news")} touchent {universe.size - left.size} des {universe.size} thèmes et sujets suivis présents {scope}. Choix glouton : chaque news ajoute le plus de neuf possible (à égalité, la plus importante), sans garantie d&apos;être la plus courte liste possible.
        {left.size > 0 && ` Restent hors de ces 12 : ${[...left].map(label).join(", ")}.`}
        {failed && " Tes sujets suivis n'ont pas pu être lus : seuls les thèmes comptent."}
      </p>
      <ol className="m-0 flex list-none flex-col p-0">
        {picked.map(({ r, adds }, i) => (
          <li key={r.id} className="flex flex-col gap-1.5 border-b border-line py-3 last:border-b-0">
            <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 text-body hover:text-fg">
              <span className="w-5 shrink-0 text-right text-sm tabular-nums text-subtle">{i + 1}</span>
              <span className="min-w-0">{title(r)}</span>
            </Link>
            <span className="flex flex-wrap gap-1.5 pl-7">
              <span className="sr-only">Ajoute :</span>
              {adds.map((k) => (
                <span key={k} className={tag}>
                  {k.startsWith("t:") && <Dot slug={k.slice(2)} />}
                  {label(k)}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// 8. Classement sensible : la tête du classement tient-elle à la fraîcheur ?
export function SensibleView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const fresh = [...rows].sort((a, b) => byPriority(a, b) || b.id - a.id);
  const stable = [...rows].sort((a, b) => b.heft - a.heft || b.id - a.id);
  const rankIn = (list: ViewRow[], r: ViewRow) => list.indexOf(r) + 1;
  const top = fresh.slice(0, 12);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les 12 premières {scope} selon le tri habituel (ampleur et fraîcheur), avec leur rang si l&apos;on retire la fraîcheur (poids seul). Un gain de plusieurs places veut dire que la news doit sa place surtout à sa jeunesse.
      </p>
      <ol className="m-0 flex list-none flex-col p-0">
        {top.map((r, i) => {
          const s = rankIn(stable, r);
          const gap = s - (i + 1);
          return (
            <li key={r.id} className="grid grid-cols-[28px_1fr] items-baseline gap-x-3 gap-y-0.5 border-b border-line py-2 last:border-b-0 sm:grid-cols-[28px_1fr_auto]">
              <span className="text-right text-sm tabular-nums text-subtle">{i + 1}</span>
              <Link href={loupe(base, r.id)} className="min-w-0 text-body hover:text-fg">
                {title(r)}
              </Link>
              <span className={`col-start-2 shrink-0 text-xs tabular-nums sm:col-start-auto ${gap >= 5 ? "font-semibold text-accent" : "text-subtle"}`}>
                sans fraîcheur : {s}
                {gap > 0 ? ` (gagne ${gap} grâce à la fraîcheur)` : gap < 0 ? ` (perd ${-gap})` : ""}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// 9. Curseur populaire ou pour moi : mélanger le poids pour le monde et la pertinence pour toi
const MIXES = [100, 75, 50, 25, 0] as const;
export function CurseurView({ rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const mix = MIXES.find((m) => String(m) === params.mix) ?? 50;
  const maxHeft = Math.max(...rows.map((r) => r.heft), 1e-9);
  const score = (r: ViewRow) => (mix / 100) * (r.heft / maxHeft) + (1 - mix / 100) * ((r.relevance ?? 50) / 100);
  const list = [...rows].sort((a, b) => score(b) - score(a) || byPriority(a, b)).slice(0, 12);
  const label = (m: number) => (m === 100 ? "Le monde" : m === 0 ? "Moi" : `${m} / ${100 - m}`);
  const known = rows.filter((r) => r.relevance != null).length;
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Mélange" className="flex flex-wrap items-center gap-1.5">
        {MIXES.map((m) => (
          <Link key={m} href={viewHref(base, "curseur", { mix: m })} aria-current={m === mix ? "true" : undefined} aria-label={`${m} % monde, ${100 - m} % moi`} className={chip(m === mix)}>
            {label(m)}
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        {mix === 100 ? "Seul compte le poids pour le monde (reprise, ampleur)" : mix === 0 ? "Seule compte la pertinence pour toi" : `${mix} % poids pour le monde, ${100 - mix} % pertinence pour toi`} {scope}. Le poids est rapporté à la news la plus lourde de la période ; une news pas encore notée reçoit une pertinence imputée de 50, et un « Plus comme ça » ne compte pas ici.{mix < 100 && !known ? " Aucune news n'est notée : le tri retombe sur le poids habituel." : ""}
      </p>
      <Ranked list={list} base={base} note={(r) => `poids ${Math.round((r.heft / maxHeft) * 100)} · pert. ${r.relevance ?? "?"}`} />
    </div>
  );
}

// 10. Comparer deux périodes : la première moitié de la période contre la seconde
export function DeuxPeriodesView({ rows, cats, dossiers, scope, base }: ViewProps) {
  const end = Date.now();
  const mid = end - (periodHours(base) * H) / 2;
  const a = rows.filter((r) => t(r) < mid);
  const b = rows.filter((r) => t(r) >= mid);
  if (!a.length || !b.length) return <Empty>Pas assez de news dans les deux moitiés {scope} pour comparer.</Empty>;
  const cmp = (key: (r: ViewRow) => string[]) => {
    const m = new Map<string, [number, number]>();
    for (const r of a) for (const k of key(r)) m.set(k, [(m.get(k)?.[0] ?? 0) + 1, m.get(k)?.[1] ?? 0]);
    for (const r of b) for (const k of key(r)) m.set(k, [m.get(k)?.[0] ?? 0, (m.get(k)?.[1] ?? 0) + 1]);
    // Parts de chaque moitié, pour comparer des moitiés de tailles différentes
    return [...m.entries()].map(([k, [x, y]]) => ({ k, x, y, d: y / b.length - x / a.length })).sort((p, q) => q.d - p.d);
  };
  const themes = cmp((r) => [r.category ?? "autre"]);
  const actors = cmp((r) => WIDE_ACTORS.filter((x) => x.test(r.title_fr ?? "")).map((x) => x.name)).filter((x) => x.x + x.y >= 2);
  const newDossiers = dossiersOf(rows, dossiers).filter((d) => d.first >= mid).sort((p, q) => q.items.length - p.items.length);
  const fmt = (ms: number) => new Date(ms).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", weekday: "short", hour: "2-digit", minute: "2-digit" });
  const pct = (n: number, of: number) => `${Math.round((n / of) * 100)} %`;
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        La période {scope} coupée en deux moitiés égales : {plural(a.length, "news")} du {fmt(end - periodHours(base) * H)} au {fmt(mid)}, {plural(b.length, "news")} ensuite jusqu&apos;à maintenant. On compare les parts de chaque moitié, pas les nombres.
      </p>
      <section className="flex flex-col">
        <TierTitle>Thèmes</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {themes.map((x) => (
            <li key={x.k} className="grid grid-cols-[1fr_auto_auto] items-baseline gap-3 border-b border-line py-2 text-sm last:border-b-0">
              <span className="flex items-center gap-2 text-body">
                <Dot slug={x.k} />
                {themeName(cats, x.k)}
              </span>
              <span className="tabular-nums text-subtle">
                {pct(x.x, a.length)} puis {pct(x.y, b.length)}
              </span>
              <span className={`w-20 text-right tabular-nums ${x.d > 0.02 ? "text-accent" : x.d < -0.02 ? "text-muted" : "text-subtle"}`}>
                {x.d > 0.02 ? "monte" : x.d < -0.02 ? "baisse" : "stable"} <span className="sr-only">de {Math.round(x.d * 100)} points</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <div className="grid gap-8 md:grid-cols-2">
        <section className="flex flex-col">
          <TierTitle>Acteurs qui montent</TierTitle>
          {actors.filter((x) => x.d > 0).length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {actors
                .filter((x) => x.d > 0)
                .slice(0, 6)
                .map((x) => (
                  <li key={x.k} className="flex justify-between border-b border-line py-2 text-sm last:border-b-0">
                    <span className="text-body">{x.k}</span>
                    <span className="tabular-nums text-subtle">
                      {x.x} puis {x.y}
                    </span>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="m-0 py-3 text-sm text-muted">Aucun.</p>
          )}
        </section>
        <section className="flex flex-col">
          <TierTitle>Dossiers vus pour la première fois dans la seconde moitié</TierTitle>
          {newDossiers.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {newDossiers.slice(0, 6).map((d) => (
                <li key={d.id} className="border-b border-line last:border-b-0">
                  <Link href={viewHref(base, "loupe", { dossier: d.id })} className={`${rowLink} text-sm`}>
                    <span className="min-w-0">{d.name}</span>
                    <span className="shrink-0 text-xs text-subtle">{plural(d.items.length, "news")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 py-3 text-sm text-muted">Aucun.</p>
          )}
        </section>
      </div>
    </div>
  );
}

// 11. Essayer un sujet : ce que tu verrais si tu suivais ce mot
export function EssaiSujetView({ rows, scope, params, base }: ViewProps) {
  const { index } = wordIndex(rows);
  const ideas = [...index.entries()]
    .filter(([, rs]) => rs.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 12)
    .map(([w]) => w);
  const mot = params.mot;
  const re = mot ? word(mot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : null;
  const hits = re ? rows.filter((r) => re.test(r.title_fr ?? "")).sort((a, b) => t(b) - t(a)) : [];
  const maj = hits.filter((r) => r.m === "majeure").length;
  return (
    <div className="flex flex-col gap-6">
      <form action="/vues" method="get" className="flex flex-wrap items-center gap-2" role="search">
        <input type="hidden" name="v" value="essai-sujet" />
        {base.periode && <input type="hidden" name="periode" value={base.periode} />}
        {base.theme && <input type="hidden" name="theme" value={base.theme} />}
        <label htmlFor="essai-mot" className="text-sm text-muted">
          Un mot à essayer
        </label>
        <input id="essai-mot" name="mot" defaultValue={mot ?? ""} maxLength={40} pattern="[\p{L}\p{N}][\p{L}\p{N}\-]{1,39}" title="Un seul mot, 2 à 40 lettres ou chiffres" className="min-h-10 w-48 rounded-lg border border-line-strong bg-card px-3 text-fg" />
        <button type="submit" className={chip(false)}>
          Essayer
        </button>
      </form>
      <nav aria-label="Idées de mots" className="flex flex-wrap gap-1.5">
        {ideas.map((w) => (
          <Link key={w} href={viewHref(base, "essai-sujet", { mot: w })} aria-current={w === mot ? "true" : undefined} className={chip(w === mot)}>
            {w}
          </Link>
        ))}
      </nav>
      {!mot ? (
        <p className="m-0 text-sm text-muted">Tape un mot ou choisis une idée : tu verras ce qu&apos;un sujet suivi sur ce mot t&apos;aurait montré {scope}, avant de le créer dans Réglages.</p>
      ) : hits.length ? (
        <>
          <p className="m-0 text-sm text-muted">
            Avec « {mot} » {scope} : {plural(hits.length, "news")}, dont {plural(maj, "majeure")}. Si ça te plaît,{" "}
            <Link href="/reglages" className="text-accent underline decoration-accent/40 underline-offset-4">
              crée le sujet dans Réglages
            </Link>
            .
          </p>
          <Ranked list={hits.slice(0, 25)} base={base} />
        </>
      ) : (
        <Empty>Aucun titre ne contient « {mot} » {scope}.</Empty>
      )}
    </div>
  );
}

// 12. Mode focus : une news à la fois, sans rien autour
export async function FocusView({ supabase, rows, cats, scope, params, base }: ViewProps) {
  const list = [...rows].sort(byImportance).slice(0, 30);
  if (!list.length) return <Empty>Aucune news {scope}.</Empty>;
  const i = Math.max(0, list.findIndex((r) => String(r.id) === params.news));
  const r = list[i];
  const { data, error } = await supabase.from("clusters").select(CLUSTER_SELECT).eq("id", r.id).maybeSingle();
  const prev = list[i - 1];
  const next = list[i + 1];
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <p className="m-0 text-sm text-subtle">
        News {i + 1} sur {list.length} : les 30 plus importantes {scope}, de la plus importante à la moins importante.
      </p>
      {error || !data ? (
        <div className="flex flex-col gap-2">
          <Link href={loupe(base, r.id)} className="font-serif text-2xl font-semibold text-fg hover:text-accent">
            {title(r)}
          </Link>
          {error && <p className="m-0 text-sm text-subtle">La fiche complète n&apos;a pas pu être chargée.</p>}
        </div>
      ) : (
        <NewsCard c={data as unknown as Cluster} categoryName={themeName(cats, r.category)} />
      )}
      <nav aria-label="Navigation du mode focus" className="flex items-center justify-between gap-3">
        {prev ? (
          <Link href={viewHref(base, "focus", { news: prev.id })} className={chip(false)} rel="prev">
            Précédente
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={viewHref(base, "focus", { news: next.id })} className={chip(true)} rel="next">
            Suivante
          </Link>
        ) : (
          <span className="text-sm text-subtle">C&apos;est la dernière.</span>
        )}
      </nav>
    </div>
  );
}

// 13. Ça change quoi pour mes outils : les news qui touchent les outils que tu utilises
const TOOLS: { slug: string; name: string; alts: string }[] = [
  { slug: "claude", name: "Claude et Claude Code", alts: "Claude|Claude Code|Anthropic" },
  { slug: "chatgpt", name: "ChatGPT et Codex", alts: "ChatGPT|Codex|OpenAI" },
  { slug: "gemini", name: "Gemini", alts: "Gemini" },
  { slug: "github", name: "GitHub et Copilot", alts: "GitHub|Copilot" },
  { slug: "vercel", name: "Vercel et Next.js", alts: "Vercel|Next\\.js" },
  { slug: "supabase", name: "Supabase", alts: "Supabase|Postgres|PostgreSQL" },
  { slug: "cursor", name: "Cursor", alts: "Cursor" },
  { slug: "mcp", name: "MCP", alts: "MCP" },
];
export function OutilsView({ rows, scope, params, base }: ViewProps) {
  const tools = TOOLS.map((x) => {
    const re = word(x.alts);
    return { ...x, hits: rows.filter((r) => re.test(r.title_fr ?? "")).sort(byImportance) };
  });
  const pick = tools.find((x) => x.slug === params.a);
  const shown = pick ? [pick] : tools.filter((x) => x.hits.length);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Les news {scope} qui nomment les outils de ta pile (Pulse Vision, Codex et Claude) dans leur titre. La liste des outils pourra devenir réglable si elle te sert.</p>
      <nav aria-label="Outil" className="flex flex-wrap gap-1.5">
        <Link href={viewHref(base, "outils")} aria-current={!pick ? "true" : undefined} className={chip(!pick)}>
          Tous
        </Link>
        {tools.map((x) => (
          <Link key={x.slug} href={viewHref(base, "outils", { a: x.slug })} aria-current={pick?.slug === x.slug ? "true" : undefined} className={chip(pick?.slug === x.slug)}>
            {x.name} <span className="text-xs tabular-nums opacity-70">{x.hits.length}</span>
          </Link>
        ))}
      </nav>
      {shown.some((x) => x.hits.length) ? (
        <div className="grid gap-8 md:grid-cols-2">
          {shown
            .filter((x) => x.hits.length)
            .map((x) => (
              <section key={x.slug} className="flex flex-col">
                <TierTitle note={plural(x.hits.length, "news")}>{x.name}</TierTitle>
                <Ranked list={x.hits.slice(0, pick ? 25 : 5)} base={base} />
              </section>
            ))}
        </div>
      ) : (
        <Empty>Aucune news {scope} ne nomme {pick ? pick.name : "ces outils"}.</Empty>
      )}
    </div>
  );
}

// 14. Table de mixage : régler soi-même le poids de chaque thème
const LEVELS = [0, 1, 2, 3] as const;
const LEVEL_NAME = ["coupé", "bas", "normal", "fort"];
export function MixageView({ rows, cats, scope, params, base }: ViewProps) {
  const levels = new Map<string, number>();
  for (const part of (params.poids ?? "").split(",")) {
    const [slug, v] = part.split(":");
    if (cats.some((c) => c.slug === slug) && /^[0-3]$/.test(v ?? "")) levels.set(slug, Number(v));
  }
  const levelOf = (slug: string | null) => (slug && levels.has(slug) ? levels.get(slug)! : 2);
  const encode = (m: Map<string, number>) =>
    [...m.entries()]
      .filter(([, v]) => v !== 2)
      .map(([k, v]) => `${k}:${v}`)
      .join(",") || undefined;
  const list = rows
    .filter((r) => levelOf(r.category) > 0)
    .map((r) => ({ r, s: r.weight * [0, 0.4, 1, 2.2][levelOf(r.category)] }))
    .sort((a, b) => b.s - a.s || byPriority(a.r, b.r))
    .slice(0, 15)
    .map((x) => x.r);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Monte ou coupe chaque thème : la sélection {scope} se recompose aussitôt (poids habituel de la news multiplié par le réglage du thème). Le réglage reste dans l&apos;adresse de la page.</p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {cats.map((c) => (
          <li key={c.slug} className="flex flex-col gap-1.5 md:flex-row md:items-center md:justify-between">
            <span className="flex items-center gap-2 text-sm text-body">
              <Dot slug={c.slug} />
              {c.name}
            </span>
            <span className="flex flex-wrap gap-1.5" role="group" aria-label={`Réglage de ${c.name}`}>
              {LEVELS.map((v) => {
                const next = new Map(levels);
                next.set(c.slug, v);
                const on = levelOf(c.slug) === v;
                return (
                  <Link key={v} href={viewHref(base, "mixage", { poids: encode(next) })} aria-current={on ? "true" : undefined} aria-label={`${c.name} : ${LEVEL_NAME[v]}`} className={chip(on)}>
                    {LEVEL_NAME[v]}
                  </Link>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
      {list.length ? <Ranked list={list} base={base} note={(r) => themeName(cats, r.category)} /> : <Empty>{rows.length ? "Aucune news avec ces réglages." : `Aucune news ${scope}.`}</Empty>}
    </div>
  );
}
