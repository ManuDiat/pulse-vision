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
    let acc = 0;
    let lastActive = Date.now();
    let lastTick = Date.now();
    const active = () => {
      lastActive = Date.now();
    };
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === "visible" && now - lastActive < IDLE_MS) acc += Math.min(now - lastTick, TICK_MS * 2);
      lastTick = now;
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
      if (document.visibilityState === "hidden") send(true);
      else {
        lastTick = Date.now();
        active();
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
