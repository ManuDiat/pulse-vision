/** Fondu léger à chaque changement de page (désactivé si l'appareil demande moins d'animations) */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="pv-enter">{children}</div>;
}
