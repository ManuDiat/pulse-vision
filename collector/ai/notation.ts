// Notation à deux étages (choix d'Emmanuel du 2026-12-01, voir docs/passage-notation.md) :
// Haiku note tout le lot, puis Sonnet reprend la note et les textes des news que Haiku juge importantes.
// Le pilote (Opus) ne lit jamais les parts : ce script les découpe, choisit la reprise et fusionne.
// Usage :
//   npm run notation -- split  ai-pending.json   parts Haiku (ai-pending-h-N.json → ai-pending-h-N-res.json)
//   npm run notation -- review ai-pending.json   parts Sonnet pour les news importantes (ai-pending-s-N.json)
//   npm run notation -- merge  ai-pending.json ai-results.json   fusion, réparation, résultats prêts pour apply
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { logStats } from "../lib/steplog";
import { reviewStats } from "./review-stats";
import { readable } from "../lib/readable";

/** Taille maximale d'une part. Haiku : son tarif est multiplié par 5 au-delà de 100 000 jetons de contexte
 *  (tri du 01/12 21 h UTC : 3 $ de Haiku). Un sous-agent part de ~41 000 jetons, une part de 80 Ko en ajoutait ~45 000
 *  et la réponse autant : 45 Ko garde chaque sous-agent sous la barre. Sonnet n'a pas ce palier. */
const HAIKU_MAX = 45_000;
const SONNET_MAX = 150_000;
/** Champs que Sonnet reprend ; les champs des paquets (acteurs, lieux…) restent ceux de Haiku */
/** Sonnet juge seulement : la note, la nature, le masquage et la phrase « pourquoi ça compte ». Titres, résumés,
 *  traductions, doublons et champs des paquets restent ceux de Haiku (passage du 01/12 17 h UTC : Sonnet relisait
 *  les articles en entier, 3 $ par passage). */
const CORE = ["category", "fit", "value", "why_fr", "kind", "hide"];
const KINDS = new Set(["annonce", "etude", "outil", "depot", "opinion", "tutoriel", "autre"]);
const HIDES = new Set(["promo", "spam", "vide"]);

type Item = { id: number; light?: boolean; translate?: string; cut_title?: string; candidates?: { id: number }[] } & Record<string, unknown>;
type Lot = { items: Item[] } & Record<string, unknown>;
type Res = Record<string, unknown> & { id: number };

const stem = (file: string) => resolve(file).replace(/\.json$/, "");
/** Parts lues par les sous-agents : indentées, textes longs en morceaux (lib/readable.ts) */
const compact = (x: unknown) => readable(x);

function readLot(file: string): Lot {
  return JSON.parse(readFileSync(file, "utf8")) as Lot;
}

/** Contexte commun (thèmes, goûts, corrections…) recopié dans chaque part, sans les consignes du lot entier */
function context(lot: Lot): Record<string, unknown> {
  const { items: _items, instructions: _instructions, ...ctx } = lot;
  return ctx;
}

/** Découpe en parts d'au plus max octets ; une news plus grosse que la limite forme une part à elle seule */
function chunk(ctx: Record<string, unknown>, items: Item[], max: number): Item[][] {
  const parts: Item[][] = [];
  let cur: Item[] = [];
  for (const it of items) {
    if (cur.length && Buffer.byteLength(compact({ ...ctx, items: [...cur, it] })) > max) {
      parts.push(cur);
      cur = [];
    }
    cur.push(it);
  }
  if (cur.length) parts.push(cur);
  return parts;
}

function clean(base: string, tag: "h" | "s") {
  const dir = dirname(base);
  const prefix = `${basename(base)}-${tag}-`;
  for (const f of readdirSync(dir)) if (f.startsWith(prefix)) rmSync(resolve(dir, f));
}

function writeParts(base: string, tag: "h" | "s", ctx: Record<string, unknown>, parts: Item[][]) {
  clean(base, tag);
  parts.forEach((items, k) => {
    const input = `${base}-${tag}-${k + 1}.json`;
    writeFileSync(input, compact({ ...ctx, items }));
    console.log(`part ${tag}-${k + 1} : ${items.length} news, ${Math.round(Buffer.byteLength(compact({ ...ctx, items })) / 1024)} Ko → entrée ${input} → résultats ${input.replace(/\.json$/, "-res.json")}`);
  });
}

/** Parts dont le sous-agent n'a pas rendu toutes les news (« h-3 : 12/15 ») */
function incomplete(base: string, tag: "h" | "s", results: Map<number, Res>): string[] {
  const dir = dirname(base);
  const re = new RegExp(`^${basename(base).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-${tag}-(\\d+)\\.json$`);
  const out: string[] = [];
  for (const f of readdirSync(dir).filter((f) => re.test(f)).sort()) {
    try {
      const ids = (JSON.parse(readFileSync(resolve(dir, f), "utf8")) as { items: { id: number }[] }).items.map((i) => i.id);
      const seen = ids.filter((id) => results.has(id)).length;
      if (seen < ids.length) out.push(`${f.replace(/\.json$/, "").split("-").slice(-2).join("-")} : ${seen}/${ids.length}`);
    } catch {
      /* part illisible : déjà signalée par readResults */
    }
  }
  return out;
}

function readResults(base: string, tag: "h" | "s"): { results: Map<number, Res>; missing: string[] } {
  const results = new Map<number, Res>();
  const missing: string[] = [];
  const dir = dirname(base);
  const re = new RegExp(`^${basename(base).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-${tag}-(\\d+)\\.json$`);
  for (const f of readdirSync(dir).filter((f) => re.test(f)).sort()) {
    const res = resolve(dir, f.replace(/\.json$/, "-res.json"));
    try {
      const raw = JSON.parse(readFileSync(res, "utf8")) as unknown;
      const arr = Array.isArray(raw) ? raw : Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : null;
      if (!arr) throw new Error("pas un tableau");
      for (const o of arr) if (o && typeof o === "object" && Number.isInteger((o as Res).id)) results.set((o as Res).id, o as Res);
    } catch {
      missing.push(f.replace(/\.json$/, "").split("-").slice(-2).join("-"));
    }
  }
  return { results, missing };
}

/**
 * Une news mérite la reprise par Sonnet : jugée importante par Haiku, masquée comme promo ou spam, ou pas notée du tout.
 * Un masquage « vide » n'est pas repris (passage du 01/12 13 h UTC : 188 reprises sur 300, trop cher).
 */
function needsReview(r: Res | undefined): boolean {
  if (!r) return true;
  return (typeof r.fit === "number" && r.fit >= 2) || r.hide === "promo" || r.hide === "spam";
}

/** Fiche courte pour Sonnet : le travail de Haiku et le début de l'article, pas le texte complet */
function brief(it: Item, h: Res | undefined): Record<string, unknown> {
  const articles = Array.isArray(it.articles) ? (it.articles as Record<string, unknown>[]) : [];
  const text = articles.map((a) => (typeof a.content === "string" && a.content) || (typeof a.excerpt === "string" && a.excerpt) || "").find(Boolean) ?? "";
  const sources = articles.flatMap((a) => (Array.isArray(a.sources) ? (a.sources as { name?: string; reliability?: number }[]) : [])).map((x) => `${x.name ?? "?"} (${x.reliability ?? "?"})`);
  return {
    id: it.id,
    title: it.title,
    light: it.light ?? false,
    sources: [...new Set(sources)].slice(0, 6),
    debut: String(text).slice(0, 700),
    haiku: h ? { title_fr: h.title_fr, summary_fr: h.summary_fr, category: h.category, fit: h.fit, value: h.value, kind: h.kind, hide: h.hide } : null,
  };
}

/** Répare ce qui peut l'être sans relire la news ; renvoie null si l'entrée reste inutilisable */
function repair(r: Res, it: Item, notes: string[]): Res | null {
  const o: Res = { ...r };
  const note = (v: unknown) => v === 0 || v === 1 || v === 2 || v === 3;
  if (!note(o.fit) || !note(o.value)) return notes.push(`${it.id} : fit/value manquants`), null;
  if (typeof o.title_fr !== "string" || !o.title_fr.trim()) return notes.push(`${it.id} : title_fr manquant`), null;
  if (o.title_fr.length > 300) o.title_fr = o.title_fr.slice(0, 300);
  const foreign = !!it.translate;
  const needSummary = !it.light || foreign;
  if (typeof o.summary_fr === "string" && o.summary_fr.length > 2000) o.summary_fr = o.summary_fr.slice(0, 2000);
  if (needSummary && (typeof o.summary_fr !== "string" || !o.summary_fr.trim())) return notes.push(`${it.id} : summary_fr manquant`), null;
  if (foreign) {
    if (typeof o.title_en !== "string" || !o.title_en.trim() || typeof o.summary_en !== "string" || !o.summary_en.trim())
      return notes.push(`${it.id} : traduction anglaise manquante`), null;
    o.title_en = o.title_en.slice(0, 300);
    o.summary_en = o.summary_en.slice(0, 2000);
  } else {
    delete o.title_en;
    delete o.summary_en;
  }
  if (o.title_full !== undefined && o.title_full !== null && (!it.cut_title || typeof o.title_full !== "string" || !o.title_full.trim())) delete o.title_full;
  if (typeof o.title_full === "string") o.title_full = o.title_full.slice(0, 300);
  if (o.why_fr !== undefined && o.why_fr !== null && (typeof o.why_fr !== "string" || o.why_fr.length > 400)) o.why_fr = null;
  if (o.category !== null && typeof o.category !== "string") o.category = null;
  if (o.kind !== undefined && o.kind !== null && !KINDS.has(o.kind as string)) o.kind = null;
  if (o.hide !== undefined && o.hide !== null && !HIDES.has(o.hide as string)) o.hide = null;
  const cands = new Set((it.candidates ?? []).map((c) => c.id));
  if (o.same_event_as !== undefined && o.same_event_as !== null && !cands.has(o.same_event_as as number)) o.same_event_as = null;
  delete o.relevance;
  delete o.reason;
  return o;
}

function main() {
  const [mode, pendingFile = "ai-pending.json", out = "ai-results.json"] = process.argv.slice(2);
  if (!existsSync(pendingFile)) throw new Error(`${pendingFile} introuvable : lancer d'abord npm run pending.`);
  const lot = readLot(pendingFile);
  const base = stem(pendingFile);
  const ctx = context(lot);
  const byId = new Map(lot.items.map((i) => [i.id, i]));

  if (mode === "split") {
    clean(base, "s");
    if (!lot.items.length) return console.log("Lot vide : rien à noter.");
    writeParts(base, "h", ctx, chunk(ctx, lot.items, HAIKU_MAX));
    return;
  }

  if (mode === "review") {
    const { results, missing } = readResults(base, "h");
    if (missing.length) console.log(`Parts Haiku sans résultat lisible : ${missing.join(", ")} (leurs news passent toutes à Sonnet).`);
    const partialH = incomplete(base, "h", results);
    if (partialH.length) console.log(`Parts incomplètes (Haiku) : ${partialH.join(", ")} ; les news manquantes passent à Sonnet.`);
    const items = lot.items.filter((i) => needsReview(results.get(i.id)));
    console.log(`${results.size} news notées par Haiku ; ${items.length} à reprendre par Sonnet (importantes, promo ou spam, manquantes).`);
    if (!items.length) return clean(base, "s");
    writeParts(base, "s", ctx, chunk(ctx, items.map((i) => brief(i, results.get(i.id)) as Item), SONNET_MAX));
    return;
  }

  if (mode === "merge") {
    const haiku = readResults(base, "h");
    const sonnet = readResults(base, "s");
    if (sonnet.missing.length) console.log(`Parts Sonnet sans résultat lisible : ${sonnet.missing.join(", ")} (la note de Haiku est gardée).`);
    const partialS = incomplete(base, "s", sonnet.results);
    if (partialS.length) console.log(`Parts incomplètes (Sonnet) : ${partialS.join(", ")} ; la note de Haiku est gardée pour les news manquantes.`);
    const notes: string[] = [];
    const final: Res[] = [];
    let reviewed = 0;
    const compared: { h: Res; s: Res }[] = [];
    for (const it of lot.items) {
      const h = haiku.results.get(it.id);
      const s = sonnet.results.get(it.id);
      let r: Res | undefined = h;
      if (s) {
        reviewed++;
        if (h) compared.push({ h, s });
        // Sonnet a le dernier mot sur la note et les textes ; Haiku garde les champs des paquets
        r = { ...(h ?? {}), id: it.id } as Res;
        for (const k of CORE) if (k in s) r[k] = s[k];
        if (!h) Object.assign(r, s);
      }
      if (!r) {
        notes.push(`${it.id} : non notée`);
        continue;
      }
      const ok = repair(r, it, notes);
      if (ok) final.push(ok);
    }
    writeFileSync(out, JSON.stringify(final));
    if (compared.length) logStats("reprises", reviewStats(compared));
    console.log(`${final.length} news prêtes dans ${out} (${reviewed} reprises par Sonnet), ${lot.items.length - final.length} laissées pour le passage suivant.`);
    if (notes.length) console.log(`Laissées de côté : ${notes.join(" ; ")}`);
    return;
  }

  throw new Error("Usage : npm run notation -- split|review|merge ai-pending.json [ai-results.json]");
}

try {
  main();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
