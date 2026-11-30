"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

const KEY = "pv-vues-index";

/** Sur la page des vues : retient ses filtres et son tri pour y revenir à l'identique. */
export function RememberIndex() {
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, window.location.search);
    } catch {
      /* stockage indisponible : le retour se fera sans les filtres */
    }
  }, []);
  return null;
}

/** « Toutes les vues » : revient sur la page des vues (mêmes filtres), à la carte de la vue quittée. */
export function BackToViews({ fallback, slug }: { fallback: string; slug: string }) {
  const [href, setHref] = useState(`${fallback}#vue-${slug}`);
  useEffect(() => {
    try {
      const q = sessionStorage.getItem(KEY);
      if (q != null && !fallback.includes("?")) setHref(`/vues${q}#vue-${slug}`);
    } catch {
      /* rien : lien par défaut */
    }
  }, [fallback, slug]);
  return (
    <Link href={href} className="text-muted hover:text-fg">
      Toutes les vues
    </Link>
  );
}
