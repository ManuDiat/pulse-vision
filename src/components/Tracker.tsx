"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Apprentissage des goûts par la navigation : note les cartes réellement vues (au moins 1 s à moitié
 * visibles) avec leur place dans la page, et ce qu'Emmanuel en fait (article ouvert, version longue,
 * dépliage, date clé, bascule de langue, lecture de 20 s). Chaque carte porte data-cid ; un bouton qui compte
 * porte data-ev. Les vues partent groupées en tâche de fond ; une action (article ouvert…) part tout de suite,
 * au moment du clic : ouvrir un article fait passer la page en arrière-plan, où le navigateur peut la geler
 * ou la fermer avant tout envoi différé. Rien ne bloque la page si l'envoi échoue.
 */
type Ev = { id: string; cluster_id: number; kind: string; session: string; page: string; rank: number | null; mode: string | null };

export function sessionId(): string {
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

/** Un événement isolé, hors des cartes du site (ex. le tri rapide du labo) : envoyé tout de suite, sans attendre */
export function logEvent(clusterId: number, kind: string, page: string, mode: string | null = null) {
  try {
    const body = JSON.stringify([{ id: uuid(), cluster_id: clusterId, kind, session: sessionId(), page, rank: null, mode }]);
    void fetch("/api/interactions", { method: "POST", body, keepalive: true, credentials: "same-origin", headers: { "content-type": "text/plain;charset=UTF-8" } }).catch(() => {});
  } catch {
    /* hors ligne : le signal est perdu, rien de grave */
  }
}

export function Tracker() {
  const pathname = usePathname();
  const search = useSearchParams();
  useEffect(() => {
    const session = sessionId();
    const page = (pathname.replace(/^\//, "") || "briefing").toLowerCase().replace(/[^a-z0-9/_-]/g, "").slice(0, 60) || "briefing";
    const mode = ["tri", "periode", "vue", "cat", "sujet", "theme"].map((k) => (search.get(k) ? `${k}=${search.get(k)}` : "")).filter(Boolean).join("&").slice(0, 80) || null;
    let queue: Ev[] = [];
    const seen = new Set<string>();
    // Envoi par fetch (le lot revient dans la file si l'envoi échoue : les identifiants évitent les doublons).
    // `urgent` (une action, ou la page qui part en arrière-plan) : fetch keepalive, qui survit à la page, lancé
    // tout de suite ; s'il est refusé ou échoue, sendBeacon avec le même lot (mêmes ids, pas de doublon). Le corps
    // part en text/plain, type « simple » que tous les navigateurs envoient sans requête préalable même au départ
    // de la page (un Blob application/json ne l'est pas). La route accepte les deux types.
    const enc = new TextEncoder();
    // keepalive et beacon : 64 Ko au plus en vol ; un lot urgent reste sous 60 Ko (octets UTF-8 réels)
    const URGENT_BYTES = 60_000;
    /** Prend un lot dans la file : l'événement prioritaire d'abord (l'action qui vient d'avoir lieu), puis les plus anciens */
    const take = (urgent: boolean, first?: Ev): Ev[] => {
      const batch: Ev[] = [];
      let bytes = 2;
      for (const e of first ? [first, ...queue.filter((x) => x !== first)] : queue) {
        const n = enc.encode(JSON.stringify(e)).length + 1;
        if (batch.length >= (urgent ? 100 : 200) || (urgent && bytes + n > URGENT_BYTES)) break;
        batch.push(e);
        bytes += n;
      }
      const taken = new Set(batch);
      queue = queue.filter((e) => !taken.has(e));
      return batch;
    };
    const send = (batch: Ev[], urgent: boolean) => {
      if (!batch.length) return;
      const body = JSON.stringify(batch);
      const back = () => {
        if (queue.length < 400) queue.unshift(...batch);
      };
      const beacon = () => urgent && !!navigator.sendBeacon?.("/api/interactions", new Blob([body], { type: "text/plain;charset=UTF-8" }));
      let sent: Promise<Response>;
      try {
        sent = fetch("/api/interactions", { method: "POST", body, keepalive: urgent, credentials: "same-origin", headers: { "content-type": "text/plain;charset=UTF-8" } });
      } catch {
        if (!beacon()) back();
        return;
      }
      sent
        .then((res) => {
          // La route ignore un événement invalide sans rejeter le lot : un 4xx vise tout le lot (session expirée…)
          if (res.status >= 500) back();
        })
        .catch(() => {
          if (!beacon()) back();
        });
    };
    /** `first` : l'action à envoyer en tête. Page qui part : jusqu'à 3 lots ; sinon un seul */
    const flush = (urgent = false, first?: Ev) => {
      for (let i = 0; i < (urgent && !first ? 3 : 1) && queue.length; i++) send(take(urgent, i === 0 ? first : undefined), urgent);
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
      const ev: Ev = { id: uuid(), cluster_id: cid, kind, session, page, rank: rankOf(el), mode };
      queue.push(ev);
      // Une action part tout de suite, en tête du lot (avec des vues en attente s'il reste de la place)
      if (kind !== "impression") flush(true, ev);
      else if (queue.length >= 20) flush();
    };

    // Lecture : une carte dépliée (texte complet, version longue, ligne d'En bref) bien visible (la moitié de la
    // carte, ou 60 % de la fenêtre pour une carte plus haute que l'écran) 20 s au total, page visible, compte une
    // fois comme « dwell » par carte et par page
    const READ_MS = 20_000;
    const reading = new Map<HTMLElement, number>();
    const readDone = new Set<string>();
    const isOpen = (card: HTMLElement) =>
      !!card.querySelector('[data-ev="expand"][aria-expanded="true"], [data-ev="open_long_fr"][aria-expanded="true"]') ||
      (card instanceof HTMLDetailsElement && card.open) ||
      !!card.querySelector(":scope > details[open]");
    const startReading = (card: HTMLElement) => {
      const cid = card.dataset.cid ?? "";
      if (cid && !readDone.has(cid) && !reading.has(card)) reading.set(card, 0);
    };
    const readTick = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      for (const [card, ms] of reading) {
        if (!card.isConnected || !isOpen(card)) {
          reading.delete(card);
          continue;
        }
        const r = card.getBoundingClientRect();
        const shown = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
        if (r.height <= 0 || shown < Math.min(0.5 * r.height, 0.6 * window.innerHeight)) continue;
        if (ms + 1000 < READ_MS) {
          reading.set(card, ms + 1000);
          continue;
        }
        reading.delete(card);
        const cid = card.dataset.cid ?? "";
        if (readDone.has(cid)) continue;
        readDone.add(cid);
        push(card, "dwell");
      }
    }, 1000);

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
        if (marked.dataset.ev === "expand" || marked.dataset.ev === "open_long_fr") startReading(card);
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
      if (!card) return;
      push(card, "expand");
      // Une ligne d'En bref dépliée : la carte complète est à lire
      if (d === card || d.parentElement === card) startReading(card);
    };
    // Bascule VO / EN / FR
    const onChange = (ev: Event) => {
      const t = ev.target as HTMLElement;
      const card = t.closest<HTMLElement>("[data-cid]");
      if (card && t.closest("[data-ev-lang]")) push(card, "lang_toggle");
    };
    // Safari ne prévient pas toujours par visibilitychange quand la page est fermée ou mise en cache
    const onPageHide = () => flush(true);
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
    window.addEventListener("pagehide", onPageHide);
    const tick = window.setInterval(() => flush(), 15_000);
    return () => {
      flush(true);
      io.disconnect();
      mo.disconnect();
      for (const t of timers.values()) window.clearTimeout(t);
      window.clearInterval(tick);
      window.clearInterval(readTick);
      window.removeEventListener("pagehide", onPageHide);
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
