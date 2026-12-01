"use client";
import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CHRONO_MAX_MS, chronoDetail, type ChronoEntry } from "@/lib/chrono";

/**
 * Chrono des pages, affiché dans Statut. Deux mesures, prises dans le navigateur :
 * - « load » : ouverture du site (adresse tapée, rechargement), jusqu'à la fin de l'envoi de la page ;
 * - « nav » : passage d'une page à l'autre, du clic sur un lien jusqu'à ce que le squelette de chargement
 *   (data-pv-loading, src/app/(app)/loading.tsx) laisse place au contenu.
 * Un onglet passé en arrière-plan ne compte pas. Rien ne bloque la page si l'envoi échoue.
 */
function send(entries: ChronoEntry[]) {
  try {
    void fetch("/api/chrono", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entries), keepalive: true }).catch(() => {});
  } catch {
    /* mesure perdue, sans effet sur la page */
  }
}

export function PageChrono() {
  const pathname = usePathname();
  const search = useSearchParams();
  const pending = useRef<number | null>(null);

  // Ouverture du site
  useEffect(() => {
    const measure = () => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (!nav || nav.responseEnd <= 0 || document.hidden) return;
      if (nav.responseEnd > CHRONO_MAX_MS) return;
      const path = window.location.pathname;
      send([{ path, detail: chronoDetail(path, new URLSearchParams(window.location.search)), kind: "load", ms: Math.round(nav.responseEnd) }]);
    };
    if (document.readyState === "complete") {
      measure();
      return;
    }
    window.addEventListener("load", measure, { once: true });
    return () => window.removeEventListener("load", measure);
  }, []);

  // Clic sur un lien interne : départ du chrono
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      let u: URL;
      try {
        u = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (u.origin !== window.location.origin) return;
      if (u.pathname === window.location.pathname && u.search === window.location.search) return;
      pending.current = performance.now();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Nouvelle page : arrêt du chrono quand le contenu remplace le squelette de chargement
  useEffect(() => {
    const t0 = pending.current;
    if (t0 === null) return;
    pending.current = null;
    // Clic resté sans suite (lien intercepté…) puis changement de page venu d'ailleurs : pas de mesure
    if (performance.now() - t0 > 30_000) return;
    const detail = chronoDetail(pathname, new URLSearchParams(search.toString()));
    const done = () => {
      const ms = performance.now() - t0;
      if (!document.hidden && ms <= CHRONO_MAX_MS) send([{ path: pathname, detail, kind: "nav", ms: Math.round(ms) }]);
    };
    const loading = () => document.querySelector("[data-pv-loading]") !== null;
    if (!loading()) {
      done();
      return;
    }
    const mo = new MutationObserver(() => {
      if (loading()) return;
      mo.disconnect();
      clearTimeout(stop);
      done();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const stop = setTimeout(() => mo.disconnect(), CHRONO_MAX_MS);
    return () => {
      mo.disconnect();
      clearTimeout(stop);
    };
  }, [pathname, search]);

  return null;
}
