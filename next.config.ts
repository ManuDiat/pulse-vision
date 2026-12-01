import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Vitesse : une page déjà vue il y a moins d'une minute se réaffiche tout de suite (aller-retour entre pages),
  // sans repasser par le serveur ; au-delà, elle est relue. Une page préchargée au survol d'un lien du menu reste 2 minutes.
  experimental: { staleTimes: { dynamic: 60, static: 120 }, dynamicOnHover: true },
  // L'ancienne page « Top du jour » est remplacée par le Briefing (page d'accueil)
  async redirects() {
    return [{ source: "/top", destination: "/", permanent: false }];
  },
};

export default nextConfig;
