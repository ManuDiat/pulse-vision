import "server-only";
import { db } from "@/lib/supabase";

export type Topic = { id: number; slug: string; name: string };
export type TopicMap = Map<number, Topic>;

/** Sujets suivis d'Emmanuel, dans l'ordre choisi. Vide si la table n'existe pas encore. */
export async function getTopics(): Promise<Topic[]> {
  const { data, error } = await db().from("topics").select("id, slug, name").order("position").order("name");
  return error ? [] : ((data ?? []) as Topic[]);
}

export const topicMap = (topics: Topic[]): TopicMap => new Map(topics.map((t) => [t.id, t]));
