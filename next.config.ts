import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // L'ancienne page « Top du jour » est remplacée par le Briefing (page d'accueil)
  async redirects() {
    return [{ source: "/top", destination: "/", permanent: false }];
  },
};

export default nextConfig;
