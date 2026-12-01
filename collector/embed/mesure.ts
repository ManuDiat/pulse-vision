// Vague 3 : mesure, AVANT bascule, des empreintes calculées sur le texte français (title_fr, summary_fr) au lieu du
// texte d'origine. LECTURE SEULE : rien n'est écrit en base ; les empreintes des deux textes sont calculées en mémoire,
// avec le même modèle, la même révision et le même préfixe « query: » que le job embed.
// Lancement : workflow « Mesure des empreintes FR » (.github/workflows/mesure-empreintes-fr.yml), ou
//   EMBED_DAYS=7 [EMBED_PAIRS="a-b,c-d"] npx tsx embed/mesure.ts
// Compare, avant (origine) / après (français) / mixte (une news pas encore notée face à une notée) :
//  - les paires étiquetées : doublons connus (embed/paires-connues.json, EMBED_PAIRS), jeu de contrôle X
//    (control_items, xlink : 1 = même événement, 0 = pas le même, et les pièges notés « meme_modele », « autre fait »…),
//    arbitrages d'événements (event_candidates.decided), quasi-doublons >= 0,93 déjà vus par la passe de rattrapage
//    et laissés séparés (control_near_pairs : « voisins refusés », sujets voisins le plus souvent) ;
//  - des paires au hasard (sujets sans rapport) ;
//  - sans étiquette : les seuils « équivalents » qui gardent le même volume de paires que 0,93 / 0,94 / 0,95 ;
//  - les paires qui changent de côté du seuil, à relire.
import { appendFileSync, readFileSync } from "node:fs";
import { db, must } from "../lib/db";
import { embed, MODEL } from "./embed";
import { auc, dot, equivalentThreshold, fmt, frenchText, median, rankOf, recallAtFpr, shareAbove, sourceText } from "./mesure-lib";

const DAYS = Math.min(30, Math.max(1, Number(process.env.EMBED_DAYS ?? 7)));
const MAX_NEWS = Number(process.env.EMBED_MAX_NEWS ?? 8000);
const THRESHOLDS = [0.93, 0.94, 0.95];
const TRAP = /meme_|même_|autre fait|autre annonce|autre bannissement|autre prédiction|hors_ia|sans_lien|resume_du_jour/i;

type News = {
  id: number;
  title: string;
  title_full: string | null;
  title_fr: string | null;
  summary_fr: string | null;
  first_at: string | null;
  first_seen_at: string;
  x_only: boolean;
  lang: string | null;
  scored_at: string | null;
  regroup_checked_at: string | null;
};
type Pair = { a: number; b: number; label: 1 | 0; source: string; note?: string };

const out: string[] = [];
const say = (s = "") => {
  console.log(s);
  out.push(s);
};

async function pages<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = must(await page(from, from + 999), what) as T[];
    rows.push(...r);
    if (r.length < 1000) return rows;
  }
}
async function inChunks<T>(ids: (number | string)[], f: (chunk: (number | string)[]) => Promise<T[]>) {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += 200) rows.push(...(await f(ids.slice(i, i + 200))));
  return rows;
}

async function load() {
  const c = db();
  const since = new Date(Date.now() - DAYS * 86400e3).toISOString();
  const news = (
    await pages<News>("lecture des news", (f, t) =>
      c
        .from("clusters")
        .select("id,title,title_full,title_fr,summary_fr,first_at,first_seen_at,x_only,lang,scored_at,regroup_checked_at")
        .gte("first_seen_at", since)
        .gt("source_count", 0)
        .order("first_seen_at", { ascending: false })
        .order("id", { ascending: false })
        .range(f, t),
    )
  ).slice(0, MAX_NEWS);
  // Extrait du premier article (par id) qui en a un, comme _embedding_text
  const excerpt = new Map<number, string>();
  const arts = await inChunks(news.map((n) => n.id), (ch) =>
    pages<{ id: number; cluster_id: number; excerpt: string }>("extraits", (f, t) =>
      c.from("articles").select("id,cluster_id,excerpt").in("cluster_id", ch).not("excerpt", "is", null).order("id").range(f, t),
    ),
  );
  for (const a of arts.sort((x, y) => x.id - y.id)) if (!excerpt.has(a.cluster_id)) excerpt.set(a.cluster_id, a.excerpt);

  const pairs: Pair[] = [];
  // 1. Doublons connus
  try {
    const f = JSON.parse(readFileSync(new URL("./paires-connues.json", import.meta.url), "utf8")) as { pairs: { a: number; b: number; note?: string }[] };
    for (const p of f.pairs) pairs.push({ a: p.a, b: p.b, label: 1, source: "connus", note: p.note });
  } catch (e) {
    console.warn(`paires-connues.json illisible : ${e instanceof Error ? e.message : e}`);
  }
  for (const s of (process.env.EMBED_PAIRS ?? "").split(/[,\s]+/).filter(Boolean)) {
    const m = s.match(/^(\d+)-(\d+)$/);
    if (m) pairs.push({ a: Number(m[1]), b: Number(m[2]), label: 1, source: "connus", note: "EMBED_PAIRS" });
  }
  // 2. Jeu de contrôle X : le post (sa news « post X seul ») face à la news candidate
  const items = must(
    await c.from("control_items").select("cluster_id,tweet_id,expected,note").eq("kind", "xlink"),
    "jeu de contrôle",
  ) as { cluster_id: number; tweet_id: string; expected: number | null; note: string | null }[];
  const xs = await inChunks([...new Set(items.map((i) => i.tweet_id))], async (ch) =>
    must(await c.from("x_posts").select("tweet_id,article_id").in("tweet_id", ch), "posts X") as { tweet_id: string; article_id: number | null }[],
  );
  const xa = await inChunks(xs.map((x) => x.article_id).filter((a): a is number => a != null), async (ch) =>
    must(await c.from("articles").select("id,cluster_id").in("id", ch), "articles des posts") as { id: number; cluster_id: number }[],
  );
  const artCluster = new Map(xa.map((a) => [a.id, a.cluster_id]));
  const tweetCluster = new Map(xs.filter((x) => x.article_id != null && artCluster.has(x.article_id)).map((x) => [x.tweet_id, artCluster.get(x.article_id!)!]));
  for (const i of items) {
    const t = tweetCluster.get(i.tweet_id);
    if (t == null || t === i.cluster_id) continue;
    if (i.expected === 1) pairs.push({ a: t, b: i.cluster_id, label: 1, source: "controle_x", note: i.note ?? undefined });
    else if (i.expected === 0) pairs.push({ a: t, b: i.cluster_id, label: 0, source: "controle_x", note: i.note ?? undefined });
    else if (i.note && TRAP.test(i.note)) pairs.push({ a: t, b: i.cluster_id, label: 0, source: "pieges_x", note: i.note });
  }
  // 3. Arbitrages d'événements (étape 2 de 0060), quand il y en a
  const decided = must(
    await c.from("event_candidates").select("a,b,decided").not("decided", "is", null),
    "arbitrages d'événements",
  ) as { a: number; b: number; decided: string }[];
  for (const d of decided) pairs.push({ a: d.a, b: d.b, label: d.decided === "meme_fait" ? 1 : 0, source: `evenements_${d.decided}` });
  // 4. Voisins refusés : quasi-doublons (empreinte actuelle >= 0,93) laissés séparés alors que la passe de rattrapage
  //    a examiné les deux news (notées, hors posts X seuls, à moins de 72 h) ; le plus souvent un sujet voisin
  const near = (
    await pages<{ a: number; b: number; similarity: number }>("quasi-doublons", (f, t) =>
      c.rpc("control_near_pairs", { p_min: 0.93, p_since: since, p_k: 10 }).order("a").order("b").range(f, t),
    )
  );
  const byId = new Map(news.map((n) => [n.id, n]));
  for (const p of near) {
    const x = byId.get(p.a), y = byId.get(p.b);
    if (!x || !y || x.x_only || y.x_only || !x.regroup_checked_at || !y.regroup_checked_at) continue;
    const gap = Math.abs(Date.parse(x.first_at ?? x.first_seen_at) - Date.parse(y.first_at ?? y.first_seen_at));
    if (gap <= 72 * 3600e3) pairs.push({ a: p.a, b: p.b, label: 0, source: "voisins_refuses" });
  }
  // Coût attendu : news notées par jour (chacune recalculée une fois en mode 'fr')
  const dayAgo = new Date(Date.now() - 86400e3).toISOString();
  const { count: scored24 } = await c.from("clusters").select("id", { count: "exact", head: true }).gte("scored_at", dayAgo).not("title_fr", "is", null);
  const { count: new24 } = await c.from("clusters").select("id", { count: "exact", head: true }).gte("first_seen_at", dayAgo).gt("source_count", 0);
  return { news, excerpt, pairs, scored24: scored24 ?? 0, new24: new24 ?? 0 };
}

async function vectors(texts: string[]): Promise<{ vecs: Float32Array[]; secs: number }> {
  const t0 = Date.now();
  const v = await embed(texts);
  return { vecs: v.map((x) => Float32Array.from(x)), secs: (Date.now() - t0) / 1000 };
}

async function main() {
  const t0 = Date.now();
  const { news, excerpt, pairs: rawPairs, scored24, new24 } = await load();
  // Corpus : les news qui ont un texte français (seules comparables avant / après)
  const corpus = news.filter((n) => frenchText(n) != null);
  const idx = new Map(corpus.map((n, i) => [n.id, i]));
  const src = corpus.map((n) => sourceText(n, excerpt.get(n.id)));
  const fr = corpus.map((n) => frenchText(n)!);
  say(`## Mesure des empreintes françaises (${MODEL}, ${DAYS} jours)`);
  say("");
  say(`${news.length} news lues, ${corpus.length} avec un texte français (comparées) ; lecture en ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
  const S = await vectors(src);
  const F = await vectors(fr);
  const chars = (v: string[]) => Math.round(v.reduce((s, x) => s + x.length, 0) / Math.max(1, v.length));
  say(`Calcul : origine ${S.secs.toFixed(1)} s (${(corpus.length / S.secs).toFixed(0)} textes/s, ${chars(src)} caractères en moyenne) ; ` +
    `français ${F.secs.toFixed(1)} s (${(corpus.length / F.secs).toFixed(0)} textes/s, ${chars(fr)} caractères en moyenne).`);
  say("");

  // Paires étiquetées présentes dans le corpus, sans doublon (la première étiquette l'emporte)
  const seen = new Set<string>();
  const pairs: (Pair & { i: number; j: number })[] = [];
  let missing = 0;
  for (const p of rawPairs) {
    const i = idx.get(p.a), j = idx.get(p.b);
    const k = `${Math.min(p.a, p.b)}-${Math.max(p.a, p.b)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (i == null || j == null) { missing++; continue; }
    pairs.push({ ...p, i, j });
  }
  // Paires au hasard (graine fixe : deux passages comparables)
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const random: [number, number][] = [];
  for (let k = 0; k < 5000 && corpus.length > 1; k++) {
    const i = Math.floor(rnd() * corpus.length), j = Math.floor(rnd() * corpus.length);
    if (i !== j) random.push([i, j]);
  }

  type Mode = { name: string; sim: (i: number, j: number) => number };
  const modes: Mode[] = [
    { name: "origine", sim: (i, j) => dot(S.vecs[i], S.vecs[j]) },
    { name: "français", sim: (i, j) => dot(F.vecs[i], F.vecs[j]) },
    // Une news pas encore notée (texte d'origine) face à une news notée (texte français), dans les deux sens
    { name: "mixte", sim: (i, j) => (dot(S.vecs[i], F.vecs[j]) + dot(F.vecs[i], S.vecs[j])) / 2 },
  ];
  const sources = [...new Set(pairs.map((p) => p.source))];
  say(`Paires étiquetées dans le corpus : ${pairs.length} (${missing} hors fenêtre ou sans texte français) — ` +
    sources.map((s) => `${s} ${pairs.filter((p) => p.source === s).length}`).join(", ") + ` ; ${random.length} paires au hasard.`);
  say("");

  // Volume sans étiquette : similarités des 10 plus proches voisines de chaque news, par mode
  const K = 10;
  const neighbourSims = (vecs: Float32Array[]) => {
    const all: number[] = [];
    const tops: [number, number, number][] = [];
    for (let i = 0; i < vecs.length; i++) {
      const best: [number, number][] = [];
      for (let j = 0; j < vecs.length; j++) {
        if (j === i) continue;
        const s = dot(vecs[i], vecs[j]);
        if (best.length < K) { best.push([s, j]); best.sort((x, y) => y[0] - x[0]); }
        else if (s > best[K - 1][0]) { best[K - 1] = [s, j]; best.sort((x, y) => y[0] - x[0]); }
      }
      for (const [s, j] of best) { all.push(s); if (i < j) tops.push([i, j, s]); }
    }
    return { all, tops };
  };
  const nS = neighbourSims(S.vecs);
  const nF = neighbourSims(F.vecs);

  const pos = pairs.filter((p) => p.label === 1);
  const hard = pairs.filter((p) => p.label === 0);
  say("| Mode | Médiane vraies | Médiane voisins | Médiane hasard | AUC vraies/hasard | AUC vraies/voisins | Rappel à 2 % de hasard (seuil) | Rappel à 10 % de voisins (seuil) |");
  say("|---|---|---|---|---|---|---|---|");
  const perMode = new Map<string, { pos: number[]; hard: number[]; rand: number[] }>();
  for (const m of modes) {
    const p = pos.map((x) => m.sim(x.i, x.j));
    const h = hard.map((x) => m.sim(x.i, x.j));
    const r = random.map(([i, j]) => m.sim(i, j));
    perMode.set(m.name, { pos: p, hard: h, rand: r });
    const a = recallAtFpr(p, r, 0.02), b = recallAtFpr(p, h, 0.1);
    say(`| ${m.name} | ${fmt(median(p))} | ${fmt(median(h))} | ${fmt(median(r))} | ${fmt(auc(p, r))} | ${fmt(auc(p, h))} | ` +
      `${a ? `${(a.recall * 100).toFixed(0)} % (${fmt(a.threshold)})` : "—"} | ${b ? `${(b.recall * 100).toFixed(0)} % (${fmt(b.threshold)})` : "—"} |`);
  }
  say("");

  say("### Seuils : actuel (texte d'origine) et proposé (texte français)");
  say("Seuil proposé = celui qui garde le même volume de paires parmi les 10 plus proches voisines de chaque news.");
  say("");
  say("| Seuil actuel | Paires voisines au-dessus (origine) | Seuil FR équivalent | Vraies paires au-dessus : origine → FR | Voisins au-dessus : origine → FR | Mixte : vraies / voisins au-dessus du seuil FR |");
  say("|---|---|---|---|---|---|");
  const eq = new Map<number, number>();
  const O = perMode.get("origine")!, Fm = perMode.get("français")!, M = perMode.get("mixte")!;
  for (const t of THRESHOLDS) {
    const e = equivalentThreshold(nS.all, nF.all, t) ?? t;
    eq.set(t, e);
    const pct = (v: number[], x: number) => (v.length ? `${v.filter((s) => s >= x).length}/${v.length}` : "—");
    say(`| ${t.toFixed(2)} | ${(shareAbove(nS.all, t) * 100).toFixed(2)} % | ${e.toFixed(3)} | ${pct(O.pos, t)} → ${pct(Fm.pos, e)} | ${pct(O.hard, t)} → ${pct(Fm.hard, e)} | ${pct(M.pos, e)} / ${pct(M.hard, e)} |`);
  }
  say("");

  // Rang de la jumelle parmi toutes les news du corpus (1 = la plus proche), pour les vraies paires
  if (pos.length) {
    say("### Vraies paires : similarité et rang de la jumelle (origine → français)");
    for (const p of pos.slice(0, 40)) {
      const rs = Math.min(rankOf(S.vecs, p.i, p.j), rankOf(S.vecs, p.j, p.i));
      const rf = Math.min(rankOf(F.vecs, p.i, p.j), rankOf(F.vecs, p.j, p.i));
      say(`- ${p.a}–${p.b} [${p.source}] ${fmt(dot(S.vecs[p.i], S.vecs[p.j]))} (rang ${rs}) → ${fmt(dot(F.vecs[p.i], F.vecs[p.j]))} (rang ${rf})${p.note ? ` — ${p.note}` : ""}`);
    }
    say("");
  }

  // Paires qui changent de côté du seuil de regroupement (0,93 → son équivalent), à relire pour étiqueter
  const e93 = eq.get(0.93)!;
  const title = (i: number) => (corpus[i].title_fr ?? corpus[i].title).slice(0, 90);
  const near72 = (i: number, j: number) =>
    Math.abs(Date.parse(corpus[i].first_at ?? corpus[i].first_seen_at) - Date.parse(corpus[j].first_at ?? corpus[j].first_seen_at)) <= 72 * 3600e3;
  const gained = nF.tops.filter(([i, j, s]) => s >= e93 && dot(S.vecs[i], S.vecs[j]) < 0.93 && near72(i, j))
    .map(([i, j, s]) => ({ i, j, f: s, o: dot(S.vecs[i], S.vecs[j]) })).sort((x, y) => y.f - y.o - (x.f - x.o));
  const lost = nS.tops.filter(([i, j, s]) => s >= 0.93 && dot(F.vecs[i], F.vecs[j]) < e93 && near72(i, j))
    .map(([i, j, s]) => ({ i, j, o: s, f: dot(F.vecs[i], F.vecs[j]) })).sort((x, y) => y.o - y.f - (x.o - x.f));
  say(`### Paires gagnées au seuil ${e93.toFixed(3)} en français (sous 0,93 avant, à moins de 72 h) : ${gained.length}`);
  for (const g of gained.slice(0, 30)) say(`- ${corpus[g.i].id}–${corpus[g.j].id} ${fmt(g.o)} → ${fmt(g.f)} : « ${title(g.i)} » / « ${title(g.j)} »`);
  say("");
  say(`### Paires perdues (au-dessus de 0,93 avant, sous ${e93.toFixed(3)} en français) : ${lost.length}`);
  for (const g of lost.slice(0, 30)) say(`- ${corpus[g.i].id}–${corpus[g.j].id} ${fmt(g.o)} → ${fmt(g.f)} : « ${title(g.i)} » / « ${title(g.j)} »`);
  say("");

  // Effet attendu sur le job embed : chaque news notée est recalculée une fois de plus
  const perText = (S.secs + F.secs) / (2 * Math.max(1, corpus.length));
  say("### Effet attendu sur le job embed (mode 'fr')");
  say(`Dernières 24 h : ${new24} news nouvelles, ${scored24} notées avec un titre français. Recalculs en plus : ~${Math.round(scored24 / 24)} par heure en moyenne ` +
    `(par paquets, au rythme de la notation), soit ~${(scored24 * perText).toFixed(0)} s de calcul par jour (${(perText * 1000).toFixed(0)} ms par texte ici). ` +
    `Bascule : ~${corpus.length} news de ${DAYS} jours à recalculer une fois, ${(corpus.length * perText).toFixed(0)} s environ (3 000 au plus par passage).`);
  say("");
  say(`Durée totale : ${((Date.now() - t0) / 1000).toFixed(0)} s. Rien n'a été écrit en base.`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out.join("\n") + "\n");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
