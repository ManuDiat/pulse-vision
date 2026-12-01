import "server-only";
/**
 * Mémoire de la carte adaptative (choix d'Emmanuel le 1/12/2026) : ce que la carte montrait quand Emmanuel l'a lue
 * (table cluster_reads), comparé à ce qu'elle montre maintenant. Sans IA. Sert au labo et à tout le site.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, type CardMemory, type Cluster } from "@/components/NewsCard";
import { shownSummary, type ReadLang } from "@/lib/readlang";
import { mostlyNonLatin } from "@/lib/script";
import { LANG_NAME } from "@/components/Flags";

export type { CardMemory };

const chunks = <T>(xs: T[], n = 200): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Nom de média lisible : jamais un nom en écriture non latine (règle du 28/11), on dit alors « média japonais » */
export function outletName(name: string | null | undefined, lang: string | null | undefined): string | null {
  if (!name) return null;
  // On garde la seule partie latine (« IT之家 ITHome » → « ITHome ») ; sinon « Média japonais »
  const latin = name
    .replace(/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!mostlyNonLatin(name) && latin === name) return name;
  if (/\p{Script=Latin}{3,}/u.test(latin)) return latin;
  return `Média ${(lang && LANG_NAME[lang]) || "étranger"}`;
}

/** Empreinte courte d'un texte (FNV-1a), pour savoir si la version longue a changé */
function textHash(t: string | null | undefined): string | null {
  if (!t) return null;
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193) >>> 0;
  return `${t.length}-${h.toString(36)}`;
}
/** Médias de la news (hors X), noms lisibles, sans doublon */
function outletsOf(c: Cluster): string[] {
  const out = new Set<string>();
  for (const a of c.articles) {
    const src = a.mentions.find((m) => m.sources && m.sources.kind !== "x")?.sources;
    if (!src) continue;
    const name = outletName(a.origin_name || src.name, src.lang ?? null);
    if (name) out.add(name);
  }
  return [...out];
}
export type ReadSnapshot = { lang: ReadLang; summary: string | null; why: string | null; long_hash: string | null; sources: string[]; popularity: number };
/** L'état servi d'une news, tel qu'il est gardé à la lecture */
export function snapshotOf(c: Cluster, mode: ReadLang): ReadSnapshot {
  return {
    lang: mode,
    summary: shownSummary(c, mode, describe(c).excerpt),
    why: c.why_fr ?? null,
    long_hash: textHash(c.long_fr),
    sources: outletsOf(c),
    popularity: Math.round(c.popularity ?? 0),
  };
}
const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const sentences = (t: string | null) =>
  (t ?? "")
    .split(/(?<=[.!?…])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Dernière lecture de chaque news et ce qui a changé depuis (memory null s'il n'y a rien de neuf : une hausse de
 * popularité seule ne compte pas). Table absente ou lecture refusée : rien, la carte fonctionne sans Mémoire.
 */
export async function loadMemories(supabase: SupabaseClient, clusters: Cluster[], mode: ReadLang): Promise<Map<number, { readAt: number; memory: CardMemory | null }>> {
  const out = new Map<number, { readAt: number; memory: CardMemory | null }>();
  if (!clusters.length) return out;
  type ReadRow = ReadSnapshot & { cluster_id: number; read_at: string };
  const rows: ReadRow[] = [];
  for (const ids of chunks(clusters.map((c) => c.id))) {
    const { data, error } = await supabase.from("cluster_reads").select("cluster_id, read_at, lang, summary, why, long_hash, sources, popularity").in("cluster_id", ids);
    if (error) return out;
    rows.push(...((data ?? []) as ReadRow[]));
  }
  const reads = new Map(rows.map((r) => [r.cluster_id, r]));
  for (const c of clusters) {
    const r = reads.get(c.id);
    if (!r) continue;
    const readAt = Date.parse(r.read_at);
    const now = snapshotOf(c, mode);
    // Phrases ajoutées : seulement dans la même langue de lecture, sinon tout paraîtrait nouveau
    const old = new Set(sentences(r.summary).map(norm));
    const added = r.lang === mode ? sentences(now.summary).filter((x) => !old.has(norm(x))) : [];
    const before = new Set(r.sources ?? []);
    const newSources = now.sources.filter((x) => !before.has(x));
    const longChanged = Boolean(now.long_hash) && now.long_hash !== r.long_hash;
    const changed = added.length > 0 || newSources.length > 0 || longChanged;
    out.set(c.id, { readAt, memory: changed ? { readAt, added, newSources, popFrom: r.popularity ?? 0, popTo: now.popularity, longChanged } : null });
  }
  return out;
}
