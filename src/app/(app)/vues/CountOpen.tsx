"use client";
import { useEffect } from "react";
import { countViewOpen } from "./actions";

/**
 * Compte l'ouverture d'une vue une seule fois par onglet : changer de période ou de thème,
 * ou recharger la page, ne recompte pas. Les prélectures de liens n'exécutent pas ce code.
 */
export function CountOpen({ slug }: { slug: string }) {
  useEffect(() => {
    if (document.visibilityState === "hidden") return;
    const key = `pv-vue-${slug}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Stockage indisponible (navigation privée) : on compte quand même
    }
    countViewOpen(slug).catch(() => undefined);
  }, [slug]);
  return null;
}
