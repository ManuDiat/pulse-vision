/**
 * Vues du groupe B (2026-11-29) : elles lisent les données gratuites ajoutées par la migration 0037, sans IA.
 *  - publishers : pays et propriétaire de chaque rédaction (clé = mention_publisher côté base)
 *  - sources.official : sources qui font foi (blogs de labos, comptes X d'entreprises et de leurs dirigeants)
 *  - articles.link_hosts : sites cités dans le texte des articles ; articles.authors : auteurs des papiers
 *  - source_days, rank_snapshots, cluster_first_rank, revisions, x_posts.text, x_post_snapshots, x_thread_parts
 * Ces données se remplissent depuis leur mise en ligne : les vues le disent quand elles sont encore maigres.
 * Composants serveur ; tout texte venu des flux ou de X est affiché comme texte, jamais comme HTML.
 */
import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { TitleText } from "@/components/ForeignTitle";
import { TierTitle } from "@/components/Magnitude";
import { at, dur, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { PENDING, isForeign, loadEnglish, mostlyNonLatin, loadEnglishOfArticles, shownTitle, type English } from "@/lib/foreign";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewPeriod, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const Note = ({ children }: { children: React.ReactNode }) => <p className="m-0 text-xs text-subtle">{children}</p>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n.toLocaleString("fr-FR")} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)} %` : "–");
const hoursOf = (base: ViewBase) => (VIEW_PERIODS[base.periode as ViewPeriod] ?? VIEW_PERIODS["24h"])[1];
const sinceOf = (base: ViewBase) => new Date(Date.now() - hoursOf(base) * H).toISOString();
const ext = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url : null);
const fmtViews = (n: number) => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toLocaleString("fr-FR")} M` : n >= 1e3 ? `${Math.round(n / 1e3).toLocaleString("fr-FR")} k` : String(n));
const gap = (ms: number) => (ms < 60_000 ? "moins d'1 min" : ms < H ? `${Math.round(ms / 60_000)} min` : dur(ms));
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
/** Données encore jeunes : collectées depuis la mise en ligne du 29/11 */
const SINCE_NOTE = "Donnée collectée depuis le 29 novembre : la vue s'enrichit avec le temps.";

const NewsLine = ({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) => (
  <li className="border-b border-line last:border-b-0">
    <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <span className="flex min-w-0 items-baseline gap-2">
        <Dot slug={r.category} />
        {title(r)}
      </span>
      {note && <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{note}</span>}
    </Link>
  </li>
);

// ───────────── Rédactions : clé, pays, propriétaire ─────────────

/** Sites de flux génériques (agrégateurs, hébergeurs) : la rédaction est alors la source elle-même, comme source_publisher en base */
const GENERIC_HOSTS = new Set(["raw.githubusercontent.com", "youtube.com", "medium.com", "feeds.feedburner.com", "feeds.feedblitz.com", "rss.app", "feeds.simplecast.com", "anchor.fm", "news.google.com"]);
const hostOf = (url: string | null | undefined) => {
  const m = url ? /^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(url) : null;
  return m ? m[1].toLowerCase() : null;
};
type Src = { id: number; name: string; kind: string; url: string; official: boolean; lang: string | null };
/** Même clé que mention_publisher en base : le vrai média pour Google News, sinon le site du flux */
function publisherKey(s: Src, originHost: string | null): string {
  if (s.kind !== "rss") return s.kind;
  if (originHost) return `site:${originHost.toLowerCase().replace(/^www\./, "")}`;
  const h = hostOf(s.url);
  return h && !GENERIC_HOSTS.has(h) ? `site:${h}` : `rss:${s.id}`;
}
/** Pays deviné par le domaine quand la rédaction n'est pas dans la table (affiché « estimé ») */
const TLD: Record<string, string> = {
  fr: "FR", de: "DE", jp: "JP", kr: "KR", cn: "CN", tw: "TW", vn: "VN", it: "IT", es: "ES", uk: "GB", ch: "CH", be: "BE", ca: "CA", au: "AU", in: "IN", br: "BR", ru: "RU",
  il: "IL", nl: "NL", za: "ZA", sg: "SG", hk: "HK", mo: "MO", at: "AT", pl: "PL", se: "SE", no: "NO", dk: "DK", fi: "FI", pt: "PT", ie: "IE", nz: "NZ", mx: "MX", ar: "AR",
  tr: "TR", ua: "UA", sn: "SN", cm: "CM", ma: "MA", tn: "TN", pf: "PF", lu: "LU", gr: "GR", cz: "CZ", ro: "RO", hu: "HU", id: "ID", th: "TH", my: "MY", ph: "PH", eg: "EG",
};
function guessCountry(key: string): string | null {
  const h = key.startsWith("site:") && !key.startsWith("site:nom:") ? key.slice(5) : null;
  const tld = h?.split(".").pop();
  return tld ? TLD[tld] ?? null : null;
}
const regions = (() => {
  try {
    return new Intl.DisplayNames(["fr"], { type: "region" });
  } catch {
    return null;
  }
})();
export function countryName(code: string | null): string {
  if (!code) return "Pays inconnu";
  if (code === "EU") return "Union européenne";
  try {
    return regions?.of(code) ?? code;
  } catch {
    return code;
  }
}
type Publisher = { key: string; name: string | null; country: string | null; owner: string | null };
type Place = { country: string | null; estimated: boolean; owner: string | null };
function placeOf(pubs: Map<string, Publisher>, key: string): Place {
  const p = pubs.get(key);
  if (p?.country) return { country: p.country, estimated: false, owner: p.owner };
  return { country: guessCountry(key), estimated: true, owner: p?.owner ?? null };
}

/** Un article de presse d'une news : sa rédaction (clé et nom), son heure, ses liens cités */
export type PressItem = { id: number; cluster: number; key: string; name: string; sourceId: number; official: boolean; title: string; lang: string | null; url: string | null; at: number; dated: boolean; hosts: string[] | null; hasHosts: boolean };
type PostItem = { id: number; cluster: number; sourceId: number; who: string; official: boolean; lang: string | null; url: string | null; text: string | null; at: number; views: number | null; tweetId: string | null; conversation: string | null };
type Press = {
  sources: Map<number, Src>;
  pubs: Map<string, Publisher>;
  press: Map<number, PressItem[]>;
  posts: Map<number, PostItem[]>;
  rowsById: Map<number, ViewRow>;
  /** Titre anglais des news, pour les articles et posts en langue étrangère */
  english: Map<number, English>;
  read: number;
  error: boolean;
};
const accountOf = (s: Src) => s.name.replace(/^X\s*·\s*/, "");

const ROWS_MAX = 900;
/**
 * Presse et posts X des news de la période (les plus importantes d'abord, plafonnées), avec les rédactions et leurs pays.
 * withPosts : lit aussi x_posts (heure exacte, vues, texte).
 */
export async function pressData(supabase: ViewProps["supabase"], rows: ViewRow[], withPosts = false, max = ROWS_MAX): Promise<Press> {
  const top = [...rows].sort(byImportance).slice(0, max);
  const out: Press = { sources: new Map(), pubs: new Map(), press: new Map(), posts: new Map(), rowsById: new Map(top.map((r) => [r.id, r])), english: new Map(), read: top.length, error: true };
  const [srcs, pubs] = await Promise.all([
    fetchPaged<Src>((from, to) => supabase.from("sources").select("id, name, kind, url, official, lang").order("id").range(from, to)),
    fetchPaged<Publisher>((from, to) => supabase.from("publishers").select("key, name, country, owner").order("key").range(from, to)),
  ]);
  if (srcs.error || pubs.error) return out;
  out.sources = new Map(srcs.data.map((s) => [s.id, s]));
  out.pubs = new Map(pubs.data.map((p) => [p.key, p]));
  if (!top.length) return { ...out, error: false };
  type A = { id: number; cluster_id: number; title: string; url: string | null; published_at: string | null; first_seen_at: string; origin_host: string | null; origin_name: string | null; link_hosts: string[] | null; mentions: { source_id: number; first_seen_at: string | null }[] | null };
  const xArticles = new Map<number, PostItem>();
  for (const part of chunks(top.map((r) => r.id))) {
    const { data, error } = await fetchPaged<A>((from, to) =>
      supabase
        .from("articles")
        .select("id, cluster_id, title, url, published_at, first_seen_at, origin_host, origin_name, link_hosts, mentions(source_id, first_seen_at)")
        .in("cluster_id", part)
        .order("id")
        .range(from, to),
    );
    if (error) return out;
    for (const a of data) {
      const m = (a.mentions ?? []).find((x) => ["x", "rss"].includes(out.sources.get(x.source_id)?.kind ?? ""));
      const src = m ? out.sources.get(m.source_id) : undefined;
      if (!m || !src) continue;
      const seen = Date.parse(m.first_seen_at ?? a.first_seen_at);
      if (src.kind === "x") {
        xArticles.set(a.id, { id: a.id, cluster: a.cluster_id, sourceId: src.id, who: accountOf(src), official: src.official, lang: src.lang, url: ext(a.url), text: null, at: seen, views: null, tweetId: null, conversation: null });
        continue;
      }
      const pub = a.published_at ? Date.parse(a.published_at) : NaN;
      // Une heure de publication dans le futur ou bien après l'entrée dans Pulse (fuseau mal déclaré) n'est pas gardée
      const dated = Number.isFinite(pub) && pub <= seen;
      const key = publisherKey(src, a.origin_host);
      const name = a.origin_name?.trim() || out.pubs.get(key)?.name || src.name;
      const it: PressItem = {
        id: a.id, cluster: a.cluster_id, key, name, sourceId: src.id, official: src.official && !a.origin_host, title: a.title, lang: src.lang, url: ext(a.url),
        at: dated ? pub : seen, dated, hosts: a.link_hosts, hasHosts: a.link_hosts != null,
      };
      const l = out.press.get(a.cluster_id);
      if (l) l.push(it);
      else out.press.set(a.cluster_id, [it]);
    }
  }
  if (withPosts && xArticles.size) {
    for (const part of chunks([...xArticles.keys()])) {
      const { data, error } = await fetchPaged<{ article_id: number; tweet_id: string; source_id: number; posted_at: string; views: number | null; text: string | null; conversation_id: string | null }>((from, to) =>
        supabase.from("x_posts").select("article_id, tweet_id, source_id, posted_at, views, text, conversation_id").in("article_id", part).order("tweet_id").range(from, to),
      );
      if (error) return out;
      for (const p of data) {
        const it = xArticles.get(p.article_id);
        if (!it) continue;
        const posted = Date.parse(p.posted_at);
        if (Number.isFinite(posted)) it.at = posted;
        it.views = p.views;
        it.text = p.text;
        it.tweetId = p.tweet_id;
        it.conversation = p.conversation_id;
        const src = out.sources.get(p.source_id);
        if (src) Object.assign(it, { sourceId: src.id, who: accountOf(src), official: src.official, lang: src.lang });
      }
    }
  }
  for (const it of xArticles.values()) {
    const l = out.posts.get(it.cluster);
    if (l) l.push(it);
    else out.posts.set(it.cluster, [it]);
  }
  for (const l of [...out.press.values(), ...out.posts.values()]) l.sort((a, b) => a.at - b.at);
  // Titres anglais des seules news qui ont un article ou un post étranger
  const foreignItems = [...[...out.press.values()].flat().filter((p) => isForeign(p.title, p.lang)), ...[...out.posts.values()].flat().filter((p) => isForeign(p.text, p.lang))];
  out.english = await loadEnglish(supabase, foreignItems.map((p) => p.cluster));
  return { ...out, error: false };
}
/** Titre d'article ou texte de post à afficher : jamais dans sa langue d'origine (titre anglais de la news, sinon en attente) */
const shownOf = (d: Press, text: string | null, lang: string | null, cluster: number, max = Infinity) => {
  if (!text) return null;
  // La langue se juge sur le texte entier ; seul un texte affiché tel quel est coupé
  const s = shownTitle(text, lang, d.english.get(cluster)) ?? { text: PENDING, lang: null };
  return s.lang || s.text === PENDING ? s : { ...s, text: s.text.slice(0, max) };
};
const ReadNote = ({ d, rows }: { d: Press; rows: ViewRow[] }) => (d.read < rows.length ? <Note>Calcul sur les {d.read} news les plus importantes, sur {rows.length}.</Note> : null);

/** Une rédaction par news (son premier article) */
function editorsOf(items: PressItem[]): PressItem[] {
  const seen = new Map<string, PressItem>();
  for (const it of items) if (!seen.has(it.key)) seen.set(it.key, it);
  return [...seen.values()];
}

// 1. Pays des rédactions : la répartition des articles de la période par pays de la rédaction
export async function PaysView({ supabase, rows, scope, base }: ViewProps) {
  const d = await pressData(supabase, rows);
  const since = Date.parse(sinceOf(base));
  if (d.error) return <Failed />;
  type C = { code: string | null; articles: number; news: Set<number>; editors: Map<string, { name: string; n: number }>; estimated: number };
  const by = new Map<string, C>();
  let total = 0;
  for (const items of d.press.values()) {
    for (const it of items) {
      // Seulement les articles publiés dans la période (une news de la période peut avoir des articles plus anciens)
      if (it.at < since) continue;
      const pl = placeOf(d.pubs, it.key);
      const k = pl.country ?? "?";
      const c = by.get(k) ?? { code: pl.country, articles: 0, news: new Set(), editors: new Map(), estimated: 0 };
      c.articles++;
      c.news.add(it.cluster);
      if (pl.estimated) c.estimated++;
      const e = c.editors.get(it.key) ?? { name: it.name, n: 0 };
      e.n++;
      c.editors.set(it.key, e);
      by.set(k, c);
      total++;
    }
  }
  if (!total)
    return (
      <div className="flex flex-col gap-3">
        <Empty>Aucun article de presse {scope}.</Empty>
        <ReadNote d={d} rows={rows} />
      </div>
    );
  const list = [...by.values()].sort((a, b) => b.articles - a.articles);
  const max = list[0].articles;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {plural(total, "article")} de presse {scope}, venus de {plural(list.filter((c) => c.code).length, "pays")}. Une rédaction compte une fois par article.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {list.map((c) => (
          <li key={c.code ?? "?"} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-fg">
                {countryName(c.code)}
                {c.estimated && c.code ? <span className="font-normal text-subtle"> ({c.estimated === c.articles ? "estimé" : `dont ${c.estimated} estimé${c.estimated > 1 ? "s" : ""}`})</span> : null}
              </span>
              <span className="tabular-nums text-muted">
                {plural(c.articles, "article")} · {pct(c.articles, total)} · {plural(c.news.size, "news")}
              </span>
            </div>
            <div className="h-2 rounded-full bg-line" aria-hidden="true">
              <div className="h-2 rounded-full bg-accent" style={{ width: `${Math.max(2, (100 * c.articles) / max)}%` }} />
            </div>
            <span className="text-xs text-subtle">
              {[...c.editors.values()]
                .sort((a, b) => b.n - a.n)
                .slice(0, 6)
                .map((e) => `${e.name} (${e.n})`)
                .join(", ")}
            </span>
          </li>
        ))}
      </ul>
      <Note>Pays de la rédaction (son siège), relevé une fois pour les médias connus ; « estimé » : deviné par le nom de domaine.</Note>
      <ReadNote d={d} rows={rows} />
    </div>
  );
}

// 2. Provenance du regard : sur une news, les pays des rédactions qui la couvrent
export async function ProvenanceView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await pressData(supabase, rows);
  if (d.error) return <Failed />;
  const stories = [...d.press.entries()]
    .map(([id, items]) => ({ r: d.rowsById.get(id), eds: editorsOf(items) }))
    .filter((x): x is { r: ViewRow; eds: PressItem[] } => !!x.r && x.eds.length >= 2)
    .sort((a, b) => byImportance(a.r, b.r));
  if (!stories.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>Aucune news reprise par au moins deux rédactions {scope}.</Empty>
        <ReadNote d={d} rows={rows} />
      </div>
    );
  const countries = (eds: PressItem[]) => {
    const m = new Map<string, { code: string | null; names: string[] }>();
    for (const e of eds) {
      const pl = placeOf(d.pubs, e.key);
      const c = pl.country;
      const g = m.get(c ?? "?") ?? { code: c, names: [] };
      g.names.push(pl.estimated && c ? `${e.name} (pays estimé)` : e.name);
      m.set(c ?? "?", g);
    }
    return [...m.values()].sort((a, b) => b.names.length - a.names.length);
  };
  const focus = stories.find((s) => String(s.r.id) === params.news);
  if (focus) {
    const cs = countries(focus.eds);
    return (
      <div className="flex flex-col gap-5">
        <p className="m-0 text-sm">
          <Link href={viewHref(base, "provenance")} className="text-muted hover:text-fg">
            Toutes les news
          </Link>
        </p>
        <TierTitle>{title(focus.r)}</TierTitle>
        <p className="m-0 text-sm text-muted">
          {plural(focus.eds.length, "rédaction")} dans {plural(cs.filter((c) => c.code).length, "pays")}.
        </p>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {cs.map((c) => (
            <li key={c.code ?? "?"} className="rounded-xl border border-line bg-card p-4">
              <p className="m-0 font-semibold text-fg">
                {countryName(c.code)} <span className="font-normal text-subtle">· {c.names.length}</span>
              </p>
              <p className="m-0 mt-1 text-sm text-muted">{c.names.join(", ")}</p>
            </li>
          ))}
        </ul>
        <Link href={loupe(base, focus.r.id)} className="text-sm text-accent underline decoration-accent/40 underline-offset-4">
          Ouvrir la news
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">Les news reprises par plusieurs rédactions {scope}, avec les pays d&apos;où on les regarde. Choisis-en une pour le détail.</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {stories.slice(0, 40).map(({ r, eds }) => {
          const cs = countries(eds);
          return (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <Link href={viewHref(base, "provenance", { news: r.id })} className="flex min-h-11 flex-col gap-1 py-2 hover:text-fg">
                <span className="flex items-baseline gap-2 text-body">
                  <Dot slug={r.category} />
                  {title(r)}
                </span>
                <span className="pl-4 text-xs text-subtle">
                  {cs
                    .slice(0, 6)
                    .map((c) => `${countryName(c.code)} ${c.names.length}`)
                    .join(" · ")}
                  {cs.length > 6 ? ` · +${cs.length - 6}` : ""}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <ReadNote d={d} rows={rows} />
    </div>
  );
}

// 3. Propriétaires communs : les rédactions d'une news se replient sous leur propriétaire
export async function ProprietairesView({ supabase, rows, scope, base }: ViewProps) {
  const d = await pressData(supabase, rows);
  if (d.error) return <Failed />;
  const stories = [...d.press.entries()]
    .map(([id, items]) => {
      const eds = editorsOf(items);
      const groups = new Map<string, string[]>();
      for (const e of eds) {
        const owner = placeOf(d.pubs, e.key).owner;
        const k = owner ?? `—${e.key}`;
        groups.set(k, [...(groups.get(k) ?? []), e.name]);
      }
      return { r: d.rowsById.get(id), eds, groups };
    })
    .filter((x): x is { r: ViewRow; eds: PressItem[]; groups: Map<string, string[]> } => !!x.r && x.groups.size < x.eds.length)
    .sort((a, b) => b.eds.length - b.groups.size - (a.eds.length - a.groups.size) || byImportance(a.r, b.r));
  // Groupes présents sur la période, avec leurs titres
  // Une rédaction par clé (un même média peut arriver sous deux noms)
  const owners = new Map<string, Map<string, string>>();
  for (const items of d.press.values())
    for (const it of items) {
      const o = placeOf(d.pubs, it.key).owner;
      if (!o) continue;
      const m = owners.get(o) ?? new Map<string, string>();
      if (!m.has(it.key)) m.set(it.key, it.name);
      owners.set(o, m);
    }
  const multi = [...owners.entries()].map(([o, m]) => [o, new Set(m.values())] as const).filter(([, s]) => s.size >= 2).sort((a, b) => b[1].size - a[1].size);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {stories.length
          ? `${plural(stories.length, "news")} ${scope} où plusieurs rédactions appartiennent au même groupe : leur reprise compte moins qu'il n'y paraît.`
          : `Aucune news ${scope} reprise par deux titres d'un même groupe.`}
      </p>
      {stories.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {stories.slice(0, 30).map(({ r, eds, groups }) => (
            <li key={r.id} className="rounded-xl border border-line bg-card p-4">
              <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 font-semibold text-fg hover:text-accent-fg">
                <Dot slug={r.category} />
                {title(r)}
              </Link>
              <p className="m-0 mt-1 text-xs text-subtle">
                {plural(eds.length, "rédaction")} :{" "}
                {(() => {
                  const known = [...groups.keys()].filter((k) => !k.startsWith("—")).length;
                  const unknown = groups.size - known;
                  return `${plural(known, "groupe")} identifié${known > 1 ? "s" : ""}${unknown ? `, ${unknown} au propriétaire inconnu` : ""}`;
                })()}
              </p>
              <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-sm">
                {[...groups.entries()]
                  .filter(([, names]) => names.length > 1)
                  .map(([owner, names]) => (
                    <li key={owner} className="text-muted">
                      <span className="font-semibold text-fg">{owner}</span> : {names.join(", ")}
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {multi.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 font-sans text-base font-semibold">Groupes avec plusieurs titres {scope}</h2>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted">
            {multi.map(([o, s]) => (
              <li key={o}>
                <span className="text-fg">{o}</span> : {[...s].join(", ")}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Note>Propriétaires relevés une fois pour les médias connus (groupe qui détient le titre). Un média inconnu compte comme indépendant.</Note>
      <ReadNote d={d} rows={rows} />
    </div>
  );
}

// 4. Fuites avant l'annonce : la presse publie avant la source officielle (blog du labo, compte X de l'entreprise)
export async function FuitesView({ supabase, rows, scope, base }: ViewProps) {
  const d = await pressData(supabase, rows, true);
  if (d.error) return <Failed />;
  type F = { r: ViewRow; official: { who: string; at: number; url: string | null }; first: PressItem; before: PressItem[] };
  const out: F[] = [];
  let withOfficial = 0;
  for (const [id, r] of d.rowsById) {
    const press = d.press.get(id) ?? [];
    const offs = [
      ...press.filter((p) => p.official && p.dated).map((p) => ({ who: p.name, at: p.at, url: p.url })),
      ...(d.posts.get(id) ?? []).filter((p) => p.official && p.tweetId).map((p) => ({ who: `@${d.sources.get(p.sourceId)?.url ?? p.who}`, at: p.at, url: p.url })),
    ].sort((a, b) => a.at - b.at);
    if (!offs.length) continue;
    withOfficial++;
    const official = offs[0];
    const before = editorsOf(press.filter((p) => !p.official && p.dated && p.at <= official.at - 5 * 60_000));
    if (before.length) out.push({ r, official, first: before[0], before });
  }
  out.sort((a, b) => b.official.at - b.first.at - (a.official.at - a.first.at));
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {plural(withOfficial, "news")} {scope} ont une source officielle (blog du labo, compte X de l&apos;entreprise ou de son dirigeant). Dans{" "}
        {plural(out.length, "cas")}, une rédaction a publié au moins 5 minutes avant.
      </p>
      {out.length ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {out.slice(0, 30).map(({ r, official, first, before }) => (
            <li key={r.id} className="rounded-xl border border-line bg-card p-4">
              <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 font-semibold text-fg hover:text-accent-fg">
                <Dot slug={r.category} />
                {title(r)}
              </Link>
              <p className="m-0 mt-1 text-sm text-muted">
                {first.name} publie {gap(official.at - first.at)} avant {official.who}
                {before.length > 1 ? `, puis ${before.length - 1} autre${before.length > 2 ? "s" : ""} rédaction${before.length > 2 ? "s" : ""} avant l'annonce` : ""}.
              </p>
              <p className="m-0 mt-1 text-xs text-subtle">
                {at(new Date(first.at).toISOString())} : <TitleText t={shownOf(d, first.title, first.lang, first.cluster)} />
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Aucune publication de presse au moins 5 minutes avant une annonce officielle repérée {scope}.</Empty>
      )}
      <Note>Heure de publication déclarée par chaque flux, heure exacte des posts X. Les sources officielles se cochent dans Réglages.</Note>
      <ReadNote d={d} rows={rows} />
    </div>
  );
}

// 5. Post faisant foi : parmi les posts X d'une news, celui de l'auteur de l'annonce
export async function PostFoiView({ supabase, rows, scope, base }: ViewProps) {
  const d = await pressData(supabase, rows.filter((r) => (r.x_count ?? 0) > 0), true, 600);
  if (d.error) return <Failed />;
  const list = [...d.posts.entries()]
    .map(([id, posts]) => ({ r: d.rowsById.get(id), posts, off: posts.filter((p) => p.official) }))
    .filter((x): x is { r: ViewRow; posts: PostItem[]; off: PostItem[] } => !!x.r && x.off.length > 0)
    .sort((a, b) => byImportance(a.r, b.r));
  if (!list.length) return <Empty>Aucune news {scope} n&apos;a de post d&apos;un compte officiel.</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "news")} {scope} avec le post d&apos;un compte officiel. Il passe en tête, les reprises viennent dessous.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {list.slice(0, 30).map(({ r, posts, off }) => {
          const main = off[0];
          const others = posts.filter((p) => p !== main);
          return (
            <li key={r.id} className="rounded-xl border border-line bg-card p-4">
              <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 font-semibold text-fg hover:text-accent-fg">
                <Dot slug={r.category} />
                {title(r)}
              </Link>
              <blockquote className="m-0 mt-3 border-l-2 border-accent pl-3">
                <p className="m-0 text-xs font-semibold text-accent-fg">
                  {main.who} · {at(new Date(main.at).toISOString())}
                  {main.views != null ? ` · ${fmtViews(main.views)} vues` : ""}
                </p>
                <p className="m-0 mt-1 whitespace-pre-line text-sm text-body">
                  <TitleText t={shownOf(d, main.text, main.lang, main.cluster, 600)} empty="(texte pas encore relevé)" />
                </p>
                {main.url && (
                  <a href={main.url} target="_blank" rel="noopener noreferrer" className="text-xs text-accent underline decoration-accent/40 underline-offset-4">
                    Voir sur X
                  </a>
                )}
              </blockquote>
              {others.length > 0 && (
                <p className="m-0 mt-2 text-xs text-subtle">
                  Puis {others.slice(0, 6).map((p) => `${p.who}${p.at < main.at ? " (avant)" : ""}`).join(", ")}
                  {others.length > 6 ? ` et ${others.length - 6} autres` : ""}.
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <ReadNote d={d} rows={rows} />
    </div>
  );
}

// ───────────── Liens cités ─────────────

/** Documents d'origine : sites des sources officielles, dépôts de papiers et de code, institutions */
const PRIMARY_RE = /(^|\.)(arxiv\.org|openreview\.net|doi\.org|github\.com|huggingface\.co|paperswithcode\.com|sec\.gov|europa\.eu|gouv\.fr|gov|gov\.uk|go\.kr|go\.jp|gov\.cn|legifrance\.gouv\.fr|congress\.gov|un\.org|oecd\.org|nature\.com|science\.org|acm\.org|ieee\.org)$/i;
/** Sites qui ne sont pas des sources possibles : réseaux sociaux, outils, raccourcisseurs, hébergeurs */
const NOT_A_SOURCE = /(^|\.)(x\.com|twitter\.com|t\.co|facebook\.com|fb\.com|instagram\.com|linkedin\.com|youtube\.com|youtu\.be|tiktok\.com|threads\.net|bsky\.app|reddit\.com|bit\.ly|lnkd\.in|google\.com|goo\.gl|apple\.com|apps\.apple\.com|play\.google\.com|wikipedia\.org|wikimedia\.org|amazon\.com|amzn\.to|doubleclick\.net|feedburner\.com|substack\.com|medium\.com|discord\.gg|discord\.com|t\.me|whatsapp\.com|spotify\.com|podcasts\.apple\.com|gravatar\.com|wordpress\.com|wp\.com|cloudfront\.net|imgur\.com|giphy\.com|archive\.org|archive\.ph|mailchimp\.com|eepurl\.com|patreon\.com|paypal\.com|creativecommons\.org)$/i;

// 6. Pièces à l'appui : les rédactions triées selon la part de leurs articles qui renvoient au document d'origine
export async function PiecesView({ supabase, rows, scope }: ViewProps) {
  const d = await pressData(supabase, rows);
  if (d.error) return <Failed />;
  const officialHosts = new Set([...d.sources.values()].filter((s) => s.official && s.kind === "rss").map((s) => hostOf(s.url)).filter((h): h is string => !!h && !GENERIC_HOSTS.has(h)));
  const isPrimary = (h: string) => PRIMARY_RE.test(h) || officialHosts.has(h) || [...officialHosts].some((o) => h.endsWith(`.${o}`));
  type E = { name: string; measured: number; withPrimary: number; withLinks: number; hosts: Map<string, number> };
  const by = new Map<string, E>();
  for (const items of d.press.values())
    for (const it of items) {
      if (it.official || !it.hasHosts) continue;
      const e = by.get(it.key) ?? { name: it.name, measured: 0, withPrimary: 0, withLinks: 0, hosts: new Map() };
      e.measured++;
      const hs = it.hosts ?? [];
      if (hs.length) e.withLinks++;
      const prim = hs.filter(isPrimary);
      if (prim.length) e.withPrimary++;
      for (const h of prim) e.hosts.set(h, (e.hosts.get(h) ?? 0) + 1);
      by.set(it.key, e);
    }
  const list = [...by.values()].filter((e) => e.measured >= 3).sort((a, b) => b.withPrimary / b.measured - a.withPrimary / a.measured || b.measured - a.measured);
  if (!list.length) return <Empty>Pas encore assez d&apos;articles lus en entier {scope}. {SINCE_NOTE}</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Part des articles de chaque rédaction {scope} qui ont un lien vers un site de référence : papier (arXiv, revues), dépôt de code ou de modèle, site officiel (institution, labo, entreprise suivie comme source officielle). Rédactions avec au moins 3 articles lus en entier.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {list.slice(0, 60).map((e) => (
          <li key={e.name} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-fg">{e.name}</span>
              <span className="tabular-nums text-muted">
                {pct(e.withPrimary, e.measured)} · {e.withPrimary}/{e.measured}
              </span>
            </div>
            <div className="h-2 rounded-full bg-line" aria-hidden="true">
              <div className="h-2 rounded-full bg-accent" style={{ width: `${(100 * e.withPrimary) / e.measured}%` }} />
            </div>
            {e.hosts.size > 0 && (
              <span className="text-xs text-subtle">
                {[...e.hosts.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 5)
                  .map(([h, n]) => `${h} (${n})`)
                  .join(", ")}
              </span>
            )}
          </li>
        ))}
      </ul>
      <Note>Liens lus dans le texte complet de l&apos;article (un article payant ou illisible n&apos;est pas compté). {SINCE_NOTE}</Note>
      <ReadNote d={d} rows={rows} />
    </div>
  );
}

// 7. Sources à recruter : les sites souvent cités dans les articles mais pas suivis, avec les dossiers qui y renvoient
export async function RecruterView({ supabase, rows, dossiers, scope }: ViewProps) {
  const d = await pressData(supabase, rows);
  if (d.error) return <Failed />;
  const followed = new Set<string>();
  for (const s of d.sources.values()) {
    const h = hostOf(s.url);
    if (h && !GENERIC_HOSTS.has(h)) followed.add(h);
  }
  for (const k of d.pubs.keys()) if (k.startsWith("site:") && !k.startsWith("site:nom:")) followed.add(k.slice(5));
  const isFollowed = (h: string) => followed.has(h) || [...followed].some((f) => h.endsWith(`.${f}`) || f.endsWith(`.${h}`));
  type S = { host: string; articles: number; editors: Set<string>; news: Set<number>; dossiers: Set<number> };
  const by = new Map<string, S>();
  for (const items of d.press.values())
    for (const it of items)
      for (const h of new Set(it.hosts ?? [])) {
        if (NOT_A_SOURCE.test(h) || isFollowed(h)) continue;
        const s = by.get(h) ?? { host: h, articles: 0, editors: new Set(), news: new Set(), dossiers: new Set() };
        s.articles++;
        s.editors.add(it.key);
        s.news.add(it.cluster);
        const dos = d.rowsById.get(it.cluster)?.dossier_id;
        if (dos != null) s.dossiers.add(dos);
        by.set(h, s);
      }
  // Cité par au moins deux rédactions : un site qu'une seule rédaction cite est souvent son partenaire
  const list = [...by.values()].filter((s) => s.editors.size >= 2).sort((a, b) => b.editors.size - a.editors.size || b.articles - a.articles);
  if (!list.length) return <Empty>Aucun site non suivi cité par au moins deux rédactions {scope}. {SINCE_NOTE}</Empty>;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Sites cités dans les articles {scope} par au moins deux rédactions, et que Pulse ne suit pas. Les réseaux sociaux et les outils sont écartés.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 50).map((s) => (
          <li key={s.host} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0">
            <span className="flex items-baseline justify-between gap-3">
              <a href={`https://${s.host}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-fg hover:text-accent-fg">
                {s.host}
              </a>
              <span className="text-xs tabular-nums text-muted">
                {plural(s.editors.size, "rédaction")} · {plural(s.news.size, "news")}
              </span>
            </span>
            {s.dossiers.size > 0 && (
              <span className="text-xs text-subtle">
                Dossiers :{" "}
                {[...s.dossiers]
                  .map((id) => dossiers.get(id))
                  .filter(Boolean)
                  .slice(0, 4)
                  .join(" · ")}
              </span>
            )}
          </li>
        ))}
      </ul>
      <Note>Pour en ajouter un : Réglages, Sources, Ajouter. {SINCE_NOTE}</Note>
      <ReadNote d={d} rows={rows} />
    </div>
  );
}

// ───────────── Collecte et classement ─────────────

// 8. Trous de collecte : pour chaque flux, ce qu'il a publié face à ce qui est entré dans Pulse
export async function TrousView({ supabase }: ViewProps) {
  // 7 jours UTC, aujourd'hui compris
  const since = new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
  type Day = { source_id: number; day: string; passes: number; not_modified: number; errors: number; raw: number; too_old: number; over_max: number; ai_filtered: number; known: number; added: number; gap_passes: number; max_gap_min: number };
  const [{ data, error }, srcs] = await Promise.all([
    fetchPaged<Day>((from, to) => supabase.from("source_days").select("*").gte("day", since).order("source_id").order("day").range(from, to), 12000),
    fetchPaged<Src & { active: boolean }>((from, to) => supabase.from("sources").select("id, name, kind, url, official, active, lang").order("id").range(from, to)),
  ]);
  if (error || srcs.error) return <Failed />;
  if (!data.length) return <Empty>Les compteurs démarrent à la prochaine collecte. {SINCE_NOTE}</Empty>;
  const names = new Map(srcs.data.map((s) => [s.id, s]));
  type T = Omit<Day, "day" | "source_id"> & { id: number; days: number };
  const by = new Map<number, T>();
  for (const r of data) {
    const t = by.get(r.source_id) ?? { id: r.source_id, days: 0, passes: 0, not_modified: 0, errors: 0, raw: 0, too_old: 0, over_max: 0, ai_filtered: 0, known: 0, added: 0, gap_passes: 0, max_gap_min: 0 };
    t.days++;
    for (const k of ["passes", "not_modified", "errors", "raw", "too_old", "over_max", "ai_filtered", "known", "added", "gap_passes"] as const) t[k] += r[k];
    t.max_gap_min = Math.max(t.max_gap_min, r.max_gap_min);
    by.set(r.source_id, t);
  }
  const list = [...by.values()]
    .filter((t) => names.get(t.id)?.kind === "rss")
    .sort((a, b) => b.gap_passes - a.gap_passes || b.over_max - a.over_max || b.errors - a.errors || b.added - a.added);
  const suspects = list.filter((t) => t.gap_passes || t.over_max);
  const cell = "px-2 py-1.5 text-right tabular-nums";
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Sur les 7 derniers jours (aujourd&apos;hui compris), {plural(suspects.length, "flux")} sur {list.length} ont pu laisser filer des articles : soit l&apos;article le plus ancien du flux était plus récent que le passage précédent (trou), soit la
        limite d&apos;articles par passage a coupé.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead className="text-xs text-subtle">
            <tr className="border-b border-line">
              <th className="px-2 py-1.5 text-left font-normal">Flux</th>
              <th className={`${cell} font-normal`}>Passages</th>
              <th className={`${cell} font-normal`}>Lus</th>
              <th className={`${cell} font-normal`}>Entrés</th>
              <th className={`${cell} font-normal`}>Trop vieux</th>
              <th className={`${cell} font-normal`}>Filtre IA</th>
              <th className={`${cell} font-normal`}>Coupés</th>
              <th className={`${cell} font-normal`}>Trous</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 120).map((t) => (
              <tr key={t.id} className="border-b border-line last:border-b-0">
                <td className="px-2 py-1.5 text-fg">{names.get(t.id)?.name ?? `Source ${t.id}`}</td>
                <td className={cell}>
                  {t.passes}
                  {t.errors ? <span className="text-rose-300"> · {t.errors} err.</span> : null}
                </td>
                <td className={cell}>{t.raw}</td>
                <td className={cell}>{t.added}</td>
                <td className={cell}>{t.too_old}</td>
                <td className={cell}>{t.ai_filtered}</td>
                <td className={`${cell} ${t.over_max ? "text-accent" : ""}`}>{t.over_max}</td>
                <td className={`${cell} ${t.gap_passes ? "text-accent" : ""}`}>{t.gap_passes ? `${t.gap_passes} (jusqu'à ${gap(t.max_gap_min * 60_000)})` : "0"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>
        Lus : articles présents dans le flux à chaque passage (un même article compte à chaque passage). Entrés : nouveaux dans Pulse. Coupés : au-delà de la limite d&apos;articles réglée pour la source. {SINCE_NOTE}
      </Note>
    </div>
  );
}

/** Premier rang mesuré dans les 3 heures après l'apparition : au-delà, ce n'est plus le rang « à parution » */
const FIRST_RANK_WINDOW = 3 * H;

// 9. Score à parution : le rang actuel à côté du rang à la première apparition
export async function ParutionView({ supabase, rows, scope, base }: ViewProps) {
  // Rang actuel = dernière photo du classement (même base que le rang à parution : top 50 des 24 h)
  const { data: lastShot, error: e0 } = await supabase.from("rank_snapshots").select("at").order("at", { ascending: false }).limit(1);
  if (e0) return <Failed />;
  const lastAt = (lastShot as { at: string }[] | null)?.[0]?.at;
  const nowRank = new Map<number, number>();
  if (lastAt) {
    const { data: snap, error: e1 } = await supabase.from("rank_snapshots").select("cluster_id, rank").eq("at", lastAt);
    if (e1) return <Failed />;
    for (const x of (snap ?? []) as { cluster_id: number; rank: number }[]) nowRank.set(x.cluster_id, x.rank);
  }
  const first = new Map<number, { rank: number; total: number; at: string }>();
  for (const part of chunks(rows.map((r) => r.id))) {
    const { data, error } = await supabase.from("cluster_first_rank").select("cluster_id, rank, total, at").in("cluster_id", part);
    if (error) return <Failed />;
    for (const f of (data ?? []) as { cluster_id: number; rank: number; total: number; at: string }[]) first.set(f.cluster_id, f);
  }
  const list = rows
    .map((r) => ({ r, f: first.get(r.id), now: nowRank.get(r.id) ?? null }))
    .filter((x): x is { r: ViewRow; f: { rank: number; total: number; at: string }; now: number | null } => {
      if (!x.f) return false;
      const delay = Date.parse(x.f.at) - Date.parse(x.r.first_at);
      return delay >= 0 && delay <= FIRST_RANK_WINDOW;
    });
  if (!list.length) return <Empty>Aucune news {scope} n&apos;a encore son rang à parution. {SINCE_NOTE}</Empty>;
  // Hors top 50 maintenant : compté comme 51e pour mesurer la chute
  const nowOf = (x: (typeof list)[number]) => x.now ?? 51;
  const climbers = list.filter((x) => x.now != null && x.f.rank - x.now > 0).sort((a, b) => b.f.rank - nowOf(b) - (a.f.rank - nowOf(a)));
  const fallers = list.filter((x) => nowOf(x) - x.f.rank > 0).sort((a, b) => nowOf(b) - b.f.rank - (nowOf(a) - a.f.rank));
  const Block = ({ label, items, up }: { label: string; items: typeof list; up: boolean }) => (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 font-sans text-base font-semibold">{label}</h2>
      {items.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {items.slice(0, 15).map((x) => (
            <NewsLine
              key={x.r.id}
              r={x.r}
              base={base}
              note={x.now == null ? `${x.f.rank}e sur ${x.f.total} à parution → hors top 50 maintenant` : `${x.f.rank}e sur ${x.f.total} à parution → ${x.now}e maintenant (${up ? "+" : "−"}${Math.abs(x.f.rank - x.now)})`}
            />
          ))}
        </ul>
      ) : (
        <Note>Aucune.</Note>
      )}
    </section>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "news")} {scope} ont un rang à parution (mesuré dans les 3 h après leur apparition, parmi les news des 24 h). Le rang actuel vient de la dernière photo du classement, sur la même base (top 50 des 24 h).
      </p>
      <Block label="Montées après coup" items={climbers} up />
      <Block label="Parties fort, retombées" items={fallers} up={false} />
      <Note>{SINCE_NOTE}</Note>
    </div>
  );
}

// 10. Stabilité en tête : à chaque photo du classement, les déplacements des news déjà présentes
export async function StabiliteView({ supabase, base }: ViewProps) {
  const since = new Date(Date.now() - 24 * H).toISOString();
  const { data, error } = await fetchPaged<{ at: string; cluster_id: number; rank: number }>((from, to) =>
    supabase.from("rank_snapshots").select("at, cluster_id, rank").gte("at", since).order("at").order("rank").range(from, to),
  );
  if (error) return <Failed />;
  const byAt = new Map<string, Map<number, number>>();
  for (const r of data) {
    const m = byAt.get(r.at) ?? new Map();
    m.set(r.cluster_id, r.rank);
    byAt.set(r.at, m);
  }
  const shots = [...byAt.entries()].sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
  if (shots.length < 2) return <Empty>Il faut au moins deux photos du classement : une est prise à chaque collecte. {SINCE_NOTE}</Empty>;
  const TOP = 10;
  const steps = shots.slice(1).map(([t, cur], i) => {
    const prev = shots[i][1];
    const inTop = (m: Map<number, number>) => new Set([...m].filter(([, r]) => r <= TOP).map(([id]) => id));
    const a = inTop(prev);
    const b = inTop(cur);
    const moves = [...b].filter((id) => a.has(id)).map((id) => Math.abs(cur.get(id)! - prev.get(id)!)).filter((x) => x > 0);
    return { t, entered: [...b].filter((id) => !a.has(id)).length, moved: moves.length, avg: moves.length ? moves.reduce((s, x) => s + x, 0) / moves.length : 0 };
  });
  const last = shots[shots.length - 1][1];
  const topIds = [...last].filter(([, r]) => r <= TOP).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const { data: cs } = await supabase.from("clusters").select(`id, title_fr, category, ${TITLE_EXTRA}`).in("id", topIds);
  const info = new Map((await withShown((cs ?? []) as (TitleFields & { id: number; title_fr: string | null; category: string | null })[])).map((c) => [c.id, c]));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(shots.length, "photo")} du classement sur 24 h (une à chaque collecte, ordre du Briefing). En moyenne, {(steps.reduce((s, x) => s + x.entered, 0) / steps.length).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} news
        entrent dans le top {TOP} à chaque photo.
      </p>
      <section className="flex flex-col gap-2">
        <h2 className="m-0 font-sans text-base font-semibold">Le top {TOP} actuel et son parcours</h2>
        <ol className="m-0 flex list-none flex-col p-0">
          {topIds.map((id) => {
            const path = shots.map(([, m]) => m.get(id) ?? null);
            const c = info.get(id);
            return (
              <li key={id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
                <Link href={loupe(base, id)} className="flex items-baseline gap-2 text-body hover:text-fg">
                  <span className="w-6 shrink-0 text-right text-xs tabular-nums text-subtle">{last.get(id)}</span>
                  <Dot slug={c?.category ?? null} />
                  {c?.shown ?? "Sans titre"}
                </Link>
                <span className="pl-8 text-xs tabular-nums text-subtle" aria-label="Rangs successifs, du plus ancien au plus récent">
                  {path.map((r) => (r == null ? "·" : String(r))).join(" → ")}
                </span>
              </li>
            );
          })}
        </ol>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="m-0 font-sans text-base font-semibold">Photo par photo</h2>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted">
          {steps
            .slice(-12)
            .reverse()
            .map((s) => (
              <li key={s.t}>
                {at(s.t)} : {plural(s.entered, "entrée")} dans le top {TOP}, {plural(s.moved, "déplacement")}
                {s.moved ? ` (${s.avg.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} place${s.avg >= 2 ? "s" : ""} en moyenne)` : ""}
              </li>
            ))}
        </ul>
      </section>
      <Note>« · » : hors du top 50 à cette photo. {SINCE_NOTE}</Note>
    </div>
  );
}

// 11. Index des rectifications : les corrections se rangent sous la news, avec l'ancienne phrase, la nouvelle et la date
export async function RectificationsView({ supabase, rows, scope, base }: ViewProps) {
  const since = sinceOf(base);
  const { data, error } = await fetchPaged<{ id: number; cluster_id: number; article_id: number | null; field: string; old_value: string; new_value: string; at: string }>((from, to) =>
    supabase.from("revisions").select("id, cluster_id, article_id, field, old_value, new_value, at").gte("at", since).order("at", { ascending: false }).order("id", { ascending: false }).range(from, to),
  );
  if (error) return <Failed />;
  const inRows = new Map(rows.map((r) => [r.id, r]));
  const by = new Map<number, typeof data>();
  for (const r of data) {
    if (!inRows.has(r.cluster_id)) continue;
    // Jamais un titre d'origine en écriture non latine (russe, chinois…)
    if (mostlyNonLatin(r.old_value) || mostlyNonLatin(r.new_value)) continue;
    const l = by.get(r.cluster_id);
    if (l) l.push(r);
    else by.set(r.cluster_id, [r]);
  }
  if (!by.size) return <Empty>Aucune rectification {scope}. {SINCE_NOTE}</Empty>;
  const LABEL: Record<string, string> = { article_title: "Titre corrigé par la rédaction", title_fr: "Titre Pulse réécrit", summary_fr: "Résumé Pulse réécrit", title_en: "Titre anglais réécrit", summary_en: "Résumé anglais réécrit" };
  const list = [...by.entries()].map(([id, revs]) => ({ r: inRows.get(id)!, revs })).sort((a, b) => Number(b.revs.some((x) => x.field === "article_title")) - Number(a.revs.some((x) => x.field === "article_title")) || byImportance(a.r, b.r));
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "news")} {scope} ont au moins une modification enregistrée sur la période : titres corrigés par les rédactions d&apos;abord, puis titres et résumés réécrits par Pulse (regroupement, nouvelles infos).
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {list.slice(0, 40).map(({ r, revs }) => (
          <li key={r.id} className="rounded-xl border border-line bg-card p-4">
            <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 font-semibold text-fg hover:text-accent-fg">
              <Dot slug={r.category} />
              {title(r)}
            </Link>
            <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
              {revs.slice(0, 4).map((x) => (
                <li key={x.id} className="text-sm">
                  <span className="text-xs text-accent-fg">
                    {at(x.at)} · {LABEL[x.field] ?? x.field}
                  </span>
                  <span className="block text-muted">
                    <span className="sr-only">Avant : </span>
                    <span className="line-through">{x.old_value.slice(0, 300)}</span>
                  </span>
                  <span className="block text-body">
                    <span className="sr-only">Après : </span>
                    {x.new_value.slice(0, 300)}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Note>Jusqu&apos;à 3 versions gardées par article et 5 par champ de Pulse. {SINCE_NOTE}</Note>
    </div>
  );
}

// ───────────── X ─────────────

const words = (s: string) =>
  s
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/https?:\/\/\S+/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const SHARED_MIN = 7;
/** Passages de l'article repris mot pour mot dans les posts (au moins 7 mots d'affilée, dans un même post), en positions de paragraphes, et posts concernés */
function sharedPassages(paragraphs: string[], posts: string[]): { hits: { para: number; start: number; end: number }[]; posts: Set<number> } {
  const postWords = posts.map(words);
  const grams = new Map<string, { post: number; pos: number }[]>();
  postWords.forEach((w, pi) => {
    for (let i = 0; i + SHARED_MIN <= w.length; i++) {
      const g = w.slice(i, i + SHARED_MIN).join(" ");
      const l = grams.get(g);
      if (l) l.push({ post: pi, pos: i });
      else grams.set(g, [{ post: pi, pos: i }]);
    }
  });
  const hits: { para: number; start: number; end: number }[] = [];
  const matched = new Set<number>();
  if (!grams.size) return { hits, posts: matched };
  paragraphs.forEach((para, pa) => {
    // Mots du paragraphe avec leur position dans le texte, pour surligner l'original
    const re = /[\p{L}\p{N}]+/gu;
    const toks: { w: string; s: number; e: number }[] = [];
    for (let m = re.exec(para); m; m = re.exec(para)) toks.push({ w: words(m[0])[0] ?? "", s: m.index, e: m.index + m[0].length });
    let i = 0;
    while (i + SHARED_MIN <= toks.length) {
      const occ = grams.get(toks.slice(i, i + SHARED_MIN).map((t) => t.w).join(" "));
      if (!occ) {
        i++;
        continue;
      }
      // Prolonge seulement tant que la suite est contiguë dans le même post
      let best = SHARED_MIN;
      for (const o of occ) {
        const pw = postWords[o.post];
        let len = SHARED_MIN;
        while (i + len < toks.length && o.pos + len < pw.length && toks[i + len].w === pw[o.pos + len]) len++;
        best = Math.max(best, len);
        matched.add(o.post);
      }
      hits.push({ para: pa, start: toks[i].s, end: toks[i + best - 1].e });
      i += best;
    }
  });
  return { hits, posts: matched };
}

// 12. Passages partagés : les passages de l'article cités sur X sont surlignés
export async function PassagesView({ supabase, rows, scope, params, base }: ViewProps) {
  const candidates = rows.filter((r) => (r.x_count ?? 0) > 0);
  const d = await pressData(supabase, candidates, true, 120);
  if (d.error) return <Failed />;
  // Articles et posts en langue étrangère laissés de côté : leurs passages seraient affichés dans la langue d'origine
  for (const [id, l] of d.press) d.press.set(id, l.filter((p) => !isForeign(p.title, p.lang)));
  for (const [id, l] of d.posts) d.posts.set(id, l.filter((p) => !isForeign(p.text, p.lang)));
  const withText = [...d.posts.entries()].filter(([id, ps]) => (d.press.get(id) ?? []).length > 0 && ps.some((p) => p.text));
  if (!withText.length) return <Empty>Aucune news {scope} avec à la fois un article et des posts X dont le texte est relevé. {SINCE_NOTE}</Empty>;
  // Texte de l'article le plus long de chaque news
  const articleIds = withText.flatMap(([id]) => (d.press.get(id) ?? []).map((p) => p.id));
  const texts = new Map<number, string>();
  for (const part of chunks(articleIds, 60)) {
    const { data, error } = await supabase.from("articles").select("id, content").in("id", part).eq("content_status", "ok");
    if (error) return <Failed />;
    for (const a of (data ?? []) as { id: number; content: string | null }[]) if (a.content && !isForeign(a.content)) texts.set(a.id, a.content);
  }
  const found = withText
    .map(([id, ps]) => {
      const postTexts = ps.filter((p) => p.text);
      // Cherche dans tous les articles de la news et garde celui qui a le plus de passages repris
      let best: { art: PressItem; paragraphs: string[]; hits: { para: number; start: number; end: number }[]; matched: number } | null = null;
      for (const art of (d.press.get(id) ?? []).filter((p) => texts.has(p.id))) {
        const paragraphs = texts.get(art.id)!.split(/\n\n+/);
        const r = sharedPassages(paragraphs, postTexts.map((p) => p.text!));
        if (r.hits.length && (!best || r.hits.length > best.hits.length)) best = { art, paragraphs, hits: r.hits, matched: r.posts.size };
      }
      return best ? { r: d.rowsById.get(id)!, ...best } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x && !!x.r)
    .sort((a, b) => byImportance(a.r, b.r));
  if (!found.length) return <Empty>Aucun passage d&apos;article repris mot pour mot sur X {scope}. {SINCE_NOTE}</Empty>;
  const focus = found.find((f) => String(f.r.id) === params.news) ?? found[0];
  // Un paragraphe écrit surtout dans une écriture non latine (citation étrangère) n'est pas affiché
  const paras = [...new Set(focus.hits.map((h) => h.para))].filter((pi) => !mostlyNonLatin(focus.paragraphs[pi])).sort((a, b) => a - b);
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="News" className="flex flex-wrap gap-1.5">
        {found.slice(0, 12).map((f) => (
          <Link
            key={f.r.id}
            href={viewHref(base, "passages", { news: f.r.id })}
            aria-current={f === focus ? "true" : undefined}
            className={`inline-flex min-h-9 max-w-xs items-center truncate rounded-full border px-3 text-sm ${f === focus ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"}`}
          >
            <span className="truncate">{title(f.r)}</span>
          </Link>
        ))}
      </nav>
      <TierTitle>{title(focus.r)}</TierTitle>
      <p className="m-0 text-sm text-muted">
        {focus.art.name}, {plural(focus.hits.length, "passage")} repris mot pour mot dans {plural(focus.matched, "post")} X de la news.
      </p>
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-4 text-sm/6 text-body">
        {paras.map((pi) => {
          const p = focus.paragraphs[pi];
          const hs = focus.hits.filter((h) => h.para === pi).sort((a, b) => a.start - b.start);
          const parts: React.ReactNode[] = [];
          let cur = 0;
          hs.forEach((h, k) => {
            if (h.start > cur) parts.push(p.slice(cur, h.start));
            parts.push(
              <mark key={k} className="rounded bg-accent-soft px-0.5 text-accent-fg">
                {p.slice(h.start, h.end)}
              </mark>,
            );
            cur = h.end;
          });
          parts.push(p.slice(cur));
          return (
            <p key={pi} className="m-0">
              {parts}
            </p>
          );
        })}
      </div>
      {focus.art.url && (
        <a href={focus.art.url} target="_blank" rel="noopener noreferrer" className="text-sm text-accent underline decoration-accent/40 underline-offset-4">
          Lire l&apos;article
        </a>
      )}
      <Note>Seuls les paragraphes qui contiennent un passage repris sont montrés (au moins 7 mots identiques d&apos;affilée). {SINCE_NOTE}</Note>
    </div>
  );
}

const AGES = [1, 3, 6, 12, 24] as const;
// 13. Vues à âge égal : les posts comparés au même temps depuis leur publication
export async function AgeEgalView({ supabase, params, base, scope }: ViewProps) {
  const age = AGES.find((a) => params.tri === `h${a}`) ?? 6;
  const since = sinceOf(base);
  const { data, error } = await fetchPaged<{ tweet_id: string; age_h: number; age_min: number; views: number | null }>((from, to) =>
    supabase.from("x_post_snapshots").select("tweet_id, age_h, age_min, views").gte("at", since).order("tweet_id").order("age_h").range(from, to),
    12000,
  );
  if (error) return <Failed />;
  const by = new Map<string, Map<number, number>>();
  const ageMin = new Map<string, number>();
  for (const s of data) {
    if (s.views == null) continue;
    let m = by.get(s.tweet_id);
    if (!m) by.set(s.tweet_id, (m = new Map()));
    m.set(s.age_h, s.views);
    if (s.age_h === age) ageMin.set(s.tweet_id, s.age_min);
  }
  const ids = [...by.keys()].filter((id) => by.get(id)!.has(age));
  if (!ids.length) return <Empty>Aucun post {scope} relevé à {age} h. {SINCE_NOTE}</Empty>;
  const posts = new Map<string, { source_id: number; text: string | null; posted_at: string; article_id: number | null }>();
  for (const part of chunks(ids, 200)) {
    const { data: ps, error: e } = await supabase.from("x_posts").select("tweet_id, source_id, text, posted_at, article_id").in("tweet_id", part);
    if (e) return <Failed />;
    for (const p of (ps ?? []) as { tweet_id: string; source_id: number; text: string | null; posted_at: string; article_id: number | null }[]) posts.set(p.tweet_id, p);
  }
  const { data: srcs, error: eSrc } = await supabase.from("sources").select("id, name, url, lang").eq("kind", "x");
  if (eSrc) return <Failed />;
  const names = new Map(((srcs ?? []) as { id: number; name: string; url: string; lang: string | null }[]).map((s) => [s.id, s]));
  // Post d'un compte étranger : le titre anglais de sa news, jamais le texte d'origine
  const foreignPosts = [...posts.values()].filter((p) => isForeign(p.text, names.get(p.source_id)?.lang));
  const englishOf = await loadEnglishOfArticles(supabase, foreignPosts.map((p) => p.article_id));
  const postShown = (p: { source_id: number; text: string | null; article_id: number | null }) => {
    if (!p.text) return null;
    const shown = shownTitle(p.text, names.get(p.source_id)?.lang, p.article_id != null ? englishOf.get(p.article_id) : null);
    return shown ? { text: shown.lang ? shown.text : shown.text.slice(0, 200), lang: shown.lang } : { text: PENDING, lang: null };
  };
  // Habitude du compte : médiane de ses posts au même âge
  const perAccount = new Map<number, number[]>();
  for (const id of ids) {
    const p = posts.get(id);
    if (!p) continue;
    const l = perAccount.get(p.source_id);
    if (l) l.push(by.get(id)!.get(age)!);
    else perAccount.set(p.source_id, [by.get(id)!.get(age)!]);
  }
  const list = ids
    .map((id) => ({ id, p: posts.get(id), v: by.get(id)! }))
    .filter((x) => x.p)
    .sort((a, b) => b.v.get(age)! - a.v.get(age)!);
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Âge" className="flex flex-wrap gap-1.5">
        {AGES.map((a) => (
          <Link key={a} href={viewHref(base, "age-egal", { tri: `h${a}` })} aria-current={a === age ? "true" : undefined} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${a === age ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"}`}>
            à {a} h
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "post")} {scope} classés par leurs vues {age} h après publication, pour comparer un post du matin et un post du soir à égalité.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 40).map(({ id, p, v }) => {
          const src = names.get(p!.source_id);
          const habit = median(perAccount.get(p!.source_id) ?? []);
          const ratio = habit > 0 && (perAccount.get(p!.source_id)?.length ?? 0) >= 3 ? v.get(age)! / habit : null;
          return (
            <li key={id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-semibold text-fg">{src ? src.name.replace(/^X\s*·\s*/, "") : "Compte X"}</span>
                <span className="tabular-nums text-accent-fg">
                  {fmtViews(v.get(age)!)} vues
                  {ageMin.has(id) ? <span className="text-subtle"> (relevé à {gap(ageMin.get(id)! * 60_000)})</span> : null}
                </span>
              </span>
              <span className="text-sm text-body">
                <TitleText t={postShown(p!)} empty="(texte pas encore relevé)" />
              </span>
              <span className="text-xs tabular-nums text-subtle">
                {AGES.filter((a) => v.has(a))
                  .map((a) => `${a} h : ${fmtViews(v.get(a)!)}`)
                  .join(" · ")}
                {ratio != null ? ` · ${ratio >= 1 ? "×" + ratio.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) : Math.round(ratio * 100) + " %"} de son habitude` : ""}
              </span>
            </li>
          );
        })}
      </ul>
      <Note>Vues relevées à chaque collecte. Pour chaque âge, le classement utilise le dernier relevé fait avant ce seuil (son âge exact est indiqué entre parenthèses). {SINCE_NOTE}</Note>
    </div>
  );
}

// 14. Fil reconstitué : depuis un post, ses suites dans l'ordre (le compte qui se répond à lui-même)
type ThreadPart = { tweet_id: string; conversation_id: string; parent_id: string | null; source_id: number; posted_at: string; text: string | null; views: number | null };
export async function FilXView({ supabase, scope, base }: ViewProps) {
  const since = sinceOf(base);
  // Fils actifs sur la période, puis tous leurs maillons (même ceux d'avant la période)
  const { data: recent, error } = await fetchPaged<{ conversation_id: string }>((from, to) =>
    supabase.from("x_thread_parts").select("conversation_id").gte("posted_at", since).order("posted_at").order("tweet_id").range(from, to),
  );
  if (error) return <Failed />;
  const convIds = [...new Set(recent.map((p) => p.conversation_id))];
  if (!convIds.length) return <Empty>Aucun fil {scope} : les suites apparaissent quand un compte suivi se répond à lui-même. {SINCE_NOTE}</Empty>;
  const convs = new Map<string, ThreadPart[]>();
  for (const part of chunks(convIds, 200)) {
    const { data, error: e } = await supabase.from("x_thread_parts").select("tweet_id, conversation_id, parent_id, source_id, posted_at, text, views").in("conversation_id", part).order("posted_at").order("tweet_id");
    if (e) return <Failed />;
    for (const p of (data ?? []) as ThreadPart[]) {
      const l = convs.get(p.conversation_id);
      if (l) l.push(p);
      else convs.set(p.conversation_id, [p]);
    }
  }
  const roots = new Map<string, { tweet_id: string; source_id: number; posted_at: string; text: string | null; views: number | null }>();
  for (const part of chunks([...convs.keys()], 200)) {
    const { data, error: e } = await supabase.from("x_posts").select("tweet_id, source_id, posted_at, text, views").in("tweet_id", part);
    if (e) return <Failed />;
    for (const r of (data ?? []) as { tweet_id: string; source_id: number; posted_at: string; text: string | null; views: number | null }[]) roots.set(r.tweet_id, r);
  }
  const { data: srcs, error: eSrc } = await supabase.from("sources").select("id, name, url, lang").eq("kind", "x");
  if (eSrc) return <Failed />;
  const names = new Map(((srcs ?? []) as { id: number; name: string; url: string; lang: string | null }[]).map((s) => [s.id, s]));
  // Fils d'un compte en langue étrangère laissés de côté : leurs posts ne s'affichent jamais dans la langue d'origine
  // Chaque post est testé avec son propre compte, racine comprise ; un seul post étranger écarte le fil
  for (const [id, ps] of convs) {
    const all = [...ps, ...(roots.has(id) ? [roots.get(id)!] : [])];
    if (all.some((p) => isForeign(p.text, names.get(p.source_id)?.lang))) convs.delete(id);
  }
  const byTime = (a: { posted_at: string; tweet_id: string }, b: { posted_at: string; tweet_id: string }) => Date.parse(a.posted_at) - Date.parse(b.posted_at) || a.tweet_id.length - b.tweet_id.length || a.tweet_id.localeCompare(b.tweet_id);
  type Node = { tweet_id: string; posted_at: string; text: string | null; views: number | null; depth: number; orphan: boolean };
  // Arbre des réponses : chaque maillon sous son parent (parent_id), en profondeur d'abord, dans l'ordre chronologique
  const ordered = (id: string, ps: ThreadPart[]): Node[] => {
    const root = roots.get(id);
    const known = new Set([...(root ? [id] : []), ...ps.map((p) => p.tweet_id)]);
    const kids = new Map<string, ThreadPart[]>();
    const loose: ThreadPart[] = [];
    for (const p of ps) {
      const parent = p.parent_id && known.has(p.parent_id) && p.parent_id !== p.tweet_id ? p.parent_id : null;
      if (!parent) loose.push(p);
      else {
        const l = kids.get(parent);
        if (l) l.push(p);
        else kids.set(parent, [p]);
      }
    }
    const out: Node[] = [];
    const seen = new Set<string>();
    const walk = (p: ThreadPart, depth: number, orphan: boolean) => {
      if (seen.has(p.tweet_id)) return;
      seen.add(p.tweet_id);
      out.push({ ...p, depth, orphan });
      for (const k of (kids.get(p.tweet_id) ?? []).sort(byTime)) walk(k, depth + 1, false);
    };
    if (root) {
      seen.add(id);
      out.push({ ...root, depth: 0, orphan: false });
      for (const k of (kids.get(id) ?? []).sort(byTime)) walk(k, 1, false);
    }
    // Maillons dont le parent n'a pas été lu : rattachés au niveau 1, signalés
    for (const p of loose.sort(byTime)) walk(p, root ? 1 : 0, p.parent_id !== id || !root);
    return out;
  };
  const list = [...convs.entries()]
    .map(([id, ps]) => ({ id, root: roots.get(id) ?? null, ps, items: ordered(id, ps) }))
    .sort((a, b) => b.items.length - a.items.length || Date.parse(b.ps[b.ps.length - 1].posted_at) - Date.parse(a.ps[a.ps.length - 1].posted_at));
  const Thread = ({ x }: { x: (typeof list)[number] }) => {
    const src = names.get(x.root?.source_id ?? x.ps[0].source_id);
    const handle = src?.url && /^[A-Za-z0-9_]{1,15}$/.test(src.url) ? src.url : null;
    return (
      <li className="rounded-xl border border-line bg-card p-4">
        <p className="m-0 text-sm font-semibold text-fg">
          {src ? src.name.replace(/^X\s*·\s*/, "") : "Compte X"} · {plural(x.items.length, "post")}
          {!x.root ? <span className="font-normal text-subtle"> (début du fil non relevé)</span> : null}
        </p>
        <ol className="m-0 mt-2 flex list-none flex-col gap-2 border-l border-line-strong p-0 pl-3">
          {x.items.map((p, i) => (
            <li key={p.tweet_id} className="text-sm" style={{ marginLeft: `${Math.min(p.depth > 1 ? p.depth - 1 : 0, 4) * 0.75}rem` }}>
              <span className="text-xs text-subtle">
                {i + 1}. {at(p.posted_at)}
                {p.views != null ? ` · ${fmtViews(p.views)} vues` : ""}
                {p.orphan && i > 0 ? " · maillon précédent non relevé" : ""}
              </span>
              <span className="block whitespace-pre-line break-words text-body">{p.text || "(sans texte)"}</span>
              {handle && (
                <a href={`https://x.com/${handle}/status/${p.tweet_id}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent underline decoration-accent/40 underline-offset-4">
                  Voir sur X
                </a>
              )}
            </li>
          ))}
        </ol>
      </li>
    );
  };
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {plural(list.length, "fil")} {scope}, reconstitués avec les posts déjà lus par la collecte (aucune lecture de plus sur X) : il peut manquer des maillons. Les fils en langue étrangère sont laissés de côté.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">{list.slice(0, 20).map((x) => <Thread key={x.id} x={x} />)}</ul>
      <Note>{SINCE_NOTE}</Note>
    </div>
  );
}

// ───────────── Papiers ─────────────

// 15. Auteurs des papiers : pour chaque papier repris, ses auteurs principaux et leurs autres travaux de la semaine
export async function AuteursView({ supabase, scope, base }: ViewProps) {
  const since = sinceOf(base);
  const week = new Date(Date.now() - 7 * 86400_000).toISOString();
  const { data, error } = await fetchPaged<{ id: number; cluster_id: number; title: string; url: string | null; authors: string[]; first_seen_at: string }>((from, to) =>
    supabase.from("articles").select("id, cluster_id, title, url, authors, first_seen_at").not("authors", "is", null).gte("first_seen_at", week).order("first_seen_at", { ascending: false }).order("id", { ascending: false }).range(from, to),
  );
  if (error) return <Failed />;
  if (!data.length) return <Empty>Aucun papier avec ses auteurs cette semaine. Ils sont relevés depuis le 29 novembre, à la collecte de Hugging Face.</Empty>;
  const norm = (n: string) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const papersOf = new Map<string, typeof data>();
  for (const p of data)
    for (const a of new Set(p.authors.map(norm))) {
      const l = papersOf.get(a);
      if (l) l.push(p);
      else papersOf.set(a, [p]);
    }
  const inPeriod = data.filter((p) => p.first_seen_at >= since);
  if (!inPeriod.length) return <Empty>Aucun papier {scope}. Élargis la période.</Empty>;
  const prolific = [...papersOf.entries()].filter(([, ps]) => ps.length >= 2).sort((a, b) => b[1].length - a[1].length);
  const display = (p: (typeof data)[number]) => {
    const a = p.authors;
    return a.length <= 4 ? a.join(", ") : `${a.slice(0, 3).join(", ")} … ${a[a.length - 1]} (${a.length} auteurs)`;
  };
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {plural(inPeriod.length, "papier")} {scope}. Les auteurs qui signent d&apos;autres papiers collectés ces 7 derniers jours sont signalés.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {inPeriod.slice(0, 50).map((p) => {
          const others = [...new Set(p.authors.map(norm))].flatMap((a) => (papersOf.get(a) ?? []).filter((q) => q.id !== p.id).map((q) => ({ a, q })));
          const otherPapers = [...new Map(others.map((o) => [o.q.id, o.q])).values()];
          return (
            <li key={p.id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
              <Link href={loupe(base, p.cluster_id)} className="text-body hover:text-fg">
                {p.title}
              </Link>
              <span className="text-xs text-muted">{display(p)}</span>
              {otherPapers.length > 0 && (
                <span className="text-xs text-accent-fg">
                  Aussi ces 7 derniers jours : {otherPapers.slice(0, 3).map((q) => q.title.slice(0, 80)).join(" · ")}
                  {otherPapers.length > 3 ? ` et ${otherPapers.length - 3} autres` : ""}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {prolific.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 font-sans text-base font-semibold">Les plus présents ces 7 derniers jours</h2>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted">
            {prolific.slice(0, 12).map(([a, ps]) => {
              const name = ps[0].authors.find((x) => norm(x) === a) ?? a;
              return (
                <li key={a}>
                  <span className="text-fg">{name}</span> : {plural(ps.length, "papier")}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <Note>Auteurs lus dans la fiche Hugging Face du papier, dans l&apos;ordre de signature.</Note>
    </div>
  );
}
