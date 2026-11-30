/**
 * Vues du lot 18 (galerie 4) : voix récurrentes, modèles Hugging Face en tendance, papiers les plus repris, frontières de langue.
 * Composants serveur, aucune donnée nouvelle : titres, articles collectés, mentions et langue déclarée des sources.
 */
import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { at, t, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow, themesOf } from "@/lib/viewdata";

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

// 58. Voix récurrentes : les analystes et blogueurs les plus cités dans les titres, avec leur dernière news
// Noms complets par défaut ; un nom seul seulement s'il est sans ambiguïté. Les publications sont comptées à part.
const VOICES: [string, RegExp, "personne" | "publication"][] = [
  ["Zvi Mowshowitz", word("Zvi Mowshowitz"), "personne"],
  ["Simon Willison", word("Simon Willison|Willison"), "personne"],
  ["Gary Marcus", word("Gary Marcus"), "personne"],
  ["Ethan Mollick", word("Ethan Mollick|Mollick"), "personne"],
  ["Andrej Karpathy", word("Andrej Karpathy|Karpathy"), "personne"],
  ["Ben Thompson", word("Ben Thompson"), "personne"],
  ["Casey Newton", word("Casey Newton"), "personne"],
  ["Dylan Patel", word("Dylan Patel"), "personne"],
  ["Nathan Lambert", word("Nathan Lambert"), "personne"],
  ["Jack Clark", word("Jack Clark"), "personne"],
  ["Benedict Evans", word("Benedict Evans"), "personne"],
  ["Drew Breunig", word("Drew Breunig|Breunig"), "personne"],
  ["Timothy B. Lee", word("Timothy B\\. Lee"), "personne"],
  ["Yann LeCun", word("Yann LeCun|LeCun"), "personne"],
  ["Geoffrey Hinton", word("Geoffrey Hinton"), "personne"],
  ["François Chollet", word("François Chollet|Chollet"), "personne"],
  ["Melanie Mitchell", word("Melanie Mitchell"), "personne"],
  ["Emily Bender", word("Emily Bender"), "personne"],
  ["Helen Toner", word("Helen Toner"), "personne"],
  ["Dwarkesh Patel", word("Dwarkesh Patel|Dwarkesh"), "personne"],
  ["Lex Fridman", word("Lex Fridman"), "personne"],
  ["Kara Swisher", word("Kara Swisher"), "personne"],
  ["Matt Levine", word("Matt Levine"), "personne"],
  ["Azeem Azhar", word("Azeem Azhar"), "personne"],
  ["Stratechery", word("Stratechery"), "publication"],
  ["SemiAnalysis", word("SemiAnalysis"), "publication"],
  ["Import AI", word("Import AI"), "publication"],
  ["Interconnects", word("Interconnects"), "publication"],
  ["Exponential View", word("Exponential View"), "publication"],
  ["Understanding AI", word("Understanding AI"), "publication"],
];
export function VoixView({ rows, scope, base }: ViewProps) {
  const found = VOICES.map(([name, re, kind]) => {
    let n = 0;
    let last: ViewRow | null = null;
    for (const r of rows)
      if (re.test(title(r))) {
        n++;
        if (!last || t(r) > t(last) || (t(r) === t(last) && r.id > last.id)) last = r;
      }
    return { name, kind, n, last };
  })
    .filter((x): x is { name: string; kind: "personne" | "publication"; n: number; last: ViewRow } => x.n > 0 && !!x.last)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "fr"));
  if (!found.length) return <Empty>Aucun analyste ou blogueur de la liste n&apos;est cité dans les titres {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les analystes, chercheurs et blogueurs cités dans les titres des news {scope}, d&apos;après une liste de voix connues (nom complet, ou nom seul quand il est sans ambiguïté), et à part leurs
        publications. Le nombre compte les news dont le titre les nomme, pas leurs propres écrits ; à égalité, ordre alphabétique.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {found.map(({ name, kind, n, last }) => (
          <li key={name} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
            <p className="m-0 flex items-baseline justify-between gap-3">
              <span className="font-semibold text-fg">
                {name} {kind === "publication" && <span className="text-xs font-normal text-subtle">publication</span>}
              </span>
              <span className="text-xs tabular-nums text-subtle">{plural(n, "news")}</span>
            </p>
            <Link href={loupe(base, last.id)} className="flex min-h-10 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
              <Dot slug={last.category} />
              <span>
                <span className="text-xs text-subtle">Dernière : {at(last.first_at)} · </span>
                {title(last)}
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
const CAP = 20000;
async function mentionsOf(supabase: ViewProps["supabase"], kind: string, since: string): Promise<{ data: HfArt[]; partial: boolean } | null> {
  const { data: srcs, error } = await supabase.from("sources").select("id").eq("kind", kind);
  if (error) return null;
  const ids = (srcs ?? []).map((s) => s.id as number);
  if (!ids.length) return { data: [], partial: false };
  const { data, error: e2 } = await fetchPaged<HfArt>(
    (from, to) => supabase.from("mentions").select("id, first_seen_at, articles(id, title, excerpt, url, cluster_id)").in("source_id", ids).gte("first_seen_at", since).order("id").range(from, to),
    CAP,
  );
  return e2 ? null : { data, partial: data.length >= CAP };
}
const Partial = ({ on }: { on: boolean }) => (on ? <p className="m-0 text-xs text-subtle">Résultats partiels : la lecture s&apos;est arrêtée à {CAP.toLocaleString("fr-FR")} lignes.</p> : null);
export async function HuggingFaceView({ supabase, scope, base }: ViewProps) {
  const since = new Date(Date.now() - periodHours(base) * H).toISOString();
  const got = await mentionsOf(supabase, "hf_models", since);
  if (!got) return <Failed />;
  const ms = got.data;
  type M = { repo: string; task: string | null; likes: number | null; dl: number | null; size: string | null; url: string | null; seen: number; first: number; cluster: number | null };
  const by = new Map<string, M>();
  for (const m of ms) {
    const a = m.articles;
    if (!a?.title) continue;
    const tm = /^Modèle (\S+?)(?: \(([^)]+)\))? en tendance/.exec(a.title);
    if (!tm) continue;
    const repo = tm[1];
    // Extrait au format exact « N likes, M téléchargements. »
    const em = a.excerpt ? /^(\d+) likes, (\d+) téléchargements\.?$/.exec(a.excerpt.trim()) : null;
    // Taille lue dans le nom, jeton complet : 27B, 708B-A41B, 8x7B
    const name = repo.split("/")[1] ?? repo;
    const moe = /(?:^|[-_.])(\d+)x(\d+(?:\.\d+)?)[Bb](?=$|[-_.])/.exec(name);
    const sm = /(?:^|[-_.])(\d+(?:\.\d+)?)[Bb](?:-A(\d+(?:\.\d+)?)[Bb])?(?=$|[-_.])/.exec(name);
    const size = moe
      ? `${moe[1]} experts de ${moe[2]} milliards de paramètres`
      : sm
        ? `${sm[1]} milliards de paramètres${sm[2] ? `, dont ${sm[2]} milliards actifs` : ""}`
        : null;
    // Lien construit sous huggingface.co pour un nom org/modèle valide
    const url = /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://huggingface.co/${repo}` : null;
    const seen = Date.parse(m.first_seen_at);
    const prev = by.get(repo);
    const cur: M = { repo, task: tm[2] ?? null, likes: em ? Number(em[1]) : null, dl: em ? Number(em[2]) : null, size, url, seen, first: seen, cluster: a.cluster_id };
    // Relevé le plus récent pour les compteurs ; première détection gardée à part
    if (!prev) by.set(repo, cur);
    else by.set(repo, seen > prev.seen ? { ...cur, first: Math.min(prev.first, seen) } : { ...prev, first: Math.min(prev.first, seen) });
  }
  const list = [...by.values()].sort((a, b) => (b.likes ?? -1) - (a.likes ?? -1) || a.repo.localeCompare(b.repo));
  if (!list.length) return <Empty>Aucun modèle Hugging Face en tendance n&apos;a été repéré {scope}.</Empty>;
  const shown = list.slice(0, 40);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les modèles repérés {base.theme ? "sur la période, tous thèmes confondus," : scope} dans la liste des tendances de Hugging Face, rangés par nombre de « j&apos;aime » au dernier relevé (à
        égalité, par nom). La taille vient du nom du modèle quand il l&apos;indique ; la licence n&apos;est pas relevée par la collecte.
      </p>
      <Partial on={got.partial} />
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
                {[m.task, m.size ?? "taille non reconnue dans le nom", `repéré pour la première fois ${at(new Date(m.first).toISOString())}`].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs tabular-nums text-muted sm:shrink-0">
              {m.likes != null && <span>{fmtN(m.likes)} j&apos;aime</span>}
              {m.dl != null && <span>{fmtN(m.dl)} téléchargements</span>}
              {m.cluster != null && (
                <Link href={loupe(base, m.cluster)} aria-label={`Voir la news sur ${m.repo}`} className="inline-flex min-h-9 items-center text-accent underline decoration-accent/40 underline-offset-4">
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

// 80. Papiers les plus repris : les news issues de Hugging Face Papers et les sources qui en parlent dans la même news
export async function PapiersView({ supabase, rows, scope, base }: ViewProps) {
  const since = new Date(Date.now() - periodHours(base) * H).toISOString();
  const got = await mentionsOf(supabase, "hf_papers", since);
  if (!got) return <Failed />;
  // Première détection Hugging Face par news
  const firstSeen = new Map<number, number>();
  for (const m of got.data) {
    const c = m.articles?.cluster_id;
    if (c == null) continue;
    const at0 = Date.parse(m.first_seen_at);
    firstSeen.set(c, Math.min(firstSeen.get(c) ?? Infinity, at0));
  }
  if (!got.data.length) return <Empty>Aucun papier de recherche repéré {scope}.</Empty>;
  if (!firstSeen.size) return <Empty>Des papiers ont été repérés {scope}, mais aucun n&apos;est encore associé à une news.</Empty>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  type A = { cluster_id: number; mentions: { source_id: number; sources: { kind: string } | null }[] | null };
  const press = new Map<number, Set<number>>();
  const xs = new Map<number, Set<number>>();
  const meta = new Map<number, { title: string | null; category: string | null }>();
  let partial = got.partial;
  for (const part of chunks([...firstSeen.keys()], 200)) {
    const [{ data, error }, { data: cl, error: e2 }] = await Promise.all([
      fetchPaged<A>((from, to) => supabase.from("articles").select("cluster_id, mentions(source_id, sources(kind))").in("cluster_id", part).order("id").range(from, to), CAP),
      supabase.from("clusters").select(`id, title_fr, category, ${TITLE_EXTRA}`).in("id", part),
    ]);
    if (error || e2) return <Failed />;
    if (data.length >= CAP) partial = true;
    for (const c of await withShown((cl ?? []) as (TitleFields & { id: number; category: string | null })[])) meta.set(c.id, { title: c.shown, category: c.category });
    for (const a of data)
      for (const m of a.mentions ?? []) {
        const map = m.sources?.kind === "rss" ? press : m.sources?.kind === "x" ? xs : null;
        if (!map) continue;
        const set = map.get(a.cluster_id) ?? new Set<number>();
        set.add(m.source_id);
        map.set(a.cluster_id, set);
      }
  }
  // Le filtre de thème s'applique aussi à ces news
  const list = [...firstSeen.keys()]
    .filter((id) => !base.theme || themesOf(base).includes(meta.get(id)?.category ?? ""))
    .map((id) => ({ id, p: press.get(id)?.size ?? 0, x: xs.get(id)?.size ?? 0, seen: firstSeen.get(id)!, r: byId.get(id) }));
  if (!list.length) return <Empty>Aucune news issue de Hugging Face Papers {scope}.</Empty>;
  const picked = list.filter((x) => x.p + x.x > 0).sort((a, b) => b.p - a.p || b.x - a.x || b.seen - a.seen || a.id - b.id);
  const fallback = [...list].sort((a, b) => b.seen - a.seen || b.id - a.id);
  const shown = (picked.length ? picked : fallback).slice(0, 30);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les news issues de Hugging Face Papers repérées {scope} (arXiv n&apos;est plus collecté), rangées par nombre de sources de presse distinctes puis de comptes X distincts repérés dans la même
        news, sur tout l&apos;historique de la news ; à égalité, la plus récente d&apos;abord. Une news peut regrouper plusieurs papiers ou parler d&apos;un autre aspect du sujet.{" "}
        {picked.length ? `${plural(picked.length, "news")} sur ${list.length} ont été reprises.` : `Aucune des ${list.length} news n'a encore été reprise : voici les plus récentes.`}
      </p>
      <Partial on={partial} />
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map(({ id, p, x, r }) => (
          <li key={id} className="border-b border-line last:border-b-0">
            <Link href={loupe(base, id)} className="flex min-h-11 flex-col gap-1 py-2 text-body [overflow-wrap:anywhere] hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
              <span className="flex min-w-0 items-baseline gap-2">
                <Dot slug={r?.category ?? meta.get(id)?.category ?? null} />
                {r ? title(r) : meta.get(id)?.title ?? "Sans titre"}
              </span>
              <span className="pl-4 text-xs tabular-nums text-subtle sm:shrink-0 sm:pl-0">
                {plural(p, "source")} de presse · {plural(x, "compte")} X{r ? <> · <MagnitudeBadge m={r.m} /></> : " · hors classement"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <More shown={shown.length} total={picked.length || list.length} />
    </div>
  );
}

// 111. Frontières de langue : les news couvertes dans plusieurs langues et celles d'une seule
const LANGS: Record<string, string> = { de: "allemand", ja: "japonais", ko: "coréen", zh: "chinois", "zh-TW": "chinois (Taïwan)", it: "italien", es: "espagnol", "pt-BR": "portugais", ru: "russe", he: "hébreu", vi: "vietnamien" };
const DEFAULT_LANG = "anglais ou français (indéterminé)";
export async function LanguesView({ supabase, rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const MAX = 600;
  const cand = [...rows].sort(byImportance).slice(0, MAX);
  type A = { cluster_id: number; mentions: { sources: { kind: string; lang: string | null } | null }[] | null };
  const langs = new Map<number, Set<string>>();
  let partial = false;
  for (const part of chunks(cand.map((r) => r.id), 200)) {
    const { data, error } = await fetchPaged<A>((from, to) => supabase.from("articles").select("cluster_id, mentions(sources(kind, lang))").in("cluster_id", part).order("id").range(from, to), CAP);
    if (error) return <Failed />;
    if (data.length >= CAP) partial = true;
    for (const a of data)
      for (const m of a.mentions ?? []) {
        if (m.sources?.kind !== "rss") continue;
        // Les sources sans langue déclarée (et en, fr) forment un seul groupe : deux d'entre elles ne prouvent pas deux langues
        const code = m.sources.lang && !["en", "fr"].includes(m.sources.lang) ? m.sources.lang : null;
        const l = code ? (LANGS[code] ?? code) : DEFAULT_LANG;
        const set = langs.get(a.cluster_id) ?? new Set<string>();
        set.add(l);
        langs.set(a.cluster_id, set);
      }
  }
  const covered = cand.filter((r) => langs.has(r.id));
  if (!covered.length)
    return <Empty>{rows.length > MAX ? `Aucune source de presse trouvée parmi les ${MAX} news examinées ${scope}.` : <>Aucune news {scope} n&apos;a d&apos;article de rédaction.</>}</Empty>;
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
        Pour les news {scope}, les langues des rédactions qui les couvrent, d&apos;après la langue déclarée de chaque source, sur tout l&apos;historique de la news. Les sources anglophones et francophones ne sont pas
        distinguées (« {DEFAULT_LANG} ») : une news n&apos;est dite multilingue que si une autre langue s&apos;y ajoute. Les posts X ne comptent pas.
      </p>
      {rows.length > MAX && <p className="m-0 text-xs text-subtle">Calcul fait sur les {MAX} news les plus importantes sur {rows.length}.</p>}
      <Partial on={partial} />
      <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
          <dt className="text-xs text-subtle">News avec des rédactions</dt>
          <dd className="m-0 font-serif text-3xl font-semibold tabular-nums text-fg">{covered.length}</dd>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
          <dt className="text-xs text-subtle">Couvertes dans plusieurs langues, avec certitude</dt>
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
