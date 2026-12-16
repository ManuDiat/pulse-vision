"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { MAX_SECONDS, pageDetail, pageKey, type PageUsageSend } from "@/lib/page-usage";

/**
 * Usage des pages (toutes, vues comprises), sans action d'Emmanuel : une visite, le temps actif passé et
 * jusqu'où la page a été descendue. Temps actif = onglet visible et souris bougée, défilement, touche ou
 * toucher dans la dernière minute (un onglet oublié ne compte pas) ; même règle que l'ancien ViewTime des vues.
 * Envoi quand la page passe en arrière-plan, quand on change de page, et toutes les 5 minutes ;
 * chaque envoi ne porte que ce qui a changé depuis le précédent. Rien ne bloque la page si l'envoi échoue.
 */
const IDLE_MS = 60_000;
const TICK_MS = 5_000;
const URL_API = "/api/usage-page";

/** Point le plus bas atteint dans la page, en %, ou null tant que le squelette de chargement est affiché */
function depthNow(): number | null {
  if (document.querySelector("[data-pv-loading]")) return null;
  const h = document.documentElement.scrollHeight;
  if (!h) return null;
  return Math.max(0, Math.min(100, Math.round(((window.scrollY + window.innerHeight) / h) * 100)));
}

export function PageUsage() {
  const pathname = usePathname();
  const search = useSearchParams();
  const page = pageKey(pathname);
  const detail = pageDetail(pathname, new URLSearchParams(search.toString()));

  useEffect(() => {
    let acc = 0;
    let visible = document.visibilityState === "visible";
    let lastActive = performance.now();
    let lastTick = lastActive;
    let visitSent = false;
    let maxDepth = 0;
    let sentDepth = 0;
    let deepSent = false;
    const tick = () => {
      const now = performance.now();
      if (visible) acc += Math.max(0, Math.min(now, lastActive + IDLE_MS) - Math.max(lastTick, lastActive));
      lastTick = now;
    };
    const measure = () => {
      const d = depthNow();
      if (d !== null && d > maxDepth) maxDepth = d;
    };
    const active = () => {
      tick();
      lastActive = performance.now();
    };
    const onScroll = () => {
      active();
      measure();
    };
    const send = (leaving: boolean) => {
      tick();
      measure();
      const seconds = Math.min(Math.floor(acc / 1000), MAX_SECONDS);
      const scroll = Math.max(0, maxDepth - sentDepth);
      const deep = !deepSent && maxDepth >= 75;
      const visit = !visitSent;
      if (!visit && seconds < 1 && scroll === 0 && !deep) return;
      acc -= seconds * 1000;
      visitSent = true;
      sentDepth = maxDepth;
      if (deep) deepSent = true;
      const payload: PageUsageSend = { page, detail, visit, seconds, scroll, deep };
      const body = JSON.stringify(payload);
      try {
        if (leaving && navigator.sendBeacon?.(URL_API, new Blob([body], { type: "text/plain;charset=UTF-8" }))) return;
        void fetch(URL_API, { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "content-type": "text/plain;charset=UTF-8" } }).catch(() => undefined);
      } catch {
        // Mesure perdue, sans effet sur la page
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        send(true);
        visible = false;
      } else {
        tick();
        visible = true;
        lastActive = performance.now();
      }
    };
    const onHide = () => send(true);
    const events = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, active, { passive: true, capture: true });
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    const ticker = window.setInterval(tick, TICK_MS);
    const flusher = window.setInterval(() => send(false), 5 * 60_000);
    return () => {
      for (const e of events) window.removeEventListener(e, active, { capture: true });
      window.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
      window.clearInterval(ticker);
      window.clearInterval(flusher);
      send(false);
    };
  }, [page, detail]);
  return null;
}
