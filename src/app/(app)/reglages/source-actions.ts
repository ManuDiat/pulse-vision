"use server";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { checkPublicUrl } from "@/lib/url";
import { discoverFeeds, fetchPublic, parseFeedPreview, recognize, slugHost, suggest, type Candidate, type FeedPreview, type Kind, type Suggestion } from "@/lib/feed";

/**
 * Actions de l'onglet Sources : chaque changement s'enregistre tout de suite et renvoie
 * un résultat à afficher (pas de rechargement de page).
 */

const KINDS: readonly Kind[] = ["rss", "arxiv", "hn", "reddit", "github", "hf_models", "hf_papers", "x"];
export type { Candidate, Kind };

// Format attendu de l'identifiant selon le type
const ID_PATTERNS: Record<Exclude<Kind, "rss">, RegExp> = {
  arxiv: /^[a-z\-]+(\.[A-Za-z\-]+)?$/,
  hn: /^(front_page|recent)$/,
  reddit: /^[A-Za-z0-9_]{2,21}$/,
  github: /^[a-z0-9][a-z0-9\-]{0,49}$/,
  hf_models: /^trending$/,
  hf_papers: /^daily$/,
  x: /^[A-Za-z0-9_]{1,15}$/,
};

export type Result = { ok: true; message?: string } | { ok: false; error: string };

export type SourcePatch = {
  name?: string;
  reliability?: number;
  default_category?: string | null;
  needs_ai_filter?: boolean;
  active?: boolean;
  official?: boolean;
};

function refresh() {
  revalidatePath("/reglages");
  revalidatePath("/", "layout");
}

/** Vérifie le patch reçu du navigateur : types exacts, sinon refus (les actions serveur sont des points d'entrée publics). */
function cleanPatch(p: SourcePatch): SourcePatch | null {
  if (!p || typeof p !== "object") return null;
  const out: SourcePatch = {};
  if (p.name !== undefined) {
    if (typeof p.name !== "string") return null;
    const n = p.name.trim().slice(0, 100);
    if (!n) return null;
    out.name = n;
  }
  if (p.reliability !== undefined) {
    if (!Number.isInteger(p.reliability) || p.reliability < 1 || p.reliability > 5) return null;
    out.reliability = p.reliability;
  }
  if (p.default_category !== undefined) {
    if (p.default_category !== null && typeof p.default_category !== "string") return null;
    out.default_category = p.default_category ? p.default_category.slice(0, 40) : null;
  }
  if (p.needs_ai_filter !== undefined) {
    if (typeof p.needs_ai_filter !== "boolean") return null;
    out.needs_ai_filter = p.needs_ai_filter;
  }
  if (p.active !== undefined) {
    if (typeof p.active !== "boolean") return null;
    out.active = p.active;
  }
  if (p.official !== undefined) {
    if (typeof p.official !== "boolean") return null;
    out.official = p.official;
  }
  return Object.keys(out).length ? out : null;
}

const ids = (list: unknown): number[] =>
  Array.isArray(list) ? [...new Set(list.filter((n): n is number => Number.isInteger(n) && n > 0))].slice(0, 500) : [];

/** Modifie une ou plusieurs sources (réglage dans le panneau ou action groupée). */
export async function updateSources(idList: number[], patch: SourcePatch): Promise<Result> {
  await requireAuth();
  const target = ids(idList);
  const clean = cleanPatch(patch);
  if (!target.length || !clean) return { ok: false, error: "Valeur refusée." };
  const { error, count } = await db().from("sources").update(clean, { count: "exact" }).in("id", target);
  if (error) return { ok: false, error: error.message };
  refresh();
  if (!count) return { ok: false, error: "Source introuvable : elle a peut-être été supprimée." };
  if (count < target.length) return { ok: true, message: `${count} sources modifiées, ${target.length - count} introuvables.` };
  return { ok: true, message: target.length > 1 ? `${count} sources modifiées.` : "Enregistré." };
}

/** Suppression définitive : enlève aussi ses articles et recalcule les news concernées. */
export async function removeSource(id: number): Promise<Result> {
  await requireAuth();
  const { error } = await db().rpc("delete_source", { p_id: ids([id])[0] ?? 0 });
  if (error) return { ok: false, error: error.message };
  refresh();
  return { ok: true, message: "Source supprimée avec ses articles." };
}

// ---------- Ajout guidé ----------


export type Detection =
  | { ok: true; candidates: Candidate[]; suggestion: Suggestion; note?: string }
  | { ok: false; error: string };

/** Lien collé → sources possibles, avec aperçu et réglages proposés. */
export async function detectSource(input: string): Promise<Detection> {
  await requireAuth();
  try {
    return await detect(input);
  } catch (e) {
    return { ok: false, error: `La recherche a échoué : ${e instanceof Error ? e.message : "erreur inconnue"}.` };
  }
}

async function detect(input: string): Promise<Detection> {
  const raw = String(input ?? "").trim().slice(0, 500);
  if (!raw) return { ok: false, error: "Colle un lien ou un @compte." };
  const supabase = db();
  const { data: cats } = await supabase.from("categories").select("slug").eq("active", true);
  const slugs = (cats ?? []).map((c) => c.slug as string);

  let candidates: Candidate[];
  let note: string | undefined;
  const known = recognize(raw);
  if (known) {
    candidates = [known];
    if (known.kind === "reddit") note = "Reddit est en pause dans la collecte pour l'instant : la source sera gardée pour plus tard.";
    if (known.kind === "x") note = "Les comptes X n'ont pas d'aperçu : leurs posts arriveront à la prochaine collecte.";
  } else {
    const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const problem = await checkPublicUrl(url);
    if (problem) return { ok: false, error: `Adresse refusée : ${problem}.` };
    const { feeds, reason } = await discoverFeeds(url);
    if (!feeds.length) return { ok: false, error: reason ?? "Aucun flux trouvé." };
    candidates = feeds.map((f) => ({ kind: "rss" as const, url: f.url, name: (f.preview.title || slugHost(f.url)).slice(0, 100), preview: f.preview, existing: null }));
  }

  // Doublons
  const { data: dup } = await supabase
    .from("sources")
    .select("name, kind, url")
    .in("url", candidates.map((c) => c.url));
  for (const c of candidates) c.existing = (dup ?? []).find((d) => d.kind === c.kind && d.url.toLowerCase() === c.url.toLowerCase())?.name ?? null;

  const first = candidates[0];
  const suggestion = suggest([first.name, ...(first.preview?.items ?? [])], first.kind, slugs);
  return { ok: true, candidates, suggestion, note };
}

export type NewSource = {
  kind: Kind;
  url: string;
  name: string;
  reliability: number;
  default_category: string | null;
  needs_ai_filter: boolean;
};

export async function createSource(s: NewSource): Promise<Result> {
  await requireAuth();
  if (!s || typeof s !== "object") return { ok: false, error: "Valeur refusée." };
  const kind = s.kind;
  const name = String(s.name ?? "").trim().slice(0, 100);
  let url = String(s.url ?? "").trim().slice(0, 500);
  if (kind === "x") url = url.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
  if (!KINDS.includes(kind) || !name || !url) return { ok: false, error: "Type, nom et adresse sont obligatoires." };
  if (kind === "rss") {
    const problem = await checkPublicUrl(url);
    if (problem) return { ok: false, error: `Adresse refusée : ${problem}.` };
  } else if (!ID_PATTERNS[kind].test(url)) {
    return { ok: false, error: `Identifiant invalide pour ce type de source.` };
  }
  const r = Math.round(Number(s.reliability));
  const { error } = await db().from("sources").insert({
    name,
    kind,
    url,
    reliability: r >= 1 && r <= 5 ? r : 3,
    default_category: s.default_category ? String(s.default_category).slice(0, 40) : null,
    needs_ai_filter: s.needs_ai_filter === true,
    active: kind !== "reddit",
  });
  if (error) return { ok: false, error: /duplicate|unique/i.test(error.message) ? "Cette source est déjà enregistrée." : error.message };
  refresh();
  return {
    ok: true,
    message: kind === "reddit" ? `« ${name} » enregistrée en pause : Reddit n'est pas collecté pour l'instant.` : `« ${name} » ajoutée. Elle sera lue à la prochaine collecte.`,
  };
}

/** Teste un flux RSS maintenant, sans attendre la collecte (rien n'est enregistré). */
export async function testFeed(id: number): Promise<{ ok: true; preview: FeedPreview } | { ok: false; error: string }> {
  await requireAuth();
  const { data: s } = await db().from("sources").select("kind, url").eq("id", ids([id])[0] ?? 0).maybeSingle();
  if (!s || s.kind !== "rss") return { ok: false, error: "Seuls les flux RSS peuvent être testés d'ici." };
  try {
    const r = await fetchPublic(s.url);
    if (r.status >= 400) return { ok: false, error: `Le site répond toujours par une erreur ${r.status}.` };
    const preview = parseFeedPreview(r.text);
    return preview ? { ok: true, preview } : { ok: false, error: "La page répond, mais ce n'est pas un flux RSS valide." };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "Le site ne répond pas à temps." : `Site injoignable : ${(e as Error).message}.` };
  }
}
