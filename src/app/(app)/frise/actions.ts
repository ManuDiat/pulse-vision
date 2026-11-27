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

function fields(form: FormData) {
  const topic = String(form.get("topic_id") ?? "");
  const date = String(form.get("event_date") ?? "");
  const url = text(form.get("url"), 1000);
  return {
    topic_id: /^\d+$/.test(topic) ? Number(topic) : null,
    event_date: /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : "",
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
  const id = String(form.get("id") ?? "");

  if (/^\d+$/.test(id)) {
    // Une modification à la main protège la date : l'IA ne la touchera plus
    const { error } = await supabase
      .from("topic_milestones")
      .update({ ...f, edited_at: new Date().toISOString() })
      .eq("id", Number(id));
    back(form, error ? `Erreur : ${error.message}` : "Date clé modifiée.");
  }

  const cluster = String(form.get("cluster") ?? "");
  const key = /^\d+$/.test(cluster) ? cluster : null;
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

/** Retire une date clé. Une date issue d'une news est gardée en mémoire, masquée, pour que l'IA ne la recrée pas. */
export async function removeMilestone(form: FormData) {
  await requireAuth();
  const id = String(form.get("id") ?? "");
  if (!/^\d+$/.test(id)) back(form, "Date clé introuvable.");
  const supabase = db();
  const { data } = await supabase.from("topic_milestones").select("source_cluster_key").eq("id", Number(id)).maybeSingle();
  const { error } = data?.source_cluster_key
    ? await supabase.from("topic_milestones").update({ removed_at: new Date().toISOString() }).eq("id", Number(id))
    : await supabase.from("topic_milestones").delete().eq("id", Number(id));
  back(form, error ? `Erreur : ${error.message}` : "Date clé retirée de la frise.");
}
