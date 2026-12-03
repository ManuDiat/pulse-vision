import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Vitesse : une page déjà vue il y a moins d'une minute se réaffiche tout de suite (aller-retour entre pages),
  // sans repasser par le serveur ; au-delà, elle est relue.
  // Plus de préchargement complet au survol du menu (02/12) : glisser la souris sur le menu lançait plusieurs pages
  // lourdes à la fois (Fil par sujet, par thème…), qui se ralentissaient entre elles (4 à 10 s mesurées).
  experimental: { staleTimes: { dynamic: 60, static: 120 } },
  // L'ancienne page « Top du jour » est remplacée par le Briefing (page d'accueil)
  async redirects() {
    return [{ source: "/top", destination: "/", permanent: false }];
  },
};

export default nextConfig;
