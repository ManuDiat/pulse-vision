/**
 * Vues du lot 8 : mots et lecture (galerie 3). Composants serveur ; à partir des titres de la période, et pour
 * quelques vues des résumés ou du texte complet des articles des news les plus importantes (lus à la demande).
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { at, t, title, word } from "@/components/ViewsTime";
import { WIDE_ACTORS, wordIndex, wordsOf } from "@/components/ViewsLinks";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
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
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const themeName = (cats: ViewProps["cats"], slug: string | null) => cats.find((c) => c.slug === slug)?.name ?? "Non classé";
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Texte complet le plus long de chaque news (articles lus avec succès), pour les seules news demandées */
async function contentsOf(supabase: ViewProps["supabase"], ids: number[]) {
  const out = new Map<number, string>();
  for (const part of chunks(ids, 50)) {
    const { data, error } = await fetchPaged<{ cluster_id: number; content: string | null }>((from, to) =>
      supabase.from("articles").select("cluster_id, content").in("cluster_id", part).eq("content_status", "ok").order("cluster_id").order("id").range(from, to),
    );
    if (error) return { contents: out, error: true };
    for (const a of data) if (a.content && a.content.length > (out.get(a.cluster_id)?.length ?? 0)) out.set(a.cluster_id, a.content);
  }
  return { contents: out, error: false };
}
async function summariesOf(supabase: ViewProps["supabase"], ids: number[]) {
  const out = new Map<number, string>();
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr").in("id", part);
    if (error) return { summaries: out, error: true };
    for (const c of (data ?? []) as { id: number; summary_fr: string | null }[]) if (c.summary_fr) out.set(c.id, c.summary_fr);
  }
  return { summaries: out, error: false };
}
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n|\n(?=\S)/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 40);

// 1. Chiffres en contexte : les montants, pourcentages et quantités des titres, rangés et remis dans leur phrase
type Figure = { r: ViewRow; text: string; kind: "montant" | "part" | "quantite"; value: number };
const NUM = String.raw`\d+(?:[  .]\d{3})*(?:,\d+)?`;
const FIGURE_RE = new RegExp(String.raw`(${NUM})\s*(milliards?|mds?|millions?|M|Md)?\s*(?:de\s+)?(\$|dollars?|€|euros?|%|pour\s*cent|utilisateurs|employés|postes|emplois|paramètres|robots|GPU|puces|pays)`, "giu");
function figuresOf(r: ViewRow): Figure[] {
  const out: Figure[] = [];
  for (const m of (r.title_fr ?? "").matchAll(FIGURE_RE)) {
    const n = Number(m[1].replace(/[  .]/g, "").replace(",", "."));
    if (!Number.isFinite(n)) continue;
    const mult = /^milliard|^md/i.test(m[2] ?? "") ? 1e9 : /^million|^m$/i.test(m[2] ?? "") ? 1e6 : 1;
    const unit = m[3].toLowerCase();
    const kind = /\$|dollar|€|euro/.test(unit) ? "montant" : /%|pour/.test(unit) ? "part" : "quantite";
    out.push({ r, text: m[0].trim(), kind, value: n * mult });
  }
  return out;
}
export function ChiffresView({ rows, scope, base }: ViewProps) {
  const figs = rows.flatMap(figuresOf);
  if (!figs.length) return <Empty>Aucun chiffre repéré dans les titres {scope}.</Empty>;
  const groups = [
    { kind: "montant", name: "Montants", list: figs.filter((f) => f.kind === "montant").sort((a, b) => b.value - a.value) },
    { kind: "part", name: "Pourcentages", list: figs.filter((f) => f.kind === "part").sort((a, b) => b.value - a.value) },
    { kind: "quantite", name: "Quantités", list: figs.filter((f) => f.kind === "quantite").sort((a, b) => b.value - a.value) },
  ].filter((g) => g.list.length);
  const highlight = (f: Figure) => {
    const s = title(f.r);
    const i = s.indexOf(f.text);
    return i < 0 ? (
      s
    ) : (
      <>
        {s.slice(0, i)}
        <mark className="rounded bg-accent-soft px-0.5 font-semibold text-accent-fg">{f.text}</mark>
        {s.slice(i + f.text.length)}
      </>
    );
  };
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        {plural(figs.length, "chiffre")} repérés dans les titres {scope}, du plus grand au plus petit dans chaque famille, chacun dans sa phrase. Dollars et euros sont rangés ensemble sans conversion ; repérage automatique, à vérifier dans l&apos;article.
      </p>
      {groups.map((g) => (
        <section key={g.kind} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.list.slice(0, 20).map((f, i) => (
              <li key={`${f.r.id}-${i}`} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, f.r.id)} className="block py-2 text-sm text-body hover:text-fg">
                  {highlight(f)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// 2. Concordance alignée : un mot au centre, ce qui l'entoure dans chaque titre
export function ConcordanceView({ rows, scope, params, base }: ViewProps) {
  const { index } = wordIndex(rows);
  const ideas = [...index.entries()]
    .filter(([, rs]) => rs.length >= 3)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "fr"))
    .slice(0, 16)
    .map(([w]) => w);
  const mot = params.mot && index.has(params.mot) ? params.mot : ideas[0];
  if (!mot) return <Empty>Aucun mot ne revient dans plusieurs titres {scope}.</Empty>;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(mot)}(?![\\p{L}\\p{N}])`, "iu");
  const lines = [...index.get(mot)!]
    .sort((a, b) => t(b) - t(a))
    .map((r) => {
      const s = title(r);
      const m = re.exec(s);
      return m ? { r, left: s.slice(0, m.index), hit: m[0], right: s.slice(m.index + m[0].length) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Tous les titres {scope} qui emploient le mot choisi, alignés sur lui : on lit d&apos;un coup d&apos;œil dans quel sens il est employé.</p>
      <nav aria-label="Mot" className="flex flex-wrap gap-1.5">
        {ideas.map((w) => (
          <Link key={w} href={viewHref(base, "concordance", { mot: w })} aria-current={w === mot ? "true" : undefined} className={chip(w === mot)}>
            {w}
          </Link>
        ))}
      </nav>
      <ul className="m-0 flex list-none flex-col p-0">
        {lines.map((l) => (
          <li key={l.r.id} className="border-b border-line last:border-b-0">
            <Link href={loupe(base, l.r.id)} className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-2 py-2 text-sm hover:bg-card" aria-label={title(l.r)}>
              <span className="truncate text-right text-muted [direction:rtl]" aria-hidden="true">
                <bdi>{l.left.trimEnd()}</bdi>
              </span>
              <span className="font-semibold text-accent" aria-hidden="true">
                {l.hit}
              </span>
              <span className="truncate text-muted" aria-hidden="true">
                {l.right.trimStart()}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 3. Expressions distinctives : les mots qui distinguent chaque thème du reste
export function ExpressionsView({ rows, cats, scope, base }: ViewProps) {
  if (rows.length < 10) return <Empty>Pas assez de titres {scope} pour comparer les vocabulaires.</Empty>;
  const { words, index } = wordIndex(rows);
  const themes = cats
    .map((c) => {
      const items = rows.filter((r) => r.category === c.slug);
      const counts = new Map<string, number>();
      for (const r of items) for (const w of words.get(r.id) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
      // Part des titres du thème qui emploient le mot, rapportée à sa part dans les autres thèmes (lissée)
      const others = rows.length - items.length;
      const list = [...counts.entries()]
        .filter(([, n]) => n >= 2)
        .map(([w, n]) => {
          const out = (index.get(w)?.length ?? 0) - n;
          return { w, n, lift: n / items.length / ((out + 1) / (others + 2)) };
        })
        .sort((a, b) => b.lift - a.lift || b.n - a.n)
        .slice(0, 8);
      return { ...c, size: items.length, list };
    })
    .filter((c) => c.list.length);
  if (!themes.length) return <Empty>Aucun mot ne revient assez dans un thème {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Pour chaque thème {scope}, les mots qui reviennent dans au moins deux de ses titres et beaucoup plus souvent que dans les autres thèmes. Le chiffre donne le nombre de titres du thème qui l&apos;emploient.</p>
      <div className="grid gap-6 md:grid-cols-2">
        {themes.map((c) => (
          <section key={c.slug} className="flex flex-col gap-2">
            <TierTitle note={plural(c.size, "titre")}>
              <span style={{ color: colorOf(c.slug) }}>{c.name}</span>
            </TierTitle>
            <span className="flex flex-wrap gap-1.5">
              {c.list.map((x) => (
                <Link key={x.w} href={viewHref(base, "concordance", { mot: x.w })} className={`${tag} hover:text-fg`}>
                  {x.w} · {x.n}
                </Link>
              ))}
            </span>
          </section>
        ))}
      </div>
    </div>
  );
}

// 4. Citations détachées : les mots que les titres et résumés présentent entre guillemets
export async function CitationsView({ supabase, rows, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 200);
  const { summaries, error } = await summariesOf(supabase, top.map((r) => r.id));
  const QUOTE = /«\s*([^»]{6,220}?)\s*»|“([^”]{6,220}?)”|"([^"]{6,220}?)"/g;
  const quotes = top.flatMap((r) =>
    [title(r), summaries.get(r.id) ?? ""].flatMap((text, k) =>
      [...text.matchAll(QUOTE)].map((m) => ({ r, q: (m[1] ?? m[2] ?? m[3]).trim(), where: k === 0 ? "titre" : "résumé", who: WIDE_ACTORS.filter((a) => a.test(text)).map((a) => a.name) })),
    ),
  );
  const seen = new Set<string>();
  const unique = quotes.filter((x) => {
    const key = x.q.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!unique.length) return <Empty>Aucune citation entre guillemets dans les 200 news les plus importantes {scope}.{error ? " Les résumés n'ont pas pu être lus." : ""}</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Ce que les titres et les résumés des 200 news les plus importantes {scope} mettent entre guillemets : citations, slogans, noms de produits ou mots tenus à distance. Les acteurs indiqués sont ceux que nomme la même phrase, pas forcément l&apos;auteur de la citation.
        {error && " Les résumés n'ont pas pu être lus : titres seulement."}
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {unique.slice(0, 30).map((x, i) => (
          <li key={i} className="flex flex-col gap-1 border-l-2 border-accent/40 pl-4">
            <blockquote className="m-0 font-serif text-lg/7 text-fg">« {x.q} »</blockquote>
            <Link href={loupe(base, x.r.id)} className="text-xs text-subtle hover:text-fg">
              {x.where} de : {short(title(x.r), 90)}
              {x.who.length ? ` · ${x.who.join(", ")}` : ""}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 5. Lexique de la période : les mots qui apparaissent maintenant et pas dans la période précédente
export async function LexiqueView({ supabase, rows, scope, base }: ViewProps) {
  const hours = periodHours(base);
  const end = Date.now() - hours * H;
  const start = end - hours * H;
  const { data, error } = await fetchPaged<{ id: number; title_fr: string | null }>((from, to) => {
    let q = supabase.from("clusters").select("id, title_fr").gte("first_at", new Date(start).toISOString()).lt("first_at", new Date(end).toISOString()).eq("x_only", false);
    if (base.theme) q = q.eq("category", base.theme);
    return q.order("id").range(from, to);
  });
  if (error) return <Empty>La période précédente n&apos;a pas pu être lue. Réessaie dans un instant.</Empty>;
  const before = new Set(data.flatMap((c) => [...wordsOf({ title_fr: c.title_fr } as ViewRow)]));
  const { index } = wordIndex(rows);
  const fresh = [...index.entries()]
    .filter(([w, rs]) => rs.length >= 2 && !before.has(w))
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "fr"));
  if (!fresh.length) return <Empty>Aucun mot nouveau {scope} par rapport à la période précédente.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les mots présents dans au moins deux titres {scope} et absents des {plural(data.length, "titre")} de la période précédente de même durée. Chaque mot est remis dans ses titres pour en deviner le sens.
      </p>
      <dl className="m-0 grid gap-x-8 gap-y-4 md:grid-cols-2">
        {fresh.slice(0, 24).map(([w, rs]) => (
          <div key={w} className="flex flex-col gap-1 border-b border-line pb-3">
            <dt className="font-serif text-lg font-semibold text-fg">
              {w} <span className="font-sans text-xs font-normal text-subtle">{plural(rs.length, "titre")}</span>
            </dt>
            {[...rs]
              .sort(byImportance)
              .slice(0, 2)
              .map((r) => (
                <dd key={r.id} className="m-0">
                  <Link href={loupe(base, r.id)} className="text-sm text-muted hover:text-fg">
                    {title(r)}
                  </Link>
                </dd>
              ))}
          </div>
        ))}
      </dl>
    </div>
  );
}

// 6. Recherche en marge : le mot occupe-t-il tout l'article ou un seul paragraphe ?
export async function MargeView({ supabase, rows, scope, params, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 40);
  const { contents, error } = await contentsOf(supabase, top.map((r) => r.id));
  if (error) return <Empty>Les textes complets n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const withText = top.filter((r) => contents.has(r.id));
  if (!withText.length) return <Empty>Aucun texte complet pour les news importantes {scope}.</Empty>;
  const { index } = wordIndex(withText);
  const ideas = [...index.entries()]
    .filter(([, rs]) => rs.length >= 2)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 14)
    .map(([w]) => w);
  const mot = params.mot ?? ideas[0];
  if (!mot) return <Empty>Choisis un mot à chercher dans les textes.</Empty>;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(mot)}(?![\\p{L}\\p{N}])`, "iu");
  const hits = withText
    .map((r) => {
      const ps = paragraphs(contents.get(r.id)!);
      const marks = ps.map((p) => re.test(p));
      return { r, n: ps.length, marks, k: marks.filter(Boolean).length };
    })
    .filter((x) => x.k > 0)
    .sort((a, b) => b.k / b.n - a.k / a.n || b.k - a.k);
  return (
    <div className="flex flex-col gap-6">
      <form action="/vues" method="get" role="search" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="v" value="marge" />
        {base.periode && <input type="hidden" name="periode" value={base.periode} />}
        {base.theme && <input type="hidden" name="theme" value={base.theme} />}
        <label htmlFor="marge-mot" className="text-sm text-muted">
          Chercher
        </label>
        <input id="marge-mot" name="mot" defaultValue={mot} maxLength={40} className="min-h-10 w-48 rounded-lg border border-line-strong bg-card px-3 text-fg" />
        <button type="submit" className={chip(false)}>
          Chercher
        </button>
      </form>
      <nav aria-label="Idées de mots" className="flex flex-wrap gap-1.5">
        {ideas.map((w) => (
          <Link key={w} href={viewHref(base, "marge", { mot: w })} aria-current={w === mot ? "true" : undefined} className={chip(w === mot)}>
            {w}
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        « {mot} » dans le texte complet des {withText.length} news importantes {scope} qui en ont un : chaque barre est un article, chaque case un paragraphe, en ambre ceux qui emploient le mot. {plural(hits.length, "article")} le contiennent.
      </p>
      {hits.length ? (
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {hits.map((x) => (
            <li key={x.r.id} className="flex flex-col gap-1.5">
              <Link href={loupe(base, x.r.id)} className="text-sm text-body hover:text-fg">
                {title(x.r)}
              </Link>
              <span className="flex gap-0.5" aria-hidden="true">
                {x.marks.map((on, i) => (
                  <span key={i} className={`h-3 flex-1 rounded-[2px] ${on ? "bg-accent" : "bg-line"}`} />
                ))}
              </span>
              <span className="text-xs text-subtle">
                {x.k} paragraphe{x.k > 1 ? "s" : ""} sur {x.n}
                {x.k / x.n >= 0.5 ? " : le sujet de l'article" : x.k === 1 ? " : une simple mention" : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Aucun texte ne contient « {mot} ».</Empty>
      )}
    </div>
  );
}

// 7. Sommaire par incipits : la première phrase de chaque paragraphe, pour choisir le passage à lire
export async function IncipitsView({ supabase, rows, scope, params, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 20);
  const { contents, error } = await contentsOf(supabase, top.map((r) => r.id));
  if (error) return <Empty>Les textes complets n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const withText = top.filter((r) => paragraphs(contents.get(r.id) ?? "").length >= 3);
  if (!withText.length) return <Empty>Aucun texte complet assez long pour les news importantes {scope}.</Empty>;
  const r = withText.find((x) => String(x.id) === params.news) ?? withText[0];
  const ps = paragraphs(contents.get(r.id)!);
  const firstSentence = (p: string) => p.match(/^.{20,240}?[.!?»](?=\s|$)/)?.[0] ?? short(p, 200);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">La première phrase de chaque paragraphe du texte complet, comme un sommaire : on repère le passage qui mérite d&apos;être lu en entier. Les {withText.length} news importantes {scope} qui ont un texte.</p>
      <nav aria-label="Article" className="flex flex-wrap gap-1.5">
        {withText.slice(0, 10).map((x) => (
          <Link key={x.id} href={viewHref(base, "incipits", { news: x.id })} aria-current={x.id === r.id ? "true" : undefined} className={chip(x.id === r.id)}>
            {short(title(x), 34)}
          </Link>
        ))}
      </nav>
      <section className="flex flex-col gap-3">
        <h2 className="m-0 font-serif text-2xl font-semibold">
          <Link href={loupe(base, r.id)} className="text-fg hover:text-accent">
            {title(r)}
          </Link>
        </h2>
        <ol className="m-0 flex list-none flex-col p-0">
          {ps.map((p, i) => (
            <li key={i} className="grid grid-cols-[28px_1fr] gap-2 border-b border-line py-2 last:border-b-0">
              <span className="text-right text-sm tabular-nums text-subtle">{i + 1}</span>
              <details className="group">
                <summary className="cursor-pointer list-none text-sm text-body hover:text-fg [&::-webkit-details-marker]:hidden">{firstSentence(p)}</summary>
                <p className="m-0 pt-2 text-sm text-muted">{p}</p>
              </details>
            </li>
          ))}
        </ol>
        <p className="m-0 text-xs text-subtle">Touche une phrase pour lire tout le paragraphe. Texte tel que collecté sur le site d&apos;origine.</p>
      </section>
    </div>
  );
}

// 8. Lexique en marge : les sigles expliqués dans les textes des articles
export async function SiglesView({ supabase, rows, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 40);
  const { contents, error } = await contentsOf(supabase, top.map((r) => r.id));
  if (error) return <Empty>Les textes complets n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const found = new Map<string, { expansion: string; r: ViewRow; n: number }>();
  const A = /\b([A-Z][A-Z0-9]{1,7})\s*\(([^()]{6,90})\)|([A-Z][\p{L}'’-]+(?:\s+[\p{L}'’-]+){1,8})\s*\(([A-Z][A-Z0-9]{1,7})\)/gu;
  for (const r of top) {
    const text = contents.get(r.id);
    if (!text) continue;
    for (const m of text.matchAll(A)) {
      const sigle = m[1] ?? m[4];
      const expansion = (m[2] ?? m[3]).trim();
      // L'explication doit commencer par les initiales du sigle (Grand modèle de langage → LLM ne passe pas, Large Language Model oui)
      const initials = expansion
        .split(/[\s-]+/)
        .filter((w) => w.length > 2 || /^[A-Z]/.test(w))
        .map((w) => w[0].toUpperCase())
        .join("");
      if (!initials.startsWith(sigle[0]) || /^\d+$/.test(sigle)) continue;
      const cur = found.get(sigle);
      if (cur) cur.n++;
      else found.set(sigle, { expansion, r, n: 1 });
    }
  }
  const list = [...found.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
  if (!list.length) return <Empty>Aucun sigle expliqué dans les textes des 40 news les plus importantes {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Les sigles que les articles des 40 news les plus importantes {scope} expliquent eux-mêmes, du type « LLM (Large Language Model) ». Repérage automatique dans le texte, dans la langue de l&apos;article.</p>
      <dl className="m-0 grid gap-x-8 gap-y-3 md:grid-cols-2">
        {list.slice(0, 40).map(([s, x]) => (
          <div key={s} className="flex flex-col gap-0.5 border-b border-line pb-2">
            <dt className="font-mono text-base font-semibold text-accent">{s}</dt>
            <dd className="m-0 text-sm text-body">{x.expansion}</dd>
            <dd className="m-0">
              <Link href={loupe(base, x.r.id)} className="text-xs text-subtle hover:text-fg">
                dans : {short(title(x.r), 80)}
                {x.n > 1 ? ` (et ${x.n - 1} autre${x.n > 2 ? "s" : ""})` : ""}
              </Link>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// 9. Fiche bristol : qui, quoi, quand, combien, où, en un coup d'œil
const PLACES: [string, string][] = [
  ["États-Unis", "États-Unis|américaine?s?|Washington|Californie|Silicon Valley"],
  ["Chine", "Chine|chinoise?s?|Pékin|Shanghai|Shenzhen"],
  ["Europe", "Europe|européenne?s?|UE|Bruxelles"],
  ["France", "France|française?s?|Paris"],
  ["Royaume-Uni", "Royaume-Uni|britannique?s?|Londres"],
  ["Japon", "Japon|japonaise?s?|Tokyo"],
  ["Corée", "Corée|coréenne?s?|Séoul"],
  ["Inde", "Inde|indienne?s?"],
  ["Allemagne", "Allemagne|allemande?s?|Berlin"],
];
const PLACE_RE = PLACES.map(([name, alts]) => [name, word(alts)] as const);
export async function BristolView({ supabase, rows, cats, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 12);
  if (!top.length) return <Empty>Aucune news {scope}.</Empty>;
  const { summaries } = await summariesOf(supabase, top.map((r) => r.id));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Les 12 news les plus importantes {scope} sur des fiches : qui, quoi, quand, combien et où, repérés automatiquement dans le titre et le résumé.</p>
      <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
        {top.map((r) => {
          const text = `${title(r)} ${summaries.get(r.id) ?? ""}`;
          const who = WIDE_ACTORS.filter((a) => a.test(text)).map((a) => a.name);
          const figure = figuresOf({ ...r, title_fr: text } as ViewRow)[0];
          const where = PLACE_RE.filter(([, re]) => re.test(text)).map(([n]) => n);
          const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
            <div className="grid grid-cols-[80px_1fr] gap-2 border-b border-dashed border-line py-1.5 last:border-b-0">
              <dt className="text-xs uppercase tracking-wide text-subtle">{k}</dt>
              <dd className="m-0 text-sm text-body">{children}</dd>
            </div>
          );
          return (
            <li key={r.id} className="flex flex-col gap-2 rounded-lg border border-line bg-[#f5efe2]/[0.04] p-4">
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs text-subtle">
                  <Dot slug={r.category} />
                  {themeName(cats, r.category)}
                </span>
                <MagnitudeBadge m={r.m} />
              </span>
              <dl className="m-0">
                <Row k="Quoi">
                  <Link href={loupe(base, r.id)} className="font-semibold text-fg hover:text-accent">
                    {title(r)}
                  </Link>
                </Row>
                <Row k="Qui">{who.length ? who.join(", ") : <span className="text-subtle">non repéré</span>}</Row>
                <Row k="Quand">{at(r.first_at)}</Row>
                <Row k="Combien">{figure ? figure.text : <span className="text-subtle">aucun chiffre</span>}</Row>
                <Row k="Où">{where.length ? where.join(", ") : <span className="text-subtle">non précisé</span>}</Row>
                <Row k="Reprise">{plural(r.editors, "rédaction")}</Row>
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 10. Étiquettes orphelines : un sujet suivi paraît vide alors qu'un titre en parle
export async function OrphelinesView({ supabase, rows, scope, base }: ViewProps) {
  const { data: topics, error } = await supabase.from("topics").select("id, name").order("name");
  if (error) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const list = (topics ?? []) as { id: number; name: string }[];
  if (!list.length) return <Empty>Tu ne suis encore aucun sujet.</Empty>;
  const tagged = new Map<number, Set<number>>();
  for (const part of chunks(rows.map((r) => r.id))) {
    const { data, error: e } = await fetchPaged<{ cluster_id: number; topic_id: number }>((from, to) =>
      supabase.from("cluster_topics").select("cluster_id, topic_id").in("cluster_id", part).order("cluster_id").order("topic_id").range(from, to),
    );
    if (e) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
    for (const row of data) tagged.set(row.topic_id, (tagged.get(row.topic_id) ?? new Set()).add(row.cluster_id));
  }
  const out = list
    .map((tp) => {
      // Le nom du sujet (ou chacun de ses mots de 4 lettres et plus) cherché en mot entier dans les titres
      const parts = [tp.name, ...tp.name.split(/\s+/).filter((w) => w.length >= 4)].map(escapeRe);
      const re = word(parts.join("|"));
      const mine = tagged.get(tp.id) ?? new Set<number>();
      const mentions = rows.filter((r) => re.test(r.title_fr ?? ""));
      const orphans = mentions.filter((r) => !mine.has(r.id)).sort(byImportance);
      return { ...tp, n: mine.size, mentions: mentions.length, orphans };
    })
    .sort((a, b) => Number(b.n === 0 && b.orphans.length > 0) - Number(a.n === 0 && a.orphans.length > 0) || b.orphans.length - a.orphans.length);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Pour chaque sujet suivi {scope} : les news rattachées par la notation, et les titres qui citent son nom sans lui être rattachés. Un sujet vide qui a des titres orphelins mérite un coup d&apos;œil (rattachement manqué, ou nom trop large).
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {out.map((x) => (
          <li key={x.id} className={`flex flex-col gap-2 rounded-xl border p-4 ${x.n === 0 && x.orphans.length ? "border-accent/50" : "border-line"}`}>
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={`/fil?sujet=${x.id}`} className="font-serif text-lg font-semibold text-fg hover:text-accent">
                {x.name}
              </Link>
              <span className="text-xs text-subtle">
                {plural(x.n, "news rattachée")} · {plural(x.orphans.length, "titre orphelin")}
              </span>
            </span>
            {x.orphans.length > 0 && (
              <ul className="m-0 flex list-none flex-col p-0">
                {x.orphans.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link href={loupe(base, r.id)} className="block py-1 text-sm text-muted hover:text-fg">
                      {title(r)}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// 11. Échelle de conséquence : qu'est-ce qui change vraiment quelque chose ?
const CONSEQ = ["Commentaire, analyse, rumeur", "Annonce concrète", "Changement effectif"];
const SCOPE = ["Niche", "Un secteur", "Plusieurs secteurs"];
export function ConsequenceView({ rows, scope, base }: ViewProps) {
  const rated = rows.filter((r) => r.consequence != null && r.scope != null);
  if (!rated.length) return <Empty>Aucune news {scope} n&apos;a encore sa portée et sa conséquence.</Empty>;
  const cell = (c: number, s: number) => rated.filter((r) => r.consequence === c && r.scope === s);
  const max = Math.max(...[0, 1, 2].flatMap((c) => [0, 1, 2].map((s) => cell(c, s).length)), 1);
  const changes = rated.filter((r) => r.consequence === 2).sort(byImportance);
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        La notation classe chaque news par conséquence (commentaire, annonce, changement effectif) et par portée (niche, un secteur, plusieurs). {plural(rated.length, "news")} classées {scope}
        {rated.length < rows.length ? ` sur ${rows.length}` : ""}. En haut à droite, ce qui change le plus de choses pour le plus de monde.
      </p>
      <div className="relative w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Grille conséquence et portée, défilable">
        <table className="w-full min-w-[480px] border-collapse text-sm">
          <caption className="sr-only">Nombre de news par conséquence et par portée {scope}</caption>
          <thead>
            <tr>
              <th scope="col" className="p-2" />
              {SCOPE.map((s) => (
                <th key={s} scope="col" className="p-2 text-center text-xs font-medium text-subtle">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[2, 1, 0].map((c) => (
              <tr key={c}>
                <th scope="row" className="p-2 text-left text-xs font-medium text-subtle">
                  {CONSEQ[c]}
                </th>
                {[0, 1, 2].map((s) => {
                  const items = cell(c, s).sort(byImportance);
                  return (
                    <td key={s} className="p-1 align-top">
                      <span className="flex min-h-20 flex-col gap-1 rounded-lg border border-line p-2" style={{ background: `rgb(240 188 112 / ${(items.length / max) * 0.3})` }}>
                        <span className="font-serif text-xl font-semibold tabular-nums text-fg">{items.length}</span>
                        {items[0] && (
                          <Link href={loupe(base, items[0].id)} className="line-clamp-2 text-xs text-muted hover:text-fg">
                            {title(items[0])}
                          </Link>
                        )}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="flex flex-col">
        <TierTitle note={String(changes.length)}>Changements effectifs</TierTitle>
        {changes.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {changes.slice(0, 15).map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <Dot slug={r.category} />
                    {title(r)}
                  </span>
                  <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{SCOPE[r.scope ?? 0]}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-3 text-sm text-muted">Aucun changement effectif {scope}.</p>
        )}
      </section>
    </div>
  );
}
