"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { checkPublicUrl } from "@/lib/url";

const KINDS = ["rss", "arxiv", "hn", "reddit", "github", "hf_models", "hf_papers"] as const;
type Kind = (typeof KINDS)[number];

// Format attendu du champ « URL ou identifiant » selon le type
const ID_PATTERNS: Record<Exclude<Kind, "rss">, RegExp> = {
  arxiv: /^[a-z\-]+(\.[A-Za-z\-]+)?$/,
  hn: /^(front_page|recent)$/,
  reddit: /^[A-Za-z0-9_]{2,21}$/,
  github: /^[a-z0-9][a-z0-9\-]{0,49}$/,
  hf_models: /^trending$/,
  hf_papers: /^daily$/,
};

function done(message?: string): never {
  revalidatePath("/reglages");
  revalidatePath("/", "layout");
  redirect(message ? `/reglages?msg=${encodeURIComponent(message)}` : "/reglages");
}

function int(v: FormDataEntryValue | null, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);

export async function addSource(form: FormData) {
  await requireAuth();
  const kind = String(form.get("kind")) as Kind;
  const name = text(form.get("name"), 100);
  const url = text(form.get("url"), 500);
  if (!KINDS.includes(kind) || !name || !url) done("Type, nom et URL sont obligatoires.");
  if (kind === "rss") {
    const problem = await checkPublicUrl(url);
    if (problem) done(`URL refusée : ${problem}.`);
  } else if (!ID_PATTERNS[kind].test(url)) {
    done(`Identifiant invalide pour le type ${kind}.`);
  }
  const { error } = await db().from("sources").insert({
    name,
    kind,
    url,
    reliability: int(form.get("reliability"), 1, 5, 3),
    default_category: text(form.get("default_category"), 40) || null,
    needs_ai_filter: form.get("needs_ai_filter") === "on",
  });
  done(error ? `Erreur : ${error.message}` : `Source « ${name} » ajoutée. Elle sera lue à la prochaine collecte.`);
}

export async function updateSource(form: FormData) {
  await requireAuth();
  const { error } = await db()
    .from("sources")
    .update({
      reliability: int(form.get("reliability"), 1, 5, 3),
      default_category: text(form.get("default_category"), 40) || null,
      needs_ai_filter: form.get("needs_ai_filter") === "on",
      active: form.get("active") === "on",
    })
    .eq("id", int(form.get("id"), 1, 2 ** 31 - 1, 0));
  done(error ? `Erreur : ${error.message}` : "Source enregistrée.");
}

/** Suppression définitive : enlève aussi ses articles et recalcule les news concernées. */
export async function deleteSource(form: FormData) {
  await requireAuth();
  const { error } = await db().rpc("delete_source", { p_id: int(form.get("id"), 1, 2 ** 31 - 1, 0) });
  done(error ? `Erreur : ${error.message}` : "Source supprimée avec ses articles.");
}

function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export async function addCategory(form: FormData) {
  await requireAuth();
  const name = text(form.get("name"), 80);
  const slug = slugify(name);
  if (!slug) done("Nom de catégorie invalide.");
  const { error } = await db().from("categories").insert({
    slug,
    name,
    description: text(form.get("description"), 300) || null,
    position: int(form.get("position"), 0, 9999, 100),
  });
  done(error ? `Erreur : ${error.message}` : `Catégorie « ${name} » ajoutée.`);
}

export async function updateCategory(form: FormData) {
  await requireAuth();
  const name = text(form.get("name"), 80);
  if (!name) done("Le nom ne peut pas être vide.");
  const { error } = await db()
    .from("categories")
    .update({
      name,
      description: text(form.get("description"), 300) || null,
      position: int(form.get("position"), 0, 9999, 100),
      active: form.get("active") === "on",
    })
    .eq("id", int(form.get("id"), 1, 2 ** 31 - 1, 0));
  done(error ? `Erreur : ${error.message}` : "Catégorie enregistrée.");
}

export async function deleteCategory(form: FormData) {
  await requireAuth();
  const { error } = await db().from("categories").delete().eq("id", int(form.get("id"), 1, 2 ** 31 - 1, 0));
  done(error ? `Erreur : ${error.message}` : "Catégorie supprimée (les news concernées n'ont plus de catégorie).");
}
