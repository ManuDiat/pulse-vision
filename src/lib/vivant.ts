/**
 * Vues « site vivant » (maquettes V12, V13, V19, V20, V23, notées « à faire en vue » par Emmanuel le 01/12) :
 * La Une, Une à la fois, Bureau des inconnues, Banc d'essai du tri, Écran mural ambiant.
 * Ici : les lectures en base et la mise en forme des données (côté serveur). Les composants client
 * (ViewsVivantClient.tsx) ne reçoivent que des objets simples, déjà débarrassés de tout texte d'origine
 * en écriture non latine. Aucune écriture en base : seuls les votes de « Une à la fois » passent par
 * l'action existante setFeedbackState (src/app/actions.ts), via vote-store.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, type Cluster } from "@/components/NewsCard";
import { LANG_NAME } from "@/components/Flags";
import { shownNewsTitle, shownSummary, type ReadLang } from "@/lib/readlang";
import { mostlyNonLatin } from "@/lib/script";
import { loadFull } from "@/lib/tiers";
import { viewHref, type ViewBase } from "@/lib/viewdata";
import type { Magnitude } from "@/lib/magnitude";

/** Une news prête à afficher */
export type VItem = {
  id: number;
  title: string;
  /** Langue d'origine d'une source étrangère (drapeau), sinon null */
  lang: string | null;
  summary: string | null;
  /** « Pourquoi ça compte », écrit en français à la notation */
  why: string | null;
  theme: string | null;
  themeName: string | null;
  source: string | null;
  sources: number;
  /** Première apparition (ms) */
  at: number;
  /** Lien vers la loupe : un clic ouvre la carte complète par-dessus la vue (CardPeek) */
  href: string;
  m?: Magnitude;
  /** Poids de la news sans la fraîcheur (0-100) */
  score?: number;
  /** Priorité du classement (Briefing) */
  priority?: number;
};

/** Nom de média lisible : jamais un nom en écriture non latine (même règle que le labo) */
export function mediaName(name: string | null | undefined, lang: string | null | undefined): string | null {
  if (!name) return null;
  const latin = name.replace(/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!mostlyNonLatin(name) && latin === name) return name;
  if (/\p{Script=Latin}{3,}/u.test(latin)) return latin;
  return `Média ${(lang && LANG_NAME[lang]) || "étranger"}`;
}

/** Ce qu'une vue montre d'une news : rien tant qu'une source étrangère n'est pas traduite */
export function toItem(c: Cluster, mode: ReadLang, cats: Map<string, string>, base: ViewBase): VItem | null {
  const d = describe(c);
  if (d.awaitingTranslation) return null;
  const title = (mode === "fr" && c.title_fr ? c.title_fr : null) ?? shownNewsTitle(c, mode) ?? d.title;
  if (!title || mostlyNonLatin(title)) return null;
  const summary = shownSummary(c, mode, d.excerpt);
  return {
    id: c.id,
    title,
    lang: d.foreignLang,
    summary: summary && !mostlyNonLatin(summary) ? summary : null,
    why: c.why_fr,
    theme: c.category,
    themeName: c.category ? cats.get(c.category) ?? null : null,
    source: mediaName(d.mainSource, d.foreignLang),
    sources: d.sources.length,
    at: Date.parse(c.published_at ?? c.first_seen_at),
    href: viewHref(base, "loupe", { news: c.id }),
  };
}

/** Même règle de visibilité que la loupe : jamais une news écartée */
const visible = (c: Cluster) => c.verdict === 1 || (c.verdict == null && !c.ai_hidden);

/** Charge en entier et met en forme les news demandées ; celles qui ne s'affichent pas sont absentes de la Map */
export async function loadItems(
  supabase: SupabaseClient,
  ids: number[],
  mode: ReadLang,
  cats: { slug: string; name: string }[],
  base: ViewBase,
  opts: { onlyVisible?: boolean } = {},
): Promise<{ items: Map<number, VItem>; error: string | null }> {
  const items = new Map<number, VItem>();
  if (!ids.length) return { items, error: null };
  const { byId, error } = await loadFull(supabase, ids);
  if (error) return { items, error: error.message };
  const names = new Map(cats.map((c) => [c.slug, c.name]));
  for (const id of ids) {
    const c = byId.get(id);
    if (!c || (opts.onlyVisible !== false && !visible(c))) continue;
    const it = toItem(c, mode, names, base);
    if (it) items.set(id, it);
  }
  return { items, error: null };
}

// ---------------------------------------------------------------- V12 La Une

/** Une édition = une photo du classement (rank_snapshots, une à chaque collecte), dans l'ordre du Briefing */
export type Edition = { at: number; ids: number[]; priority: Record<number, number> };
export type UneData = {
  editions: Edition[];
  items: Record<number, VItem>;
  /** Arrivées depuis la dernière photo : notées (montrées) et en attente de note (comptées) */
  arrivals: VItem[];
  arrivalsTotal: number;
  pending: number;
  now: number;
};
/** Rangs gardés par édition : manchette, 2 à la une, 4 en rangée, 8 brèves */
export const UNE_DEPTH = 15;
const EDITIONS = 8;

export async function loadUne(supabase: SupabaseClient, mode: ReadLang, cats: { slug: string; name: string }[], base: ViewBase): Promise<{ data: UneData | null; error: string | null }> {
  const now = Date.now();
  // Une photo par heure environ : 14 h couvrent largement les 8 dernières éditions
  const since = new Date(now - 14 * 3600_000).toISOString();
  const { data, error } = await supabase
    .from("rank_snapshots")
    .select("at, cluster_id, rank, priority")
    .gte("at", since)
    .lte("rank", UNE_DEPTH + 10)
    .order("at", { ascending: false })
    .order("rank")
    .limit(2000);
  if (error) return { data: null, error: error.message };
  const byAt = new Map<string, { id: number; rank: number; p: number }[]>();
  for (const r of (data ?? []) as { at: string; cluster_id: number; rank: number; priority: number | null }[]) {
    const list = byAt.get(r.at) ?? [];
    list.push({ id: Number(r.cluster_id), rank: r.rank, p: r.priority ?? 0 });
    byAt.set(r.at, list);
  }
  const shots = [...byAt.entries()].sort((a, b) => Date.parse(b[0]) - Date.parse(a[0])).slice(0, EDITIONS).reverse();
  const allIds = [...new Set(shots.flatMap(([, l]) => l.map((x) => x.id)))];
  const lastAt = shots.length ? Date.parse(shots[shots.length - 1][0]) : now - 3600_000;
  // Arrivées depuis le dernier bouclage, mêmes filtres que les vues (hors dépôts, hors X seul, sources présentes)
  const arr = await supabase
    .from("clusters")
    .select("id, scored_at, first_at")
    .gt("first_at", new Date(lastAt).toISOString())
    .gt("source_count", 0)
    .eq("x_only", false)
    .or("kind.is.null,kind.neq.depot")
    .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
    .order("first_at", { ascending: false })
    .limit(300);
  const arrRows = (arr.data ?? []) as { id: number; scored_at: string | null; first_at: string }[];
  const scoredArr = arrRows.filter((r) => r.scored_at).slice(0, 6).map((r) => Number(r.id));
  const { items, error: itemsError } = await loadItems(supabase, [...allIds, ...scoredArr], mode, cats, base);
  if (itemsError) return { data: null, error: itemsError };
  const editions: Edition[] = shots.map(([at, list]) => {
    const kept = list.filter((x) => items.has(x.id)).sort((a, b) => a.rank - b.rank).slice(0, UNE_DEPTH);
    return { at: Date.parse(at), ids: kept.map((x) => x.id), priority: Object.fromEntries(kept.map((x) => [x.id, Math.round(x.p)])) };
  });
  return {
    data: {
      editions,
      items: Object.fromEntries([...items].filter(([id]) => allIds.includes(id))),
      arrivals: scoredArr.map((id) => items.get(id)).filter((x): x is VItem => !!x),
      arrivalsTotal: arrRows.length,
      pending: arrRows.filter((r) => !r.scored_at).length,
      now,
    },
    error: null,
  };
}

// ---------------------------------------------------------------- V19 Bureau des inconnues

export type InconnueStatus = "ouverte" | "partielle" | "repondue";
export type Inconnue = {
  id: number;
  text: string;
  createdAt: number;
  status: InconnueStatus;
  summary: string | null;
  open: string | null;
  progressAt: number | null;
  waiting: number;
  hitCount: number;
  hits: { id: number; title: string | null; href: string | null; contribution: string; at: number }[];
};

// ---------------------------------------------------------------- V20 Banc d'essai du tri

/** Ce qu'il faut pour refaire la priorité d'une news côté navigateur (src/lib/priority.ts) */
export type BancRow = {
  id: number;
  title: string;
  lang: string | null;
  href: string;
  theme: string | null;
  scope: number | null;
  consequence: number | null;
  editors: number;
  pr: number | null;
  relevance: number | null;
  verdict: number | null;
  followed: boolean;
  firstAt: number;
};

// ---------------------------------------------------------------- V23 Écran mural ambiant

/** Une affiche : un fait majeur, un signal précoce (un émetteur a parlé avant les rédactions) ou une question qui avance */
export type Poster = {
  role: "majeure" | "signal" | "question";
  item: VItem;
  /** Signal : qui a parlé en premier ; question : sa réponse du moment */
  note?: string | null;
  question?: { text: string; status: InconnueStatus } | null;
  /** Fraîcheur comptée depuis ce moment (question : dernière révision de la réponse) ; sinon la parution */
  since?: number;
};
