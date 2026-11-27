"use server";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";

/** Actions de l'onglet Catégories : enregistrement immédiat, résultat affiché sans recharger la page. */

export type Result = { ok: true; message?: string } | { ok: false; error: string };
export type CategoryPatch = { name?: string; description?: string | null; active?: boolean };

function refresh() {
  revalidatePath("/reglages");
  revalidatePath("/", "layout");
}

const validId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;

function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export async function saveCategory(id: number, patch: CategoryPatch): Promise<Result> {
  await requireAuth();
  if (!validId(id) || !patch || typeof patch !== "object") return { ok: false, error: "Valeur refusée." };
  const out: CategoryPatch = {};
  if (patch.name !== undefined) {
    if (typeof patch.name !== "string" || !patch.name.trim()) return { ok: false, error: "Le nom ne peut pas être vide." };
    out.name = patch.name.trim().slice(0, 80);
  }
  if (patch.description !== undefined) {
    if (patch.description !== null && typeof patch.description !== "string") return { ok: false, error: "Valeur refusée." };
    out.description = patch.description?.trim().slice(0, 300) || null;
  }
  if (patch.active !== undefined) {
    if (typeof patch.active !== "boolean") return { ok: false, error: "Valeur refusée." };
    out.active = patch.active;
  }
  if (!Object.keys(out).length) return { ok: false, error: "Rien à enregistrer." };
  const { error, count } = await db().from("categories").update(out, { count: "exact" }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (!count) return { ok: false, error: "Catégorie introuvable." };
  refresh();
  return { ok: true, message: "Enregistré." };
}

/** Nouvel ordre d'affichage : les positions sont renumérotées 10, 20, 30… */
export async function reorderCategories(ids: number[]): Promise<Result> {
  await requireAuth();
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(validId)) return { ok: false, error: "Valeur refusée." };
  const supabase = db();
  const results = await Promise.all(ids.map((id, i) => supabase.from("categories").update({ position: (i + 1) * 10 }).eq("id", id)));
  const failed = results.find((r) => r.error);
  if (failed?.error) return { ok: false, error: failed.error.message };
  refresh();
  return { ok: true, message: "Ordre enregistré." };
}

export async function createCategory(name: string, description: string): Promise<Result> {
  await requireAuth();
  const n = typeof name === "string" ? name.trim().slice(0, 80) : "";
  const slug = slugify(n);
  if (!slug) return { ok: false, error: "Donne un nom à la catégorie." };
  const supabase = db();
  const { data: last } = await supabase.from("categories").select("position").order("position", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("categories").insert({
    slug,
    name: n,
    description: typeof description === "string" ? description.trim().slice(0, 300) || null : null,
    position: (last?.position ?? 0) + 10,
  });
  if (error) return { ok: false, error: /duplicate|unique/i.test(error.message) ? "Une catégorie porte déjà ce nom." : error.message };
  refresh();
  return { ok: true, message: `Catégorie « ${n} » ajoutée en bas de la liste.` };
}

export async function removeCategory(id: number): Promise<Result> {
  await requireAuth();
  if (!validId(id)) return { ok: false, error: "Valeur refusée." };
  const { error } = await db().from("categories").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  refresh();
  return { ok: true, message: "Catégorie supprimée." };
}
