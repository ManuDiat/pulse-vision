"use client";

/**
 * Page Statut, côté client : en-tête (horloge de Dubaï, onglets de style), état dérivé chaque seconde
 * et actualisation des données toutes les 60 s (en pause quand l'onglet est caché).
 * Chaque style est un composant qui reçoit le même modèle, dérivé du même objet StatutData :
 * pour ajouter S1 à S4 ou S7, il suffit d'ajouter une entrée à STYLES.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { DEFAULT_STYLE, type StatutData, type StyleId } from "@/lib/statut-types";
import { IconBrand, IconPrev } from "@/components/Icons";
import { deriveModel, hms, hmUtc, type Model } from "./model";
import { StyleMoniteur } from "./StyleMoniteur";
import { StyleChrono } from "./StyleChrono";
import { Style1 } from "./Style1";
import { Style2 } from "./Style2";
import { Style3 } from "./Style3";
import { Style4 } from "./Style4";
import { Style7 } from "./Style7";
import { ChronoPanel } from "./ChronoPanel";
import type { ChronoSummary } from "@/lib/chrono";

type StyleDef = { id: StyleId; code: string; name: string; Component: ComponentType<{ model: Model }> };

const STYLES: StyleDef[] = [
  { id: "s5", code: "S5", name: "Moniteur", Component: StyleMoniteur },
  { id: "s6", code: "S6", name: "Chronographe", Component: StyleChrono },
  // Noms à préciser par chaque style (issus des maquettes S1 à S4 et S7)
  { id: "s1", code: "S1", name: "Tableau de bord", Component: Style1 },
  { id: "s2", code: "S2", name: "Comptabilité", Component: Style2 },
  { id: "s3", code: "S3", name: "Plan de flux", Component: Style3 },
  { id: "s4", code: "S4", name: "Journal de quart", Component: Style4 },
  { id: "s7", code: "S7", name: "Salle des machines", Component: Style7 },
];

const REFRESH_MS = 60_000;

const dateFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long" });

export function StatutApp({ data, initialStyle = DEFAULT_STYLE, chrono }: { data: StatutData; initialStyle?: StyleId; chrono?: ChronoSummary | null }) {
  const router = useRouter();
  const [style, setStyle] = useState<StyleId>(initialStyle);
  // Premier rendu à l'heure du serveur (pas d'écart à l'hydratation), puis l'horloge du navigateur chaque seconde
  const [now, setNow] = useState(data.generatedAt);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Actualisation des données : toutes les minutes tant que l'onglet est visible, et au retour sur l'onglet
  const lastRefresh = useRef(0);
  useEffect(() => {
    lastRefresh.current = Date.now();
    const refresh = () => {
      lastRefresh.current = Date.now();
      router.refresh();
    };
    const id = setInterval(() => {
      if (!document.hidden && Date.now() - lastRefresh.current >= REFRESH_MS - 500) refresh();
    }, 5_000);
    const vis = () => {
      if (!document.hidden && Date.now() - lastRefresh.current >= REFRESH_MS) refresh();
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [router]);

  const model = useMemo(() => deriveModel(data, now), [data, now]);

  // Annonce du verdict aux lecteurs d'écran : seulement quand le titre change
  const [announce, setAnnounce] = useState("");
  const lastTitle = useRef(model.title);
  useEffect(() => {
    if (lastTitle.current === model.title) return;
    lastTitle.current = model.title;
    setAnnounce(model.title);
  }, [model.title]);

  const tabsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (id: StyleId, focus = false) => {
    setStyle(id);
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("style", id);
      window.history.replaceState(null, "", u);
    } catch {
      /* adresse inchangée : sans effet sur l'affichage */
    }
    if (focus) tabsRef.current[STYLES.findIndex((s) => s.id === id)]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    let j: number | null = null;
    if (e.key === "ArrowRight") j = (i + 1) % STYLES.length;
    else if (e.key === "ArrowLeft") j = (i - 1 + STYLES.length) % STYLES.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = STYLES.length - 1;
    if (j !== null) {
      e.preventDefault();
      select(STYLES[j].id, true);
    }
  };

  const current = STYLES.find((s) => s.id === style) ?? STYLES[0];
  const Current = current.Component;
  const date = dateFmt.format(now).replace(/^(\p{L}+ )1 /u, "$11er ");

  return (
    <div className="pvs" data-level={model.base}>
      <header className="top">
        <div className="top-in">
          <div className="brandline">
            <Link href="/" className="brand">
              <IconBrand size={20} className="i" />
              Pulse Vision
            </Link>
            <span className="sep" aria-hidden="true">
              /
            </span>
            <h1>Statut</h1>
            <p className="clock">
              <span className="beat" aria-hidden="true" />
              <span suppressHydrationWarning>{date}</span>
              <b suppressHydrationWarning>{hms(now)}</b>
              <span>
                Dubaï · <span className="num" suppressHydrationWarning>{hmUtc(now)}</span> UTC
              </span>
            </p>
          </div>
          <div className="bar">
            <div className="tabs" role="tablist" aria-label="Styles de la page Statut">
              {STYLES.map((s, i) => (
                <button
                  key={s.id}
                  ref={(el) => {
                    tabsRef.current[i] = el;
                  }}
                  type="button"
                  className="tab"
                  role="tab"
                  id={`tab-${s.id}`}
                  aria-selected={s.id === style}
                  aria-controls={s.id === style ? `panel-${s.id}` : undefined}
                  tabIndex={s.id === style ? 0 : -1}
                  onClick={() => select(s.id)}
                  onKeyDown={(e) => onKey(e, i)}
                >
                  <b>{s.code}</b>
                  <span>{s.name}</span>
                </button>
              ))}
            </div>
            <div className="upd">
              <span suppressHydrationWarning>Données de {hms(data.generatedAt).slice(0, 5)}, actualisées chaque minute</span>
              <Link href="/" className="back">
                <IconPrev size={14} className="i" />
                Revenir au site
              </Link>
            </div>
          </div>
        </div>
      </header>
      <p className="sr" aria-live="polite" aria-atomic="true">
        {announce}
      </p>
      <main>
        <section id={`panel-${current.id}`} role="tabpanel" aria-labelledby={`tab-${current.id}`} tabIndex={0}>
          <Current model={model} />
        </section>
      </main>
      <ChronoPanel chrono={chrono} />
      <p className="foot">
        Heures de Dubaï. Collecte prévue à :39 chaque heure (UTC et Dubaï ont les mêmes minutes), comptes X juste après, tri IA à :59 toutes les 4 heures. Les comptes rendus arrivent à la fin de chaque passage.
      </p>
    </div>
  );
}
