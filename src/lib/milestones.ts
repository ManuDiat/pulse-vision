import "server-only";
import { db } from "@/lib/supabase";

export type Milestone = {
  id: number;
  topic_id: number | null;
  event_date: string;
  title: string;
  note: string | null;
  url: string | null;
  origin: "manuel" | "ia";
  source_cluster_key: string | null;
  edited_at: string | null;
};

const COLUMNS = "id, topic_id, event_date, title, note, url, origin, source_cluster_key, edited_at";

/** Dates clés visibles (non retirées), les plus récentes d'abord. topic : id, « general » (sans sujet) ou tous. */
export async function getMilestones(topic?: number | "general", limit = 500): Promise<{ rows: Milestone[]; error: boolean }> {
  let q = db().from("topic_milestones").select(COLUMNS).is("removed_at", null);
  if (topic === "general") q = q.is("topic_id", null);
  else if (topic !== undefined) q = q.eq("topic_id", topic);
  const { data, error } = await q.order("event_date", { ascending: false }).order("id", { ascending: false }).limit(limit);
  return { rows: (data ?? []) as Milestone[], error: !!error };
}

export const formatDay = (iso: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", ...opts });
