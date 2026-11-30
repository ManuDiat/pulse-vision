/**
 * Vues du lot 22 : textes, X, sources et argent (galeries 3 et 4). Composants serveur, aucune donnée nouvelle :
 * résumés et textes complets déjà collectés, titres de chaque rédaction, compteurs X, avis de l'IA sur chaque news
 * (promo, spam, vide), date d'ajout des sources, et montants repérés dans les titres. Heures de Dubaï.
 */
import { fillShown } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge } from "@/components/Magnitude";
import { dayLabel, dayOf, t, title, word } from "@/components/ViewsTime";
import { isForeign } from "@/lib/foreign";
import { amountsOf, LEAD_RE, NOT_RAISE, RAISE, raisedOf, short, VALUATION, type Amount } from "@/components/ViewsWorld";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, topByAffair, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const D = 24 * H;
const TZ = "Asia/Dubai";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const pct = (n: number, d: number) => (d ? Math.round((100 * n) / d) : 0);
const pctText = (n: number, d: number) => (d ? `${pct(n, d)} %` : "–");
const fmt = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const themeName = (cats: ViewProps["cats"], slug: string | null) => cats.find((c) => c.slug === slug)?.name ?? "Sans thème identifié";
const periodHours = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][1] : 24);
const hm = (ms: number) => new Date(ms).toLocaleString("fr-FR", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit" });
const age = (ms: number) => (ms < H ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 2 * D ? `${Math.round(ms / H)} h` : `${Math.round(ms / D)} j`);
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const NewsLink = ({ r, base }: { r: ViewRow; base: ViewBase }) => (
  <Link href={loupe(base, r.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
    <Dot slug={r.category} />
    {title(r)}
  </Link>
);
/** Liste de choix d'une news (lien par news), repliée */
function Picker({ list, current, slug, base, label }: { list: ViewRow[]; current: ViewRow; slug: string; base: ViewBase; label: string }) {
  return (
    <details className="rounded-xl border border-line px-3 py-2">
      <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">{label}</summary>
      <ul className="m-0 flex list-none flex-col p-0 pt-1">
        {list.map((x) => (
          <li key={x.id}>
            <Link
              href={viewHref(base, slug, { news: x.id })}
              aria-current={x.id === current.id ? "true" : undefined}
              className={`flex min-h-10 items-baseline gap-2 py-1 text-sm [overflow-wrap:anywhere] ${x.id === current.id ? "font-semibold text-fg" : "text-muted hover:text-fg"}`}
            >
              <Dot slug={x.category} />
              {title(x)}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ---------- Textes ----------

/** Paragraphes : séparés par une ligne vide, sinon par les retours simples */
const paragraphs = (text: string) => {
  const blocks = /\n\s*\n/.test(text) ? text.split(/\n\s*\n/) : text.split(/\n/);
  return blocks.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
};
// Découpage en phrases du français (abréviations, citations) ; découpage simple si le moteur ne le permet pas
const sentences = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return [...new Intl.Segmenter("fr", { granularity: "sentence" }).segment(flat)].map((x) => x.segment.trim()).filter(Boolean);
  }
  return flat
    .split(/(?<=[.!?…»"])\s+(?=[\p{Lu}«"0-9])/u)
    .map((x) => x.trim())
    .filter(Boolean);
};
/**
 * Repères communs à une phrase française et un paragraphe peut-être anglais : nombres, noms propres (mot à majuscule
 * hors début de phrase), sigles, et mots longs (8 lettres ou plus, souvent proches d'une langue à l'autre).
 */
function anchors(s: string) {
  const out = new Set<string>();
  // « 1 200 », « 1,200 » et « 1200 » donnent le même repère ; « 1,5 » et « 1.5 » aussi
  for (const m of s.matchAll(/\d{1,3}(?:[ \u00a0\u202f,.]\d{3})+(?![\d])|\d+(?:[.,]\d+)?/g)) {
    const raw = m[0];
    out.add(/^\d{1,3}(?:[ \u00a0\u202f,.]\d{3})+$/.test(raw) ? raw.replace(/[ \u00a0\u202f,.]/g, "") : raw.replace(",", "."));
  }
  for (const part of sentences(s)) {
    const words = part.match(/[\p{L}][\p{L}\p{N}'’-]*/gu) ?? [];
    words.forEach((w, i) => {
      if (/^\p{Lu}/u.test(w) && (i > 0 || /^\p{Lu}{2,}/u.test(w))) out.add(w.toLowerCase());
      else if (w.length >= 8) out.add(w.toLowerCase().slice(0, 7));
    });
  }
  return out;
}
/**
 * Score d'un paragraphe : chaque repère commun pèse d'autant plus qu'il est rare dans l'article ; une année seule
 * (19xx ou 20xx) pèse peu, un autre nombre pèse double.
 */
const scoreOf = (a: Set<string>, b: Set<string>, df: Map<string, number>, n: number) => {
  let k = 0;
  for (const x of a) {
    if (!b.has(x)) continue;
    const rare = Math.log(1 + n / (df.get(x) ?? 1));
    k += (/^(?:19|20)\d\d$/.test(x) ? 0.3 : /^\d/.test(x) ? 2 : 1) * rare;
  }
  return k;
};
/** Texte complet le plus long de chaque news demandée (lots de 10 news, 400 articles au plus) */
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

// G3 59. Résumé ancré : chaque phrase du résumé ouvre le passage du texte complet qui lui correspond le mieux
export async function ResumeAncreView({ supabase, rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const top = [...rows].sort(byImportance).slice(0, 40);
  const ids = top.map((r) => r.id);
  const asked = params.news ? Number(params.news) : null;
  if (asked != null && !ids.includes(asked) && rows.some((r) => r.id === asked)) ids.unshift(asked);
  const [{ contents, error }, sums] = await Promise.all([
    contentsOf(supabase, ids),
    (async () => {
      const out = new Map<number, string>();
      for (const part of chunks(ids)) {
        const { data, error: e } = await supabase.from("clusters").select("id, summary_fr").in("id", part);
        if (e) return null;
        for (const c of (data ?? []) as { id: number; summary_fr: string | null }[]) if (c.summary_fr?.trim()) out.set(c.id, c.summary_fr.trim());
      }
      return out;
    })(),
  ]);
  if (error || !sums) return <Failed />;
  const usable = ids.map((id) => rows.find((r) => r.id === id)!).filter((r) => contents.has(r.id) && sums.has(r.id));
  if (!usable.length) return <Empty>Aucune des news les plus importantes {scope} n&apos;a à la fois un résumé et un texte complet collecté.</Empty>;
  const r = usable.find((x) => x.id === asked) ?? usable[0];
  const ps = paragraphs(contents.get(r.id)!);
  const pa = ps.map(anchors);
  const df = new Map<string, number>();
  for (const b of pa) for (const x of b) df.set(x, (df.get(x) ?? 0) + 1);
  // Un passage n'est proposé que s'il est assez proche et nettement devant le deuxième
  const lines = sentences(sums.get(r.id)!).map((s) => {
    const a = anchors(s);
    const scored = pa.map((b, i) => ({ i, k: scoreOf(a, b, df, ps.length) })).sort((x, y) => y.k - x.k);
    const [first, second] = scored;
    const ok = first && first.k >= 1.5 && (!second || first.k >= second.k * 1.25);
    return { s, best: ok ? first.i : -1 };
  });
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Ouvre une phrase du résumé pour lire le passage du texte complet qui lui correspond le mieux (noms, chiffres et mots longs en commun ; le texte est dans la langue de l&apos;article). Quand aucun
        passage ne se détache nettement, la phrase le dit. News choisies parmi les plus importantes {scope} qui ont un résumé et un texte complet.
      </p>
      {asked != null && r.id !== asked && <p className="m-0 text-xs text-subtle">La news demandée est indisponible dans cette sélection : voici la plus importante à la place.</p>}
      <Picker list={usable} current={r} slug="resume-ancre" base={base} label={`Choisir une autre news (${usable.length})`} />
      <h2 className="m-0 flex flex-wrap items-center gap-2 font-serif text-xl font-bold [overflow-wrap:anywhere]">
        <MagnitudeBadge m={r.m} />
        <Link href={loupe(base, r.id)} className="hover:text-accent">
          {title(r)}
        </Link>
      </h2>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {lines.map((l, i) => (
          <li key={i}>
            <details className="group rounded-lg border border-line px-3 py-2 open:border-accent/40 open:bg-card">
              <summary className="min-h-9 cursor-pointer py-1 font-serif text-base leading-relaxed text-body marker:text-subtle">{l.s}</summary>
              {l.best >= 0 ? (
                <blockquote className="m-0 mt-2 border-l-2 border-accent/60 pl-3 text-sm leading-relaxed text-muted">
                  <span className="mb-1 block text-xs text-subtle">
                    Paragraphe {l.best + 1} sur {ps.length}
                  </span>
                  {ps[l.best]}
                </blockquote>
              ) : (
                <p className="m-0 mt-2 text-sm text-subtle">Aucun passage identifié avec assez de certitude dans le texte collecté.</p>
              )}
            </details>
          </li>
        ))}
      </ol>
    </div>
  );
}

// G3 88. Éventail des éditions : les titres de chaque rédaction, dans l'ordre de parution, sous le titre retenu
type Ed = { cluster_id: number; title: string | null; published_at: string | null; first_seen_at: string; origin_name: string | null; mentions: { first_seen_at: string; sources: { name: string; kind: string; lang: string | null } | null }[] | null };
export async function EventailView({ supabase, rows, scope, base }: ViewProps) {
  const top = [...rows]
    .filter((r) => r.editors >= 2)
    .sort(byImportance)
    .slice(0, 30);
  if (!top.length) return <Empty>Aucune news reprise par au moins deux rédactions {scope}.</Empty>;
  const byCluster = new Map<number, Ed[]>();
  for (const part of chunks(top.map((r) => r.id), 30)) {
    const { data, error } = await fetchPaged<Ed>(
      (from, to) =>
        supabase.from("articles").select("cluster_id, title, published_at, first_seen_at, origin_name, mentions(first_seen_at, sources(name, kind, lang))").in("cluster_id", part).order("cluster_id").order("id").range(from, to),
      3000,
    );
    if (error) return <Failed />;
    for (const a of data) {
      const list = byCluster.get(a.cluster_id);
      if (list) list.push(a);
      else byCluster.set(a.cluster_id, [a]);
    }
  }
  const items = top
    .map((r) => {
      const eds = (byCluster.get(r.id) ?? [])
        // Les posts X ne sont pas des éditions : un article dont toutes les mentions viennent de X est écarté
        .filter((a) => a.title?.trim() && !((a.mentions ?? []).length && (a.mentions ?? []).every((m) => m.sources?.kind === "x")))
        // Titres en langue étrangère laissés de côté : jamais affichés dans leur langue d'origine
        .filter((a) => !isForeign(a.title, (a.mentions ?? []).find((m) => m.sources?.lang)?.sources?.lang))
        .map((a) => {
          const seens = [...(a.mentions ?? []).map((m) => Date.parse(m.first_seen_at)), Date.parse(a.first_seen_at)].filter(Number.isFinite);
          const seen = seens.length ? Math.min(...seens) : NaN;
          const pub = a.published_at ? Date.parse(a.published_at) : NaN;
          const dated = Number.isFinite(pub) && (!Number.isFinite(seen) || pub <= seen);
          const press = (a.mentions ?? []).find((m) => m.sources && m.sources.kind !== "x")?.sources?.name;
          return { title: a.title!.replace(/\s+/g, " ").trim(), who: a.origin_name?.trim() || press || "Rédaction inconnue", when: dated ? pub : seen, dated };
        })
        .sort((x, y) => (Number.isFinite(x.when) ? x.when : Infinity) - (Number.isFinite(y.when) ? y.when : Infinity));
      // Un titre identique n'est montré qu'une fois, avec les autres rédactions qui l'ont repris tel quel
      const uniq = new Map<string, { title: string; who: string; when: number; dated: boolean; others: Set<string> }>();
      for (const e of eds) {
        const k = e.title.toLowerCase();
        const cur = uniq.get(k);
        if (!cur) uniq.set(k, { ...e, others: new Set() });
        else if (e.who !== cur.who) cur.others.add(e.who);
      }
      const editors = new Set(eds.map((e) => e.who).filter((w) => w !== "Rédaction inconnue"));
      return { r, eds: [...uniq.values()], editors: editors.size };
    })
    .filter((x) => x.eds.length >= 2 && x.editors >= 2);
  if (!items.length) return <Empty>Aucune news de la sélection {scope} ne présente deux titres distincts attribuables à deux rédactions.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Sous le titre retenu par Pulse Vision, les titres des rédactions qui ont couvert la news, classés par heure de publication ou, à défaut, de premier repérage (notée « vu »), heure de Dubaï. Les {top.length} news les
        plus importantes reprises par deux rédactions au moins {scope} ; seules celles dont les titres diffèrent sont montrées. Les titres en langue étrangère sont laissés de côté.
      </p>
      {items.map(({ r, eds }) => (
        <section key={r.id} aria-labelledby={`ev-${r.id}`} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4">
          <h2 id={`ev-${r.id}`} className="m-0 font-serif text-lg font-bold [overflow-wrap:anywhere]">
            <Link href={loupe(base, r.id)} className="hover:text-accent">
              {title(r)}
            </Link>
          </h2>
          <ol className="m-0 flex list-none flex-col gap-1.5 border-l border-line-strong p-0 pl-3">
            {eds.slice(0, 12).map((e, i) => (
              <li key={i} className="flex flex-col gap-0.5">
                <span className="text-sm text-body [overflow-wrap:anywhere]">{e.title}</span>
                <span className="text-xs text-subtle">
                  {e.who}
                  {e.others.size ? ` et ${e.others.size} autre${e.others.size > 1 ? "s" : ""}` : ""} · {Number.isFinite(e.when) ? `${e.dated ? "" : "vu "}${hm(e.when)}` : "date inconnue"}
                </span>
              </li>
            ))}
          </ol>
          {eds.length > 12 && <p className="m-0 text-xs text-subtle">12 titres affichés sur {eds.length}.</p>}
        </section>
      ))}
    </div>
  );
}

// G3 18. Télégramme : chaque news réduite à sept mots au plus, sans article ni mot-outil, comme une dépêche.
// Les négations (ne, n', pas, plus, sans, jamais) sont gardées : elles portent le sens.
const TG_STOP = new Set(
  "le la les l un une des du de d au aux et ou à a en pour par sur sous dans avec son sa ses leur leurs ce cet cette ces qui que quoi dont où est sont été être va vont se s y très the a an of to in for on and with by is are its as at from".split(" "),
);
const telegram = (s: string) => {
  const words = s
    .replace(/[«»"“”]/g, "")
    .replace(/(?<![\p{L}])(?:[ldjmst]|qu)['’](?=\p{L})/gu, "")
    .split(/\s+/)
    .map((w) => w.replace(/^[,;:.!?()]+|[,;:.!?()]+$/g, ""))
    .filter((w) => /[\p{L}\p{N}]/u.test(w) && !TG_STOP.has(w.toLowerCase()));
  if (!words.length) return { text: s.toLocaleUpperCase("fr-FR"), cut: false };
  return { text: words.slice(0, 7).join(" ").toLocaleUpperCase("fr-FR"), cut: words.length > 7 };
};
export function TelegrammeView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  // Une ligne par affaire : les autres épisodes du même dossier sont comptés en « + N suites »
  const list = topByAffair(rows, 50, byImportance);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les {list.length} affaires les plus importantes {scope}, une ligne chacune (les autres articles d&apos;une même affaire sont comptés en « + N suites »), en dépêche : jusqu&apos;à sept mots retenus du titre, sans articles ni mots-outils (les négations restent), « … » quand il est coupé. Calculé
        sur le titre, sans IA ; le titre complet est lu par les lecteurs d&apos;écran et s&apos;affiche au survol.
      </p>
      <ol className="m-0 flex list-none flex-col p-0 font-mono text-sm">
        {list.map(({ r, more }) => (
          <li key={r.id} className="border-b border-dashed border-line last:border-b-0">
            <Link href={loupe(base, r.id)} className="flex min-h-11 items-baseline gap-3 py-2 tracking-wide text-body hover:text-fg" title={title(r)}>
              <span className="w-12 shrink-0 text-xs text-subtle">{new Date(t(r)).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]" aria-hidden="true">
                {telegram(title(r)).text}
                {telegram(title(r)).cut ? " …" : ""} <span className="text-subtle">STOP</span>
                {more > 0 && <span className="ml-2 whitespace-nowrap text-xs normal-case tracking-normal text-subtle">+ {more} suite{more > 1 ? "s" : ""}</span>}
              </span>
              <span className="sr-only">
                {title(r)}
                {more > 0 ? `, et ${more} autre${more > 1 ? "s" : ""} article${more > 1 ? "s" : ""} de la même affaire` : ""}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------- X ----------

// G3 86. Cases sans mesure : par thème, la part des news avec des vues X, des posts X sans compteur, ou sans post X
export function CasesSansMesureView({ rows, cats, scope }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const known = new Set(cats.map((c) => c.slug));
  const groups = [...cats.map((c) => ({ key: c.slug, name: c.name, slug: c.slug as string | null })), { key: "_", name: "Sans thème identifié", slug: null }]
    .map((g) => {
      const rs = rows.filter((r) => (g.slug ? r.category === g.slug : !known.has(r.category ?? "")));
      const withViews = rs.filter((r) => (r.x_views ?? 0) > 0).length;
      const noCount = rs.filter((r) => (r.x_count ?? 0) > 0 && !((r.x_views ?? 0) > 0)).length;
      return { ...g, n: rs.length, withViews, noCount, none: rs.length - withViews - noCount };
    })
    .filter((g) => g.n);
  const all = { withViews: groups.reduce((s, g) => s + g.withViews, 0), n: rows.length };
  const Seg = ({ n, d, cls, label }: { n: number; d: number; cls: string; label: string }) => (n ? <span className={`block h-full ${cls}`} style={{ width: `${(100 * n) / d}%` }} title={`${label} : ${n}`} /> : null);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les vues X ne se comparent que là où elles existent. Par thème, la part des news {scope} qui ont des vues X relevées (ambre), des posts X sans compteur de vues ou à zéro (gris clair), ou aucun post
        X (gris foncé). Au total, {pctText(all.withViews, all.n)} des news ont des vues positives relevées.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {groups.map((g) => (
          <li key={g.key} className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex items-center gap-2 text-body">
                <Dot slug={g.slug} />
                {g.name}
              </span>
              <span className="text-xs tabular-nums text-subtle">{plural(g.n, "news")}</span>
            </span>
            <span className="flex h-3 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <Seg n={g.withViews} d={g.n} cls="bg-accent" label="avec vues" />
              <Seg n={g.noCount} d={g.n} cls="bg-muted/50" label="sans compteur" />
              <Seg n={g.none} d={g.n} cls="bg-line-strong" label="sans post X" />
            </span>
            <span className="text-xs tabular-nums text-subtle">
              {pctText(g.withViews, g.n)} avec vues · {pctText(g.noCount, g.n)} sans compteur · {pctText(g.none, g.n)} sans post X
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Posts X des news demandées : articles de la news, puis leurs posts (compteurs et heure du dernier relevé) */
type XP = { article_id: number; views: number | null; updated_at: string; posted_at: string };
async function xPostsOf(supabase: ViewProps["supabase"], ids: number[]) {
  const articleCluster = new Map<number, number>();
  for (const part of chunks(ids, 50)) {
    const { data, error } = await fetchPaged<{ id: number; cluster_id: number }>((from, to) => supabase.from("articles").select("id, cluster_id").in("cluster_id", part).order("id").range(from, to), 5000);
    if (error) return null;
    for (const a of data) articleCluster.set(a.id, a.cluster_id);
  }
  const byCluster = new Map<number, XP[]>();
  for (const part of chunks([...articleCluster.keys()])) {
    const { data, error } = await fetchPaged<XP>((from, to) => supabase.from("x_posts").select("article_id, views, updated_at, posted_at").in("article_id", part).order("tweet_id").range(from, to), 5000);
    if (error) return null;
    for (const p of data) {
      const c = articleCluster.get(p.article_id)!;
      const list = byCluster.get(c);
      if (list) list.push(p);
      else byCluster.set(c, [p]);
    }
  }
  return byCluster;
}

// G3 87. Fraîcheur des compteurs : l'âge du dernier relevé des vues X de chaque news, les plus vieux en haut
export async function FraicheurCompteursView({ supabase, rows, scope, base }: ViewProps) {
  const withX = [...rows]
    .filter((r) => (r.x_count ?? 0) > 0)
    .sort(byImportance)
    .slice(0, 80);
  if (!withX.length) return <Empty>Aucune news avec des posts X {scope}.</Empty>;
  const posts = await xPostsOf(
    supabase,
    withX.map((r) => r.id),
  );
  if (!posts) return <Failed />;
  const now = Date.now();
  const items = withX
    .map((r) => {
      const ps = posts.get(r.id) ?? [];
      const last = ps.length ? Math.max(...ps.map((p) => Date.parse(p.updated_at))) : null;
      const oldest = ps.length ? Math.min(...ps.map((p) => Date.parse(p.updated_at))) : null;
      return { r, n: ps.length, last, oldest, views: ps.reduce((s, p) => s + (p.views ?? 0), 0) };
    })
    .filter((x) => x.n)
    .sort((a, b) => a.oldest! - b.oldest! || byImportance(a.r, b.r));
  if (!items.length) return <Empty>Les posts X des news {scope} n&apos;ont pas encore été relevés.</Empty>;
  const stale = items.filter((x) => now - x.oldest! > 12 * H).length;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Chaque compteur de vues X porte l&apos;âge de son relevé : les news dont un post n&apos;a pas été relu depuis le plus longtemps sont en haut. {plural(stale, "news")} sur {items.length} ont un compteur
        vieux de plus de 12 h, peut-être périmé. Les {withX.length} news les plus importantes avec des posts X {scope}.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {items.slice(0, 50).map((x) => (
          <li key={x.r.id} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
            <NewsLink r={x.r} base={base} />
            <span className={`pl-4 text-xs tabular-nums sm:shrink-0 sm:pl-0 ${now - x.oldest! > 12 * H ? "text-amber-200" : "text-subtle"}`}>
              {fmt(x.views)} vues · {plural(x.n, "post")} · relevé il y a {age(now - x.oldest!)}
              {x.n > 1 && x.last !== x.oldest ? ` à ${age(now - x.last!)}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <More shown={50} total={items.length} />
    </div>
  );
}

// G4 134. X par thème : la part de chaque thème dans les posts X, comparée à sa part dans la presse
export function XParThemeView({ rows, cats, scope }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const known = new Set(cats.map((c) => c.slug));
  const press = rows.reduce((s, r) => s + r.editors, 0);
  const xs = rows.reduce((s, r) => s + (r.x_count ?? 0), 0);
  if (!xs) return <Empty>Aucun post X rattaché aux news {scope}.</Empty>;
  const lines = [...cats.map((c) => ({ key: c.slug, name: c.name, slug: c.slug as string | null })), { key: "_", name: "Sans thème identifié", slug: null }]
    .map((g) => {
      const rs = rows.filter((r) => (g.slug ? r.category === g.slug : !known.has(r.category ?? "")));
      return { ...g, press: rs.reduce((s, r) => s + r.editors, 0), x: rs.reduce((s, r) => s + (r.x_count ?? 0), 0) };
    })
    .filter((g) => g.press || g.x)
    .sort((a, b) => (press ? b.x / xs - b.press / press - (a.x / xs - a.press / press) : b.x - a.x));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour chaque thème, sa part des {plural(xs, "post")} X rattachés aux news {scope} et sa part des {plural(press, "reprise")} par les rédactions. Les thèmes surreprésentés dans les posts X collectés, par rapport à la presse, sont en haut.
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {lines.map((g) => {
          const dx = press ? Math.round((100 * g.x) / xs - (100 * g.press) / press) : null;
          return (
            <li key={g.key} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 text-body">
                  <Dot slug={g.slug} />
                  {g.name}
                </span>
                <span className={`text-xs tabular-nums ${dx != null && dx > 0 ? "text-accent-fg" : "text-subtle"}`}>{dx == null ? "–" : `${dx > 0 ? "+" : ""}${dx} pts dans les posts X`}</span>
              </span>
              {(
                [
                  ["X", g.x, xs],
                  ["Presse", g.press, press],
                ] as const
              ).map(([label, n, d]) => (
                <span key={label} className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-xs text-subtle">{label}</span>
                  <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
                    <span className="block h-2 rounded-full" style={{ width: `${pct(n, d)}%`, background: label === "X" ? "var(--color-accent)" : g.slug ? colorOf(g.slug) : "var(--color-line-strong)" }} />
                  </span>
                  <span className="w-20 shrink-0 text-right text-xs tabular-nums text-subtle">
                    {pctText(n, d)} ({n})
                  </span>
                </span>
              ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---------- Sources ----------

type Src = { id: number; name: string; kind: string; created_at: string | null };
async function sourcesList(supabase: ViewProps["supabase"]) {
  return fetchPaged<Src>((from, to) => supabase.from("sources").select("id, name, kind, created_at").order("id").range(from, to));
}
const ART_MAX = 20000;
/**
 * Par source, les articles repérés depuis `since` et l'avis de l'IA sur leur news : gardée, ou masquée comme promo,
 * spam ou vide (une news masquée puis gardée par toi compte comme gardée). Les comptes X sont laissés de côté.
 * La collecte ignore les articles de plus de 72 h : leurs news sont apparues au plus 4 jours avant `since`.
 */
async function yieldBySource(supabase: ViewProps["supabase"], since: number) {
  const iso = new Date(since).toISOString();
  const [srcs, arts, cls] = await Promise.all([
    sourcesList(supabase),
    fetchPaged<{ cluster_id: number | null; mentions: { source_id: number }[] | null }>(
      (from, to) => supabase.from("articles").select("cluster_id, mentions(source_id)").gte("first_seen_at", iso).order("id", { ascending: false }).range(from, to),
      ART_MAX,
    ),
    fetchPaged<{ id: number; ai_hidden: string | null; verdict: number | null }>(
      (from, to) => supabase.from("clusters").select("id, ai_hidden, verdict").gte("first_at", new Date(since - 4 * D).toISOString()).not("ai_hidden", "is", null).order("id").range(from, to),
      ART_MAX,
    ),
  ]);
  if (srcs.error || arts.error || cls.error) return null;
  const hidden = new Map(cls.data.filter((c) => c.verdict !== 1).map((c) => [c.id, c.ai_hidden!]));
  const byId = new Map(srcs.data.map((s) => [s.id, s]));
  const per = new Map<number, { s: Src; total: number; promo: number; spam: number; vide: number }>();
  for (const a of arts.data) {
    const why = a.cluster_id != null ? hidden.get(a.cluster_id) : undefined;
    for (const sid of new Set((a.mentions ?? []).map((m) => m.source_id))) {
      const s = byId.get(sid);
      if (!s || s.kind === "x") continue;
      const cur = per.get(sid) ?? { s, total: 0, promo: 0, spam: 0, vide: 0 };
      cur.total++;
      if (why === "promo" || why === "spam" || why === "vide") cur[why]++;
      per.set(sid, cur);
    }
  }
  return { per: [...per.values()], capped: arts.data.length >= ART_MAX || cls.data.length >= ART_MAX };
}
const WHY = [
  ["promo", "promo", "bg-accent"],
  ["spam", "spam", "bg-rose-400"],
  ["vide", "vide", "bg-line-strong"],
] as const;

// G4 17. Rendement d'une source : la part de ses articles qui finissent dans des news gardées
export async function RendementSourceView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const y = await yieldBySource(supabase, since);
  if (!y) return <Failed />;
  const list = y.per.filter((p) => p.total >= 3).sort((a, b) => (b.total - b.promo - b.spam - b.vide) / b.total - (a.total - a.promo - a.spam - a.vide) / a.total || b.total - a.total);
  if (!list.length) return <Empty>Aucune source n&apos;a 3 articles repérés {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Pour chaque source qui a au moins 3 articles repérés {scope}, la part sans masquage identifié (vert), contre celle que l&apos;IA a masquée (promo, spam, vide). Une news masquée puis gardée par toi compte comme gardée ; un article compte pour chaque source qui l&apos;a apporté. Les sources qui rendent le moins sont en
        bas. Le thème choisi ne s&apos;applique pas.{y.capped ? ` Calcul plafonné à ${ART_MAX} lignes : résultats partiels.` : ""}
      </p>
      <SourceTable rows={list} mode="rendement" />
    </div>
  );
}

// G4 21. Bruit d'une source : la part de ses articles que l'IA a masqués, et pourquoi
export async function BruitSourceView({ supabase, scope, base }: ViewProps) {
  const since = Date.now() - periodHours(base) * H;
  const y = await yieldBySource(supabase, since);
  if (!y) return <Failed />;
  const noisy = y.per.filter((p) => p.total >= 3 && p.promo + p.spam + p.vide > 0).sort((a, b) => (b.promo + b.spam + b.vide) / b.total - (a.promo + a.spam + a.vide) / a.total || b.total - a.total);
  if (!noisy.length) return <Empty>Aucun article masqué par l&apos;IA {scope} parmi les sources qui ont au moins 3 articles.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les sources dont l&apos;IA a masqué des articles {scope}, de la plus bruyante à la moins bruyante, avec la raison : promo (ambre), spam (rouge), vide (gris). Au moins 3 articles repérés. Le thème choisi
        ne s&apos;applique pas.{y.capped ? ` Calcul plafonné à ${ART_MAX} lignes : résultats partiels.` : ""}
      </p>
      <SourceTable rows={noisy} mode="bruit" />
    </div>
  );
}
function SourceTable({ rows, mode }: { rows: { s: Src; total: number; promo: number; spam: number; vide: number }[]; mode: "rendement" | "bruit" }) {
  const shown = rows.slice(0, 60);
  return (
    <>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((p) => {
          const masked = p.promo + p.spam + p.vide;
          return (
            <li key={p.s.id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 text-body [overflow-wrap:anywhere]">{p.s.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-subtle">
                  {mode === "rendement" ? `${pctText(p.total - masked, p.total)} sans masquage` : `${pctText(masked, p.total)} masqués`} sur {p.total}
                </span>
              </span>
              <span className="flex h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                {mode === "rendement" && <span className="block h-full bg-emerald-400/70" style={{ width: `${(100 * (p.total - masked)) / p.total}%` }} />}
                {WHY.map(([k, , cls]) => (p[k] ? <span key={k} className={`block h-full ${cls}`} style={{ width: `${(100 * p[k]) / p.total}%` }} /> : null))}
              </span>
              {masked > 0 && (
                <span className="text-xs text-subtle">
                  {WHY.filter(([k]) => p[k])
                    .map(([k, label]) => `${p[k]} ${label}`)
                    .join(" · ")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <More shown={shown.length} total={rows.length} />
    </>
  );
}

// G4 24. Effet de recrutement : le volume d'articles, avec toutes les sources et avec les seules sources présentes au départ
export async function EffetRecrutementView({ supabase, scope, base }: ViewProps) {
  const hours = periodHours(base);
  const since = Date.now() - hours * H;
  const [srcs, ms] = await Promise.all([
    sourcesList(supabase),
    fetchPaged<{ source_id: number; first_seen_at: string }>((from, to) => supabase.from("mentions").select("source_id, first_seen_at").gte("first_seen_at", new Date(since).toISOString()).order("first_seen_at", { ascending: false }).range(from, to), ART_MAX),
  ]);
  if (srcs.error || ms.error) return <Failed />;
  const dated = srcs.data.filter((s) => s.created_at).map((s) => Date.parse(s.created_at!));
  if (!dated.length || !ms.data.length) return <Empty>Pas assez de données {scope}.</Empty>;
  // Sources « du départ » : ajoutées le premier jour de la collecte (jour de Dubaï de la plus ancienne)
  const firstDay = dayOf(Math.min(...dated));
  const founders = new Set(srcs.data.filter((s) => s.created_at && dayOf(Date.parse(s.created_at)) === firstDay).map((s) => s.id));
  const step = hours <= 48 ? H : D;
  const keyOf = (ms0: number) => (step === H ? Math.floor(ms0 / H) * H : Date.parse(`${dayOf(ms0)}T00:00:00+04:00`));
  const buckets = new Map<number, { all: number; base: number }>();
  for (let k = keyOf(since); k <= Date.now(); k += step) buckets.set(step === H ? k : keyOf(k + 12 * H), { all: 0, base: 0 });
  for (const m of ms.data) {
    const b = buckets.get(keyOf(Date.parse(m.first_seen_at)));
    if (!b) continue;
    b.all++;
    if (founders.has(m.source_id)) b.base++;
  }
  const list = [...buckets].sort((a, b) => a[0] - b[0]);
  const max = Math.max(1, ...list.map(([, b]) => b.all));
  const W = 640;
  const HGT = 180;
  const bw = W / list.length;
  const label = (k: number) => (step === H ? new Date(k).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit" }) : dayLabel(dayOf(k)));
  const totals = list.reduce((s, [, b]) => ({ all: s.all + b.all, base: s.base + b.base }), { all: 0, base: 0 });
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Le nombre de mentions (un article repéré par une source) {scope}, par {step === H ? "heure" : "jour"} : la barre entière compte toutes les sources, la partie ambre seulement les {founders.size} sources
        présentes dès le premier jour de la collecte ({dayLabel(firstDay)}). Si l&apos;ambre reste stable alors que la barre monte, la hausse vient des sources ajoutées depuis (qui peuvent aussi suivre une
        actualité plus forte). Sur la période : {pctText(totals.all - totals.base, totals.all)} des mentions viennent des sources ajoutées.
        {ms.data.length >= ART_MAX ? ` Calcul plafonné aux ${ART_MAX} mentions les plus récentes : le début de période est incomplet.` : ""}
      </p>
      <figure className="m-0 flex flex-col gap-2">
        <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Graphique défilable">
          <svg viewBox={`0 0 ${W} ${HGT + 20}`} className="block h-auto w-full min-w-[480px]" role="img" aria-label={`Mentions par ${step === H ? "heure" : "jour"} : ${totals.all} au total, dont ${totals.base} des sources du départ`}>
            {list.map(([k, b], i) => {
              const ha = (HGT * b.all) / max;
              const hb = (HGT * b.base) / max;
              return (
                <g key={k}>
                  <rect x={i * bw + 1} y={HGT - ha} width={Math.max(1, bw - 2)} height={ha} fill="var(--color-line-strong)" />
                  <rect x={i * bw + 1} y={HGT - hb} width={Math.max(1, bw - 2)} height={hb} fill="var(--color-accent)" />
                  <title>{`${label(k)} : ${b.all} mentions, dont ${b.base} des sources du départ`}</title>
                  {(list.length <= 14 || i % Math.ceil(list.length / 12) === 0) && (
                    <text x={i * bw + bw / 2} y={HGT + 14} textAnchor="middle" fontSize="10" fill="var(--color-subtle)">
                      {label(k)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </figure>
    </div>
  );
}

// ---------- Argent ----------

/** Les titres des 30 derniers jours (mêmes news visibles que les vues), pour les vues « du mois » */
type Lite = { id: number; title_fr: string | null; category: string | null; first_at: string; shown?: string | null };
async function monthRows(supabase: ViewProps["supabase"], theme?: string | null) {
  const since = new Date(Date.now() - 30 * D).toISOString();
  const res = await fetchPaged<Lite>((from, to) => {
    let q = supabase
      .from("clusters")
      .select("id, title_fr, category, first_at")
      .gte("first_at", since)
      .gt("source_count", 0)
      .eq("x_only", false)
      .not("scored_at", "is", null)
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (theme) q = q.in("category", theme.split(","));
    return q.order("first_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  }, 20000);
  return res;
}
const isRaise = (s: string) => {
  const a = amountsOf(s).length > 0;
  return RAISE.test(s.replace(NOT_RAISE, "")) || (a && VALUATION.test(s)) || (a && LEAD_RE.test(s));
};
const monthLoupe = (base: ViewBase, id: number) => viewHref({ ...base, periode: "7j" }, "loupe", { news: id });

// G4 91. Échelle des montants : les sommes citées dans les titres sur une règle logarithmique
export function EchelleMontantsView({ rows, scope, base }: ViewProps) {
  const items = rows
    .flatMap((r) => amountsOf(r.title_fr ?? "").map((a) => ({ r, a })))
    .filter((x) => x.a.cur !== "autre" && x.a.value >= 1e4)
    .sort((x, y) => y.a.value - x.a.value);
  if (!items.length) return <Empty>Aucun montant en dollars ou en euros dans les titres {scope}.</Empty>;
  const lo = Math.floor(Math.log10(Math.min(...items.map((x) => x.a.value))));
  const hi = Math.ceil(Math.log10(Math.max(...items.map((x) => x.a.value)))) || lo + 1;
  const span = Math.max(1, hi - lo);
  const W = 640;
  const xOf = (v: number) => 20 + ((Math.log10(v) - lo) / span) * (W - 40);
  const decade = (v: number) => Math.floor(Math.log10(v));
  const NAME: Record<number, string> = { 4: "dizaines de milliers", 5: "centaines de milliers", 6: "millions", 7: "dizaines de millions", 8: "centaines de millions", 9: "milliards", 10: "dizaines de milliards", 11: "centaines de milliards", 12: "milliers de milliards" };
  const groups = new Map<number, typeof items>();
  for (const x of items) {
    const k = decade(x.a.value);
    const g = groups.get(k);
    if (g) g.push(x);
    else groups.set(k, [x]);
  }
  // Empilement des points proches pour qu'ils ne se cachent pas
  const placed: { x: number; y: number }[] = [];
  const dots = items.map((it) => {
    const x = xOf(it.a.value);
    let y = 0;
    while (placed.some((p) => Math.abs(p.x - x) < 7 && p.y === y)) y++;
    placed.push({ x, y });
    return { it, x, y };
  });
  const rowsH = Math.min(8, Math.max(...dots.map((d) => d.y)) + 1);
  const HGT = 40 + rowsH * 9;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les {plural(items.length, "montant")} en dollars ou en euros cités dans les titres {scope}, sur une règle où chaque graduation vaut dix fois la précédente : deux points proches sont du même ordre de
        grandeur. Sans conversion ; dollars en ambre, euros en bleu. Survole un point pour sa phrase ; la liste en dessous les range par ordre de grandeur.
      </p>
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Règle des montants, défilable">
        <svg viewBox={`0 0 ${W} ${HGT}`} className="block h-auto w-full min-w-[480px]" aria-hidden="true">
          <line x1="20" x2={W - 20} y1={HGT - 22} y2={HGT - 22} stroke="var(--color-line-strong)" />
          {Array.from({ length: span + 1 }, (_, i) => lo + i).map((d) => (
            <g key={d}>
              <line x1={xOf(10 ** d)} x2={xOf(10 ** d)} y1={HGT - 26} y2={HGT - 18} stroke="var(--color-line-strong)" />
              <text x={xOf(10 ** d)} y={HGT - 6} textAnchor="middle" fontSize="10" fill="var(--color-subtle)">
                {short(10 ** d, "")}
              </text>
            </g>
          ))}
          {dots
            .filter((d) => d.y < rowsH)
            .map((d, i) => (
              <circle key={i} cx={d.x} cy={HGT - 30 - d.y * 9} r="3.5" fill={d.it.a.cur === "$" ? "var(--color-accent)" : "#7FA7F5"}>
                <title>{`${d.it.a.text} : ${title(d.it.r)}`}</title>
              </circle>
            ))}
        </svg>
      </div>
      {[...groups]
        .sort((a, b) => b[0] - a[0])
        .map(([k, list]) => (
          <section key={k} aria-labelledby={`em-${k}`} className="flex flex-col gap-1">
            <h2 id={`em-${k}`} className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
              {NAME[k] ?? `10^${k}`} · {list.length}
            </h2>
            <ul className="m-0 flex list-none flex-col p-0">
              {list.slice(0, 15).map(({ r, a }, i) => (
                <li key={`${r.id}-${i}`} className="flex flex-col gap-0.5 border-b border-line py-1.5 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-3">
                  <span className="w-28 shrink-0 text-sm font-semibold tabular-nums text-fg">{short(a.value, a.cur)}</span>
                  <NewsLink r={r} base={base} />
                </li>
              ))}
            </ul>
            <More shown={15} total={list.length} />
          </section>
        ))}
    </div>
  );
}

const Picked = ({ x, base, cats }: { x: { r: Lite; a: Amount | null }; base: ViewBase; cats: ViewProps["cats"] }) => (
  <li className="flex flex-col gap-0.5 border-b border-line py-1.5 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
    <Link href={monthLoupe(base, x.r.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
      <Dot slug={x.r.category} />
      {(x.r.shown ?? x.r.title_fr) ?? `Sans titre (news ${x.r.id})`}
    </Link>
    <span className="pl-4 text-xs tabular-nums text-subtle sm:shrink-0 sm:pl-0">
      {x.a ? (x.a.cur === "autre" ? x.a.text : short(x.a.value, x.a.cur)) : "montant non cité"} · {themeName(cats, x.r.category)} · {dayLabel(dayOf(Date.parse(x.r.first_at)))}
    </span>
  </li>
);

// G4 94. Argent par thème : les montants levés sur 30 jours, répartis par thème
export async function ArgentParThemeView({ supabase, cats, base }: ViewProps) {
  const { data, error } = await monthRows(supabase, base.theme);
  if (error) return <Failed />;
  const raises = data.filter((r) => isRaise(r.title_fr ?? "")).map((r) => ({ r, a: raisedOf(r.title_fr ?? "") }));
  if (!raises.length) return <Empty>Aucune levée de fonds repérée dans les titres des 30 derniers jours.</Empty>;
  // Titres affichés dans la langue de lecture, lus pour les seules levées
  await fillShown(supabase, raises.map((x) => x.r));
  const known = new Set(cats.map((c) => c.slug));
  const groups = [...cats.map((c) => ({ key: c.slug, name: c.name, slug: c.slug as string | null })), { key: "_", name: "Sans thème identifié", slug: null }]
    .map((g) => {
      const list = raises.filter((x) => (g.slug ? x.r.category === g.slug : !known.has(x.r.category ?? "")));
      const sum = (cur: string) => list.filter((x) => x.a?.cur === cur).reduce((s, x) => s + x.a!.value, 0);
      return { ...g, list, usd: sum("$"), eur: sum("€") };
    })
    .filter((g) => g.list.length)
    .sort((a, b) => b.usd - a.usd || b.eur - a.eur || b.list.length - a.list.length);
  const maxUsd = Math.max(1, ...groups.map((g) => g.usd));
  const maxEur = Math.max(1, ...groups.map((g) => g.eur));
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les levées de fonds repérées dans les titres des 30 derniers jours ({plural(raises.length, "news")}), réparties par thème : total des montants levés en dollars et en euros, sans conversion et sans
        dédoublonner une même levée reprise par plusieurs news. Thèmes rangés par montant en dollars, puis en euros ; les barres se comparent dans une même devise. Les valorisations ne comptent pas. La période choisie plus haut ne s&apos;applique pas ici ; le thème, oui.
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {groups.map((g) => (
          <li key={g.key} className="flex flex-col gap-1">
            <details>
              <summary className="flex min-h-10 cursor-pointer list-none flex-col gap-1">
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 text-body">
                    <Dot slug={g.slug} />
                    {g.name}
                  </span>
                  <span className="text-xs tabular-nums text-subtle">
                    {plural(g.list.length, "titre")}, {g.list.filter((x) => x.a).length} chiffrés
                  </span>
                </span>
                {(
                  [
                    ["$", g.usd, maxUsd],
                    ["€", g.eur, maxEur],
                  ] as const
                ).map(([cur, v, m]) => (
                  <span key={cur} className="flex items-center gap-2">
                    <span className="w-6 shrink-0 text-xs text-subtle">{cur}</span>
                    <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
                      <span className="block h-2 rounded-full" style={{ width: `${(100 * v) / m}%`, background: g.slug ? colorOf(g.slug) : "var(--color-line-strong)" }} />
                    </span>
                    <span className="w-24 shrink-0 text-right text-xs tabular-nums text-subtle">{v ? short(v, cur) : `0 ${cur}`}</span>
                  </span>
                ))}
              </summary>
              <ul className="m-0 mt-2 flex list-none flex-col p-0">
                {g.list.slice(0, 20).map((x) => (
                  <Picked key={x.r.id} x={x} base={base} cats={cats} />
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

// G4 95. Compteur des milliards : le cumul des investissements annoncés dans le calcul (centres de données, puces, énergie)
const COMPUTE = word(
  "centres? de données|data ?centers?|datacenters?|supercalculateurs?|supercalcul|GPU|puces|semi-conducteurs?|capacité de calcul|puissance de calcul|infrastructures? (?:IA|d['’]IA|de calcul)|Stargate|gigawatts?|GW|campus IA|usine d['’]IA|fonderie",
);
const INVEST = word("investit|investissent|investir|investira|investissement|investissements|injecte|dépense|dépenser|dépenses|construit|construire|construira|plan de|programme de|enveloppe|engage|s'engage");
export async function CompteurMilliardsView({ supabase, cats, base }: ViewProps) {
  const { data, error } = await monthRows(supabase, base.theme);
  if (error) return <Failed />;
  const list = data
    .filter((r) => {
      const s = r.title_fr ?? "";
      return COMPUTE.test(s) && INVEST.test(s) && !isRaise(s);
    })
    .map((r) => ({ r, a: amountsOf(r.title_fr ?? "").filter((x) => x.cur !== "autre").sort((x, y) => y.value - x.value)[0] ?? null }))
    .filter((x) => x.a && x.a.value >= 1e8)
    .sort((x, y) => Date.parse(x.r.first_at) - Date.parse(y.r.first_at));
  if (!list.length) return <Empty>Aucun investissement chiffré dans le calcul repéré dans les titres des 30 derniers jours.</Empty>;
  await fillShown(supabase, list.map((x) => x.r));
  const total = (cur: string) => list.filter((x) => x.a!.cur === cur).reduce((s, x) => s + x.a!.value, 0);
  const usd = total("$");
  const eur = total("€");
  // Cumul jour par jour, en dollars (le plus fréquent), pour la courbe
  const days = new Map<string, number>();
  for (const x of list) if (x.a!.cur === "$") days.set(dayOf(Date.parse(x.r.first_at)), (days.get(dayOf(Date.parse(x.r.first_at))) ?? 0) + x.a!.value);
  const steps: { d: string; v: number }[] = [];
  let acc = 0;
  for (const [d, v] of [...days].sort((a, b) => a[0].localeCompare(b[0]))) steps.push({ d, v: (acc += v) });
  const W = 640;
  const HGT = 120;
  const first = Date.now() - 30 * D;
  const xOf = (d: string) => 10 + ((Date.parse(`${d}T12:00:00+04:00`) - first) / (30 * D)) * (W - 20);
  const yOf = (v: number) => HGT - 10 - (v / Math.max(1, acc)) * (HGT - 20);
  const path = steps.length ? `M10,${HGT - 10} ` + steps.map((s, i) => `H${xOf(s.d).toFixed(1)} V${yOf(s.v).toFixed(1)}${i === steps.length - 1 ? ` H${W - 10}` : ""}`).join(" ") : "";
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
        <p className="m-0 font-serif text-4xl font-bold tabular-nums text-fg">{short(usd, "$")}</p>
        {eur > 0 && <p className="m-0 font-serif text-2xl font-bold tabular-nums text-muted">+ {short(eur, "€")}</p>}
      </div>
      <p className="m-0 text-sm text-muted">
        Le cumul des investissements annoncés dans le calcul (centres de données, puces, énergie pour l&apos;IA) sur les 30 derniers jours : {plural(list.length, "annonce")} chiffrées à 100 millions au moins,
        repérées dans les titres. Le plus gros montant de chaque titre compte, sans conversion ni dédoublonnage (une même annonce reprise deux fois compte deux fois ; les levées de fonds sont exclues). Courbe en
        dollars.
      </p>
      {steps.length > 0 && (
        <svg viewBox={`0 0 ${W} ${HGT}`} className="block h-auto w-full" role="img" aria-label={`Cumul en dollars sur 30 jours : ${short(usd, "$")}`}>
          <line x1="10" x2={W - 10} y1={HGT - 10} y2={HGT - 10} stroke="var(--color-line-strong)" />
          <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
        </svg>
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {[...list].reverse().slice(0, 40).map((x) => (
          <Picked key={x.r.id} x={x} base={base} cats={cats} />
        ))}
      </ul>
      <More shown={40} total={list.length} />
    </div>
  );
}

// G4 97. Investisseurs actifs : les fonds nommés dans les titres de levées, classés par nombre d'opérations sur 30 jours
export async function InvestisseursView({ supabase, cats, base }: ViewProps) {
  const { data, error } = await monthRows(supabase, base.theme);
  if (error) return <Failed />;
  const deals = new Map<string, { name: string; list: { r: Lite; a: Amount | null }[] }>();
  for (const r of data) {
    const s = r.title_fr ?? "";
    if (!isRaise(s)) continue;
    const m = LEAD_RE.exec(s);
    if (!m) continue;
    // Plusieurs fonds cités ensemble (« X et Y », « X, Y ») : chacun compte
    const rest = s.slice((m.index ?? 0) + m[0].length).match(/^(?:\s*(?:,|et|and|&)\s+[\p{Lu}][\p{L}\d&'’.-]*(?:\s+[\p{Lu}][\p{L}\d&'’.-]*){0,3})+/u)?.[0] ?? "";
    for (const raw of `${m[1] ?? m[2] ?? m[3]}${rest}`.split(/\s*(?:,|\s(?:et|and|&)\s)\s*/)) {
      const name = raw.replace(/[.,;:]+$/, "").trim();
      if (name.length < 2) continue;
      const k = name.toLowerCase();
      const cur = deals.get(k) ?? { name, list: [] };
      if (!cur.list.some((x) => x.r.id === r.id)) cur.list.push({ r, a: raisedOf(s) });
      deals.set(k, cur);
    }
  }
  const list = [...deals.values()].sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, "fr"));
  if (!list.length) return <Empty>Aucun investisseur nommé dans les titres de levées des 30 derniers jours.</Empty>;
  await fillShown(supabase, list.slice(0, 40).flatMap((d) => d.list.map((x) => x.r)));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les investisseurs cités dans les titres de levées (« mené par… », « auprès de… » ; « auprès de » ne dit pas toujours qui mène le tour) sur les 30 derniers jours, classés par nombre d&apos;opérations. Une même levée reprise par
        plusieurs news ne compte qu&apos;une fois par news ; les titres qui ne nomment personne ne sont pas comptés. Touche un nom pour ses opérations.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 40).map((d) => (
          <li key={d.name} className="border-b border-line last:border-b-0">
            <details>
              <summary className="flex min-h-11 cursor-pointer items-baseline justify-between gap-3 py-2 text-sm">
                <span className="font-semibold text-body">{d.name}</span>
                <span className="text-xs tabular-nums text-subtle">{plural(d.list.length, "opération")}</span>
              </summary>
              <ul className="m-0 mb-2 flex list-none flex-col p-0 pl-3">
                {d.list.map((x) => (
                  <Picked key={x.r.id} x={x} base={base} cats={cats} />
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      <More shown={40} total={list.length} />
    </div>
  );
}
