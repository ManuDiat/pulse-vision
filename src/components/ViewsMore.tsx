/**
 * Vues du lot 18 (galerie 4) : voix récurrentes, modèles Hugging Face en tendance, papiers les plus repris, frontières de langue.
 * Composants serveur, aucune donnée nouvelle : titres, articles collectés, mentions et langue déclarée des sources.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { at, t, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const More = ({ shown, total, what = "affichées" }: { shown: number; total: number; what?: string }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} {what} sur {total}.</p> : null);
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
const fmtN = (n: number) => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toLocaleString("fr-FR")} M` : n >= 1e4 ? `${Math.round(n / 1e3).toLocaleString("fr-FR")} k` : n.toLocaleString("fr-FR"));
const safeUrl = (u: string | null) => {
  if (!u) return null;
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
};

// 58. Voix récurrentes : les analystes et blogueurs les plus cités dans les titres, avec leur dernière news
const VOICES: [string, RegExp][] = [
  ["Zvi Mowshowitz", word("Zvi Mowshowitz|Zvi")],
  ["Simon Willison", word("Simon Willison|Willison")],
  ["Gary Marcus", word("Gary Marcus")],
  ["Ethan Mollick", word("Ethan Mollick|Mollick")],
  ["Andrej Karpathy", word("Andrej Karpathy|Karpathy")],
  ["Ben Thompson", word("Ben Thompson|Stratechery")],
  ["Casey Newton", word("Casey Newton|Platformer")],
  ["Dylan Patel", word("Dylan Patel|SemiAnalysis")],
  ["Nathan Lambert", word("Nathan Lambert|Interconnects")],
  ["Jack Clark", word("Jack Clark|Import AI")],
  ["Benedict Evans", word("Benedict Evans")],
  ["Drew Breunig", word("Drew Breunig|Breunig")],
  ["Timothy B. Lee", word("Timothy B\\. Lee|Understanding AI")],
  ["Yann LeCun", word("Yann LeCun|LeCun")],
  ["Geoffrey Hinton", word("Geoffrey Hinton|Hinton")],
  ["François Chollet", word("François Chollet|Chollet")],
  ["Melanie Mitchell", word("Melanie Mitchell")],
  ["Emily Bender", word("Emily Bender")],
  ["Helen Toner", word("Helen Toner")],
  ["Dwarkesh Patel", word("Dwarkesh Patel|Dwarkesh")],
  ["Lex Fridman", word("Lex Fridman")],
  ["Kara Swisher", word("Kara Swisher")],
  ["Matt Levine", word("Matt Levine")],
  ["Azeem Azhar", word("Azeem Azhar|Exponential View")],
];
export function VoixView({ rows, scope, base }: ViewProps) {
  const found = VOICES.map(([name, re]) => {
    const list = rows.filter((r) => re.test(title(r))).sort((a, b) => t(b) - t(a) || b.id - a.id);
    return { name, list };
  })
    .filter((x) => x.list.length)
    .sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, "fr"));
  if (!found.length) return <Empty>Aucun analyste ou blogueur de la liste n&apos;est cité dans les titres {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les analystes, chercheurs et blogueurs cités dans les titres des news {scope}, d&apos;après une liste de {VOICES.length} voix connues, avec leur news la plus récente. Le nombre compte les news
        dont le titre les nomme, pas leurs propres publications.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {found.map(({ name, list }) => (
          <li key={name} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
            <p className="m-0 flex items-baseline justify-between gap-3">
              <span className="font-semibold text-fg">{name}</span>
              <span className="text-xs tabular-nums text-subtle">{plural(list.length, "news")}</span>
            </p>
            <Link href={loupe(base, list[0].id)} className="flex min-h-10 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
              <Dot slug={list[0].category} />
              <span>
                <span className="text-xs text-subtle">Dernière : {at(list[0].first_at)} · </span>
                {title(list[0])}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 79. Modèles Hugging Face du jour : les modèles en tendance repérés par la collecte, avec leur taille
type HfArt = { first_seen_at: string; articles: { id: number; title: string | null; excerpt: string | null; url: string | null; cluster_id: number | null } | null };
async function mentionsOf(supabase: ViewProps["supabase"], kind: string, since: string) {
  const { data: srcs, error } = await supabase.from("sources").select("id").eq("kind", kind);
  if (error) return null;
  const ids = (srcs ?? []).map((s) => s.id as number);
  if (!ids.length) return [] as HfArt[];
  const { data, error: e2 } = await fetchPaged<HfArt>((from, to) =>
    supabase.from("mentions").select("first_seen_at, articles(id, title, excerpt, url, cluster_id)").in("source_id", ids).gte("first_seen_at", since).order("article_id").range(from, to),
  );
  return e2 ? null : data;
}
export async function HuggingFaceView({ supabase, scope, base }: ViewProps) {
  const since = new Date(Date.now() - periodHours(base) * H).toISOString();
  const ms = await mentionsOf(supabase, "hf_models", since);
  if (!ms) return <Failed />;
  type M = { repo: string; task: string | null; likes: number | null; dl: number | null; size: string | null; url: string | null; seen: number; cluster: number | null };
  const by = new Map<string, M>();
  for (const m of ms) {
    const a = m.articles;
    if (!a?.title) continue;
    const tm = /^Modèle (\S+?)(?: \(([^)]+)\))? en tendance/.exec(a.title);
    if (!tm) continue;
    const repo = tm[1];
    const likes = a.excerpt ? Number(/(\d+) likes/.exec(a.excerpt)?.[1] ?? NaN) : NaN;
    const dl = a.excerpt ? Number(/(\d+) téléchargements/.exec(a.excerpt)?.[1] ?? NaN) : NaN;
    // Taille lue dans le nom quand il la donne (27B, 708B-A41B…)
    const sm = /(?<![\p{L}\p{N}])(\d+(?:\.\d+)?)[Bb](?:-A(\d+(?:\.\d+)?)[Bb])?(?![\p{L}])/u.exec(repo.split("/")[1] ?? repo);
    const size = sm ? `${sm[1]} milliards de paramètres${sm[2] ? `, ${sm[2]} actifs` : ""}` : null;
    const seen = Date.parse(m.first_seen_at);
    const prev = by.get(repo);
    const cur: M = { repo, task: tm[2] ?? null, likes: Number.isFinite(likes) ? likes : null, dl: Number.isFinite(dl) ? dl : null, size, url: safeUrl(a.url), seen, cluster: a.cluster_id };
    if (!prev || (cur.likes ?? -1) > (prev.likes ?? -1)) by.set(repo, prev ? { ...cur, seen: Math.min(seen, prev.seen) } : cur);
  }
  const list = [...by.values()].sort((a, b) => (b.likes ?? -1) - (a.likes ?? -1) || a.repo.localeCompare(b.repo));
  if (!list.length) return <Empty>Aucun modèle Hugging Face en tendance n&apos;a été repéré {scope}.</Empty>;
  const shown = list.slice(0, 40);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les modèles repérés {scope} dans la liste des tendances de Hugging Face, rangés par nombre de « j&apos;aime » au dernier relevé. La taille vient du nom du modèle quand il l&apos;indique ; la
        licence n&apos;est pas relevée par la collecte.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((m) => (
          <li key={m.repo} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <span className="flex min-w-0 flex-col gap-0.5">
              {m.url ? (
                <a href={m.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-fg [overflow-wrap:anywhere] hover:text-accent">
                  {m.repo}
                </a>
              ) : (
                <span className="font-semibold text-fg [overflow-wrap:anywhere]">{m.repo}</span>
              )}
              <span className="text-xs text-subtle">
                {[m.task, m.size ?? "taille non indiquée dans le nom", `repéré ${at(new Date(m.seen).toISOString())}`].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="flex shrink-0 items-baseline gap-3 text-xs tabular-nums text-muted">
              {m.likes != null && <span>{fmtN(m.likes)} j&apos;aime</span>}
              {m.dl != null && <span>{fmtN(m.dl)} téléchargements</span>}
              {m.cluster != null && (
                <Link href={loupe(base, m.cluster)} className="text-accent underline decoration-accent/40 underline-offset-4">
                  news
                </Link>
              )}
            </span>
          </li>
        ))}
      </ul>
      <More shown={shown.length} total={list.length} what="affichés" />
    </div>
  );
}

// 80. Papiers les plus repris : les papiers de recherche (Hugging Face Papers) et ce que la presse et X en ont fait
export async function PapiersView({ supabase, rows, scope, base }: ViewProps) {
  const since = new Date(Date.now() - periodHours(base) * H).toISOString();
  const ms = await mentionsOf(supabase, "hf_papers", since);
  if (!ms) return <Failed />;
  const clusterIds = [...new Set(ms.map((m) => m.articles?.cluster_id).filter((x): x is number => x != null))];
  if (!clusterIds.length) return <Empty>Aucun papier de recherche repéré {scope}.</Empty>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  type A = { cluster_id: number; mentions: { sources: { name: string; kind: string } | null }[] | null };
  const press = new Map<number, Set<string>>();
  const xs = new Map<number, Set<string>>();
  const titles = new Map<number, string>();
  for (const part of chunks(clusterIds, 200)) {
    const [{ data, error }, { data: cl, error: e2 }] = await Promise.all([
      fetchPaged<A>((from, to) => supabase.from("articles").select("cluster_id, mentions(sources(name, kind))").in("cluster_id", part).order("id").range(from, to)),
      supabase.from("clusters").select("id, title_fr").in("id", part),
    ]);
    if (error || e2) return <Failed />;
    for (const c of cl ?? []) if (c.title_fr) titles.set(c.id, c.title_fr);
    for (const a of data) {
      for (const m of a.mentions ?? []) {
        const s = m.sources;
        if (!s) continue;
        const map = s.kind === "rss" ? press : s.kind === "x" ? xs : null;
        if (!map) continue;
        const set = map.get(a.cluster_id) ?? new Set<string>();
        set.add(s.name);
        map.set(a.cluster_id, set);
      }
    }
  }
  const list = clusterIds
    .map((id) => ({ id, p: press.get(id)?.size ?? 0, x: xs.get(id)?.size ?? 0, r: byId.get(id) }))
    .sort((a, b) => b.p - a.p || b.x - a.x || a.id - b.id);
  const picked = list.filter((x) => x.p + x.x > 0);
  const shown = (picked.length ? picked : list).slice(0, 30);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les papiers de recherche repérés {scope} sur Hugging Face Papers (arXiv n&apos;est plus collecté), rangés par nombre de rédactions puis de comptes X qui en parlent dans la même news.{" "}
        {picked.length ? `${plural(picked.length, "papier")} sur ${list.length} ont été repris.` : `Aucun des ${list.length} papiers n'a encore été repris : voici les plus récents.`}
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map(({ id, p, x, r }) => (
          <li key={id} className="border-b border-line last:border-b-0">
            <Link href={loupe(base, id)} className="flex min-h-11 flex-col gap-1 py-2 text-body [overflow-wrap:anywhere] hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
              <span className="flex min-w-0 items-baseline gap-2">
                <Dot slug={r?.category ?? null} />
                {r ? title(r) : titles.get(id) ?? "Sans titre"}
              </span>
              <span className="pl-4 text-xs tabular-nums text-subtle sm:shrink-0 sm:pl-0">
                {plural(p, "rédaction")} · {plural(x, "compte")} X{r ? <> · <MagnitudeBadge m={r.m} /></> : " · hors classement"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <More shown={shown.length} total={picked.length || list.length} what="affichés" />
    </div>
  );
}

// 111. Frontières de langue : les news couvertes dans plusieurs langues et celles d'une seule
const LANGS: Record<string, string> = { de: "allemand", ja: "japonais", ko: "coréen", zh: "chinois", "zh-TW": "chinois (Taïwan)", it: "italien", es: "espagnol", "pt-BR": "portugais", ru: "russe", he: "hébreu", vi: "vietnamien" };
const DEFAULT_LANG = "anglais ou français";
export async function LanguesView({ supabase, rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const MAX = 600;
  const cand = [...rows].sort(byImportance).slice(0, MAX);
  type A = { cluster_id: number; mentions: { sources: { kind: string; lang: string | null } | null }[] | null };
  const langs = new Map<number, Set<string>>();
  for (const part of chunks(cand.map((r) => r.id), 200)) {
    const { data, error } = await fetchPaged<A>((from, to) => supabase.from("articles").select("cluster_id, mentions(sources(kind, lang))").in("cluster_id", part).order("id").range(from, to));
    if (error) return <Failed />;
    for (const a of data)
      for (const m of a.mentions ?? []) {
        if (m.sources?.kind !== "rss") continue;
        const l = m.sources.lang ? (LANGS[m.sources.lang] ?? m.sources.lang) : DEFAULT_LANG;
        const set = langs.get(a.cluster_id) ?? new Set<string>();
        set.add(l);
        langs.set(a.cluster_id, set);
      }
  }
  const covered = cand.filter((r) => langs.has(r.id));
  if (!covered.length) return <Empty>Aucune news {scope} n&apos;a d&apos;article de rédaction.</Empty>;
  const multi = covered.filter((r) => langs.get(r.id)!.size > 1).sort((a, b) => langs.get(b.id)!.size - langs.get(a.id)!.size || byImportance(a, b));
  const only = new Map<string, ViewRow[]>();
  for (const r of covered) {
    const s = langs.get(r.id)!;
    if (s.size !== 1) continue;
    const l = [...s][0];
    only.set(l, [...(only.get(l) ?? []), r]);
  }
  const groups = [...only.entries()].sort((a, b) => (a[0] === DEFAULT_LANG ? 1 : b[0] === DEFAULT_LANG ? -1 : b[1].length - a[1].length || a[0].localeCompare(b[0], "fr")));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Pour les news {scope}, les langues des rédactions qui les couvrent, d&apos;après la langue déclarée de chaque source. Les sources anglophones et francophones ne sont pas distinguées (« {DEFAULT_LANG}
        »). Les posts X ne comptent pas.
      </p>
      {rows.length > MAX && <p className="m-0 text-xs text-subtle">Calcul fait sur les {MAX} news les plus importantes sur {rows.length}.</p>}
      <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
          <dt className="text-xs text-subtle">News avec des rédactions</dt>
          <dd className="m-0 font-serif text-3xl font-semibold tabular-nums text-fg">{covered.length}</dd>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
          <dt className="text-xs text-subtle">Couvertes dans plusieurs langues</dt>
          <dd className="m-0 font-serif text-3xl font-semibold tabular-nums text-fg">{multi.length}</dd>
        </div>
        <div className="col-span-2 flex flex-col gap-1 rounded-xl border border-line bg-card p-4 md:col-span-1">
          <dt className="text-xs text-subtle">D&apos;une seule langue étrangère</dt>
          <dd className="m-0 font-serif text-3xl font-semibold tabular-nums text-fg">{groups.filter(([l]) => l !== DEFAULT_LANG).reduce((s, [, l]) => s + l.length, 0)}</dd>
        </div>
      </dl>
      <section className="flex flex-col">
        <TierTitle note={String(multi.length)}>Par-delà les langues</TierTitle>
        {multi.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {multi.slice(0, 20).map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body [overflow-wrap:anywhere] hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <Dot slug={r.category} />
                    {title(r)}
                  </span>
                  <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{[...langs.get(r.id)!].sort((a, b) => a.localeCompare(b, "fr")).join(", ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-2 text-sm text-muted">Aucune news n&apos;est couverte dans plusieurs langues.</p>
        )}
        <More shown={Math.min(20, multi.length)} total={multi.length} />
      </section>
      <section className="flex flex-col gap-3">
        <TierTitle note="couvertes dans une seule langue">Chacune de son côté</TierTitle>
        {groups.map(([l, list]) => (
          <details key={l} className="rounded-xl border border-line px-3 py-2">
            <summary className="min-h-9 cursor-pointer py-1 text-sm text-body first-letter:uppercase">
              {l} : {plural(list.length, "news")}
            </summary>
            <ul className="m-0 flex list-none flex-col p-0">
              {[...list].sort(byImportance).slice(0, 10).map((r) => (
                <li key={r.id} className="border-b border-line last:border-b-0">
                  <Link href={loupe(base, r.id)} className="flex min-h-10 items-baseline gap-2 py-1.5 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                    <Dot slug={r.category} />
                    {title(r)}
                  </Link>
                </li>
              ))}
            </ul>
            <More shown={Math.min(10, list.length)} total={list.length} />
          </details>
        ))}
      </section>
    </div>
  );
}
