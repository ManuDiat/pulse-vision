"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

/** Retour vers la frise (seulement une adresse de la frise, jamais une adresse externe). */
function back(form: FormData, message: string): never {
  const raw = String(form.get("retour") ?? "");
  const base = /^\/frise(\?[\w=&%.-]*)?$/.test(raw) ? raw : "/frise";
  const url = new URL(base, "http://x");
  url.searchParams.delete("ajout");
  url.searchParams.set("msg", message);
  revalidatePath("/frise");
  revalidatePath("/archives");
  redirect(`${url.pathname}?${url.searchParams.toString()}`);
}

/** Date AAAA-MM-JJ réelle (le 31 février est refusé, pas converti en mars). */
function validDate(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

/** Identifiant entier positif sous forme canonique (chaîne, pour ne jamais arrondir un grand nombre). */
const idOf = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return /^[1-9][0-9]{0,17}$/.test(s) ? s : null;
};

function fields(form: FormData) {
  const topic = String(form.get("topic_id") ?? "");
  const date = String(form.get("event_date") ?? "");
  const url = text(form.get("url"), 1000);
  return {
    topic_id: /^[1-9][0-9]{0,8}$/.test(topic) ? Number(topic) : null,
    event_date: validDate(date) ? date : "",
    title: text(form.get("title"), 300),
    note: String(form.get("note") ?? "").trim().slice(0, 1000) || null,
    url: url || null,
  };
}

function problem(f: ReturnType<typeof fields>): string | null {
  if (!f.event_date) return "Indique une date valide.";
  if (!f.title) return "Le titre est obligatoire.";
  if (f.url && !/^https?:\/\/\S+$/i.test(f.url)) return "Le lien doit commencer par http:// ou https://.";
  return null;
}

/** Ajoute une date clé (libre ou depuis une news) ou modifie une date existante. */
export async function saveMilestone(form: FormData) {
  await requireAuth();
  const f = fields(form);
  const p = problem(f);
  if (p) back(form, p);
  const supabase = db();
  const id = idOf(form.get("id"));

  if (id) {
    const { data: before } = await supabase.from("topic_milestones").select("topic_id, source_cluster_key").eq("id", id).maybeSingle();
    if (!before) back(form, "Date clé introuvable.");
    // Une modification à la main protège la date : l'IA ne la touchera plus
    const { data: updated, error } = await supabase
      .from("topic_milestones")
      .update({ ...f, edited_at: new Date().toISOString() })
      .eq("id", id)
      .select("id");
    if (error) back(form, error.code === "23505" ? "Cette news est déjà dans la frise de ce sujet." : `Erreur : ${error.message}`);
    if (!updated?.length) back(form, "Date clé introuvable.");
    // Déplacée vers un autre sujet : on garde une trace retirée dans l'ancien, pour que l'IA ne l'y recrée pas
    if (before.source_cluster_key && before.topic_id !== f.topic_id) {
      await supabase.from("topic_milestones").insert({
        topic_id: before.topic_id,
        event_date: f.event_date,
        title: f.title,
        origin: "manuel",
        source_cluster_key: before.source_cluster_key,
        removed_at: new Date().toISOString(),
      });
    }
    back(form, "Date clé modifiée.");
  }

  const key = idOf(form.get("cluster"));
  const { error } = await supabase.from("topic_milestones").insert({ ...f, origin: "manuel", source_cluster_key: key });
  if (error?.code === "23505" && key) {
    // Cette news est déjà (ou était) dans la frise de ce sujet : on la remet, avec tes modifications
    let q = supabase
      .from("topic_milestones")
      .update({ ...f, removed_at: null, edited_at: new Date().toISOString() })
      .eq("source_cluster_key", key);
    q = f.topic_id === null ? q.is("topic_id", null) : q.eq("topic_id", f.topic_id);
    const res = await q;
    back(form, res.error ? `Erreur : ${res.error.message}` : "Cette news était déjà dans la frise : date clé mise à jour.");
  }
  back(form, error ? `Erreur : ${error.message}` : `Date clé ajoutée : « ${f.title.slice(0, 80)} ».`);
}

/** Retire une date clé. Elle est masquée, pas effacée : l'IA ne recrée jamais une date retirée. */
export async function removeMilestone(form: FormData) {
  await requireAuth();
  const id = idOf(form.get("id"));
  if (!id) back(form, "Date clé introuvable.");
  const { data, error } = await db()
    .from("topic_milestones")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  back(form, error ? `Erreur : ${error.message}` : data?.length ? "Date clé retirée de la frise." : "Date clé introuvable.");
}
