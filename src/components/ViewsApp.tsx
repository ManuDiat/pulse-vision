/**
 * Vues du lot 19 (galerie 4) : fonctions de l'appli. Deux panneaux, signets, palette de commandes,
 * thèmes hésitants (lecture seule), tri à l'aveugle, première page bis.
 * Composants serveur ; aucune donnée nouvelle (les signets restent sur cet appareil).
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge } from "@/components/Magnitude";
import { BlindSort, Bookmarks, Palette, type PaletteItem } from "@/components/AppClient";
import { at, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { CATEGORY_WORDS } from "@/lib/feed";
import { byPriority } from "@/lib/tiers";
import { VIEWS } from "@/lib/views";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center rounded-full border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;

// 166. Deux panneaux : la liste à gauche, la news choisie à droite (sur grand écran ; l'un sous l'autre sur téléphone)
export async function DeuxPanneauxView({ supabase, rows, cats, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const list = [...rows].sort(byImportance).slice(0, 40);
  const asked = params.news ? Number(params.news) : null;
  const cur = list.find((r) => r.id === asked) ?? rows.find((r) => r.id === asked) ?? list[0];
  const { data, error } = await supabase.from("clusters").select("summary_fr, long_fr").eq("id", cur.id).maybeSingle();
  if (error) return <Failed />;
  const catName = new Map(cats.map((c) => [c.slug, c.name]));
  const paras = (data?.long_fr ?? "").split(/\n\s*\n/).map((p: string) => p.trim()).filter(Boolean);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les 40 news les plus importantes {scope}. Choisis-en une : elle s&apos;ouvre dans le panneau de droite sans quitter la liste.
        {asked && cur.id !== asked ? " La news demandée n'est plus dans la période : voici la première de la liste." : ""}
      </p>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <nav aria-label="News de la période" className="lg:max-h-[75vh] lg:overflow-y-auto">
          <ol className="m-0 flex list-none flex-col p-0">
            {list.map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link
                  href={`${viewHref(base, "deux-panneaux", { news: r.id })}#panneau`}
                  scroll={false}
                  aria-current={r.id === cur.id ? "true" : undefined}
                  className={`flex min-h-11 items-baseline gap-2 rounded-lg px-2 py-2 text-sm [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-accent ${
                    r.id === cur.id ? "bg-accent-soft font-semibold text-fg" : "text-body hover:text-fg"
                  }`}
                >
                  <Dot slug={r.category} />
                  <span className="min-w-0">{title(r)}</span>
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        <article id="panneau" aria-labelledby="panneau-titre" className="flex scroll-mt-4 flex-col gap-3 rounded-xl border border-line-strong bg-card p-4 lg:sticky lg:top-4 lg:self-start">
          <p className="m-0 flex flex-wrap items-center gap-2 text-xs text-subtle">
            <MagnitudeBadge m={cur.m} />
            <span>{cur.category ? catName.get(cur.category) ?? cur.category : "Sans thème"}</span>
            <span>· {at(cur.first_at)}</span>
            <span>· {cur.editors} rédaction{cur.editors > 1 ? "s" : ""}</span>
          </p>
          <h2 id="panneau-titre" className="m-0 font-serif text-2xl/8 font-bold [overflow-wrap:anywhere]">
            {title(cur)}
          </h2>
          {data?.summary_fr ? <p className="m-0 text-body">{data.summary_fr}</p> : <p className="m-0 text-sm text-muted">Pas encore de résumé.</p>}
          {paras.length > 0 && (
            <details className="rounded-lg border border-line px-3 py-2">
              <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">Version longue</summary>
              <div className="flex flex-col gap-3 pt-2 text-body">
                {paras.map((p: string, i: number) => (
                  <p key={i} className="m-0">
                    {p}
                  </p>
                ))}
              </div>
            </details>
          )}
          <p className="m-0 text-sm">
            <Link href={loupe(base, cur.id)} className="text-accent hover:text-fg">
              Ouvrir son dossier et ses sources
            </Link>
          </p>
        </article>
      </div>
    </div>
  );
}

// 167. Signets : épingler des dossiers sur cet appareil et voir leurs nouveaux épisodes depuis la dernière visite
export function SignetsView({ rows, dossiers, scope, base }: ViewProps) {
  const groups = new Map<number, { id: number; at: number }[]>();
  for (const r of rows) if (r.dossier_id != null) groups.set(r.dossier_id, [...(groups.get(r.dossier_id) ?? []), { id: r.id, at: t(r) }]);
  const list = [...groups]
    .map(([id, episodes]) => ({ id, name: dossiers.get(id) ?? `Dossier ${id}`, href: viewHref(base, "loupe", { dossier: id }), episodes }))
    .sort((a, b) => b.episodes.length - a.episodes.length || a.name.localeCompare(b.name, "fr"))
    .slice(0, 80);
  if (!list.length) return <Empty>Aucun dossier {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Épingle les dossiers que tu veux suivre : la vue compte ensuite leurs épisodes arrivés depuis ton dernier « Marquer comme vu ». Les signets sont gardés dans ce navigateur seulement, rien
        n&apos;est envoyé. Seuls les épisodes {scope} sont comptés ; un dossier épinglé sans épisode dans la période n&apos;apparaît pas.
      </p>
      <Bookmarks dossiers={list} />
    </div>
  );
}

// 151. Palette de commandes : chercher et ouvrir une news, un dossier, un thème, une vue ou une page au clavier
const PAGES: [string, string][] = [
  ["Briefing", "/"],
  ["Fil", "/fil"],
  ["Toutes les vues", "/vues"],
  ["Archives", "/archives"],
  ["Mes intéressants", "/archives?avis=interessant"],
  ["Dates clés", "/frise"],
  ["Bilans du lundi", "/bilans"],
  ["Réglages", "/reglages"],
  ["Sujets suivis", "/reglages?onglet=sujets"],
];
export function PaletteView({ rows, dossiers, cats, scope, base }: ViewProps) {
  const items: PaletteItem[] = [
    ...PAGES.map(([label, href]) => ({ kind: "page", label, href })),
    ...cats.map((c) => ({ kind: "thème", label: c.name, href: `/fil?cat=${c.slug}` })),
    ...VIEWS.filter((v) => v.ready).map((v) => ({ kind: "vue", label: v.name, href: `/vues?v=${v.slug}` })),
    ...[...new Set(rows.map((r) => r.dossier_id).filter((d): d is number => d != null))].map((id) => ({ kind: "dossier", label: dossiers.get(id) ?? `Dossier ${id}`, href: viewHref(base, "loupe", { dossier: id }) })),
    ...[...rows].sort(byImportance).slice(0, 600).map((r) => ({ kind: "news", label: title(r), href: loupe(base, r.id) })),
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Tape quelques lettres pour retrouver une page, un thème, une vue, un dossier ou une news {scope} (les 600 plus importantes), puis Entrée pour l&apos;ouvrir. Sur cette page, Ctrl+K (Cmd+K sur Mac)
        remet le curseur dans la recherche. Les sources ne sont pas encore cherchables.
      </p>
      <Palette items={items} />
    </div>
  );
}

// 150. Thèmes hésitants : les news dont le titre parle surtout le vocabulaire d'un autre thème (lecture seule)
export function ThemesHesitantsView({ rows, cats, scope, base }: ViewProps) {
  const catName = new Map(cats.map((c) => [c.slug, c.name]));
  const count = (re: RegExp, s: string) => [...new Set((s.match(new RegExp(re.source, "gi")) ?? []).map((w) => w.toLowerCase()))];
  const found = rows
    .filter((r) => r.category && CATEGORY_WORDS[r.category])
    .map((r) => {
      const s = title(r);
      const own = count(CATEGORY_WORDS[r.category!], s);
      const other = Object.entries(CATEGORY_WORDS)
        .filter(([slug]) => slug !== r.category && catName.has(slug))
        .map(([slug, re]) => ({ slug, words: count(re, s) }))
        .sort((a, b) => b.words.length - a.words.length)[0];
      return { r, own, other };
    })
    .filter((x) => x.other && x.other.words.length >= 2 && x.other.words.length > x.own.length)
    .sort((a, b) => b.other!.words.length - b.own.length - (a.other!.words.length - a.own.length) || byImportance(a.r, b.r));
  if (!found.length) return <Empty>Aucune news {scope} ne semble hésiter entre deux thèmes.</Empty>;
  const shown = found.slice(0, 60);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les news {scope} dont le titre contient au moins deux mots typiques d&apos;un autre thème, et plus que de mots du leur, d&apos;après une courte liste de mots par thème. C&apos;est un repérage, pas un
        verdict : le thème reste celui choisi par l&apos;IA. Changer le thème d&apos;une news d&apos;un geste n&apos;est pas encore possible.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map(({ r, own, other }) => (
          <li key={r.id} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
            <Link href={loupe(base, r.id)} className="text-body [overflow-wrap:anywhere] hover:text-fg">
              {title(r)}
            </Link>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
              <span className="inline-flex items-center gap-1.5">
                <Dot slug={r.category} />
                classée en {catName.get(r.category!) ?? r.category}
                {own.length ? ` (${own.join(", ")})` : " (aucun mot du thème)"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Dot slug={other!.slug} />
                mots de {catName.get(other!.slug) ?? other!.slug} : {other!.words.join(", ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {found.length > shown.length && <p className="m-0 text-xs text-subtle">{shown.length} affichées sur {found.length}.</p>}
    </div>
  );
}

// 140. Tri à l'aveugle : ranger soi-même 6 titres tirés parmi les 40 premiers, puis comparer avec le calcul
const pick = (id: number, seed: number) => (Math.imul(id ^ (seed * 2654435761), 2246822519) >>> 0) % 1000003;
export function TriAveugleView({ rows, scope, params, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 40);
  if (top.length < 3) return <Empty>Pas assez de news {scope} pour un tri à l&apos;aveugle.</Empty>;
  const seed = params.mix ? Number(params.mix) : 0;
  const chosen = [...top].sort((a, b) => pick(a.id, seed) - pick(b.id, seed) || a.id - b.id).slice(0, 6).sort(byImportance);
  const items = chosen.map((r, i) => ({ id: r.id, title: title(r), href: loupe(base, r.id), rank: i + 1 }));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        {items.length} titres tirés parmi les 40 news les plus importantes {scope}, présentés dans un ordre neutre. Range-les du plus au moins important à ton goût, puis révèle leur rang selon le
        calcul (ampleur puis priorité), compté entre ces {items.length} titres. Rien n&apos;est enregistré.
      </p>
      <BlindSort key={`${seed}-${items.map((x) => x.id).join("-")}`} items={items} />
      <p className="m-0 text-sm">
        <Link href={viewHref(base, "tri-aveugle", { mix: (seed + 1) % 1000 })} className="text-accent hover:text-fg">
          Tirer d&apos;autres titres
        </Link>
      </p>
    </div>
  );
}

// 136. Première page bis : la une selon deux réglages côte à côte, avec ce qui entre et ce qui sort
const PRESETS: { key: string; name: string; note: string; sort: (a: ViewRow, b: ViewRow) => number }[] = [
  { key: "actuel", name: "Réglage actuel", note: "ampleur puis priorité, comme le Briefing", sort: byImportance },
  { key: "monde", name: "Poids dans le monde", note: "poids calculé, puis rédactions", sort: (a, b) => b.weight - a.weight || b.editors - a.editors || b.id - a.id },
  { key: "reprises", name: "Les plus reprises", note: "nombre de rédactions", sort: (a, b) => b.editors - a.editors || b.weight - a.weight || b.id - a.id },
  { key: "pertinence", name: "Pour moi", note: "pertinence apprise de tes goûts", sort: (a, b) => (b.relevance ?? -1) - (a.relevance ?? -1) || b.forMe - a.forMe || b.id - a.id },
  { key: "fraicheur", name: "Les plus fraîches", note: "date de publication", sort: (a, b) => t(b) - t(a) || b.id - a.id },
];
export function PremierePageBisView({ rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const pa = PRESETS.find((p) => p.key === params.a) ?? PRESETS[0];
  const pb = PRESETS.find((p) => p.key === params.b && p.key !== pa.key) ?? PRESETS.find((p) => p.key !== pa.key && p.key === "pertinence") ?? PRESETS[1];
  const N = 10;
  const la = [...rows].sort(pa.sort).slice(0, N);
  const lb = [...rows].sort(pb.sort).slice(0, N);
  const inA = new Set(la.map((r) => r.id));
  const inB = new Set(lb.map((r) => r.id));
  const both = la.filter((r) => inB.has(r.id)).length;
  const Picker = ({ side, cur, other }: { side: "a" | "b"; cur: string; other: string }) => (
    <nav aria-label={side === "a" ? "Réglage de gauche" : "Réglage de droite"} className="flex flex-wrap gap-1.5">
      {PRESETS.filter((p) => p.key !== other).map((p) => (
        <Link key={p.key} href={viewHref(base, "premiere-page-bis", side === "a" ? { a: p.key, b: other } : { a: other, b: p.key })} aria-current={p.key === cur ? "true" : undefined} className={chip(p.key === cur)}>
          {p.name}
        </Link>
      ))}
    </nav>
  );
  const Column = ({ p, list, otherSet, side }: { p: (typeof PRESETS)[number]; list: ViewRow[]; otherSet: Set<number>; side: "a" | "b" }) => (
    <section aria-labelledby={`pp-${side}`} className="flex min-w-0 flex-col gap-3">
      <h2 id={`pp-${side}`} className="m-0 font-serif text-xl font-bold">
        {p.name}
        <span className="block font-sans text-xs font-normal text-subtle">{p.note}</span>
      </h2>
      <Picker side={side} cur={p.key} other={side === "a" ? pb.key : pa.key} />
      <ol className="m-0 flex list-none flex-col p-0">
        {list.map((r, i) => (
          <li key={r.id} className="flex items-baseline gap-3 border-b border-line py-2 last:border-b-0">
            <span className="w-6 shrink-0 text-right font-serif text-lg font-semibold tabular-nums text-fg">{i + 1}</span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <Link href={loupe(base, r.id)} className="text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                {title(r)}
              </Link>
              <span className={`text-xs ${otherSet.has(r.id) ? "text-subtle" : "font-semibold text-accent-fg"}`}>{otherSet.has(r.id) ? "dans les deux unes" : "seulement ici"}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les {N} premières news {scope} selon deux réglages. {both} news sur {Math.min(N, la.length)} sont dans les deux unes ; les autres n&apos;apparaissent que d&apos;un côté. Rien n&apos;est changé dans
        ton Briefing.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        <Column p={pa} list={la} otherSet={inB} side="a" />
        <Column p={pb} list={lb} otherSet={inA} side="b" />
      </div>
    </div>
  );
}

