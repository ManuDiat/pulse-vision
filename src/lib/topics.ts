import "server-only";
import { db } from "@/lib/supabase";

export type Topic = { id: number; slug: string; name: string };
export type TopicMap = Map<number, Topic>;

/** Sujets suivis d'Emmanuel, dans l'ordre choisi. Vide si la table n'existe pas encore. */
export async function getTopics(): Promise<Topic[]> {
  const q = () => db().from("topics").select("id, slug, name").order("position").order("name");
  const { data, error } = await q().is("archived_at", null);
  if (!error) return (data ?? []) as Topic[];
  // Base pas encore migrée (pas de colonne archived_at) : tous les sujets
  const old = await q();
  return old.error ? [] : ((old.data ?? []) as Topic[]);
}

/** Tous les sujets, archivés compris (pour la frise). */
export async function getAllTopics(): Promise<(Topic & { archived: boolean })[]> {
  const { data, error } = await db().from("topics").select("id, slug, name, archived_at").order("position").order("name");
  if (error) return (await getTopics()).map((t) => ({ ...t, archived: false }));
  return (data ?? []).map((t) => ({ id: t.id, slug: t.slug, name: t.name, archived: !!t.archived_at }));
}

export const topicMap = (topics: Topic[]): TopicMap => new Map(topics.map((t) => [t.id, t]));
