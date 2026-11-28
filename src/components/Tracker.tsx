"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Apprentissage des goûts par la navigation : note les cartes réellement vues (au moins 1 s à moitié
 * visibles) avec leur place dans la page, et ce qu'Emmanuel en fait (article ouvert, version longue,
 * dépliage, date clé, bascule de langue). Chaque carte porte data-cid ; un bouton qui compte porte data-ev.
 * Envoi groupé en tâche de fond ; rien ne bloque la page si l'envoi échoue.
 */
type Ev = { id: string; cluster_id: number; kind: string; session: string; page: string; rank: number | null; mode: string | null };

function sessionId(): string {
  const fresh = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  try {
    let s = sessionStorage.getItem("pv_nav");
    if (!s || !/^[a-z0-9]{8,40}$/.test(s)) {
      s = fresh();
      sessionStorage.setItem("pv_nav", s);
    }
    return s;
  } catch {
    return fresh();
  }
}

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0;
        return (ch === "x" ? r : (r & 3) | 8).toString(16);
      });

export function Tracker() {
  const pathname = usePathname();
  const search = useSearchParams();
  useEffect(() => {
    const session = sessionId();
    const page = (pathname.replace(/^\//, "") || "briefing").toLowerCase().replace(/[^a-z0-9/_-]/g, "").slice(0, 60) || "briefing";
    const mode = ["tri", "periode", "vue", "cat", "sujet", "theme"].map((k) => (search.get(k) ? `${k}=${search.get(k)}` : "")).filter(Boolean).join("&").slice(0, 80) || null;
    let queue: Ev[] = [];
    const seen = new Set<string>();
    // Envoi normal par fetch (le lot revient dans la file si l'envoi échoue : les identifiants évitent les doublons) ;
    // sendBeacon seulement quand la page part en arrière-plan
    const flush = (leaving = false) => {
      if (!queue.length) return;
      const batch = queue.splice(0, 200);
      const body = JSON.stringify(batch);
      const retry = () => {
        if (queue.length < 400) queue.unshift(...batch);
      };
      try {
        if (leaving && navigator.sendBeacon?.("/api/interactions", new Blob([body], { type: "application/json" }))) return;
        fetch("/api/interactions", { method: "POST", body, keepalive: leaving, headers: { "content-type": "application/json" } })
          .then((res) => {
            if (!res.ok && res.status >= 500) retry();
          })
          .catch(retry);
      } catch {
        retry();
      }
    };
    const cards = () => [...document.querySelectorAll<HTMLElement>("main [data-cid]")].filter((el) => !el.parentElement?.closest("[data-cid]"));
    const rankOf = (el: HTMLElement) => {
      const top = (el.parentElement?.closest<HTMLElement>("[data-cid]") ?? el);
      const i = cards().indexOf(top);
      return i < 0 ? null : i;
    };
    const push = (el: HTMLElement, kind: string) => {
      const cid = Number(el.dataset.cid);
      if (!Number.isSafeInteger(cid) || cid <= 0) return;
      queue.push({ id: uuid(), cluster_id: cid, kind, session, page, rank: rankOf(el), mode });
      if (queue.length >= 20) flush();
    };

    // Cartes vues : à moitié visibles pendant au moins une seconde
    const timers = new Map<Element, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting && e.intersectionRatio >= 0.5 && document.visibilityState === "visible") {
            if (!timers.has(el) && !seen.has(el.dataset.cid ?? ""))
              timers.set(el, window.setTimeout(() => {
                timers.delete(el);
                const cid = el.dataset.cid ?? "";
                if (seen.has(cid) || document.visibilityState !== "visible") return;
                seen.add(cid);
                push(el, "impression");
              }, 1000));
          } else {
            const t = timers.get(el);
            if (t) window.clearTimeout(t);
            timers.delete(el);
          }
        }
      },
      { threshold: 0.5 },
    );
    const watched = new WeakSet<Element>();
    const watch = () => {
      for (const el of document.querySelectorAll("main [data-cid]")) if (!watched.has(el)) { watched.add(el); io.observe(el); }
    };
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(document.querySelector("main") ?? document.body, { childList: true, subtree: true });

    // Actions : clic (et clic molette) sur un lien ou un bouton d'une carte
    const onClick = (ev: MouseEvent) => {
      const aux = ev.type === "auxclick";
      if (aux && ev.button !== 1) return;
      const t = ev.target as HTMLElement | null;
      const card = t?.closest<HTMLElement>("[data-cid]");
      if (!t || !card) return;
      const marked = t.closest<HTMLElement>("[data-ev]");
      if (marked && card.contains(marked)) {
        // Clic molette : seulement sur un lien (la date clé), jamais sur un bouton
        if (aux && marked.tagName !== "A") return;
        // Un bouton qui se referme ne compte pas
        if (marked.getAttribute("aria-expanded") === "true") return;
        push(card, marked.dataset.ev!);
        return;
      }
      const a = t.closest<HTMLAnchorElement>("a[href]");
      if (a && card.contains(a) && /^https?:/.test(a.href) && new URL(a.href).origin !== location.origin) push(card, "open_source");
    };
    // Dépliage d'une ligne d'En bref, des sources ou de la chronologie
    const onToggle = (ev: Event) => {
      const d = ev.target as HTMLDetailsElement;
      if (!(d instanceof HTMLDetailsElement) || !d.open) return;
      const card = d.closest<HTMLElement>("[data-cid]");
      if (card) push(card, "expand");
    };
    // Bascule VO / EN / FR
    const onChange = (ev: Event) => {
      const t = ev.target as HTMLElement;
      const card = t.closest<HTMLElement>("[data-cid]");
      if (card && t.closest("[data-ev-lang]")) push(card, "lang_toggle");
    };
    // Page masquée : on envoie, et une carte ne peut pas être « vue » pendant ce temps
    const onHide = () => {
      if (document.visibilityState === "visible") {
        // Retour sur la page : on réévalue les cartes à l'écran
        for (const el of document.querySelectorAll("main [data-cid]")) {
          io.unobserve(el);
          io.observe(el);
        }
        return;
      }
      flush(true);
      for (const [el, t] of timers) {
        window.clearTimeout(t);
        timers.delete(el);
      }
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    document.addEventListener("toggle", onToggle, true);
    document.addEventListener("change", onChange, true);
    document.addEventListener("visibilitychange", onHide);
    const tick = window.setInterval(() => flush(), 15_000);
    return () => {
      flush(true);
      io.disconnect();
      mo.disconnect();
      for (const t of timers.values()) window.clearTimeout(t);
      window.clearInterval(tick);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
      document.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("visibilitychange", onHide);
      queue = [];
    };
  }, [pathname, search]);
  return null;
}
