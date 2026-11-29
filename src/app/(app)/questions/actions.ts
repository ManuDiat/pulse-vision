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

const idOf = (v: FormDataEntryValue | null) => {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export async function addQuestion(form: FormData) {
  await requireAuth();
  const text = String(form.get("text") ?? "").trim().replace(/\s+/g, " ");
  if (text.length < 8) done("Question trop courte : 8 caractères au moins.");
  if (text.length > 200) done("Question trop longue : 200 caractères au plus.");
  const { count, error: countError } = await db().from("questions").select("id", { count: "exact", head: true }).is("archived_at", null);
  if (countError) done(`Erreur : ${countError.message}`);
  if ((count ?? 0) >= MAX_ACTIVE) done(`${MAX_ACTIVE} questions suivies au plus : range une question avant d'en ajouter une.`);
  const { error } = await db().from("questions").insert({ text });
  if (error) done(`Erreur : ${error.message}`);
  done("Question ajoutée. Les premières news arrivent après la prochaine collecte, puis le tri suivant.");
}

export async function archiveQuestion(form: FormData) {
  await requireAuth();
  const id = idOf(form.get("id"));
  if (!id) done();
  const { error } = await db().from("questions").update({ archived_at: new Date().toISOString() }).eq("id", id);
  done(error ? `Erreur : ${error.message}` : "Question rangée : elle n'est plus suivie.");
}

export async function restoreQuestion(form: FormData) {
  await requireAuth();
  const id = idOf(form.get("id"));
  if (!id) done();
  const { count } = await db().from("questions").select("id", { count: "exact", head: true }).is("archived_at", null);
  if ((count ?? 0) >= MAX_ACTIVE) done(`${MAX_ACTIVE} questions suivies au plus : range une question avant d'en reprendre une.`);
  const { error } = await db().from("questions").update({ archived_at: null }).eq("id", id);
  done(error ? `Erreur : ${error.message}` : "Question de nouveau suivie.");
}

export async function deleteQuestion(form: FormData) {
  await requireAuth();
  const id = idOf(form.get("id"));
  if (!id) done();
  // Seule une question rangée peut être effacée (avec son historique)
  const { error } = await db().from("questions").delete().eq("id", id).not("archived_at", "is", null);
  done(error ? `Erreur : ${error.message}` : "Question effacée.");
}
