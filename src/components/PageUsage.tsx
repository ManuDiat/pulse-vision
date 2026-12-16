"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { MAX_SECONDS, dubaiDay, pageDetail, pageKey, type PageUsageSend } from "@/lib/page-usage";

/**
 * Usage des pages (toutes, vues comprises), sans action d'Emmanuel : une visite, le temps actif passé et
 * jusqu'où la page a été descendue. Temps actif = onglet visible et souris bougée, clic, touche ou toucher
 * dans la dernière minute (un onglet oublié ne compte pas) ; même règle que l'ancien ViewTime des vues.
 * Envoi quand la page passe en arrière-plan, quand on change de page, et toutes les 5 minutes ; chaque envoi
 * ne porte que ce qui a changé depuis le précédent, et un envoi refusé est remis dans les compteurs.
 * Relecture Codex (16/12) :
 * - la profondeur n'est lue que pendant la visite (défilement, toutes les 5 s), jamais au moment du départ,
 *   où l'écran montre déjà la page suivante ; elle se calcule sur la hauteur la plus récente de la page,
 *   pour qu'une page qui grandit après coup ne reste pas figée à 100 % ;
 * - à minuit (Dubaï), le reste de la veille part sous la veille, puis le lendemain repart de zéro ; une nouvelle
 *   visite n'y est comptée qu'avec du temps actif (pas pour un onglet resté caché toute la nuit) ;
 * - un retour sur l'onglet ou une page restaurée par « Précédent » ne compte pas d'activité sans geste réel.
 * Rien ne bloque la page si l'envoi échoue.
 */
const IDLE_MS = 60_000;
const TICK_MS = 5_000;
const URL_API = "/api/usage-page";

export function PageUsage() {
  const pathname = usePathname();
  const search = useSearchParams();
  const page = pageKey(pathname);
  const detail = pageDetail(pathname, new URLSearchParams(search.toString()));

  useEffect(() => {
    let alive = true;
    let acc = 0;
    let visible = document.visibilityState === "visible";
    // Le clic ou l'adresse tapée qui a ouvert la page est un geste réel
    let lastActive = performance.now();
    let lastTick = lastActive;
    let day = dubaiDay();
    let visitSent = false;
    let maxBottom = 0; // point le plus bas vu, en pixels depuis le haut de la page
    let height = 0; // hauteur de la page à la dernière lecture
    let sentDepth = 0;
    let deepSent = false;
    let carried = false; // visite ouverte par le passage de minuit, pas par Emmanuel

    const tick = () => {
      const now = performance.now();
      if (visible) acc += Math.max(0, Math.min(now, lastActive + IDLE_MS) - Math.max(lastTick, lastActive));
      lastTick = now;
    };
    /** Lecture de l'écran : seulement pendant la visite, jamais pendant le chargement */
    const measure = () => {
      if (!alive || document.querySelector("[data-pv-loading]")) return;
      const h = document.documentElement.scrollHeight;
      if (!h) return;
      height = h;
      maxBottom = Math.max(maxBottom, window.scrollY + window.innerHeight);
    };
    const depth = () => (height ? Math.min(100, (maxBottom / height) * 100) : 0);
    // rollover est défini plus bas : appelé ici seulement après le montage (relecture Codex 3 : un geste juste
    // après minuit, minuteurs en pause dans un onglet caché, doit compter pour le nouveau jour)
    const active = () => {
      tick();
      rollover();
      lastActive = performance.now();
    };
    /** Envoie ce qui a changé, sous le jour en cours des compteurs */
    const emit = (leaving: boolean) => {
      // Au départ, la fraction de seconde restante est arrondie plutôt que perdue
      const seconds = Math.min(leaving ? Math.round(acc / 1000) : Math.floor(acc / 1000), MAX_SECONDS);
      const d = depth();
      const scroll = Math.max(0, Math.round(d) - sentDepth);
      const deep = !deepSent && d >= 75;
      const visit = !visitSent;
      if (!visit && seconds < 1 && scroll === 0 && !deep) return;
      // Visite ouverte par le passage de minuit : seulement s'il y a eu du temps actif ce jour-là
      // (un onglet resté caché toute la nuit ne crée pas de visite le lendemain)
      if (visit && carried && seconds < 1) return;
      acc -= seconds * 1000;
      visitSent = true;
      carried = false;
      sentDepth += scroll;
      if (deep) deepSent = true;
      const payload: PageUsageSend = { page, detail, day, visit, seconds, scroll, deep };
      const body = JSON.stringify(payload);
      const undo = () => {
        if (day !== payload.day) return; // un autre jour a commencé : la mesure est perdue
        acc += seconds * 1000;
        if (visit) visitSent = false;
        sentDepth -= scroll;
        if (deep) deepSent = false;
      };
      try {
        if (leaving && navigator.sendBeacon?.(URL_API, new Blob([body], { type: "text/plain;charset=UTF-8" }))) return;
        void fetch(URL_API, { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "content-type": "text/plain;charset=UTF-8" } })
          .then((r) => {
            if (!r.ok && r.status >= 500) undo();
          })
          .catch(undo);
      } catch {
        undo();
      }
    };
    /**
     * Minuit passé (Dubaï) : le reste de la veille part sous la veille (au plus 5 s de temps actif mal rangé,
     * le pas de l'horloge), puis tout repart de zéro pour le nouveau jour : visite, temps, profondeur.
     */
    const rollover = () => {
      const today = dubaiDay();
      if (today === day) return;
      emit(false);
      day = today;
      acc = 0;
      visitSent = false;
      carried = true;
      sentDepth = 0;
      deepSent = false;
      maxBottom = 0;
      height = 0;
      if (visible) measure();
    };
    const send = (leaving: boolean) => {
      tick();
      rollover();
      emit(leaving);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        measure();
        send(true);
        visible = false;
      } else {
        tick();
        visible = true;
        rollover();
        // Revenir sur l'onglet n'est pas une activité : il faut un geste
        lastActive = -Infinity;
      }
    };
    const onHide = () => {
      measure();
      send(true);
      tick();
      visible = false;
    };
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      // Page restaurée par « Précédent » : nouvelle visite, sans activité tant qu'il n'y a pas de geste
      tick();
      visible = document.visibilityState === "visible";
      lastActive = -Infinity;
      visitSent = false;
      sentDepth = 0;
      deepSent = false;
      maxBottom = 0;
      measure();
    };
    const events = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, active, { passive: true, capture: true });
    // Le défilement ne compte pas comme activité (il peut venir du code), il sert à la profondeur
    window.addEventListener("scroll", measure, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    measure();
    const first = window.setTimeout(measure, 1000);
    const ticker = window.setInterval(() => {
      tick();
      rollover();
      measure();
    }, TICK_MS);
    const flusher = window.setInterval(() => send(false), 5 * 60_000);
    return () => {
      // L'écran montre déjà la page suivante : plus aucune lecture, on envoie ce qui a été vu
      alive = false;
      for (const e of events) window.removeEventListener(e, active, { capture: true });
      window.removeEventListener("scroll", measure, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      window.clearTimeout(first);
      window.clearInterval(ticker);
      window.clearInterval(flusher);
      send(true);
    };
  }, [page, detail]);
  return null;
}
