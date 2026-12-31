// Un « fetcher » par type de source. Chacun renvoie une liste d'items bruts.
import Parser from "rss-parser";
import { UA, getJson, safeFetch } from "./http";
import { normalizeUrl, stripHtml } from "./text";
import { fetchXPosts, type XPost } from "./x";
import { resolveLinks } from "./shortlinks";

export type Source = {
  id: number;
  name: string;
  kind: "rss" | "arxiv" | "hn" | "reddit" | "github" | "hf_models" | "hf_papers" | "x";
  url: string;
  config: Record<string, unknown>;
  reliability: number;
  default_category: string | null;
  needs_ai_filter: boolean;
  lang?: string | null;
};

export type RawItem = {
  url: string;
  title: string;
  excerpt?: string | null;
  /** Contenu HTML complet donné par le flux (content:encoded), s'il existe */
  content_html?: string | null;
  author?: string | null;
  published_at?: string | null;
  points?: number;
  comments?: number;
  discussion_url?: string | null;
  /** Agrégateur (Google News) : le vrai média de l'article, pour ne pas le compter comme une rédaction de plus */
  origin_host?: string | null;
  origin_name?: string | null;
  /** false = ne jamais regrouper par similarité de titre (titres générés) */
  fuzzy?: boolean;
  /** Post X : compteurs bruts et liens cités (pour rattacher le post à la news qu'il partage) */
  x?: XPost;
  /** Papiers Hugging Face : auteurs, dans l'ordre */
  authors?: string[] | null;
};

/** Ce que le flux a publié face à ce qui est gardé (trous de collecte) ; oldest : article daté le plus ancien du flux */
export type FeedStats = { raw: number; too_old: number; over_max: number; oldest: string | null };

export type FetchContext = {
  /** Renvoie les url_norm déjà connues parmi celles données. */
  known: (norms: string[]) => Promise<Set<string>>;
};

export type FetchOutcome = {
  items: RawItem[];
  notModified?: boolean;
  etag?: string | null;
  lastModified?: string | null;
  stats?: FeedStats;
};

export type SourceWithCache = Source & { etag: string | null; last_modified: string | null };

// Google News donne le vrai média de chaque article dans <source url="https://media.fr">Média</source>
// keepArray : sans lui, rss-parser ne garde que le texte et perd l'attribut url
const parser = new Parser<Record<string, unknown>, Record<string, unknown>>({
  customFields: { item: [["source", "source", { keepArray: true }]] },
});

/** Agrégateur : le média d'origine d'un item (site et nom), et le titre sans « - Média » à la fin */
export function aggregatorOrigin(link: string, title: string, source: unknown): { title: string; origin_host: string | null; origin_name: string | null } {
  const none = { title, origin_host: null, origin_name: null };
  let host: string;
  try {
    host = new URL(link).hostname.toLowerCase();
  } catch {
    return none;
  }
  if (host !== "news.google.com") return none;
  const s = (Array.isArray(source) ? source[0] : source) as { _?: unknown; $?: { url?: unknown } } | string | undefined;
  const name = (typeof s === "string" ? s : typeof s?._ === "string" ? s._ : "").trim() || null;
  let originHost: string | null = null;
  try {
    const u = typeof s === "object" && typeof s?.$?.url === "string" ? s.$.url : null;
    if (u) originHost = new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    originHost = null;
  }
  // Repli : le nom du média à la fin du titre (« Titre - Journal du Geek »)
  const suffix = title.match(/\s+-\s+([^-]{2,80})$/)?.[1]?.trim() ?? null;
  const originName = name ?? suffix;
  if (!originHost && !originName) return none;
  const cleanTitle = originName && title.endsWith(` - ${originName}`) ? title.slice(0, -(originName.length + 3)).trim() : title;
  return { title: cleanTitle || title, origin_host: originHost ?? `nom:${originName!.toLowerCase()}`, origin_name: originName };
}

/** Google News liste aussi les pages de rubrique d'un site (« Artificial Intelligence – Page 49 ») : pas des articles.
 *  Tiret demi-cadratin seulement : « Test … - Page 2 » est un vrai article en plusieurs pages. */
export function isSectionPage(o: { title: string; origin_host: string | null }): boolean {
  return o.origin_host !== null && /\s–\s*Page \d+$/.test(o.title);
}

/** Analyse un flux ; en cas de XML mal formé (« & » non échappé), on corrige puis on réessaie. */
async function parseFeed(xml: string) {
  try {
    return await parser.parseString(xml);
  } catch {
    const fixed = xml.replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#[0-9]+|#x[0-9a-fA-F]+);)/g, "&amp;");
    return await parser.parseString(fixed);
  }
}

function iso(d: string | number | undefined | null): string | null {
  if (d === undefined || d === null || d === "") return null;
  const date = typeof d === "number" ? new Date(d * 1000) : new Date(d);
  return isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Fuseau des flux qui datent sans fuseau (« 2026-11-30 15:40:18 ») : la date est l'heure locale du média,
 * pas l'heure UTC. Sans correction, les médias coréens arrivaient avec 9 h d'avance (« 22 h » à 18 h).
 * config.tz (en heures, ex. 9) l'emporte sur la langue de la source.
 */
const LANG_TZ: Record<string, number> = { ko: 9, ja: 9, zh: 8, "zh-tw": 8, "zh-cn": 8, "zh-hk": 8 };
const HAS_ZONE = /(?:Z|[+-]\d{2}:?\d{2}|\b(?:GMT|UTC|UT|[A-Z]{3,4}))\s*$/i;
const FUTURE_SLACK = 10 * 60_000;
export function sourceTz(src: Pick<Source, "config"> & { lang?: string | null }): number | null {
  const c = Number(src.config?.tz);
  if (src.config?.tz != null && Number.isFinite(c)) return c;
  return src.lang ? (LANG_TZ[src.lang.toLowerCase()] ?? null) : null;
}
/** Date d'un item de flux, ramenée en UTC ; jamais dans le futur (au pire : maintenant). */
export function feedDate(raw: string | undefined | null, tzHours: number | null, now = Date.now()): string | null {
  if (!raw) return null;
  let ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  const shift = (tzHours ?? 0) * 3600_000;
  if (shift && !HAS_ZONE.test(raw.trim())) ms -= shift;
  // Fuseau annoncé mais faux (heure locale marquée UTC) : une date future le trahit
  else if (shift > 0 && ms > now + FUTURE_SLACK && ms - shift <= now + FUTURE_SLACK) ms -= shift;
  return new Date(Math.min(ms, now)).toISOString();
}

/** Au-delà, un article est ignoré : il ne sert plus ni au fil, ni à mesurer la reprise d'un sujet. */
const MAX_AGE_HOURS = 72;
function recentEnough(published: string | null | undefined): boolean {
  if (!published) return true;
  return Date.now() - new Date(published).getTime() < MAX_AGE_HOURS * 3600_000;
}

/**
 * Sources dont la date ne dit rien de la fraîcheur : date de création du modèle ou du dépôt,
 * date de dépôt arXiv (souvent plusieurs jours avant l'annonce). On compte à partir de la
 * première détection par la collecte (entrée en tendance, annonce arXiv).
 */
const DATE_FROM_DETECTION = new Set<Source["kind"]>(["github", "hf_models", "arxiv"]);

async function fetchRss(src: SourceWithCache): Promise<FetchOutcome> {
  const headers: Record<string, string> = { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" };
  if (src.etag) headers["If-None-Match"] = src.etag;
  if (src.last_modified) headers["If-Modified-Since"] = src.last_modified;
  const res = await safeFetch(src.url, { headers });
  if (res.status === 304) return { items: [], notModified: true, etag: src.etag, lastModified: src.last_modified };
  const feed = await parseFeed(res.text);
  const tz = sourceTz(src);
  const all = feed.items
    .filter((it) => it.link && it.title)
    .map((it) => ({
      url: it.link!,
      ...aggregatorOrigin(it.link!, it.title!.trim(), it.source),
      excerpt: stripHtml(it.contentSnippet || it.summary || it.content),
      content_html: ((it as Record<string, unknown>)["content:encoded"] as string | undefined) || it.content || null,
      author: (it.creator as string | undefined) || (it.author as string | undefined) || null,
      published_at: feedDate(it.pubDate || it.isoDate, tz),
    }))
    .filter((it) => !isSectionPage(it));
  const recent = all.filter((it) => recentEnough(it.published_at));
  const items = recent.slice(0, Number(src.config.max ?? 30));
  const dates = all.map((it) => (it.published_at ? Date.parse(it.published_at) : NaN)).filter(Number.isFinite);
  const stats: FeedStats = {
    raw: all.length,
    too_old: all.length - recent.length,
    over_max: recent.length - items.length,
    oldest: dates.length ? new Date(Math.min(...dates)).toISOString() : null,
  };
  return { items, etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified"), stats };
}

/** arXiv : pages de 50, jusqu'au premier papier déjà connu (ou la limite `max`). */
async function fetchArxiv(src: Source, ctx: FetchContext): Promise<RawItem[]> {
  const max = Math.min(Number(src.config.max ?? 100), 300);
  const out: RawItem[] = [];
  for (let start = 0; start < max; start += 50) {
    const size = Math.min(50, max - start);
    const url =
      `https://export.arxiv.org/api/query?search_query=cat:${encodeURIComponent(src.url)}` +
      `&sortBy=submittedDate&sortOrder=descending&start=${start}&max_results=${size}`;
    const feed = await parser.parseString((await safeFetch(url)).text);
    const page = feed.items
      .filter((it) => it.link && it.title)
      .map((it) => ({
        url: it.link!,
        title: it.title!.replace(/\s+/g, " ").trim(),
        excerpt: stripHtml(it.summary || it.contentSnippet || it.content),
        author: (it.author as string | undefined) || null,
        published_at: iso(it.isoDate || it.pubDate),
      }));
    out.push(...page);
    if (page.length < size) break;
    const known = await ctx.known(page.map((p) => normalizeUrl(p.url)));
    if (known.size > 0) break; // on a rejoint ce qui est déjà en base
  }
  return out;
}

type HnHit = {
  objectID: string;
  title: string;
  url: string | null;
  author: string;
  points: number;
  num_comments: number;
  created_at_i: number;
};

async function fetchHn(src: Source): Promise<RawItem[]> {
  let url: string;
  if (src.url === "front_page") {
    url = "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=60";
  } else {
    const min = Number(src.config.min_points ?? 50);
    const since = Math.floor(Date.now() / 1000) - 2 * 86400;
    url =
      `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=200` +
      `&numericFilters=points>${min},created_at_i>${since}`;
  }
  const data = await getJson<{ hits: HnHit[] }>(url);
  return data.hits.map((h) => ({
    url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
    title: h.title,
    author: h.author,
    points: h.points ?? 0,
    comments: h.num_comments ?? 0,
    published_at: iso(h.created_at_i),
    discussion_url: `https://news.ycombinator.com/item?id=${h.objectID}`,
  }));
}

type RedditListing = {
  data: {
    children: {
      data: {
        title: string;
        url: string;
        permalink: string;
        author: string;
        score: number;
        num_comments: number;
        created_utc: number;
        selftext?: string;
        stickied: boolean;
        is_self: boolean;
      };
    }[];
  };
};

// Accès officiel Reddit (OAuth « application only ») : Reddit bloque les accès anonymes.
let redditToken: { value: string; expires: number } | null = null;

async function getRedditToken(): Promise<string> {
  if (redditToken && redditToken.expires > Date.now() + 60_000) return redditToken.value;
  const id = process.env.REDDIT_CLIENT_ID;
  const secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) throw new Error("REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET manquants");
  const res = await safeFetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: {
      "User-Agent": UA,
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const json = JSON.parse(res.text) as { access_token?: string; expires_in?: number; error?: string };
  if (!json.access_token) throw new Error(`Reddit OAuth refusé : ${json.error ?? "réponse inattendue"}`);
  redditToken = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return redditToken.value;
}

async function fetchReddit(src: Source): Promise<RawItem[]> {
  const token = await getRedditToken();
  const data = await getJson<RedditListing>(
    `https://oauth.reddit.com/r/${encodeURIComponent(src.url)}/top?t=day&limit=30&raw_json=1`,
    { Authorization: `Bearer ${token}` },
  );
  return data.data.children
    .map((c) => c.data)
    .filter((p) => !p.stickied)
    .map((p) => {
      const discussion = `https://www.reddit.com${p.permalink}`;
      return {
        url: p.is_self ? discussion : p.url,
        title: p.title,
        excerpt: stripHtml(p.selftext, 400),
        author: p.author,
        points: Math.max(0, p.score ?? 0),
        comments: p.num_comments ?? 0,
        published_at: iso(p.created_utc),
        discussion_url: discussion,
      };
    });
}

type GhSearch = {
  items: {
    html_url: string;
    full_name: string;
    description: string | null;
    stargazers_count: number;
    forks_count: number;
    created_at: string;
    owner: { login: string };
  }[];
};

async function fetchGithub(src: Source): Promise<RawItem[]> {
  const since = new Date(Date.now() - 14 * 86400_000).toISOString().slice(0, 10);
  const q = encodeURIComponent(`topic:${src.url} created:>${since} stars:>30`);
  const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const data = await getJson<GhSearch>(
    `https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=15`,
    headers,
  );
  return data.items.map((r) => ({
    url: r.html_url,
    title: r.description ? `${r.full_name} : ${r.description}` : r.full_name,
    excerpt: r.description,
    author: r.owner.login,
    points: r.stargazers_count,
    comments: r.forks_count,
    published_at: iso(r.created_at),
    fuzzy: false,
  }));
}

type HfModel = {
  id: string;
  likes?: number;
  downloads?: number;
  trendingScore?: number;
  createdAt?: string;
  pipeline_tag?: string;
};

async function fetchHfModels(src: Source): Promise<RawItem[]> {
  const limit = Number(src.config.limit ?? 20);
  const data = await getJson<HfModel[]>(
    `https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=${limit}`,
  );
  return data.map((m) => ({
    url: `https://huggingface.co/${m.id}`,
    title: `Modèle ${m.id}${m.pipeline_tag ? ` (${m.pipeline_tag})` : ""} en tendance sur Hugging Face`,
    excerpt: `${m.likes ?? 0} likes, ${m.downloads ?? 0} téléchargements.`,
    author: m.id.split("/")[0],
    points: m.likes ?? 0,
    comments: 0,
    published_at: iso(m.createdAt),
    fuzzy: false,
  }));
}

type HfPaper = {
  paper: { id: string; title: string; summary?: string; upvotes?: number; publishedAt?: string; authors?: { name?: string }[] };
  numComments?: number;
  publishedAt?: string;
};

async function fetchHfPapers(): Promise<RawItem[]> {
  const data = await getJson<HfPaper[]>("https://huggingface.co/api/daily_papers?limit=50");
  return data.map((p) => ({
    // On pointe vers arXiv pour fusionner avec la source arXiv quand c'est le même papier
    url: `https://arxiv.org/abs/${p.paper.id}`,
    title: p.paper.title.replace(/\s+/g, " ").trim(),
    excerpt: stripHtml(p.paper.summary, 600),
    points: p.paper.upvotes ?? 0,
    comments: p.numComments ?? 0,
    published_at: iso(p.publishedAt || p.paper.publishedAt),
    discussion_url: `https://huggingface.co/papers/${p.paper.id}`,
    authors: (p.paper.authors ?? []).map((a) => a?.name?.replace(/\s+/g, " ").trim() ?? "").filter(Boolean).slice(0, 20),
  }));
}

/**
 * X : un post = un article, titré par son texte ; le score de popularité est calculé par la collecte.
 * L'identifiant X du compte est gardé dans la colonne etag de la source (inutilisée pour X) : une requête de moins par compte.
 */
async function fetchX(src: SourceWithCache): Promise<FetchOutcome> {
  const { posts, userId } = await fetchXPosts(src.url, src.etag);
  // Liens courts (ft.trib.al, spr.ly, thein.fo, t.co…) suivis jusqu'à l'article ; les autres liens sans aucun appel
  // (posts de moins de 72 h seulement : les plus vieux sont écartés juste après)
  for (const p of posts) {
    if (!recentEnough(p.posted_at)) continue;
    p.links = await resolveLinks(p.links);
    p.quoted_links = await resolveLinks(p.quoted_links);
  }
  const items = posts.map((p) => {
    const flat = p.text.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
    return {
      url: p.url,
      title: `@${p.handle} : ${flat.slice(0, 200) || "(post sans texte)"}`,
      excerpt: p.text.slice(0, 1000),
      author: `@${p.handle}`,
      published_at: p.posted_at,
      points: 0,
      comments: p.replies,
      discussion_url: p.url,
      x: p,
    };
  });
  return { items, etag: userId || src.etag, lastModified: null };
}

const isHttp = (u: string | null | undefined) => !!u && /^https?:\/\//i.test(u);

function clean(items: RawItem[]): RawItem[] {
  return items
    .filter((it) => isHttp(it.url) && it.title?.trim())
    .map((it) => ({
      ...it,
      points: Math.max(0, Math.floor(Number(it.points) || 0)),
      comments: Math.max(0, Math.floor(Number(it.comments) || 0)),
      discussion_url: isHttp(it.discussion_url) ? it.discussion_url : null,
    }));
}

export async function fetchSource(src: SourceWithCache, ctx: FetchContext): Promise<FetchOutcome> {
  let out: FetchOutcome;
  switch (src.kind) {
    case "rss":
      out = await fetchRss(src);
      break;
    case "arxiv":
      out = { items: await fetchArxiv(src, ctx) };
      break;
    case "hn":
      out = { items: await fetchHn(src) };
      break;
    case "reddit":
      out = { items: await fetchReddit(src) };
      break;
    case "github":
      out = { items: await fetchGithub(src) };
      break;
    case "hf_models":
      out = { items: await fetchHfModels(src) };
      break;
    case "hf_papers":
      out = { items: await fetchHfPapers() };
      break;
    case "x":
      out = await fetchX(src);
      break;
    default:
      throw new Error(`type de source inconnu : ${(src as Source).kind}`);
  }
  let items = clean(out.items);
  const before = items.length;
  if (DATE_FROM_DETECTION.has(src.kind)) items = items.map((it) => ({ ...it, published_at: null }));
  else items = items.filter((it) => recentEnough(it.published_at));
  const stats: FeedStats = out.stats ?? { raw: before, too_old: before - items.length, over_max: 0, oldest: null };
  return { ...out, items, stats };
}
