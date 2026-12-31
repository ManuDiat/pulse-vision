// Lecture des posts récents d'un compte X, sans l'API officielle (payante).
// Uniquement avec le compte X connecté (@pulsevisionX, secret X_COMPTE_1 au format « auth_token;ct0 ») :
// la page de chaque compte, du plus récent au plus ancien, une requête à la fois avec des pauses.
// FxTwitter et la lecture sans connexion ont été retirés le 2026-11-27 : sans connexion, X sert souvent
// un « best of » de vieux posts et rate les récents (mesuré : 15 posts récents ratés sur 33).
import { safeFetch, plainError } from "./http";

export type XPost = {
  id: string;
  handle: string;
  url: string;
  text: string;
  posted_at: string;
  views: number | null;
  likes: number;
  reposts: number;
  quotes: number;
  replies: number;
  bookmarks: number;
  /** Liens externes cités dans le post (articles, dépôts…) ; liens courts résolus ensuite (lib/shortlinks) */
  links: string[];
  /** Liens externes du post cité (provenance « quoted »), gardés à part */
  quoted_links: string[];
  method: "compte";
  /** Fil auquel appartient le post (son propre identifiant s'il le commence) */
  conversation_id?: string | null;
};

/** Suite de fil : un compte qui se répond à lui-même, vue dans une page déjà lue */
export type XThreadPart = { id: string; handle: string; conversation_id: string; parent_id: string | null; posted_at: string; text: string; views: number | null; likes: number };
const threadParts = new Map<string, XThreadPart>();
/** Suites de fil rencontrées pendant ce passage (aucune requête de plus : elles viennent des pages lues pour les posts) */
export const xThreadParts = (): XThreadPart[] => [...threadParts.values()];

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : Number(v) > 0 ? Math.floor(Number(v)) : 0);

/**
 * Garde les liens vers l'extérieur de X (pas les médias ni les profils). Les t.co restés tels quels
 * sont gardés : la résolution des liens courts (lib/shortlinks) les suit, puis retire ceux qui mènent à X.
 */
export function externalLinks(urls: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    if (!u || !/^https?:\/\//i.test(u)) continue;
    let host: string;
    try {
      host = new URL(u).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (/(^|\.)(x\.com|twitter\.com|twimg\.com)$/i.test(host)) continue;
    out.add(u);
  }
  return [...out];
}

// ───────────────────────── Lecture avec le compte X connecté ─────────────────────────

// Jeton public de l'application web de X (le même pour tous ; la session vient des cookies du compte)
const WEB_BEARER =
  "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
// Identifiants des requêtes internes, repris de la bibliothèque libre twscrape qui les tient à jour ;
// valeurs de secours relevées le 2026-11-27
const FALLBACK_QIDS: Record<string, string> = {
  UserByScreenName: "AMIBMjtxEEATh4z8V9GtRg",
  UserTweets: "D6z-FJI2pKuwEeYYxVIGbg",
  Following: "eDqlbOS46zda8jDT8dEQ_Q",
  HomeLatestTimeline: "IVA5BUbeYPTrpYekQH7jiA",
};
const FEATURES = Object.fromEntries(
  [
    "responsive_web_graphql_exclude_directive_enabled", "verified_phone_label_enabled",
    "creator_subscriptions_tweet_preview_api_enabled", "responsive_web_graphql_timeline_navigation_enabled",
    "responsive_web_graphql_skip_user_profile_image_extensions_enabled", "c9s_tweet_anatomy_moderator_badge_enabled",
    "responsive_web_edit_tweet_api_enabled", "graphql_is_translatable_rweb_tweet_is_translatable_enabled",
    "view_counts_everywhere_api_enabled", "longform_notetweets_consumption_enabled",
    "responsive_web_twitter_article_tweet_consumption_enabled", "freedom_of_speech_not_reach_fetch_enabled",
    "standardized_nudges_misinfo", "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled",
    "longform_notetweets_rich_text_read_enabled", "longform_notetweets_inline_media_enabled",
    "responsive_web_enhance_cards_enabled", "hidden_profile_subscriptions_enabled",
    "subscriptions_verification_info_is_identity_verified_enabled", "subscriptions_verification_info_verified_since_enabled",
    "highlights_tweets_tab_ui_enabled", "communities_web_enable_tweet_community_results_fetch", "articles_preview_enabled",
    "creator_subscriptions_quote_tweet_preview_enabled", "rweb_tipjar_consumption_enabled",
    "premium_content_api_read_enabled", "profile_label_improvements_pcf_label_in_post_enabled",
    "responsive_web_grok_analyze_post_followups_enabled", "responsive_web_grok_share_attachment_enabled",
    "responsive_web_jetfuel_frame", "responsive_web_grok_image_annotation_enabled",
    "responsive_web_grok_analysis_button_from_backend", "responsive_web_grok_analyze_button_fetch_trends_enabled",
    "responsive_web_grok_show_grok_translated_post", "responsive_web_grok_community_note_auto_translation_is_enabled",
    "payments_enabled", "rweb_xchat_enabled", "responsive_web_profile_redirect_enabled",
    "responsive_web_grok_imagine_annotation_enabled",
  ].map((k) => [k, true]),
);

let qids: Record<string, string> | null = null;
async function queryIds(): Promise<Record<string, string>> {
  if (qids) return qids;
  qids = { ...FALLBACK_QIDS };
  try {
    const r = await safeFetch("https://raw.githubusercontent.com/vladkens/twscrape/main/twscrape/api.py");
    for (const [, name, id] of r.text.matchAll(/OP_(\w+)\s*=\s*"([A-Za-z0-9_-]+)\/\w+"/g)) qids[name] = id;
  } catch {
    // on garde les valeurs de secours
  }
  // Le fil « Abonnements » n'est pas dans twscrape : identifiant et options repris de la documentation
  // libre TwitterInternalAPIDocument (tenue à jour à partir du site de X)
  try {
    const r = await safeFetch("https://raw.githubusercontent.com/fa0311/TwitterInternalAPIDocument/master/docs/json/API.json");
    const h = (JSON.parse(r.text) as { graphql?: Record<string, { queryId?: string; features?: Record<string, boolean> }> }).graphql?.HomeLatestTimeline;
    if (h?.queryId) qids.HomeLatestTimeline = h.queryId;
    if (h?.features) homeFeatures = h.features;
  } catch {
    // valeurs de secours
  }
  return qids;
}
let homeFeatures: Record<string, boolean> | null = null;
type Account = { label: string; token: string; ct0: string; uses: number; paused: string | null };

// Un seul compte pour l'instant (@pulsevisionX, secret X_COMPTE_1) ; X_COMPTE_2..3 servent de relève s'ils existent
const accounts: Account[] = [1, 2, 3].flatMap((i) => {
  const [token, ct0] = (process.env[`X_COMPTE_${i}`] ?? "").split(";").map((x) => x.trim());
  return token && ct0 ? [{ label: `compte ${i}`, token, ct0, uses: 0, paused: null }] : [];
});

/** État des comptes pour le journal de collecte et la page Réglages */
export function xAccountsReport() {
  return accounts.map((a) => ({ compte: a.label, lectures: a.uses, pause: a.paused }));
}

/** Plus aucun compte disponible pour ce passage (limite de X atteinte, jeton refusé…) */
export const xReadsPaused = () => accounts.length > 0 && accounts.every((a) => a.paused);

// Une requête à la fois vers X, comme quelqu'un qui passe d'une page à l'autre. X limite chaque compte
// à environ 50 lectures de fil par quart d'heure (refus HTTP 429 mesuré le 2026-11-27 après ~55 lectures
// en 6 min) : on espace donc les lectures de fil de 19 s (≈ 47 par quart d'heure), les autres requêtes de 8 s.
const GAP_MS: Record<string, number> = { UserTweets: 19_000 };
const DEFAULT_GAP_MS = 8_000;
let queue: Promise<unknown> = Promise.resolve();
function paced<T>(name: string, acc: Account, fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    // Compte refusé pendant l'attente dans la file : la requête ne part pas
    if (acc.paused) throw new Error(`lecture X suspendue pour ce passage : ${acc.paused}`);
    try {
      return await fn();
    } finally {
      await new Promise((r) => setTimeout(r, (GAP_MS[name] ?? DEFAULT_GAP_MS) * (0.95 + Math.random() * 0.1)));
    }
  });
  queue = run.catch(() => {});
  return run;
}

const REFUSAL = /HTTP (401|403|429)|^X :/;
/** Met le compte en pause pour le reste du passage si l'erreur est un refus de X (le premier refus est gardé) */
function pauseOnRefusal(acc: Account, e: unknown) {
  const msg = (e instanceof Error ? e.message : String(e)).slice(0, 200);
  if (acc.paused || !REFUSAL.test(msg)) return;
  acc.paused = msg;
  console.warn(`X ${acc.label} mis en pause pour ce passage : ${msg}`);
}

function authHeaders(acc: Account): Record<string, string> {
  return {
    Authorization: `Bearer ${WEB_BEARER}`,
    Cookie: `auth_token=${acc.token}; ct0=${acc.ct0}`,
    "x-csrf-token": acc.ct0,
    "x-twitter-auth-type": "OAuth2Session",
    "x-twitter-active-user": "yes",
    "User-Agent": BROWSER_UA,
  };
}

async function gql<T>(name: string, variables: Record<string, unknown>, acc: Account): Promise<T> {
  const ids = await queryIds();
  const features = name === "HomeLatestTimeline" && homeFeatures ? homeFeatures : FEATURES;
  const qs = new URLSearchParams({ variables: JSON.stringify(variables), features: JSON.stringify(features) });
  return paced(name, acc, async () => {
    acc.uses++;
    // Pas de nouvel essai sur un refus de X : on s'arrête au premier « trop de demandes »
    const r = await safeFetch(`https://api.x.com/graphql/${ids[name]}/${name}?${qs}`, {
      headers: { ...authHeaders(acc), Referer: "https://x.com/" },
      retries: 0,
      reason: true,
    }).catch((e) => {
      // Pause posée ici, avant la requête suivante de la file (plusieurs lectures attendent en parallèle)
      pauseOnRefusal(acc, e);
      throw e;
    });
    const t = JSON.parse(r.text) as T;
    try {
      xErr(t as Parameters<typeof xErr>[0]);
    } catch (e) {
      // Refus écrit dans une réponse 200 : jamais pris pour un compte introuvable ou une liste vide
      pauseOnRefusal(acc, e);
      throw e;
    }
    return t;
  });
}

export type GqlTweet = {
  __typename?: string;
  rest_id?: string;
  tweet?: GqlTweet;
  views?: { count?: string };
  core?: { user_results?: { result?: { legacy?: { screen_name?: string }; core?: { screen_name?: string } } } };
  note_tweet?: { note_tweet_results?: { result?: { text?: string; entity_set?: { urls?: { expanded_url?: string }[] } } } };
  quoted_status_result?: { result?: GqlTweet };
  legacy?: {
    full_text?: string;
    created_at?: string;
    favorite_count?: number;
    retweet_count?: number;
    quote_count?: number;
    reply_count?: number;
    bookmark_count?: number;
    in_reply_to_status_id_str?: string;
    in_reply_to_user_id_str?: string;
    user_id_str?: string;
    conversation_id_str?: string;
    retweeted_status_result?: unknown;
    entities?: { urls?: { expanded_url?: string }[] };
  };
};

/** Parcourt la réponse et rassemble les posts du fil (hors posts cités, dans les sous-objets) */
function collectTweets(node: unknown, out: GqlTweet[]) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const x of node) collectTweets(x, out);
    return;
  }
  const o = node as Record<string, unknown>;
  const tr = o.tweet_results as { result?: GqlTweet } | undefined;
  if (tr?.result) {
    out.push(tr.result.__typename === "TweetWithVisibilityResults" && tr.result.tweet ? tr.result.tweet : tr.result);
    return; // ne pas descendre dans le post (cités, reposts)
  }
  for (const v of Object.values(o)) collectTweets(v, out);
}


/** Identifiant X d'un compte (une requête), gardé ensuite dans la source pour ne plus le redemander */
async function userId(handle: string, acc: Account): Promise<string | "absent"> {
  const u = await gql<{ data?: { user?: { result?: { rest_id?: string; __typename?: string } } }; errors?: { code?: number; message?: string }[] }>(
    "UserByScreenName",
    { screen_name: handle },
    acc,
  );
  const res = u.data?.user?.result;
  if (u.data && (!u.data.user || res?.__typename === "UserUnavailable")) return "absent";
  if (!res?.rest_id) throw new Error(`X : ${plainError(u.errors?.[0]?.code, u.errors?.[0]?.message ?? "réponse inattendue")}`);
  return res.rest_id;
}

/** Liens d'un post : ceux du texte court et ceux d'un post long (note_tweet), absents de legacy */
const tweetUrls = (tw: GqlTweet | undefined) =>
  [...(tw?.legacy?.entities?.urls ?? []), ...(tw?.note_tweet?.note_tweet_results?.result?.entity_set?.urls ?? [])].map((x) => x.expanded_url);

/** Post cité, déballé (X l'enveloppe parfois dans TweetWithVisibilityResults) */
const quotedOf = (tw: GqlTweet): GqlTweet | undefined => {
  const q = tw.quoted_status_result?.result;
  return q?.__typename === "TweetWithVisibilityResults" && q.tweet ? q.tweet : q;
};

/** Post original (ni repost ni réponse) tiré d'une réponse de X, ou null. Exporté pour les tests. */
export function toPost(tw: GqlTweet): XPost | null {
  const l = tw.legacy;
  const author = tw.core?.user_results?.result?.legacy?.screen_name ?? tw.core?.user_results?.result?.core?.screen_name ?? "";
  if (!tw.rest_id || !l?.created_at || !author) return null;
  if (l.retweeted_status_result) return null;
  const d = new Date(l.created_at);
  if (isNaN(d.getTime())) return null;
  const text = (tw.note_tweet?.note_tweet_results?.result?.text ?? l.full_text ?? "").replace(/\s*https:\/\/t\.co\/\w+\s*$/g, "").trim();
  const idOk = (v: string | undefined) => (v && /^\d{1,25}$/.test(v) ? v : null);
  if (l.in_reply_to_status_id_str) {
    // Réponse : pas un post de plus, mais une suite de fil gardée à part quand le compte se répond à lui-même
    const conv = idOk(l.conversation_id_str);
    if (conv && l.user_id_str && l.in_reply_to_user_id_str === l.user_id_str && /^\d{1,25}$/.test(tw.rest_id)) {
      threadParts.set(tw.rest_id, {
        id: tw.rest_id,
        handle: author,
        conversation_id: conv,
        parent_id: idOk(l.in_reply_to_status_id_str),
        posted_at: d.toISOString(),
        text,
        views: tw.views?.count ? n(Number(tw.views.count)) : null,
        likes: n(l.favorite_count),
      });
    }
    return null;
  }
  return {
    id: tw.rest_id,
    handle: author,
    url: `https://x.com/${author}/status/${tw.rest_id}`,
    text,
    posted_at: d.toISOString(),
    views: tw.views?.count ? n(Number(tw.views.count)) : null,
    likes: n(l.favorite_count),
    reposts: n(l.retweet_count),
    quotes: n(l.quote_count),
    replies: n(l.reply_count),
    bookmarks: n(l.bookmark_count),
    links: externalLinks(tweetUrls(tw)),
    quoted_links: externalLinks(tweetUrls(quotedOf(tw))),
    method: "compte",
    conversation_id: idOk(l.conversation_id_str),
  };
}

/** Codes de X qui visent le compte connecté (verrouillé, suspendu, jeton refusé, limite) : jamais une simple liste vide */
const ACCOUNT_CODES = new Set([32, 64, 88, 89, 215, 239, 326]);
const xErr = (t: { errors?: { code?: number; message?: string }[]; data?: unknown }) => {
  const e = t.errors?.find((x) => ACCOUNT_CODES.has(x.code ?? -1)) ?? (!t.data ? t.errors?.[0] : undefined);
  if (e) throw new Error(`X : ${plainError(e.code, e.message)}`.trim());
};

/** Page du compte vue par le compte connecté : ses derniers posts, du plus récent au plus ancien */
async function readProfile(handle: string, uid: string, acc: Account): Promise<XPost[]> {
  const t = await gql<{ errors?: { code?: number; message?: string }[]; data?: unknown }>("UserTweets", {
    userId: uid,
    count: 40,
    includePromotedContent: false,
    withQuickPromoteEligibilityTweetFields: false,
    withVoice: true,
  }, acc);
  xErr(t);
  const tweets: GqlTweet[] = [];
  collectTweets(t, tweets);
  const me = handle.toLowerCase();
  const seen = new Set<string>();
  const posts: XPost[] = [];
  for (const tw of tweets) {
    const p = toPost(tw);
    if (!p || p.handle.toLowerCase() !== me || seen.has(p.id)) continue;
    seen.add(p.id);
    posts.push(p);
  }
  return posts;
}

// ───────────── Fil « Abonnements » : tous les comptes suivis en quelques requêtes ─────────────

/** Curseur « suite » d'une page de X */
function bottomCursor(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const x of node) {
      const c = bottomCursor(x);
      if (c) return c;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  if (o.cursorType === "Bottom" && typeof o.value === "string") return o.value;
  for (const v of Object.values(o)) {
    const c = bottomCursor(v);
    if (c) return c;
  }
  return null;
}

/** Noms des comptes rencontrés dans une réponse (liste d'abonnements) */
function collectHandles(node: unknown, out: Set<string>) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const x of node) collectHandles(x, out);
    return;
  }
  const o = node as Record<string, unknown>;
  const u = (o.user_results as { result?: { legacy?: { screen_name?: string }; core?: { screen_name?: string } } } | undefined)?.result;
  const name = u?.core?.screen_name ?? u?.legacy?.screen_name;
  if (name) {
    out.add(name.toLowerCase());
    return;
  }
  for (const v of Object.values(o)) collectHandles(v, out);
}

/** Fenêtre lue dans le fil Abonnements : les posts plus anciens ont été vus aux passages précédents */
const HOME_WINDOW_MS = 24 * 3600_000;
const HOME_MAX_PAGES = 25;

type Home = { followed: Set<string>; posts: Map<string, XPost[]> };
/** Lecture du fil Abonnements à ce passage, pour le journal : pages lues, raison de l'arrêt, post le plus ancien atteint */
const homeStats: { pages: number; arret: string | null; plus_ancien: string | null; suivis: number; posts: number; comptes_vus: number } = {
  pages: 0, arret: null, plus_ancien: null, suivis: 0, posts: 0, comptes_vus: 0,
};
export const xHomeReport = () => (homeStats.pages ? { ...homeStats } : null);

/** Diagnostic : tout ce que le fil Abonnements a montré de chaque compte (originaux, réponses, reposts), sans requête de plus */
type Seen = { originaux: number; reponses: number; reposts: number; dernier: string | null };
const homeAuthors = new Map<string, Seen>();
export const xHomeAuthors = (): ReadonlyMap<string, Seen> => homeAuthors;
function noteHomeAuthor(tw: GqlTweet, ts: number) {
  const author = (tw.core?.user_results?.result?.legacy?.screen_name ?? tw.core?.user_results?.result?.core?.screen_name ?? "").toLowerCase();
  if (!author) return;
  const s = homeAuthors.get(author) ?? { originaux: 0, reponses: 0, reposts: 0, dernier: null };
  if (tw.legacy?.retweeted_status_result) s.reposts++;
  else if (tw.legacy?.in_reply_to_status_id_str) s.reponses++;
  else s.originaux++;
  if (Number.isFinite(ts) && (!s.dernier || ts > Date.parse(s.dernier))) s.dernier = new Date(ts).toISOString();
  homeAuthors.set(author, s);
}
let home: Promise<Home | null> | null = null;
let homeLoaded: Home | null = null;

/** Comptes vus comme suivis dans le fil Abonnements déjà lu à ce passage (lus sans requête en plus), sinon null */
export const xFollowedNow = (): Set<string> | null => homeLoaded?.followed ?? null;

/** Comptes suivis par le compte connecté, puis son fil Abonnements (chronologique) sur 24 h */
async function loadHome(acc: Account): Promise<Home | null> {
  const self = process.env[`X_COMPTE_${acc.label.split(" ")[1]}_NOM`];
  if (!self) return null; // nom du compte inconnu : lecture page par page pour tous
  const uid = await userId(self, acc);
  if (uid === "absent") return null;
  const followed = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const t = await gql<{ errors?: { code?: number; message?: string }[]; data?: unknown }>("Following", {
      userId: uid,
      count: 200,
      includePromotedContent: false,
      ...(cursor ? { cursor } : {}),
    }, acc);
    xErr(t);
    const before = followed.size;
    collectHandles(t, followed);
    followed.delete(self.toLowerCase());
    cursor = bottomCursor(t);
    if (!cursor || followed.size === before) break;
  }
  const posts = new Map<string, XPost[]>();
  const seen = new Set<string>();
  const since = Date.now() - HOME_WINDOW_MS;
  cursor = null;
  for (let page = 0; page < HOME_MAX_PAGES; page++) {
    const t = await gql<{ errors?: { code?: number; message?: string }[]; data?: unknown }>("HomeLatestTimeline", {
      count: 40,
      includePromotedContent: false,
      latestControlAvailable: true,
      requestContext: page ? undefined : "launch",
      seenTweetIds: [],
      ...(cursor ? { cursor } : {}),
    }, acc);
    xErr(t);
    const tweets: GqlTweet[] = [];
    collectTweets(t, tweets);
    let oldest = Infinity;
    for (const tw of tweets) {
      const ts = tw.legacy?.created_at ? new Date(tw.legacy.created_at).getTime() : NaN;
      if (Number.isFinite(ts)) oldest = Math.min(oldest, ts);
      noteHomeAuthor(tw, ts);
      const p = toPost(tw);
      if (!p || seen.has(p.id)) continue;
      seen.add(p.id);
      const k = p.handle.toLowerCase();
      if (!followed.has(k)) continue;
      posts.set(k, [...(posts.get(k) ?? []), p]);
    }
    cursor = bottomCursor(t);
    homeStats.pages = page + 1;
    if (Number.isFinite(oldest)) homeStats.plus_ancien = new Date(Math.min(oldest, Date.parse(homeStats.plus_ancien ?? "9999-01-01"))).toISOString();
    homeStats.arret = !cursor ? "plus de suite" : !tweets.length ? "page vide" : oldest < since ? "24 h atteintes" : "limite de pages";
    if (!cursor || !tweets.length || oldest < since) break;
  }
  Object.assign(homeStats, { suivis: followed.size, posts: seen.size, comptes_vus: posts.size });
  console.log(`X : fil Abonnements lu, ${followed.size} comptes suivis, ${seen.size} posts originaux sur 24 h (${JSON.stringify(homeStats)})`);
  homeLoaded = { followed, posts };
  return homeLoaded;
}

/**
 * Posts originaux du compte (sans reposts ni réponses), lus avec le compte X connecté.
 * knownId : identifiant X déjà connu (gardé dans la source), qui évite une requête.
 * Au premier refus de X, le compte est mis en pause pour le reste du passage ; les posts des comptes suivis
 * déjà lus dans le fil Abonnements restent servis, sans aucune requête.
 */
export async function fetchXPosts(handle: string, knownId?: string | null): Promise<{ posts: XPost[]; userId: string }> {
  const key = handle.toLowerCase();
  if (homeLoaded?.followed.has(key)) return { posts: homeLoaded.posts.get(key) ?? [], userId: knownId ?? "" };
  const acc = accounts.find((a) => !a.paused);
  if (!acc) {
    if (!accounts.length) throw new Error("aucun compte X connecté (secret X_COMPTE_1 absent)");
    throw new Error(`lecture X suspendue pour ce passage : ${accounts[0].paused}`);
  }
  try {
    // Compte suivi : ses posts viennent du fil Abonnements, lu une seule fois par passage
    home ??= loadHome(acc).catch((e) => {
      console.warn(`X : fil Abonnements illisible, lecture page par page pour tous : ${e instanceof Error ? e.message : e}`);
      if (REFUSAL.test(e instanceof Error ? e.message : "")) {
        home = null; // un compte de relève relira le fil
        throw e;
      }
      return null;
    });
    const h = await home;
    if (h?.followed.has(key)) return { posts: h.posts.get(key) ?? [], userId: knownId ?? "" };
    const uid = knownId && /^\d+$/.test(knownId) ? knownId : await userId(handle, acc);
    if (uid === "absent") throw Object.assign(new Error("compte introuvable sur X (renommé, suspendu ou supprimé ?)"), { absent: true });
    return { posts: await readProfile(handle, uid, acc), userId: uid };
  } catch (e) {
    if ((e as { absent?: boolean }).absent) throw e;
    // 401/403 : jeton expiré ou compte bloqué ; 429 : limite atteinte ; autre réponse inattendue : on arrête aussi par prudence
    pauseOnRefusal(acc, e);
    throw e;
  }
}

/** Diagnostic : page du compte lue directement (sans le fil Abonnements), et comptes vus comme suivis */
export async function xProfilePosts(handle: string): Promise<XPost[]> {
  const acc = accounts.find((a) => !a.paused);
  if (!acc) throw new Error("aucun compte X disponible");
  const uid = await userId(handle, acc);
  return uid === "absent" ? [] : readProfile(handle, uid, acc);
}
export async function xFollowed(): Promise<Set<string> | null> {
  return (await home)?.followed ?? null;
}

/** Diagnostic : lit la liste d'abonnements et le fil Abonnements (comme un passage de collecte), sans rien écrire */
export async function xLoadHome(): Promise<Set<string> | null> {
  const acc = accounts.find((a) => !a.paused);
  if (!acc) throw new Error("aucun compte X disponible (secret X_COMPTE_1 absent)");
  home ??= loadHome(acc);
  return (await home)?.followed ?? null;
}

export type XActivity = {
  /** absent : X ne connaît plus ce nom (renommé, suspendu, supprimé) */
  etat: "ok" | "absent" | "protege" | "erreur";
  id: string | null;
  /** Nom actuel donné par X (casse comprise) */
  nom: string | null;
  suivi: boolean | null;
  /** Page du compte : posts originaux, réponses, reposts vus (les 40 derniers environ) */
  originaux: { id: string; at: string }[];
  reponses: string[];
  reposts: string[];
  erreur?: string;
};

/**
 * Diagnostic, lecture seule : ce que X dit d'un compte (existe-t-il, le compte connecté le suit-il)
 * et ce que montre sa page (dates des derniers originaux, réponses et reposts). Deux requêtes.
 */
export async function xProfileActivity(handle: string): Promise<XActivity> {
  const acc = accounts.find((a) => !a.paused);
  if (!acc) throw new Error("aucun compte X disponible");
  const out: XActivity = { etat: "ok", id: null, nom: null, suivi: null, originaux: [], reponses: [], reposts: [] };
  try {
    const u = await gql<{
      data?: { user?: { result?: { __typename?: string; rest_id?: string; legacy?: { screen_name?: string; following?: boolean; protected?: boolean }; core?: { screen_name?: string }; privacy?: { protected?: boolean }; relationship_perspectives?: { following?: boolean } } } };
      errors?: { code?: number; message?: string }[];
    }>("UserByScreenName", { screen_name: handle }, acc);
    xErr(u);
    const r = u.data?.user?.result;
    if (!r || r.__typename === "UserUnavailable" || !r.rest_id) return { ...out, etat: "absent" };
    out.id = r.rest_id;
    out.nom = r.core?.screen_name ?? r.legacy?.screen_name ?? null;
    out.suivi = r.relationship_perspectives?.following ?? r.legacy?.following ?? null;
    if (r.privacy?.protected ?? r.legacy?.protected) out.etat = "protege";
    const t = await gql<{ errors?: { code?: number; message?: string }[]; data?: unknown }>("UserTweets", {
      userId: r.rest_id,
      count: 40,
      includePromotedContent: false,
      withQuickPromoteEligibilityTweetFields: false,
      withVoice: true,
    }, acc);
    xErr(t);
    const tweets: GqlTweet[] = [];
    collectTweets(t, tweets);
    const me = handle.toLowerCase();
    for (const tw of tweets) {
      const author = (tw.core?.user_results?.result?.legacy?.screen_name ?? tw.core?.user_results?.result?.core?.screen_name ?? "").toLowerCase();
      const at = tw.legacy?.created_at ? new Date(tw.legacy.created_at).toISOString() : null;
      if (!at || !tw.rest_id) continue;
      // Un repost porte le nom du compte qui reposte ; un post d'un autre compte (fil, citation) est ignoré
      if (tw.legacy?.retweeted_status_result) out.reposts.push(at);
      else if (author !== me) continue;
      else if (tw.legacy?.in_reply_to_status_id_str) out.reponses.push(at);
      else out.originaux.push({ id: tw.rest_id, at });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    pauseOnRefusal(acc, e);
    return { ...out, etat: "erreur", erreur: msg.slice(0, 200) };
  }
  return out;
}

/** Diagnostic : ce que le compte n°i voit d'un compte (suivi ou non, protégé, etc.) */
export async function xAccountView(handle: string, i = 1): Promise<unknown> {
  const acc = accounts.find((a) => a.label === `compte ${i}`);
  if (!acc) throw new Error(`X_COMPTE_${i} absent`);
  const u = await gql<{ data?: { user?: { result?: { legacy?: Record<string, unknown>; relationship_perspectives?: unknown } } }; errors?: unknown }>(
    "UserByScreenName",
    { screen_name: handle },
    acc,
  );
  const r = u.data?.user?.result;
  return {
    handle,
    following: r?.legacy?.following ?? (r?.relationship_perspectives as { following?: boolean } | undefined)?.following ?? null,
    follow_request_sent: r?.legacy?.follow_request_sent ?? null,
    perspectives: r?.relationship_perspectives ?? null,
    errors: u.errors ?? null,
  };
}

/** S'abonne à un compte avec le compte n°i (action d'écriture : à n'utiliser qu'avec parcimonie) */
export async function xAccountFollow(handle: string, i = 1): Promise<void> {
  const acc = accounts.find((a) => a.label === `compte ${i}`);
  if (!acc) throw new Error(`X_COMPTE_${i} absent`);
  await safeFetch("https://api.x.com/1.1/friendships/create.json", {
    method: "POST",
    headers: { ...authHeaders(acc), "Content-Type": "application/x-www-form-urlencoded", Referer: `https://x.com/${handle}` },
    body: new URLSearchParams({ screen_name: handle, include_profile_interstitial_type: "1", skip_status: "1" }).toString(),
    retries: 0,
  });
}

// ───────────────────────── Score de popularité ─────────────────────────

/** Interactions pondérées : un repost ou une citation diffuse l'info, un like non */
export const interactions = (p: Pick<XPost, "likes" | "reposts" | "quotes" | "replies">) =>
  p.likes + 2 * p.reposts + 2 * p.quotes + p.replies;

/**
 * Score X d'un post, de 0 à 20.
 * - Plancher de portée : sous 20 000 vues et 100 reposts + citations, le post ne compte pas
 *   (un compte à 10 vues qui passe à 40 n'est pas populaire).
 * - Portée (0..12) : 20 k vues → 0, 200 k → 6, 2 M → 12.
 * - Diffusion (0..4) : reposts + citations, 10 → 0, 100 → 2, 1 000 → 4.
 * - Écart à l'habitude du compte (0..6), à âge égal : 2× sa médiane → 3, 4× → 6.
 */
export function xScore(p: XPost, baseline: number | null, now = Date.now()): number {
  const spreadN = p.reposts + p.quotes;
  const reach = p.views ?? p.likes * 25; // vues absentes : estimation grossière
  // Le plancher se juge sur des vues mesurées ; sans compteur de vues, seule la diffusion compte
  if ((p.views == null || p.views < 20_000) && spreadN < 100) return 0;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const base = clamp(6 * (Math.log10(Math.max(1, reach)) - 4.3), 0, 12);
  const spread = clamp(2 * Math.log10(1 + spreadN) - 2, 0, 4);
  let boost = 0;
  if (baseline && baseline > 0) {
    const ageH = Math.max(0.5, (now - new Date(p.posted_at).getTime()) / 3600_000);
    const expected = baseline * Math.pow(Math.min(1, ageH / 24), 0.6);
    const ratio = interactions(p) / Math.max(1, expected);
    if (ratio > 1) boost = clamp(3 * Math.log2(ratio), 0, 6);
  }
  return Math.round(clamp(base + spread + boost, 0, 20));
}

