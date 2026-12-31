import { test } from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { syncBuiltinESMExports } from "node:module";
import { refusalReason } from "./http";

// Faux compte et fausses réponses de X : aucun accès au réseau, attentes entre requêtes réduites à zéro
process.env.X_COMPTE_1 = "faux;faux";
process.env.X_COMPTE_1_NOM = "lecteur";
const vraiTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((fn: () => void) => vraiTimeout(fn, 0)) as unknown as typeof setTimeout;

dns.lookup = (async () => [{ address: "8.8.8.8", family: 4 }]) as unknown as typeof dns.lookup;
syncBuiltinESMExports();

const vues: string[] = [];
const compte = (h: string) => ({ user_results: { result: { __typename: "User", rest_id: "1", legacy: { screen_name: h }, core: { screen_name: h } } } });
const reponses: Record<string, () => Response> = {
  UserByScreenName: () => Response.json({ data: { user: { result: { __typename: "User", rest_id: "1" } } } }),
  Following: () => Response.json({ data: { liste: [compte("suivi"), compte("muet")] } }),
  HomeLatestTimeline: () =>
    Response.json({ data: { fil: [{ tweet_results: { result: { rest_id: "10", core: compte("suivi"), legacy: { full_text: "bonjour", created_at: new Date().toUTCString() } } } }] } }),
  UserTweets: () => Response.json({ errors: [{ code: 200, message: "Forbidden." }] }, { status: 403 }),
};
globalThis.fetch = (async (u: URL | string) => {
  const url = new URL(String(u));
  if (url.hostname !== "api.x.com") return new Response("{}", { status: 404 });
  const nom = url.pathname.split("/").pop()!;
  vues.push(nom);
  return reponses[nom]();
}) as typeof fetch;

test("X refuse en cours de passage : les comptes suivis gardent leurs posts déjà lus, sans requête de plus", async () => {
  const { fetchXPosts, xAccountsReport, xFollowedNow, xReadsPaused } = await import("./x");
  // Trois lectures en même temps, comme dans la collecte : la première est refusée, les deux autres ne partent pas
  const [r, ...suite] = await Promise.allSettled([fetchXPosts("autre", "5"), fetchXPosts("deux", "6"), fetchXPosts("trois", "4")]);
  assert.equal(vues.filter((v) => v === "UserTweets").length, 1);
  for (const s of suite) assert.match(String((s as PromiseRejectedResult).reason), /suspendue pour ce passage/);
  await assert.rejects(r.status === "rejected" ? Promise.reject(r.reason) : Promise.resolve(), /HTTP 403 sur api\.x\.com\/graphql\/[^/]+\/UserTweets \(200 Forbidden\.\)/);
  assert.equal(xReadsPaused(), true);
  assert.match(String(xAccountsReport()[0].pause), /200 Forbidden/);
  assert.deepEqual([...xFollowedNow()!].sort(), ["muet", "suivi"]);
  const avant = vues.length;
  assert.deepEqual((await fetchXPosts("Suivi", "7")).posts.map((p) => p.id), ["10"]);
  assert.deepEqual((await fetchXPosts("muet", "8")).posts, []);
  await assert.rejects(fetchXPosts("encore", "9"), /suspendue pour ce passage/);
  assert.equal(vues.length, avant);
});

test("refus écrit dans une réponse 200 : compte en pause, jamais « introuvable », message masqué", async () => {
  // Module rechargé : nouveau passage, compte de nouveau disponible
  const { fetchXPosts, xReadsPaused } = (await import("./x?passage=2" as string)) as typeof import("./x");
  reponses.UserByScreenName = () => Response.json({ data: {}, errors: [{ code: 326, message: "account locked from 20.1.2.3" }] });
  await assert.rejects(fetchXPosts("autre"), (e: Error & { absent?: boolean }) => e.message === "X : 326 account locked from …" && !e.absent);
  assert.equal(xReadsPaused(), true);
});

test("raison d'un refus : courte, sans adresse IP ni long identifiant", () => {
  const h = (o: Record<string, string> = {}) => new Headers(o);
  assert.equal(refusalReason('{"errors":[{"code":326,"message":"account is temporarily locked"}]}', h()), "326 account is temporarily locked");
  assert.equal(refusalReason("<html><title>Just a moment...</title>", h({ "cf-mitigated": "challenge" })), "Just a moment... ; cf-mitigated=challenge");
  assert.equal(refusalReason("", h({ "x-rate-limit-remaining": "0" })), "réponse vide ; x-rate-limit-remaining=0");
  assert.equal(refusalReason("<b>non</b>", h({ "content-type": "text/html; charset=utf-8" })), "text/html, 10 caractères");
  const r = refusalReason('{"detail":"refus 20.1.2.3 ::1 2603:1030:a:b::1 0123456789abcdef0123456789 eyJh.bGci.OiJI a+b/c= https://x.com/a fin"}', h());
  assert.equal(r, "refus … fin");
  assert.equal(refusalReason("", h({ "retry-after": "jeton-secret", "cf-mitigated": "a b" })), "réponse vide");
});
