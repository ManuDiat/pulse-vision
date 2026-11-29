import type { SupabaseClient } from "@supabase/supabase-js";
import { describe } from "@/components/NewsCard";
import { loadFull } from "@/lib/tiers";

/**
 * Idée 14, questions permanentes (maquette validée le 29/11, migration 0048). Emmanuel écrit une question ; le job
 * « embed » présélectionne les news proches par le sens, l'IA de notation garde celles qui font avancer la question
 * et écrit ce qu'elles apportent. Ici : lecture pour la page « Mes questions » et le bloc de l'accueil.
 */
export const MAX_ACTIVE = 20;
/** Apports montrés dans l'historique d'une question */
const HISTORY = 10;

export type Status = "ouverte" | "partielle" | "repondue";
export const STATUS_LABEL: Record<Status, string> = { ouverte: "Pas encore de réponse", partielle: "Réponse partielle", repondue: "Répondue" };

export type Hit = { clusterId: number; title: string | null; contribution: string; at: number };
export type Question = {
  id: number;
  text: string;
  createdAt: number;
  archivedAt: number | null;
  status: Status;
  summary: string | null;
  open: string | null;
  progressAt: number | null;
  /** News présélectionnées pas encore triées */
  waiting: number;
  hitCount: number;
  hits: Hit[];
};

type Row = {
  id: number;
  text: string;
  created_at: string;
  archived_at: string | null;
  status: Status;
  summary: string | null;
  open_points: string | null;
  progress_at: string | null;
};

/** « a avancé il y a 3 h », « rien de neuf depuis 2 jours », « en attente du premier tri » */
export function progressLabel(q: Pick<Question, "progressAt" | "createdAt" | "waiting">, now = Date.now()): string {
  const ref = q.progressAt;
  if (!ref) return q.waiting ? "En attente du premier tri" : "Aucune news utile pour l'instant";
  const h = (now - ref) / 3600_000;
  if (h < 1) return "A avancé il y a moins d'une heure";
  if (h < 24) return `A avancé il y a ${Math.round(h)} h`;
  const d = Math.round(h / 24);
  return d <= 1 ? "A avancé hier" : `Rien de neuf depuis ${d} jours`;
}

/**
 * Questions (suivies, ou rangées si `archived`), avec les derniers apports (titres passés par describe : jamais de
 * texte étranger non traduit) et le nombre de news en attente de tri.
 */
export async function loadQuestions(supabase: SupabaseClient, opts: { archived?: boolean; withHits?: boolean } = {}): Promise<{ questions: Question[]; error: string | null }> {
  let q = supabase.from("questions").select("id, text, created_at, archived_at, status, summary, open_points, progress_at");
  q = opts.archived ? q.not("archived_at", "is", null).order("archived_at", { ascending: false }) : q.is("archived_at", null).order("progress_at", { ascending: false, nullsFirst: false }).order("id", { ascending: false });
  const { data, error } = await q.limit(100);
  if (error) return { questions: [], error: error.message };
  const rows = (data ?? []) as Row[];
  if (!rows.length) return { questions: [], error: null };
  const ids = rows.map((r) => r.id);
  const [hitsRes, waitRes] = await Promise.all([
    supabase.from("question_hits").select("question_id, cluster_id, contribution, created_at").in("question_id", ids).order("created_at", { ascending: false }).limit(2000),
    supabase.from("question_candidates").select("question_id").in("question_id", ids).is("judged_at", null).limit(5000),
  ]);
  if (hitsRes.error) return { questions: [], error: hitsRes.error.message };
  if (waitRes.error) return { questions: [], error: waitRes.error.message };
  const hitsBy = new Map<number, { cluster_id: number; contribution: string; created_at: string }[]>();
  for (const h of (hitsRes.data ?? []) as { question_id: number; cluster_id: number; contribution: string; created_at: string }[]) {
    const list = hitsBy.get(h.question_id) ?? [];
    list.push(h);
    hitsBy.set(h.question_id, list);
  }
  const waiting = new Map<number, number>();
  for (const w of (waitRes.data ?? []) as { question_id: number }[]) waiting.set(w.question_id, (waiting.get(w.question_id) ?? 0) + 1);
  // Titres des news des derniers apports
  const shownIds = opts.withHits === false ? [] : [...new Set([...hitsBy.values()].flatMap((l) => l.slice(0, HISTORY).map((h) => h.cluster_id)))];
  const { byId } = shownIds.length ? await loadFull(supabase, shownIds) : { byId: new Map() };
  const titleOf = (id: number): string | null => {
    const c = byId.get(id);
    if (!c) return null;
    const d = describe(c);
    return d.awaitingTranslation ? null : d.title;
  };
  return {
    questions: rows.map((r) => {
      const list = hitsBy.get(r.id) ?? [];
      return {
        id: r.id,
        text: r.text,
        createdAt: Date.parse(r.created_at),
        archivedAt: r.archived_at ? Date.parse(r.archived_at) : null,
        status: r.status,
        summary: r.summary,
        open: r.open_points,
        progressAt: r.progress_at ? Date.parse(r.progress_at) : null,
        waiting: waiting.get(r.id) ?? 0,
        hitCount: list.length,
        hits: opts.withHits === false ? [] : list.slice(0, HISTORY).map((h) => ({ clusterId: h.cluster_id, title: titleOf(h.cluster_id), contribution: h.contribution, at: Date.parse(h.created_at) })),
      };
    }),
    error: null,
  };
}
