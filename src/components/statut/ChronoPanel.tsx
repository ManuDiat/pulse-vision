import type { ChronoSummary } from "@/lib/chrono";

/** Noms lisibles des pages du site */
const NAMES: Record<string, string> = {
  "/": "Briefing",
  "/accueil": "Accueil",
  "/fil": "Fil",
  "/vues": "Vues",
  "/archives": "Archives",
  "/frise": "Dates clés",
  "/bilans": "Bilans",
  "/questions": "Mes questions",
  "/reglages": "Réglages",
};

function pageName(label: string): string {
  const [path, v] = label.split("?v=");
  const base = NAMES[path] ?? (path.startsWith("/archives/") ? "Archives (jour)" : path === "/tri" ? "Tri rapide" : path);
  return v ? `${base} · ${v}` : base;
}

const secs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s`);
/** Moins d'1 s : bien ; 1 à 3 s : moyen ; au-delà : lent */
const tone = (ms: number) => (ms < 1000 ? "ok" : ms < 3000 ? "mid" : "slow");

/**
 * Chrono des pages (diagnostic de vitesse du 01/12) : commun à tous les styles de Statut, sous le style choisi.
 * Mesures prises dans le navigateur d'Emmanuel (src/components/PageChrono.tsx), 7 derniers jours.
 */
export function ChronoPanel({ chrono }: { chrono: ChronoSummary | null | undefined }) {
  return (
    <section className="chrono" aria-labelledby="chrono-title">
      <div className="chrono-head">
        <h2 id="chrono-title">Vitesse des pages</h2>
        <p className="mu">
          {chrono ? `${chrono.days} derniers jours, ` : ""}mesurée dans ton navigateur. « Passage » : du clic sur un lien à l&apos;affichage de la page.
          « Ouverture » : chargement complet du site (adresse tapée, rechargement). « Serveur » : temps passé à préparer la page avant l&apos;envoi.
        </p>
      </div>
      {chrono === null || chrono === undefined ? (
        <p className="mu">Chrono illisible pour l&apos;instant.</p>
      ) : chrono.total === 0 ? (
        <p className="mu">Pas encore de mesure : elles arrivent dès que tu navigues sur le site.</p>
      ) : (
        <>
          <div className="chrono-kpis">
            <p>
              <span className="mu">Passage, médiane</span>
              <b className={`num t-${chrono.navMedian === null ? "none" : tone(chrono.navMedian)}`}>{chrono.navMedian === null ? "—" : secs(chrono.navMedian)}</b>
            </p>
            <p>
              <span className="mu">Ouverture, médiane</span>
              <b className={`num t-${chrono.loadMedian === null ? "none" : tone(chrono.loadMedian)}`}>{chrono.loadMedian === null ? "—" : secs(chrono.loadMedian)}</b>
            </p>
            <p>
              <span className="mu">Serveur, médiane</span>
              <b className={`num t-${chrono.serverMedian === null ? "none" : tone(chrono.serverMedian)}`}>{chrono.serverMedian === null ? "—" : secs(chrono.serverMedian)}</b>
              {chrono.coldShare !== null && <span className="mu">{Math.round(chrono.coldShare * 100)} % de démarrages à froid</span>}
            </p>
            <p>
              <span className="mu">Mesures</span>
              <b className="num">{chrono.total}</b>
            </p>
          </div>
          <div className="chrono-table" role="region" aria-label="Temps par page" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Page</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="r">Mesures</th>
                  <th scope="col" className="r">Médiane</th>
                  <th scope="col" className="r">9 fois sur 10 sous</th>
                  <th scope="col" className="r">Dernière</th>
                </tr>
              </thead>
              <tbody>
                {chrono.rows.slice(0, 40).map((r) => (
                  <tr key={`${r.kind}|${r.label}`}>
                    <th scope="row">{pageName(r.label)}</th>
                    <td className="mu">{r.kind === "nav" ? "Passage" : r.kind === "server" ? "Serveur" : "Ouverture"}</td>
                    <td className="r num">{r.n}</td>
                    <td className={`r num t-${tone(r.median)}`}>{secs(r.median)}</td>
                    <td className={`r num t-${tone(r.p90)}`}>{secs(r.p90)}</td>
                    <td className="r num mu">{secs(r.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
