"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/supabase";

const KINDS = ["rss", "arxiv", "hn", "reddit", "github", "hf_models", "hf_papers"];

function done() {
  revalidatePath("/reglages");
  revalidatePath("/");
}

export async function addSource(form: FormData) {
  const kind = String(form.get("kind"));
  const name = String(form.get("name") ?? "").trim();
  const url = String(form.get("url") ?? "").trim();
  if (!KINDS.includes(kind) || !name || !url) return;
  await db().from("sources").insert({
    name,
    kind,
    url,
    reliability: Number(form.get("reliability") ?? 3),
    default_category: String(form.get("default_category") ?? "") || null,
    needs_ai_filter: form.get("needs_ai_filter") === "on",
  });
  done();
}

export async function updateSource(form: FormData) {
  const id = Number(form.get("id"));
  await db()
    .from("sources")
    .update({
      reliability: Number(form.get("reliability")),
      default_category: String(form.get("default_category") ?? "") || null,
      needs_ai_filter: form.get("needs_ai_filter") === "on",
      active: form.get("active") === "on",
    })
    .eq("id", id);
  done();
}

export async function deleteSource(form: FormData) {
  await db().from("sources").delete().eq("id", Number(form.get("id")));
  done();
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
  const name = String(form.get("name") ?? "").trim();
  if (!name) return;
  await db().from("categories").insert({
    slug: slugify(name),
    name,
    description: String(form.get("description") ?? "").trim() || null,
    position: Number(form.get("position") ?? 100),
  });
  done();
}

export async function updateCategory(form: FormData) {
  await db()
    .from("categories")
    .update({
      name: String(form.get("name")).trim(),
      description: String(form.get("description") ?? "").trim() || null,
      position: Number(form.get("position") ?? 100),
      active: form.get("active") === "on",
    })
    .eq("id", Number(form.get("id")));
  done();
}

export async function deleteCategory(form: FormData) {
  await db().from("categories").delete().eq("id", Number(form.get("id")));
  done();
}
