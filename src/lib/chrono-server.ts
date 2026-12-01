import "server-only";
import { db } from "@/lib/supabase";
import { fetchPaged } from "@/lib/tiers";
import { summarizeChrono, type ChronoKind, type ChronoSummary } from "@/lib/chrono";

const DAYS = 7;

/** Chrono des 7 derniers jours pour Statut ; null si la lecture échoue (table pas encore créée…) */
export async function loadChrono(): Promise<ChronoSummary | null> {
  try {
    const supabase = db();
    const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
    // La base rend 1 000 lignes au plus par lecture : lecture par pages, 5 000 mesures au plus
    const { data, error } = await fetchPaged<{ path: string; detail: string | null; kind: ChronoKind; ms: number; at: string; cold: boolean | null }>(
      (from, to) => supabase.from("page_timings").select("path, detail, kind, ms, at, cold").gte("at", since).order("id", { ascending: false }).range(from, to),
      5000,
    );
    if (error) return null;
    return summarizeChrono(data, DAYS);
  } catch {
    return null;
  }
}
