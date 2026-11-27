// Lecture des posts récents d'un compte X, sans l'API officielle (payante).
// 1. FxTwitter (service public gratuit) : vrai fil chronologique, avec vues, likes, reposts…
// 2. En secours, lecture « invité » de X lui-même (jeton invité, sans compte) : X sert parfois
//    un « best of » au lieu des derniers posts, mais les posts récents qu'il renvoie sont exacts.
// 3. Pour les trous seulement (aucun post récent visible), lecture avec un compte X secondaire
//    (secrets X_COMPTE_1..3 au format « auth_token;ct0 »), une douzaine de lectures par heure au plus.
// Testé depuis GitHub Actions le 2026-11-27 : FxTwitter 78/96 comptes, invité 93/93, ensemble ~90 %.
import { safeFetch } from "./http";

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
  /** Liens externes cités dans le post (articles, dépôts…) */
  links: string[];
  method: "fx" | "invite" | "compte";
};

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : Number(v) > 0 ? Math.floor(Number(v)) : 0);

/** Garde les liens vers l'extérieur de X (pas les médias, profils ou raccourcis t.co) */
function externalLinks(urls: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    if (!u || !/^https?:\/\//i.test(u)) continue;
    let host: string;
    try {
      host = new URL(u).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (/(^|\.)(x\.com|twitter\.com|t\.co|pic\.x\.com|twimg\.com)$/i.test(host)) continue;
    out.add(u);
  }
  return [...out];
}

// ───────────────────────── FxTwitter ─────────────────────────

type FxStatus = {
  id: string;
  text?: string;
  raw_text?: { text?: string; facets?: { type?: string; original?: string; replacement?: string; display?: string }[] };
  created_timestamp?: number;
  author?: { screen_name?: string };
  likes?: number;
  reposts?: number;
  quotes?: number;
  replies?: number;
  views?: number | null;
  bookmarks?: number;
  reposted_by?: unknown;
  replying_to?: unknown;
  embed_card?: { url?: string } | null;
};

async function viaFx(handle: string): Promise<XPost[] | null> {
  let res;
  try {
    res = await safeFetch(`https://api.fxtwitter.com/2/profile/${encodeURIComponent(handle)}/statuses`, {
      headers: { Accept: "application/json" },
    });
  } catch {
    return null;
  }
  let results: FxStatus[];
  try {
    results = (JSON.parse(res.text) as { results?: FxStatus[] }).results ?? [];
  } catch {
    return null;
  }
  if (!Array.isArray(results) || !results.length) return null; // FxTwitter renvoie parfois un fil vide au hasard : on passe au secours
  const me = handle.toLowerCase();
  const posts: XPost[] = [];
  for (const s of results) {
    try {
      if (!s || s.reposted_by || s.replying_to || (s.author?.screen_name ?? "").toLowerCase() !== me) continue;
      const d = new Date((s.created_timestamp ?? NaN) * 1000);
      if (!s.id || !/^\d+$/.test(String(s.id)) || isNaN(d.getTime())) continue;
      const author = s.author?.screen_name ?? handle;
      posts.push({
        id: String(s.id),
        handle: author,
        url: `https://x.com/${author}/status/${s.id}`,
        text: (s.text ?? s.raw_text?.text ?? "").trim(),
        posted_at: d.toISOString(),
        views: typeof s.views === "number" ? n(s.views) : null,
        likes: n(s.likes),
        reposts: n(s.reposts),
        quotes: n(s.quotes),
        replies: n(s.replies),
        bookmarks: n(s.bookmarks),
        links: externalLinks([
          ...(s.raw_text?.facets ?? []).filter((f) => f.type === "url").map((f) => f.replacement || f.original),
          s.embed_card?.url,
        ]),
        method: "fx",
      });
    } catch {
      // post mal formé : ignoré
    }
  }
  return posts; // peut être vide : le compte a répondu mais n'a posté que des réponses ou des reposts
}

// ───────────────────────── Lecture invité ─────────────────────────

// Jeton public de l'application web de X (le même pour tous les visiteurs non connectés)
const WEB_BEARER =
  "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
// Identifiants des requêtes internes, repris de la bibliothèque libre twscrape qui les tient à jour ;
// valeurs de secours relevées le 2026-11-27
const FALLBACK_QIDS: Record<string, string> = {
  UserByScreenName: "AMIBMjtxEEATh4z8V9GtRg",
  UserTweets: "D6z-FJI2pKuwEeYYxVIGbg",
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
  return qids;
}

// Un jeton invité sert pour ~50 fils par quart d'heure : on en prend un nouveau toutes les 40 lectures
const guest = { token: null as string | null, uses: 0 };
async function guestToken(): Promise<string> {
  if (guest.token && guest.uses < 40) return guest.token;
  const r = await safeFetch("https://api.x.com/1.1/guest/activate.json", {
    method: "POST",
    headers: { Authorization: `Bearer ${WEB_BEARER}`, "User-Agent": BROWSER_UA },
  });
  const t = (JSON.parse(r.text) as { guest_token?: string }).guest_token;
  if (!t) throw new Error("jeton invité refusé");
  guest.token = t;
  guest.uses = 0;
  return t;
}

type Account = { label: string; token: string; ct0: string; uses: number; paused: string | null };

async function gql<T>(name: string, variables: Record<string, unknown>, account?: Account): Promise<T> {
  const ids = await queryIds();
  const auth: Record<string, string> = account
    ? {
        Cookie: `auth_token=${account.token}; ct0=${account.ct0}`,
        "x-csrf-token": account.ct0,
        "x-twitter-auth-type": "OAuth2Session",
      }
    : { "x-guest-token": await guestToken() };
  if (!account) guest.uses++;
  const qs = new URLSearchParams({ variables: JSON.stringify(variables), features: JSON.stringify(FEATURES) });
  const r = await safeFetch(`https://api.x.com/graphql/${ids[name]}/${name}?${qs}`, {
    headers: {
      Authorization: `Bearer ${WEB_BEARER}`,
      ...auth,
      "x-twitter-active-user": "yes",
      "User-Agent": BROWSER_UA,
      Referer: "https://x.com/",
    },
  });
  return JSON.parse(r.text) as T;
}

type GqlTweet = {
  __typename?: string;
  rest_id?: string;
  tweet?: GqlTweet;
  views?: { count?: string };
  core?: { user_results?: { result?: { legacy?: { screen_name?: string }; core?: { screen_name?: string } } } };
  note_tweet?: { note_tweet_results?: { result?: { text?: string } } };
  legacy?: {
    full_text?: string;
    created_at?: string;
    favorite_count?: number;
    retweet_count?: number;
    quote_count?: number;
    reply_count?: number;
    bookmark_count?: number;
    in_reply_to_status_id_str?: string;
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

/**
 * Lecture du fil par les requêtes internes de X, sans compte (jeton invité) ou avec un compte secondaire.
 * null : lecture impossible (panne, bridage) ; "absent" : X dit que le compte n'existe pas ou plus.
 * Avec un compte, une erreur est relancée telle quelle pour que l'appelant puisse mettre le compte en pause.
 */
async function readTimeline(handle: string, account?: Account): Promise<XPost[] | null | "absent"> {
  try {
    const u = await gql<{ data?: { user?: { result?: { rest_id?: string; __typename?: string } } }; errors?: { code?: number; message?: string }[] }>(
      "UserByScreenName",
      { screen_name: handle },
      account,
    );
    if (account && u.errors?.length && !u.data?.user) throw new Error(`X : ${u.errors[0].code ?? ""} ${u.errors[0].message ?? ""}`.trim());
    const res = u.data?.user?.result;
    if (u.data && (!u.data.user || res?.__typename === "UserUnavailable")) return "absent";
    const uid = res?.rest_id;
    if (!uid) return null;
    const t = await gql<unknown>("UserTweets", {
      userId: uid,
      count: 40,
      includePromotedContent: false,
      withQuickPromoteEligibilityTweetFields: false,
      withVoice: true,
    }, account);
    const tweets: GqlTweet[] = [];
    collectTweets(t, tweets);
    const me = handle.toLowerCase();
    const seen = new Set<string>();
    const posts: XPost[] = [];
    for (const tw of tweets) {
      const l = tw.legacy;
      const author = tw.core?.user_results?.result?.legacy?.screen_name ?? tw.core?.user_results?.result?.core?.screen_name ?? "";
      if (!tw.rest_id || !l?.created_at || seen.has(tw.rest_id)) continue;
      if (author.toLowerCase() !== me || l.retweeted_status_result || l.in_reply_to_status_id_str) continue;
      const d = new Date(l.created_at);
      if (isNaN(d.getTime())) continue;
      seen.add(tw.rest_id);
      const text = (tw.note_tweet?.note_tweet_results?.result?.text ?? l.full_text ?? "").replace(/\s*https:\/\/t\.co\/\w+\s*$/g, "").trim();
      posts.push({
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
        links: externalLinks((l.entities?.urls ?? []).map((x) => x.expanded_url)),
        method: account ? "compte" : "invite",
      });
    }
    return posts.length ? posts : null;
  } catch (e) {
    if (account) throw e;
    return null;
  }
}

// ───────────────────────── Comptes secondaires ─────────────────────────

/** Lectures avec compte par passage (toutes comptes confondus) : de quoi combler les trous, pas plus */
const ACCOUNT_BUDGET = 12;
let accountReads = 0;
const accounts: Account[] = [1, 2, 3].flatMap((i) => {
  const [token, ct0] = (process.env[`X_COMPTE_${i}`] ?? "").split(";").map((x) => x.trim());
  return token && ct0 ? [{ label: `compte ${i}`, token, ct0, uses: 0, paused: null }] : [];
});

/** État des comptes secondaires pour le journal de collecte et la page Réglages */
export function xAccountsReport() {
  return accounts.map((a) => ({ compte: a.label, lectures: a.uses, pause: a.paused }));
}

export async function viaAccount(handle: string): Promise<XPost[] | null | "absent"> {
  if (accountReads >= ACCOUNT_BUDGET) return null;
  const acc = accounts.filter((a) => !a.paused).sort((a, b) => a.uses - b.uses)[0];
  if (!acc) return null;
  accountReads++;
  acc.uses++;
  try {
    return await readTimeline(handle, acc);
  } catch (e) {
    // 401/403 : jeton expiré ou compte bloqué ; 429 : limite atteinte ; autre erreur X : on arrête aussi par prudence
    acc.paused = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    console.warn(`X ${acc.label} mis en pause pour ce passage : ${acc.paused}`);
    return null;
  }
}

/** Diagnostic : ce que le compte secondaire n°i voit d'un compte (suivi ou non, protégé, etc.) */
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

/** S'abonne à un compte avec le compte secondaire n°i (action d'écriture : à n'utiliser qu'avec parcimonie) */
export async function xAccountFollow(handle: string, i = 1): Promise<void> {
  const acc = accounts.find((a) => a.label === `compte ${i}`);
  if (!acc) throw new Error(`X_COMPTE_${i} absent`);
  await safeFetch("https://api.x.com/1.1/friendships/create.json", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WEB_BEARER}`,
      Cookie: `auth_token=${acc.token}; ct0=${acc.ct0}`,
      "x-csrf-token": acc.ct0,
      "x-twitter-auth-type": "OAuth2Session",
      "x-twitter-active-user": "yes",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": BROWSER_UA,
      Referer: `https://x.com/${handle}`,
    },
    body: new URLSearchParams({ screen_name: handle, include_profile_interstitial_type: "1", skip_status: "1" }).toString(),
  });
}

const isRecent = (p: XPost) => Date.now() - new Date(p.posted_at).getTime() < 72 * 3600_000;

// Coupe-circuit : si FxTwitter échoue sur plusieurs comptes de suite (panne, bridage fort), on ne lui
// fait plus qu'un essai par compte, sans pause, pour que le tour tienne dans le temps du job.
let fxFailStreak = 0;

/** Posts originaux récents du compte (sans reposts ni réponses). Erreur si aucune méthode ne répond. */
export async function fetchXPosts(handle: string): Promise<XPost[]> {
  // Un fil vide de FxTwitter est le plus souvent passager (bridage) : un second essai quelques
  // secondes plus tard en rattrape la majorité, avant de passer à la lecture sans compte.
  const attempts = fxFailStreak >= 6 ? 1 : 2;
  let fx: XPost[] | null = null;
  for (let attempt = 0; attempt < attempts && !fx; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 4000));
    fx = await viaFx(handle);
  }
  fxFailStreak = fx ? 0 : fxFailStreak + 1;
  if (fx?.length) return fx;
  const inv = await readTimeline(handle);
  // FxTwitter muet et lecture sans compte sans aucun post récent (« best of ») : un compte secondaire comble le trou
  if (!fx && inv !== "absent" && !(Array.isArray(inv) && inv.some(isRecent))) {
    const acc = await viaAccount(handle);
    if (Array.isArray(acc)) return acc;
  }
  if (Array.isArray(inv)) return inv;
  if (fx) return []; // FxTwitter a répondu : le compte vit, il n'a simplement rien posté de neuf
  if (inv === "absent") throw new Error("compte introuvable sur X (renommé, suspendu ou supprimé ?)");
  throw new Error("aucun post récupéré (FxTwitter et lecture sans compte) : souvent passager");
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

/** Diagnostic temporaire (comparaison des méthodes de lecture) : ne pas utiliser ailleurs */
export const _diag = { viaFx, readTimeline, gql, collectTweets, accounts };
