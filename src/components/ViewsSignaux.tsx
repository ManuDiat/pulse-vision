import type { ViewProps } from "@/components/Views";
import { SignalList, TrackBar, emitterLabel } from "@/components/Signals";
import { MIN_TRACKED, hoursLabel, loadSignals, loadTracks, toneOf } from "@/lib/signals";
import { VIEW_PERIODS, type ViewPeriod } from "@/lib/viewdata";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const SHOWN = 40;
const TRACKS_SHOWN = 30;

// Idée 18. Signaux précoces : les news où un compte ou un site a parlé avant toutes les rédactions, avec son bilan
export async function SignauxView({ supabase, scope, base }: ViewProps) {
  const periodHours = (VIEW_PERIODS[base.periode as ViewPeriod] ?? VIEW_PERIODS["24h"])[1];
  const hours = Math.min(72, periodHours);
  const [{ signals, error }, { tracks, updatedAt, error: trackError }] = await Promise.all([loadSignals(supabase, hours), loadTracks(supabase)]);
  if (error || trackError) return <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
  const fresh = signals.filter((s) => s.picked === 0).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les news de la période ({scope}{periodHours > 72 ? ", 72 h au plus" : ""}) où un compte X ou un site a parlé avant toutes les rédactions. À côté, son bilan sur 30 jours : sur ses news
        en avance, combien ont été reprises ensuite par au moins une rédaction, en 72 h. Les reprises comptent aussi les news proches par le sens rangées à part, même dans une autre langue. Un bilan ne
        s&apos;affiche qu&apos;à partir de {MIN_TRACKED} news jugées.
      </p>
      <section aria-labelledby="h-sig" className="flex flex-col gap-2">
        <h3 id="h-sig" className="m-0 font-sans text-base font-semibold text-fg">
          Signaux du moment <span className="font-normal text-subtle">· {signals.length}, dont {fresh} pas encore repris</span>
        </h3>
        {signals.length ? <SignalList signals={signals.slice(0, SHOWN)} /> : <Empty>Aucun signal précoce {scope} : aucune news n&apos;a précédé les rédactions chez un émetteur au bilan connu.</Empty>}
        {signals.length > SHOWN && <p className="m-0 text-xs text-subtle">{SHOWN} affichés sur {signals.length}.</p>}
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
                  <th scope="col" className="py-1.5 pr-3 font-medium">Confirmé ensuite</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Avance médiane</th>
                </tr>
              </thead>
              <tbody>
                {tracks.slice(0, TRACKS_SHOWN).map((t) => (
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
          <Empty>Pas encore assez d&apos;historique : aucun émetteur n&apos;a {MIN_TRACKED} news jugées.</Empty>
        )}
        <p className="m-0 text-xs text-subtle">
          {tracks.length > TRACKS_SHOWN ? `${TRACKS_SHOWN} affichés sur ${tracks.length}. ` : ""}
          Une news est jugée quand elle a été reprise ou qu&apos;elle a plus de 48 h.
          {updatedAt ? ` Calcul du ${new Date(updatedAt).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}.` : ""}
        </p>
      </section>
    </div>
  );
}
