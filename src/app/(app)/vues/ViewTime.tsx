"use client";
import { useEffect } from "react";

/**
 * Temps passé sur une vue, sans action d'Emmanuel : on compte les secondes où l'onglet est visible
 * et où il a bougé la souris, défilé, tapé ou touché l'écran dans la dernière minute (un onglet oublié
 * ne compte pas). Envoi quand la page passe en arrière-plan, quand on quitte la vue, et toutes les 5 minutes.
 */
const IDLE_MS = 60_000;
const TICK_MS = 5_000;

export function ViewTime({ slug }: { slug: string }) {
  useEffect(() => {
    // Horloge monotone : on cumule la part de chaque intervalle où l'onglet était visible ET dans la minute
    // qui suit la dernière activité (relecture Codex : pas de secondes inactives comptées, pas de fraction perdue)
    let acc = 0;
    let visible = document.visibilityState === "visible";
    let lastActive = performance.now();
    let lastTick = lastActive;
    const tick = () => {
      const now = performance.now();
      if (visible) acc += Math.max(0, Math.min(now, lastActive + IDLE_MS) - Math.max(lastTick, lastActive));
      lastTick = now;
    };
    const active = () => {
      tick();
      lastActive = performance.now();
    };
    const send = (leaving: boolean) => {
      tick();
      const seconds = Math.min(Math.round(acc / 1000), 1800);
      if (seconds < 1) return;
      acc = 0;
      const body = JSON.stringify({ view: slug, seconds });
      try {
        if (leaving && navigator.sendBeacon?.("/api/vue-temps", new Blob([body], { type: "application/json" }))) return;
        fetch("/api/vue-temps", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => undefined);
      } catch {
        // Rien ne bloque la page si l'envoi échoue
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
    const events = ["pointermove", "pointerdown", "keydown", "scroll", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, active, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    const ticker = window.setInterval(tick, TICK_MS);
    const flusher = window.setInterval(() => send(false), 5 * 60_000);
    return () => {
      for (const e of events) window.removeEventListener(e, active, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
      window.clearInterval(ticker);
      window.clearInterval(flusher);
      send(false);
    };
  }, [slug]);
  return null;
}
