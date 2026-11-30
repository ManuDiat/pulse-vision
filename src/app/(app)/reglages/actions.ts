"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { actorBySlug } from "@/lib/actors";

type Tab = "sujets";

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

/** Acteur repéré → un de tes sujets suivis, avec ses mots repères comme variantes sûres. */
export async function followActor(form: FormData) {
  await requireAuth();
  const actor = actorBySlug.get(text(form.get("slug"), 40));
  if (!actor) done("sujets", "Acteur introuvable.");
  const f = new FormData();
  f.set("name", actor.name);
  f.set("terms", actor.words.join(", "));
  f.set("ai_key_dates", "on");
  await addTopic(f);
}

/** Masque (ou réaffiche) un acteur repéré dans les filtres et toutes les vues. */
export async function toggleActor(form: FormData) {
  await requireAuth();
  const actor = actorBySlug.get(text(form.get("slug"), 40));
  if (!actor) done("sujets", "Acteur introuvable.");
  const hide = form.get("hide") === "1";
  const { error } = hide
    ? await db().from("actor_prefs").upsert({ slug: actor.slug, hidden_at: new Date().toISOString() })
    : await db().from("actor_prefs").delete().eq("slug", actor.slug);
  done("sujets", error ? `Erreur : ${error.message}` : hide ? `« ${actor.name} » est masqué dans les filtres et les vues.` : `« ${actor.name} » est de retour.`);
}

/** Interrupteur de la note de goût par empreintes (migration 0056) : 'on' la fait compter dans l'ordre du Fil et du Briefing */
export async function setTasteEmbed(form: FormData) {
  await requireAuth();
  const on = form.get("on") === "1";
  const { error } = await db().from("app_config").upsert({ key: "taste_embed", value: on ? "on" : "off" }, { onConflict: "key" });
  revalidatePath("/reglages");
  revalidatePath("/", "layout");
  const q = new URLSearchParams({ onglet: "apprentissage" });
  if (error) console.error("setTasteEmbed", error.code, error.message);
  q.set("msg", error ? "Réglage non enregistré, réessaie." : on ? "Note de goût activée : elle compte maintenant dans l'ordre." : "Note de goût remise à l'essai : elle ne change plus l'ordre.");
  redirect(`/reglages?${q}`);
}
