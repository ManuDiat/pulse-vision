"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { MAX_ACTIVE } from "@/lib/questions";

/** Revient sur la page des questions, avec un message éventuel */
function done(message?: string): never {
  revalidatePath("/questions");
  revalidatePath("/accueil");
  redirect(message ? `/questions?msg=${encodeURIComponent(message)}` : "/questions");
}

/** Id strictement numérique (« 12abc » est refusé) */
const idOf = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!/^\d{1,15}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
};

const CAP = `${MAX_ACTIVE} questions suivies au plus : range une question avant d'en ajouter une.`;
/** Le plafond est aussi tenu par la base (déclencheur) : son refus devient un message clair */
const failure = (message: string) => (/questions suivies au plus/.test(message) ? CAP : `Erreur : ${message}`);

export async function addQuestion(form: FormData) {
  await requireAuth();
  const text = String(form.get("text") ?? "").trim().replace(/\s+/g, " ");
  if (text.length < 8) done("Question trop courte : 8 caractères au moins.");
  if (text.length > 200) done("Question trop longue : 200 caractères au plus.");
  const { count, error: countError } = await db().from("questions").select("id", { count: "exact", head: true }).is("archived_at", null);
  if (countError) done(`Erreur : ${countError.message}`);
  if ((count ?? 0) >= MAX_ACTIVE) done(CAP);
  const { error } = await db().from("questions").insert({ text });
  if (error) done(failure(error.message));
  done("Question ajoutée. Les premières news arrivent après la prochaine collecte, puis le tri suivant.");
}

export async function archiveQuestion(form: FormData) {
  await requireAuth();
  const id = idOf(form.get("id"));
  if (!id) done();
  const { data, error } = await db().from("questions").update({ archived_at: new Date().toISOString() }).eq("id", id).is("archived_at", null).select("id");
  if (error) done(failure(error.message));
  done(data?.length ? "Question rangée : elle n'est plus suivie." : "Cette question n'est plus suivie ou n'existe plus.");
}

export async function restoreQuestion(form: FormData) {
  await requireAuth();
  const id = idOf(form.get("id"));
  if (!id) done();
  const { count, error: countError } = await db().from("questions").select("id", { count: "exact", head: true }).is("archived_at", null);
  if (countError) done(`Erreur : ${countError.message}`);
  if ((count ?? 0) >= MAX_ACTIVE) done(CAP);
  const { data, error } = await db().from("questions").update({ archived_at: null }).eq("id", id).not("archived_at", "is", null).select("id");
  if (error) done(failure(error.message));
  done(data?.length ? "Question de nouveau suivie." : "Cette question est déjà suivie ou n'existe plus.");
}

export async function deleteQuestion(form: FormData) {
  await requireAuth();
  const id = idOf(form.get("id"));
  if (!id) done();
  // Seule une question rangée peut être effacée (avec son historique)
  const { data, error } = await db().from("questions").delete().eq("id", id).not("archived_at", "is", null).select("id");
  if (error) done(failure(error.message));
  done(data?.length ? "Question effacée." : "Rien à effacer : seule une question rangée peut l'être.");
}
