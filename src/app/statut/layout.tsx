import type { Metadata } from "next";
import { requireAuth } from "@/lib/session";
import "./statut.css";

export const metadata: Metadata = {
  title: "Statut · Pulse Vision",
  description: "État en direct de la chaîne de collecte et de tri",
};

/** Page Statut plein écran : hors du groupe (app), sans menu, mais protégée comme le reste du site */
export default async function StatutLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await requireAuth();
  return children;
}
