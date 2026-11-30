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
import { isForeign } from "@/lib/foreign";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewRow, themesOf } from "@/lib/viewdata";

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
// Mesuré le 28/11 : 1,2 article lu par news en moyenne, 19 au plus, 3,3 Ko par texte (plafonné à 12 000 caractères
// en base). Les lots de 10 news et le plafond de 400 articles bornent le transfert sans fonction SQL dédiée.
async function contentsOf(supabase: ViewProps["supabase"], ids: number[]) {
  const out = new Map<number, string>();
  let seen = 0;
  for (const part of chunks(ids, 10)) {
    const { data, error } = await fetchPaged<{ cluster_id: number; content: string | null; mentions: { sources: { lang: string | null } | null }[] | null }>(
      (from, to) => supabase.from("articles").select("cluster_id, content, mentions(sources(lang))").in("cluster_id", part).eq("content_status", "ok").not("content", "is", null).order("cluster_id").order("id").range(from, to),
      200,
      200,
    );
    if (error) return { contents: out, error: true };
    for (const a of data) {
      const text = a.content?.trim();
      // Texte d'une rédaction en langue étrangère : jamais affiché dans sa langue d'origine
      if (text && isForeign(text, (a.mentions ?? []).find((m) => m.sources?.lang)?.sources?.lang)) continue;
      if (text && text.length > (out.get(a.cluster_id)?.length ?? 0)) out.set(a.cluster_id, text);
    }
    seen += data.length;
    if (seen >= 400) break;
  }
  return { contents: out, error: false };
}
async function summariesOf(supabase: ViewProps["supabase"], ids: number[]) {
  const out = new Map<number, string>();
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr").in("id", part);
    if (error) return { summaries: out, error: true };
    for (const c of (data ?? []) as { id: number; summary_fr: string | null }[]) if (c.summary_fr?.trim()) out.set(c.id, c.summary_fr.trim());
  }
  return { summaries: out, error: false };
}
/** Paragraphes : séparés par une ligne vide, sinon par les retours simples ; tous les paragraphes non vides sont gardés */
const paragraphs = (text: string) => {
  const blocks = /\n\s*\n/.test(text) ? text.split(/\n\s*\n/) : text.split(/\n/);
  return blocks.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
};

// 1. Chiffres en contexte : les montants, pourcentages et quantités des titres, rangés par unité et remis dans leur phrase
type Figure = { r: ViewRow; text: string; index: number; unit: string; value: number };
// Nombre entier (signe, milliers séparés par espace, espace insécable ou point), jamais repris au milieu d'un autre nombre
const NUM = String.raw`[-−+]?\d{1,3}(?:[   .]\d{3})+(?:,\d+)?|[-−+]?\d+(?:[,.]\d+)?`;
const FIGURE_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N},.])(${NUM})\s*(milliards?|mds?|millions?|M|Md)?\s*(?:d['’]\s*|de\s+)?(\$|dollars?|€|euros?|%|pour\s*cent|utilisateurs|employés|postes|emplois|paramètres|robots|GPU|puces|pays)(?![\p{L}])`,
  "giu",
);
const UNIT_NAME = (u: string) =>
  /\$|dollar/.test(u)
    ? "Montants en dollars"
    : /€|euro/.test(u)
      ? "Montants en euros"
      : /%|pour/.test(u)
        ? "Pourcentages"
        : u === "gpu"
          ? "GPU"
          : u === "pays"
            ? "Pays"
            : u.charAt(0).toUpperCase() + u.slice(1);
function parseNum(s: string) {
  const neg = /^[-−]/.test(s);
  const body = s.replace(/^[-−+]/, "");
  // « 1 200,5 » ou « 1.200 » : séparateurs de milliers ; « 1.5 » ou « 1,5 » : décimale
  const n = /^\d{1,3}(?:[   .]\d{3})+(?:,\d+)?$/.test(body) ? Number(body.replace(/[   .]/g, "").replace(",", ".")) : Number(body.replace(",", "."));
  return neg ? -n : n;
}
function figuresOf(r: ViewRow, text = r.title_fr ?? ""): Figure[] {
  const out: Figure[] = [];
  for (const m of text.matchAll(FIGURE_RE)) {
    const n = parseNum(m[1]);
    if (!Number.isFinite(n)) continue;
    const mult = /^milliard|^md/i.test(m[2] ?? "") ? 1e9 : /^million|^m$/i.test(m[2] ?? "") ? 1e6 : 1;
    out.push({ r, text: m[0].trim(), index: m.index ?? 0, unit: UNIT_NAME(m[3].toLowerCase()), value: n * mult });
  }
  return out;
}
export function ChiffresView({ rows, scope, base }: ViewProps) {
  const figs = rows.flatMap((r) => figuresOf(r));
  if (!figs.length) return <Empty>Aucun chiffre repéré dans les titres {scope}.</Empty>;
  const byUnit = new Map<string, Figure[]>();
  for (const f of figs) byUnit.set(f.unit, [...(byUnit.get(f.unit) ?? []), f]);
  const groups = [...byUnit.entries()].map(([name, list]) => ({ name, list: list.sort((a, b) => b.value - a.value) })).sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, "fr"));
  const highlight = (f: Figure) => {
    const s = f.r.title_fr ?? "";
    const i = s.slice(f.index).indexOf(f.text) + f.index;
    return i < f.index ? (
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
        {plural(figs.length, "chiffre")} repérés dans les titres {scope}, rangés par unité (sans conversion entre devises), du plus grand au plus petit, chacun dans sa phrase. Repérage automatique, à vérifier dans l&apos;article.
      </p>
      {groups.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={g.list.length > 20 ? `20 sur ${g.list.length}` : String(g.list.length)}>{g.name}</TierTitle>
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
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  if (!mot) return <Empty>Aucun mot ne revient dans au moins trois titres {scope}. Élargis la période pour en trouver.</Empty>;
  if (!ideas.includes(mot)) ideas.unshift(mot);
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
            <Link href={loupe(base, l.r.id)} className="block min-h-11 py-2 text-sm hover:bg-card sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-baseline sm:gap-2" aria-label={title(l.r)}>
              <span className="text-muted sm:truncate sm:text-right sm:[direction:rtl]" aria-hidden="true">
                <bdi>{l.left}</bdi>
              </span>
              <span className="font-semibold text-accent" aria-hidden="true">
                {l.hit}
              </span>
              <span className="text-muted sm:truncate" aria-hidden="true">
                {l.right}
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
      // Part des titres du thème qui emploient le mot (chaque titre compte une fois), rapportée à sa part dans les
      // autres thèmes, avec le même lissage des deux côtés ; seuls les mots au moins deux fois plus fréquents restent
      const others = rows.length - items.length;
      if (!items.length || !others) return { ...c, size: items.length, others, list: [] };
      const list = [...counts.entries()]
        .filter(([, n]) => n >= 2)
        .map(([w, n]) => {
          const out = (index.get(w)?.length ?? 0) - n;
          const inside = (n + 0.5) / (items.length + 1);
          const outside = (out + 0.5) / (others + 1);
          return { w, n, out, lift: inside / outside };
        })
        .filter((x) => x.lift >= 2)
        .sort((a, b) => b.lift - a.lift || b.n - a.n)
        .slice(0, 8);
      return { ...c, size: items.length, others, list };
    })
    .filter((c) => c.list.length);
  if (!themes.length) return <Empty>Aucun mot ne distingue nettement un thème {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème {scope}, les mots présents dans au moins deux de ses titres et, en proportion, au moins deux fois plus fréquents que dans les titres des autres thèmes. Le chiffre donne le nombre de titres du thème qui l&apos;emploient, puis celui des autres thèmes.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {themes.map((c) => (
          <section key={c.slug} className="flex flex-col gap-2">
            <TierTitle note={`${plural(c.size, "titre")} · ${c.others} ailleurs`}>
              <span style={{ color: colorOf(c.slug) }}>{c.name}</span>
            </TierTitle>
            <span className="flex flex-wrap gap-1.5">
              {c.list.map((x) => (
                <Link key={x.w} href={viewHref(base, "concordance", { mot: x.w })} className={`${tag} min-h-8 hover:text-fg`} aria-label={`${x.w} : ${x.n} titres sur ${c.size} dans le thème, ${x.out} sur ${c.others} ailleurs`}>
                  {x.w} · {x.n} / {x.out}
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
  // Guillemets appariés sans franchir de saut de ligne ni une nouvelle ouverture
  const QUOTE = /«([^»«\n]{6,220}?)»|“([^”“\n]{6,220}?)”|"([^"\n]{6,220}?)"/g;
  const sentenceAt = (text: string, i: number) => {
    const start = Math.max(text.lastIndexOf(". ", i), text.lastIndexOf("\n", i)) + 1;
    const ends = [text.indexOf(". ", i), text.indexOf("\n", i)].filter((x) => x >= 0);
    return text.slice(start, ends.length ? Math.min(...ends) : text.length);
  };
  const quotes = top.flatMap((r) =>
    [title(r), summaries.get(r.id) ?? ""].flatMap((text, k) =>
      [...text.matchAll(QUOTE)]
        .map((m) => ({ r, q: (m[1] ?? m[2] ?? m[3]).replace(/\s+/g, " ").trim(), where: k === 0 ? "titre" : "résumé", who: WIDE_ACTORS.filter((a) => a.test(sentenceAt(text, m.index ?? 0))).map((a) => a.name) }))
        .filter((x) => x.q.length >= 6),
    ),
  );
  const seen = new Set<string>();
  const unique = quotes.filter((x) => {
    const key = `${x.r.id}|${x.q.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const cover = `${top.length} news les plus importantes${rows.length > top.length ? ` (sur ${rows.length})` : ""}, dont ${summaries.size} avec un résumé`;
  if (!unique.length) return <Empty>Aucune citation entre guillemets dans les titres et résumés des {cover} {scope}.{error ? " Une partie des résumés n'a pas pu être lue." : ""}</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Ce que les titres et les résumés des {cover} {scope} mettent entre guillemets : citations, slogans, noms de produits ou mots tenus à distance. Les acteurs indiqués sont ceux que nomme la même phrase, pas forcément l&apos;auteur de la citation.
        {unique.length > 30 ? ` 30 citations affichées sur ${unique.length}.` : ""}
        {error && " Une partie des résumés n'a pas pu être lue : la liste est incomplète."}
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
  // Même instant de référence que la période affichée : la news la plus récente au plus tard, sinon maintenant
  const ref = Math.max(Date.now(), ...rows.map(t));
  const end = ref - hours * H;
  const start = end - hours * H;
  const { data, error } = await fetchPaged<{ id: number; title_fr: string | null }>((from, to) => {
    let q = supabase.from("clusters").select("id, title_fr").gte("first_at", new Date(start).toISOString()).lt("first_at", new Date(end).toISOString()).eq("x_only", false);
    if (base.theme) q = q.in("category", themesOf(base));
    return q.order("id").range(from, to);
  });
  if (error) return <Empty>La période précédente n&apos;a pas pu être lue. Réessaie dans un instant.</Empty>;
  const before = new Set(data.flatMap((c) => [...wordsOf({ title_fr: c.title_fr } as ViewRow)]));
  const { index } = wordIndex(rows);
  const fresh = [...index.entries()]
    .filter(([w, rs]) => rs.length >= 2 && !before.has(w))
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "fr"));
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  if (!fresh.length)
    return (
      <Empty>
        {data.length ? `Aucun mot présent dans au moins deux titres ${scope} n'était absent des ${data.length} titres de la période précédente.` : `La période précédente de même durée ne contient aucun titre : rien à comparer.`}
      </Empty>
    );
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
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  if (!withText.length) return <Empty>Aucune des {top.length} news les plus importantes {scope} n&apos;a de texte complet collecté.</Empty>;
  const { index } = wordIndex(withText);
  const ideas = [...index.entries()]
    .filter(([, rs]) => rs.length >= 2)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 14)
    .map(([w]) => w);
  const mot = params.mot ?? ideas[0];
  const form = (
    <form action="/vues" method="get" role="search" className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="v" value="marge" />
      {base.periode && <input type="hidden" name="periode" value={base.periode} />}
      {base.theme && <input type="hidden" name="theme" value={base.theme} />}
      <label htmlFor="marge-mot" className="text-sm text-muted">
        Chercher
      </label>
      <input id="marge-mot" name="mot" defaultValue={mot ?? ""} maxLength={40} aria-describedby="marge-aide" className="min-h-10 w-48 rounded-lg border border-line-strong bg-card px-3 text-fg" />
      <button type="submit" className={chip(false)}>
        Chercher
      </button>
      <span id="marge-aide" className="w-full text-xs text-subtle">
        Un seul mot de 2 à 40 lettres ou chiffres (tiret permis).
      </span>
    </form>
  );
  if (!mot)
    return (
      <div className="flex flex-col gap-6">
        {form}
        <Empty>Aucun mot commun à deux titres : tape le mot à chercher dans les {withText.length} textes complets.</Empty>
      </div>
    );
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
      {form}
      <nav aria-label="Idées de mots" className="flex flex-wrap gap-1.5">
        {ideas.map((w) => (
          <Link key={w} href={viewHref(base, "marge", { mot: w })} aria-current={w === mot ? "true" : undefined} className={chip(w === mot)}>
            {w}
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        « {mot} » dans le texte complet collecté pour {withText.length} des {top.length} news les plus importantes {scope} (dans la langue de l&apos;article) : chaque barre est un article, chaque case un paragraphe, en ambre ceux qui emploient le mot.{" "}
        {plural(hits.length, "article")} le contiennent.
      </p>
      {hits.length ? (
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
          {hits.map((x) => (
            <li key={x.r.id} className="flex flex-col gap-1.5">
              <Link href={loupe(base, x.r.id)} className="text-sm text-body hover:text-fg">
                {title(x.r)}
              </Link>
              <span className="flex gap-px" aria-hidden="true">
                {x.marks.map((on, i) => (
                  <span key={i} className={`h-3 min-w-0 flex-1 rounded-[2px] ${on ? "bg-accent" : "bg-line"}`} />
                ))}
              </span>
              <span className="text-xs text-subtle">
                Présent dans {x.k} paragraphe{x.k > 1 ? "s" : ""} sur {x.n}
                <span className="sr-only">
                  {" "}
                  : paragraphe{x.k > 1 ? "s" : ""}{" "}
                  {x.marks
                    .map((on, i) => (on ? i + 1 : 0))
                    .filter(Boolean)
                    .join(", ")}
                </span>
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
  const seg = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const firstSentence = (p: string) => {
    const s = (seg.segment(p)[Symbol.iterator]().next().value?.segment ?? p).trim();
    return s.length > 240 ? { text: short(s, 240), cut: true } : { text: s, cut: false };
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        La première phrase de chaque paragraphe du texte complet, comme un sommaire : on repère le passage qui mérite d&apos;être lu en entier. {withText.length} des {top.length} news les plus importantes {scope} ont un texte d&apos;au moins trois paragraphes.
      </p>
      <nav aria-label="Article" className="flex flex-wrap gap-1.5">
        {withText.map((x) => (
          <Link key={x.id} href={viewHref(base, "incipits", { news: x.id })} aria-current={x.id === r.id ? "true" : undefined} aria-label={title(x)} title={title(x)} className={chip(x.id === r.id)}>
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
          {ps.map((p, i) => {
            const f = firstSentence(p);
            return (
              <li key={i} className="grid grid-cols-[28px_1fr] gap-2 border-b border-line py-2 last:border-b-0">
                <span className="text-right text-sm tabular-nums text-subtle">{i + 1}</span>
                <details className="group">
                  <summary className="flex min-h-9 cursor-pointer list-none items-baseline gap-2 text-sm text-body hover:text-fg [&::-webkit-details-marker]:hidden">
                    <span aria-hidden="true" className="text-subtle transition-transform group-open:rotate-90 motion-reduce:transition-none">
                      ›
                    </span>
                    <span>
                      {f.text}
                      {f.cut && <span className="sr-only"> (phrase tronquée)</span>}
                    </span>
                  </summary>
                  <p className="m-0 pt-2 text-sm text-muted">{p}</p>
                </details>
              </li>
            );
          })}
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
  // Couple sigle–explication : les articles distincts qui le donnent
  const found = new Map<string, { sigle: string; expansion: string; r: ViewRow; ids: Set<number> }>();
  const B = String.raw`(?<![\p{L}\p{N}])`;
  const E = String.raw`(?![\p{L}\p{N}])`;
  const A = new RegExp(String.raw`${B}(\p{Lu}[\p{Lu}\d]{1,7})${E}\s*\(([^()\n]{6,90})\)|${B}(\p{Lu}[\p{L}'’-]*(?:\s+[\p{L}'’-]+){1,8})\s*\((\p{Lu}[\p{Lu}\d]{1,7})\)`, "gu");
  const SMALL = new Set(["de", "du", "des", "la", "le", "les", "of", "the", "and", "for", "et", "pour", "en", "à", "a", "d", "l", "von", "der", "und"]);
  const initialsOf = (words: string[]) =>
    words
      .flatMap((w) => w.split(/['’]/).slice(-1))
      .filter((w) => w && !SMALL.has(w.toLowerCase()))
      .map((w) => (/^\d/.test(w) ? w.match(/^\d+/)![0] : w[0].toUpperCase()))
      .join("");
  let analysed = 0;
  for (const r of top) {
    const text = contents.get(r.id);
    if (!text) continue;
    analysed++;
    for (const m of text.matchAll(A)) {
      const sigle = m[1] ?? m[4];
      if (/^\d+$/.test(sigle)) continue;
      const words = (m[2] ?? m[3]).trim().split(/[\s-]+/);
      // Les initiales doivent former tout le sigle (Large Language Model → LLM) ; pour « … expansion (SIGLE) », on
      // garde la fin de la phrase dont les initiales concordent
      let expansion: string | null = null;
      for (let i = m[2] ? words.length : 1; i <= words.length; i++) {
        const part = m[2] ? words : words.slice(words.length - i);
        if (initialsOf(part) === sigle.replace(/[^\p{Lu}\d]/gu, "")) {
          expansion = part.join(" ");
          break;
        }
      }
      if (!expansion) continue;
      const key = `${sigle}|${expansion.toLowerCase()}`;
      const cur = found.get(key);
      if (cur) cur.ids.add(r.id);
      else found.set(key, { sigle, expansion, r, ids: new Set([r.id]) });
    }
  }
  const list = [...found.values()].sort((a, b) => b.ids.size - a.ids.size || a.sigle.localeCompare(b.sigle));
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  if (!analysed) return <Empty>Aucune des {top.length} news les plus importantes {scope} n&apos;a de texte complet collecté.</Empty>;
  if (!list.length) return <Empty>Aucun sigle expliqué dans les {plural(analysed, "texte")} complets des news les plus importantes {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les sigles que les articles expliquent eux-mêmes, du type « LLM (Large Language Model) », dans les {plural(analysed, "texte")} complets collectés pour les {top.length} news les plus importantes {scope}. Repérage automatique, dans la langue de l&apos;article.
      </p>
      <dl className="m-0 grid gap-x-8 gap-y-3 md:grid-cols-2">
        {list.slice(0, 40).map((x) => (
          <div key={`${x.sigle}|${x.expansion}`} className="flex flex-col gap-0.5 border-b border-line pb-2">
            <dt className="font-mono text-base font-semibold text-accent">{x.sigle}</dt>
            <dd className="m-0 text-sm text-body">{x.expansion}</dd>
            <dd className="m-0">
              <Link href={loupe(base, x.r.id)} className="text-xs text-subtle hover:text-fg">
                dans : {short(title(x.r), 80)}
                {x.ids.size > 1 ? ` (et ${x.ids.size - 1} autre${x.ids.size > 2 ? "s" : ""} article${x.ids.size > 2 ? "s" : ""})` : ""}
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
  ["Europe", "Europe|européen(?:ne)?s?|Bruxelles"],
  ["France", "France|française?s?|Paris"],
  ["Royaume-Uni", "Royaume-Uni|britanniques?|Londres"],
  ["Japon", "Japon|japonaise?s?|Tokyo"],
  ["Corée", "Corée|coréen(?:ne)?s?|Séoul"],
  ["Inde", "Inde|indien(?:ne)?s?"],
  ["Allemagne", "Allemagne|allemande?s?|Berlin"],
];
const PLACE_RE = PLACES.map(([name, alts]) => [name, word(alts)] as const);
const UE_RE = /(?<![\p{L}\p{N}])UE(?![\p{L}\p{N}])/u;
/** Références géographiques avec le terme trouvé (lieu, nationalité ou institution : on ne devine pas lequel) */
const placesOf = (text: string) => {
  const out: string[] = [];
  for (const [name, re] of PLACE_RE) {
    const m = re.exec(text) ?? (name === "Europe" ? UE_RE.exec(text) : null);
    if (m) out.push(m[0].toLowerCase() === name.toLowerCase() ? name : `${name} (« ${m[0]} »)`);
  }
  return out;
};
export async function BristolView({ supabase, rows, cats, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 12);
  if (!top.length) return <Empty>Aucune news {scope}.</Empty>;
  const { summaries, error } = await summariesOf(supabase, top.map((r) => r.id));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les {top.length} news les plus importantes {scope} sur des fiches : qui, quoi, quand, combien et où, repérés automatiquement dans le titre et le résumé.
        {error && " Les résumés sont indisponibles pour le moment : fiches tirées du titre seul."}
      </p>
      <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
        {top.map((r) => {
          const summary = summaries.get(r.id);
          const text = `${title(r)}\n${summary ?? ""}`;
          const who = WIDE_ACTORS.filter((a) => a.test(text)).map((a) => a.name);
          // Le premier chiffre du titre, sinon du résumé, avec la phrase qui le contient
          const inTitle = figuresOf(r)[0];
          const inSummary = !inTitle && summary ? figuresOf(r, summary)[0] : undefined;
          const figure = inTitle ?? inSummary;
          const context =
            inSummary && summary
              ? short(summary.slice(summary.lastIndexOf(". ", inSummary.index) + 1, summary.indexOf(". ", inSummary.index) + 1 || undefined).trim(), 160)
              : null;
          const where = placesOf(text);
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
                <Row k="Apparue">{at(r.first_at)}</Row>
                <Row k="Combien">
                  {figure ? (
                    <>
                      <span className="font-semibold">{figure.text}</span>
                      {context && <span className="block text-xs text-muted">{context}</span>}
                    </>
                  ) : (
                    <span className="text-subtle">aucun chiffre</span>
                  )}
                </Row>
                <Row k="Où">{where.length ? where.join(", ") : <span className="text-subtle">non précisé</span>}</Row>
                {!summary && <Row k="Source">{<span className="text-subtle">titre seul, pas de résumé</span>}</Row>}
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
  const { data: list, error } = await fetchPaged<{ id: number; slug: string; name: string }>((from, to) => supabase.from("topics").select("id, slug, name").order("name").order("id").range(from, to));
  if (error) return <Empty>Tes sujets suivis n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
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
      // Le nom complet du sujet, cherché en expression entière dans les titres (un seul de ses mots ne suffit pas)
      const re = word(escapeRe(tp.name.trim()).replace(/\s+/g, "\\s+"));
      const mine = tagged.get(tp.id) ?? new Set<number>();
      const mentions = rows.filter((r) => re.test(r.title_fr ?? ""));
      const orphans = mentions.filter((r) => !mine.has(r.id)).sort(byImportance);
      return { ...tp, n: mine.size, mentions: mentions.length, orphans };
    })
    .sort((a, b) => Number(b.n === 0 && b.orphans.length > 0) - Number(a.n === 0 && a.orphans.length > 0) || b.orphans.length - a.orphans.length);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Pour chaque sujet suivi {scope} : les news rattachées par la notation, et les titres qui citent son nom complet sans lui être rattachés. Un sujet vide qui a des titres orphelins mérite un coup d&apos;œil (rattachement manqué).
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {out.map((x) => (
          <li key={x.id} className={`flex flex-col gap-2 rounded-xl border p-4 ${x.n === 0 && x.orphans.length ? "border-accent/50" : "border-line"}`}>
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <Link href={`/fil?sujet=${encodeURIComponent(x.slug)}`} className="font-serif text-lg font-semibold text-fg hover:text-accent">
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
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const rated = rows.filter((r) => r.consequence != null && r.scope != null);
  if (!rated.length) return <Empty>Aucune news {scope} n&apos;a encore sa portée et sa conséquence.</Empty>;
  const cell = (c: number, s: number) => rated.filter((r) => r.consequence === c && r.scope === s);
  const max = Math.max(...[0, 1, 2].flatMap((c) => [0, 1, 2].map((s) => cell(c, s).length)), 1);
  const changes = rated.filter((r) => r.consequence === 2).sort(byImportance);
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        La notation classe chaque news par conséquence (commentaire, annonce, changement effectif) et par portée (niche, un secteur, plusieurs). {plural(rated.length, "news")} classées {scope}
        {rated.length < rows.length ? ` sur ${rows.length}` : ""}. En haut à droite, les changements effectifs qui touchent plusieurs secteurs. Sur téléphone, la grille défile de côté.
      </p>
      <div className="relative w-full overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} role="region" aria-label="Grille conséquence et portée, défilable">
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
        <TierTitle note={changes.length > 15 ? `15 sur ${changes.length}` : String(changes.length)}>Changements effectifs</TierTitle>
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
