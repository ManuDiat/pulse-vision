import { db } from "@/lib/supabase";
import { IconClock, IconError } from "./Icons";

const STALE_HOURS = 3;

export function formatTime(d: Date) {
  return d.toLocaleTimeString("fr-FR", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" });
}

/** État de la collecte : dernière réussite, échec récent. Les sources en erreur sont signalées par une pastille sur « Réglages » (menu). */
export async function getCollectStatus() {
  const supabase = db();
  const [{ data: lastRun }, { data: lastOk }] = await Promise.all([
    supabase.from("runs").select("finished_at, status").eq("kind", "collect").order("id", { ascending: false }).limit(1).maybeSingle(),
    supabase
      .from("runs")
      .select("finished_at")
      .eq("kind", "collect")
      .in("status", ["ok", "partial"])
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  // Le retard se mesure depuis la dernière collecte réussie, pas la dernière tentative
  const lastAt = lastOk?.finished_at ? new Date(lastOk.finished_at) : null;
  return {
    lastAt,
    stale: !lastAt || Date.now() - lastAt.getTime() > STALE_HOURS * 3600_000,
    lastFailed: lastRun?.status === "error",
  };
}

/** Au-delà, une étape sans passage réussi est signalée (toutes tournent chaque heure) */
const PIPELINE_STALE_HOURS = 2;

export type PipelineStage = { key: string; label: string; lastAt: Date | null; stale: boolean; unknown: boolean };

/**
 * Témoins des étapes de la veille : dernier passage réussi (ok ou partiel) de la collecte, des comptes X,
 * des empreintes (table runs) et de la notation (scoring_runs, relevé en fin de passage de la tâche).
 */
export async function getPipelineStatus(): Promise<PipelineStage[]> {
  const supabase = db();
  const lastOk = (kind: string) =>
    supabase.from("runs").select("finished_at").eq("kind", kind).in("status", ["ok", "partial"]).not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1).maybeSingle();
  const results = await Promise.all([
    lastOk("collect"),
    lastOk("collect_x"),
    lastOk("embed"),
    supabase.from("scoring_runs").select("finished_at").eq("label", "notation").not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const labels: [string, string][] = [
    ["collect", "Collecte"],
    ["collect_x", "Collecte X"],
    ["embed", "Empreintes"],
    ["notation", "Notation"],
  ];
  return labels.map(([key, label], i) => {
    const { data, error } = results[i];
    const lastAt = data?.finished_at ? new Date(data.finished_at) : null;
    // Lecture en échec : état inconnu, sans fausse alerte
    if (error) return { key, label, lastAt: null, stale: false, unknown: true };
    return { key, label, lastAt, stale: !lastAt || Date.now() - lastAt.getTime() > PIPELINE_STALE_HOURS * 3600_000, unknown: false };
  });
}

/** Heure seule le jour même, avec la date au-delà de 20 h */
function formatWhen(d: Date) {
  if (Date.now() - d.getTime() < 20 * 3600_000) return formatTime(d);
  return d.toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Une ligne par étape ; une étape sans passage réussi depuis plus de 2 h passe en couleur d'alerte, avec une horloge */
export function PipelineStatus({ stages }: { stages: PipelineStage[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm" aria-label="Derniers passages réussis">
      {stages.map((s) => (
        <li key={s.key} className={`flex items-center gap-1.5 ${s.stale ? "text-rose-200" : "text-body"}`}>
          {s.stale && <IconClock size={14} className="text-rose-300" />}
          <span>{s.label}</span>
          <span className={`ml-auto tabular-nums ${s.stale ? "" : "text-subtle"}`}>
            {s.unknown ? "état indisponible" : s.lastAt ? formatWhen(s.lastAt) : "aucun passage"}
          </span>
          {s.stale && <span className="sr-only">, en retard : aucun passage réussi depuis plus de {PIPELINE_STALE_HOURS} h</span>}
        </li>
      ))}
    </ul>
  );
}

export function CollectAlerts({ s }: { s: Awaited<ReturnType<typeof getCollectStatus>> }) {
  const box = "flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm";
  return (
    <>
      {s.stale && (
        <div className={`${box} border-amber-500/40 bg-amber-500/10 text-amber-100`}>
          <IconClock size={18} className="mt-px text-accent" />
          {s.lastAt
            ? `Aucune collecte réussie depuis plus de ${STALE_HOURS} h. Vérifie l'onglet Actions du repo GitHub.`
            : "Aucune collecte pour l'instant. Lance « Collecte des news » dans l'onglet Actions du repo GitHub."}
        </div>
      )}
      {s.lastFailed && !s.stale && (
        <div className={`${box} border-rose-500/30 bg-rose-500/10 text-rose-100`}>
          <IconError size={18} className="mt-px text-rose-300" />
          La dernière collecte a échoué. Le contenu date de la collecte réussie de {s.lastAt ? formatTime(s.lastAt) : "?"}.
        </div>
      )}
    </>
  );
}
