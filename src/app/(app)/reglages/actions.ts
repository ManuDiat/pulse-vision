"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";

type Tab = "categories" | "sujets";

/** Revient sur l'onglet d'où vient le formulaire, avec un message. */
function done(tab: Tab, message?: string): never {
  revalidatePath("/reglages");
  revalidatePath("/", "layout");
  const q = new URLSearchParams({ onglet: tab });
  if (message) q.set("msg", message);
  redirect(`/reglages?${q}`);
}

function int(v: FormDataEntryValue | null, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);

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
  if (!slug) done("categories", "Nom de catégorie invalide.");
  const { error } = await db().from("categories").insert({
    slug,
    name,
    description: text(form.get("description"), 300) || null,
    position: int(form.get("position"), 0, 9999, 100),
  });
  done("categories", error ? `Erreur : ${error.message}` : `Catégorie « ${name} » ajoutée.`);
}

export async function updateCategory(form: FormData) {
  await requireAuth();
  const name = text(form.get("name"), 80);
  if (!name) done("categories", "Le nom ne peut pas être vide.");
  const { error } = await db()
    .from("categories")
    .update({
      name,
      description: text(form.get("description"), 300) || null,
      position: int(form.get("position"), 0, 9999, 100),
      active: form.get("active") === "on",
    })
    .eq("id", int(form.get("id"), 1, 2 ** 31 - 1, 0));
  done("categories", error ? `Erreur : ${error.message}` : "Catégorie enregistrée.");
}

export async function deleteCategory(form: FormData) {
  await requireAuth();
  const { error } = await db().from("categories").delete().eq("id", int(form.get("id"), 1, 2 ** 31 - 1, 0));
  done("categories", error ? `Erreur : ${error.message}` : "Catégorie supprimée (les news concernées n'ont plus de catégorie).");
}

/** Liste saisie (une variante par virgule ou par ligne) : nettoyée, sans doublon. */
function list(v: FormDataEntryValue | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of String(v ?? "").split(/[,\n;]/)) {
    const t = raw.trim().replace(/\s+/g, " ").slice(0, 60);
    if (t.length >= 2 && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
    if (out.length >= 30) break;
  }
  return out;
}

function topicFields(form: FormData) {
  return {
    name: text(form.get("name"), 60),
    terms: list(form.get("terms")),
    ambiguous: list(form.get("ambiguous")),
    context: list(form.get("context")),
    excludes: list(form.get("excludes")),
    position: int(form.get("position"), 0, 9999, 100),
    ai_key_dates: form.get("ai_key_dates") === "on",
  };
}

function topicProblem(f: ReturnType<typeof topicFields>): string | null {
  if (!f.name) return "Le nom du sujet est obligatoire.";
  if (!f.terms.length && !f.ambiguous.length) return "Ajoute au moins une variante pour reconnaître le sujet.";
  if (f.ambiguous.length && !f.context.length) return "Les variantes à confirmer ont besoin d'au moins un mot de contexte.";
  return null;
}

/** Rattache les news de toute l'archive (90 jours) au sujet et renvoie le message de fin. */
async function matchTopic(id: number, name: string): Promise<string> {
  const { data, error } = await db().rpc("refresh_topic_matches", { p_topic: id, p_ids: null, p_days: 90 });
  if (error) return `Sujet « ${name} » enregistré, mais la recherche des news a échoué : ${error.message}`;
  const n = Number(data ?? 0);
  // Les tendances des semaines passées sont recalculées avec les nouvelles variantes (non bloquant)
  await db().rpc("refresh_weekly_counts", { p_recent: 12 });
  return `Sujet « ${name} » enregistré : ${n} news trouvée${n > 1 ? "s" : ""} sur les 90 derniers jours.`;
}

export async function addTopic(form: FormData) {
  await requireAuth();
  const f = topicFields(form);
  const problem = topicProblem(f);
  if (problem) done("sujets", problem);
  const base = slugify(f.name) || "sujet";
  const { data: taken } = await db().from("topics").select("slug").like("slug", `${base}%`);
  const used = new Set((taken ?? []).map((t) => t.slug));
  let slug = base;
  for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
  const { data, error } = await db().from("topics").insert({ ...f, slug }).select("id").single();
  if (error || !data) done("sujets", `Erreur : ${error?.message ?? "sujet non créé"}`);
  done("sujets", await matchTopic(data.id, f.name));
}

export async function updateTopic(form: FormData) {
  await requireAuth();
  const id = int(form.get("id"), 1, 2 ** 31 - 1, 0);
  const f = topicFields(form);
  const problem = topicProblem(f);
  if (problem) done("sujets", problem);
  const { error } = await db().from("topics").update(f).eq("id", id);
  if (error) done("sujets", `Erreur : ${error.message}`);
  done("sujets", await matchTopic(id, f.name));
}

export async function deleteTopic(form: FormData) {
  await requireAuth();
  const id = int(form.get("id"), 1, 2 ** 31 - 1, 0);
  const supabase = db();
  // Un sujet qui a des dates clés est archivé : sa frise reste consultable, il ne reçoit plus de news
  const { count } = await supabase
    .from("topic_milestones")
    .select("id", { count: "exact", head: true })
    .eq("topic_id", id)
    .is("removed_at", null);
  if (count) {
    const { error } = await supabase.from("topics").update({ archived_at: new Date().toISOString() }).eq("id", id);
    if (!error) await supabase.from("cluster_topics").delete().eq("topic_id", id);
    done(
      "sujets",
      error
        ? `Erreur : ${error.message}`
        : `Sujet archivé : ses ${count} date${count > 1 ? "s" : ""} clé${count > 1 ? "s" : ""} restent dans la frise. Tu peux le restaurer plus bas.`,
    );
  }
  const { error } = await supabase.from("topics").delete().eq("id", id);
  done("sujets", error ? `Erreur : ${error.message}` : "Sujet retiré. Les news restent dans le fil, tes votes sont conservés.");
}

export async function restoreTopic(form: FormData) {
  await requireAuth();
  const id = int(form.get("id"), 1, 2 ** 31 - 1, 0);
  const { data, error } = await db().from("topics").update({ archived_at: null }).eq("id", id).select("name").single();
  if (error || !data) done("sujets", `Erreur : ${error?.message ?? "sujet introuvable"}`);
  done("sujets", await matchTopic(id, data.name));
}

/** Suppression définitive d'un sujet archivé, avec sa frise. */
export async function purgeTopic(form: FormData) {
  await requireAuth();
  const id = int(form.get("id"), 1, 2 ** 31 - 1, 0);
  const { error } = await db().from("topics").delete().eq("id", id).not("archived_at", "is", null);
  done("sujets", error ? `Erreur : ${error.message}` : "Sujet et dates clés supprimés définitivement.");
}
