import type { ViewProps } from "@/components/Views";
import { SignalCards, TrackBar, emitterLabel } from "@/components/Signals";
import { MIN_TRACKED, hoursLabel, loadSignals, loadTracks, toneOf } from "@/lib/signals";
import { VIEW_PERIODS, type ViewPeriod } from "@/lib/viewdata";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const SHOWN = 40;
const TRACKS_SHOWN = 30;

// Idée 18. Signaux précoces : les news où un compte ou un site a parlé avant toutes les rédactions, avec son bilan
export async function SignauxView({ supabase, scope, base, cats }: ViewProps) {
  const periodHours = (VIEW_PERIODS[base.periode as ViewPeriod] ?? VIEW_PERIODS["24h"])[1];
  const hours = Math.min(72, periodHours);
  const [{ signals, total, fresh, error }, { tracks, total: trackTotal, updatedAt, error: trackError }] = await Promise.all([
    loadSignals(supabase, hours, { limit: SHOWN }),
    loadTracks(supabase, TRACKS_SHOWN),
  ]);
  if (error || trackError) return <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les news de la période ({scope}{periodHours > 72 ? ", 72 h au plus" : ""}) où un compte X ou un site a parlé avant toutes les rédactions. À côté, son bilan sur 30 jours : sur ses annonces
        en avance, combien ont été reprises ensuite par au moins une autre rédaction, en 72 h. Une reprise dit que la presse en a parlé, pas que l&apos;annonce était vraie. Les reprises comptent aussi les news
        proches par le sens rangées à part, même dans une autre langue. Un bilan ne s&apos;affiche qu&apos;à partir de {MIN_TRACKED} annonces jugées.
      </p>
      <section aria-labelledby="h-sig" className="flex flex-col gap-2">
        <h3 id="h-sig" className="m-0 font-sans text-base font-semibold text-fg">
          Signaux du moment <span className="font-normal text-subtle">· {total}, dont {fresh} pas encore repris</span>
        </h3>
        {signals.length ? <SignalCards signals={signals.slice(0, SHOWN)} cats={cats} /> : <Empty>Aucun signal précoce {scope} : aucune news n&apos;a précédé les rédactions chez un émetteur au bilan connu.</Empty>}
        {total > signals.length && <p className="m-0 text-xs text-subtle">{signals.length} affichés sur {total}.</p>}
      </section>
      <section aria-labelledby="h-bilan" className="flex flex-col gap-2">
        <h3 id="h-bilan" className="m-0 font-sans text-base font-semibold text-fg">Bilan des émetteurs</h3>
        {tracks.length ? (
          <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Bilan des émetteurs, défilable">
            <table className="w-full min-w-[420px] border-collapse text-sm">
              <caption className="sr-only">Bilan des émetteurs sur 30 jours</caption>
              <thead>
                <tr className="text-left text-xs text-subtle">
                  <th scope="col" className="py-1.5 pr-3 font-medium">Émetteur</th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">Repris ensuite</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Avance médiane</th>
                </tr>
              </thead>
              <tbody>
                {tracks.map((t) => (
                  <tr key={t.emitter} className="border-t border-line">
                    <th scope="row" className={`py-2 pr-3 text-left font-normal ${toneOf(t) === "faible" ? "text-muted" : "text-body"}`}>
                      {emitterLabel(t)}
                    </th>
                    <td className="py-2 pr-3">
                      <TrackBar t={t} tone={toneOf(t)} />
                    </td>
                    <td className="py-2 text-right tabular-nums text-muted">{hoursLabel(t.leadHours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Pas encore assez d&apos;historique : aucun émetteur n&apos;a {MIN_TRACKED} annonces jugées. Une annonce est jugée 72 h après sa sortie ; les premiers bilans arrivent dans quelques jours.</Empty>
        )}
        <p className="m-0 text-xs text-subtle">
          {trackTotal > tracks.length ? `${tracks.length} affichés sur ${trackTotal}. ` : ""}
          Une annonce est jugée 72 h après sa sortie, reprise ou non.
          {updatedAt ? ` Calcul du ${new Date(updatedAt).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}.` : ""}
        </p>
      </section>
    </div>
  );
}
