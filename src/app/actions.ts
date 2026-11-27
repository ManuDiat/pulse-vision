"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/supabase";

/** Enregistre « intéressant » (1) ou « pas intéressant » (-1). Recliquer annule. */
export async function setFeedback(clusterId: number, verdict: 1 | -1) {
  const supabase = db();
  const { data } = await supabase.from("feedback").select("verdict").eq("cluster_id", clusterId).maybeSingle();
  if (data?.verdict === verdict) {
    await supabase.from("feedback").delete().eq("cluster_id", clusterId);
  } else {
    await supabase.from("feedback").upsert({ cluster_id: clusterId, verdict, created_at: new Date().toISOString() });
  }
  revalidatePath("/");
}
