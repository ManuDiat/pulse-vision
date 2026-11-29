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
  hit_count: number;
  waiting: number;
  hits: { cluster_id: number; contribution: string; created_at: string }[] | null;
};
/** La base renvoie au plus LIST_CAP questions par liste */
export const LIST_CAP = 200;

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
 * texte étranger non traduit) et le nombre de news en attente de tri. Comptes et apports calculés par question
 * dans la base (questions_overview), sans plafond global qui fausserait les chiffres.
 */
export async function loadQuestions(supabase: SupabaseClient, opts: { archived?: boolean; withHits?: boolean } = {}): Promise<{ questions: Question[]; error: string | null }> {
  const withHits = opts.withHits !== false;
  const { data, error } = await supabase.rpc("questions_overview", { p_archived: !!opts.archived, p_hits: withHits ? HISTORY : 0 });
  if (error) return { questions: [], error: error.message };
  const rows = (data ?? []) as Row[];
  if (!rows.length) return { questions: [], error: null };
  const shownIds = withHits ? [...new Set(rows.flatMap((r) => (r.hits ?? []).map((h) => h.cluster_id)))] : [];
  const { byId } = shownIds.length ? await loadFull(supabase, shownIds) : { byId: new Map() };
  const titleOf = (id: number): string | null => {
    const c = byId.get(id);
    if (!c) return null;
    const d = describe(c);
    return d.awaitingTranslation ? null : d.title;
  };
  return {
    questions: rows.map((r) => ({
      id: Number(r.id),
      text: r.text,
      createdAt: Date.parse(r.created_at),
      archivedAt: r.archived_at ? Date.parse(r.archived_at) : null,
      status: r.status,
      summary: r.summary,
      open: r.open_points,
      progressAt: r.progress_at ? Date.parse(r.progress_at) : null,
      waiting: r.waiting ?? 0,
      hitCount: r.hit_count ?? 0,
      hits: (r.hits ?? []).map((h) => ({ clusterId: Number(h.cluster_id), title: titleOf(Number(h.cluster_id)), contribution: h.contribution, at: Date.parse(h.created_at) })),
    })),
    error: null,
  };
}
