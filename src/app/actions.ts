"use server";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";

/** Enregistre « intéressant » (1) ou « pas intéressant » (-1). Recliquer annule. */
export async function setFeedback(clusterId: number, verdict: 1 | -1): Promise<{ ok: boolean; error?: string }> {
  await requireAuth();
  if (!Number.isInteger(clusterId) || (verdict !== 1 && verdict !== -1)) return { ok: false, error: "Paramètres invalides" };
  const supabase = db();
  const { data, error } = await supabase.from("clusters").select("verdict").eq("id", clusterId).maybeSingle();
  if (error || !data) return { ok: false, error: error?.message ?? "News introuvable" };
  const next = data.verdict === verdict ? null : verdict;
  const upd = await supabase
    .from("clusters")
    .update({ verdict: next, verdict_at: next === null ? null : new Date().toISOString() })
    .eq("id", clusterId);
  if (upd.error) return { ok: false, error: upd.error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}
