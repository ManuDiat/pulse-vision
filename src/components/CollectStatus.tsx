import Link from "next/link";
import { db } from "@/lib/supabase";
import { IconClock, IconError, IconWarning } from "./Icons";

const STALE_HOURS = 3;

export function formatTime(d: Date) {
  return d.toLocaleTimeString("fr-FR", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" });
}

/** État de la collecte : dernière réussite, échec récent, sources en erreur. */
export async function getCollectStatus() {
  const supabase = db();
  const [{ data: lastRun }, { data: lastOk }, { count: failing }] = await Promise.all([
    supabase.from("runs").select("finished_at, status").eq("kind", "collect").order("id", { ascending: false }).limit(1).maybeSingle(),
    supabase
      .from("runs")
      .select("finished_at")
      .eq("kind", "collect")
      .in("status", ["ok", "partial"])
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("sources").select("id", { count: "exact", head: true }).eq("active", true).eq("last_status", "error"),
  ]);
  // Le retard se mesure depuis la dernière collecte réussie, pas la dernière tentative
  const lastAt = lastOk?.finished_at ? new Date(lastOk.finished_at) : null;
  return {
    lastAt,
    stale: !lastAt || Date.now() - lastAt.getTime() > STALE_HOURS * 3600_000,
    lastFailed: lastRun?.status === "error",
    failing: failing ?? 0,
  };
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
      {s.failing > 0 && (
        <Link href="/reglages?filtre=erreur" className={`${box} border-rose-500/30 bg-rose-500/10 text-rose-100 hover:bg-rose-500/15`}>
          <IconWarning size={18} className="mt-px text-rose-300" />
          {s.failing} source(s) en erreur à la dernière collecte : voir les Réglages.
        </Link>
      )}
    </>
  );
}
