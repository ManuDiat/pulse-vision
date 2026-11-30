// Tests sans réseau : npx tsx --test lib/shortlinks.test.ts (dans collector)
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanUrl, followShortLink, htmlRedirect, isHomepage, isShortener, matchableLinks, resolveLinks, type Fetcher } from "./shortlinks";
import { toPost, type GqlTweet } from "./x";

/** Faux réseau : table url → réponse ; note chaque appel (méthode + url) */
function fakeNet(routes: Record<string, { status: number; location?: string; body?: string; head?: number }>) {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    const r = routes[url];
    if (!r) return new Response("introuvable", { status: 404 });
    if (init.method === "HEAD" && r.head) return new Response(null, { status: r.head });
    return new Response(init.method === "HEAD" ? null : (r.body ?? ""), { status: r.status, headers: r.location ? { location: r.location } : {} });
  };
  return { fetcher, calls };
}

test("domaines raccourcisseurs, sous-domaines compris", () => {
  assert.ok(isShortener("https://ft.trib.al/abc"));
  assert.ok(isShortener("https://t.co/xyz"));
  assert.ok(isShortener("https://l.numerama.com/a"));
  assert.ok(!isShortener("https://techcrunch.com/2026/11/30/x"));
  assert.ok(!isShortener("https://numerama.com/tech/1"));
});

test("page d'accueil jamais utilisée pour rattacher", () => {
  assert.ok(isHomepage("https://openai.com"));
  assert.ok(isHomepage("https://openai.com/"));
  assert.ok(isHomepage("https://openai.com/?utm_source=x"));
  assert.ok(!isHomepage("https://openai.com/index/gpt-6"));
  assert.deepEqual(
    matchableLinks(["https://openai.com/", "https://spr.ly/abc", "https://x.com/a/status/1", "https://techcrunch.com/a"]),
    ["https://techcrunch.com/a"],
  );
});

test("redirection suivie jusqu'à l'article, sans appeler le site de destination", async () => {
  const { fetcher, calls } = fakeNet({
    "https://thein.fo/4abc": { status: 301, location: "https://www.theinformation.com/articles/ai-safety?utm_source=twitter&rc=x#top" },
  });
  const final = await followShortLink("https://thein.fo/4abc", fetcher);
  assert.equal(final, "https://www.theinformation.com/articles/ai-safety?utm_source=twitter&rc=x#top");
  assert.equal(cleanUrl(final!), "https://theinformation.com/articles/ai-safety?rc=x");
  assert.deepEqual(calls, ["HEAD https://thein.fo/4abc"]);
});

test("HEAD refusé : GET ; chaîne de raccourcisseurs", async () => {
  const { fetcher, calls } = fakeNet({
    "https://spr.ly/6012": { status: 302, head: 405, location: "https://bit.ly/zz" },
    "https://bit.ly/zz": { status: 301, location: "https://techcrunch.com/2026/11/30/anthropic-delays/" },
  });
  assert.equal(await followShortLink("https://spr.ly/6012", fetcher), "https://techcrunch.com/2026/11/30/anthropic-delays/");
  assert.deepEqual(calls, ["HEAD https://spr.ly/6012", "GET https://spr.ly/6012", "HEAD https://bit.ly/zz"]);
});

test("t.co qui répond par une page meta refresh", async () => {
  const { fetcher } = fakeNet({
    "https://t.co/AbC": { status: 200, head: 200, body: '<head><META http-equiv="refresh" content="0;URL=https://www.ft.com/content/123"></head>' },
  });
  assert.equal(await followShortLink("https://t.co/AbC", fetcher), "https://www.ft.com/content/123");
  assert.equal(htmlRedirect("<p>rien</p>"), null);
});

test("au plus 5 sauts ; boucle ou échec : non résolu", async () => {
  const routes: Record<string, { status: number; location: string }> = {};
  for (let i = 0; i < 8; i++) routes[`https://bit.ly/${i}`] = { status: 301, location: `https://bit.ly/${i + 1}` };
  const { fetcher, calls } = fakeNet(routes);
  assert.equal(await followShortLink("https://bit.ly/0", fetcher), null);
  assert.equal(calls.length, 5);
  assert.equal(await followShortLink("https://bit.ly/inconnu", fakeNet({}).fetcher), null);
});

test("liens d'un post : résolus, ceux vers X retirés, lien court gardé s'il ne se résout pas", async () => {
  const { fetcher } = fakeNet({
    "https://t.co/photo": { status: 301, location: "https://x.com/someone/status/1/photo/1" },
    "https://ft.trib.al/ok": { status: 301, location: "https://www.ft.com/content/abc?segmentid=1&utm_medium=social" },
  });
  const out = await resolveLinks(["https://t.co/photo", "https://ft.trib.al/ok", "https://ft.trib.al/ko", "https://arxiv.org/abs/2611.00001"], fetcher);
  assert.deepEqual(out, ["https://ft.com/content/abc?segmentid=1", "https://ft.trib.al/ko", "https://arxiv.org/abs/2611.00001"]);
});

test("post X : liens d'un post long et du post cité (provenance quoted), t.co gardé pour résolution", () => {
  const user = (n: string) => ({ user_results: { result: { core: { screen_name: n } } } });
  const tw: GqlTweet = {
    rest_id: "10",
    core: user("FT"),
    legacy: {
      full_text: "Anthropic delays https://t.co/a",
      created_at: "Mon Nov 30 10:00:00 +0000 2026",
      entities: { urls: [{ expanded_url: "https://ft.trib.al/x" }, { expanded_url: "https://x.com/FT/status/9" }] },
    },
    note_tweet: { note_tweet_results: { result: { text: "long", entity_set: { urls: [{ expanded_url: "https://t.co/residuel" }] } } } },
    quoted_status_result: {
      result: {
        __typename: "TweetWithVisibilityResults",
        tweet: { rest_id: "9", core: user("other"), legacy: { created_at: "Mon Nov 30 09:00:00 +0000 2026", entities: { urls: [{ expanded_url: "https://techcrunch.com/a" }] } } },
      },
    },
  };
  const p = toPost(tw)!;
  assert.deepEqual(p.links, ["https://ft.trib.al/x", "https://t.co/residuel"]);
  assert.deepEqual(p.quoted_links, ["https://techcrunch.com/a"]);
});
