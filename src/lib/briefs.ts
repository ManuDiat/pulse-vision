import "server-only";
import { db } from "@/lib/supabase";

export type WeeklyBrief = {
  week_start: string;
  title: string;
  summary: string;
  highlights: { cluster_id: number; title: string; url: string | null; why: string }[];
  topics: { topic_id: number; name: string; text: string }[];
  milestones_added: number;
};

/** Un bilan précis, ou le plus récent. null s'il n'y en a pas (ou si la table n'existe pas encore). */
export async function getBrief(week?: string): Promise<WeeklyBrief | null> {
  let q = db().from("weekly_briefs").select("*");
  q = week ? q.eq("week_start", week) : q.order("week_start", { ascending: false }).limit(1);
  const { data, error } = await q.maybeSingle();
  return error ? null : ((data ?? null) as WeeklyBrief | null);
}

export async function listBriefs(): Promise<{ week_start: string; title: string }[]> {
  const { data, error } = await db().from("weekly_briefs").select("week_start, title").order("week_start", { ascending: false }).limit(200);
  return error ? [] : (data ?? []);
}

export const paragraphs = (s: string) => s.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
