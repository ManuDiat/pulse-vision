"use client";
import "./labo.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Archive, ChevronDown, Compass, FlaskConical, LayoutDashboard, List, MessageCircleQuestion, Pin, SlidersHorizontal, Undo2, Move } from "lucide-react";
import type { LaboData } from "@/lib/labo";
import { DEFAULT_MODE, MODES, SECTIONS, isModeKey, type ModeKey, type SectionKey } from "./modes";
import { Reader, SW, byNews, hm, type Ctx } from "./parts";
import { CardPrefSwitch } from "./CarteAdaptive";
import { Quadrant } from "./Quadrant";
import { ModeOptique } from "./ModeOptique";
import { ModeStrates } from "./ModeStrates";
import { ModeConstellation } from "./ModeConstellation";
import { ModeEcluses } from "./ModeEcluses";
import { ModeMeridien } from "./ModeMeridien";
import { ModeEchiquier } from "./ModeEchiquier";
import { ModeRegie } from "./ModeRegie";
import { ModeMetier } from "./ModeMetier";
import { ModeChambre } from "./ModeChambre";

/** Un composant par mode prêt ; les autres retombent sur le Stratigraphe */
const MODE_VIEW: Partial<Record<ModeKey, (p: { c: Ctx }) => React.ReactNode>> = {
  optique: ModeOptique,
  strates: ModeStrates,
  constellation: ModeConstellation,
  ecluses: ModeEcluses,
  meridien: ModeMeridien,
  echiquier: ModeEchiquier,
  regie: ModeRegie,
  metier: ModeMetier,
  chambre: ModeChambre,
};

const MODE_STORE = "pv_labo_mode";
/** La page se met à jour seule (nouvelle collecte, nouveau tri) ; le texte ouvert ne bouge pas */
const REFRESH_MS = 120_000;

const SECTION_ICON: Record<SectionKey, typeof List> = {
  ensemble: LayoutDashboard,
  fil: List,
  sujets: Pin,
  questions: MessageCircleQuestion,
  archives: Archive,
  reglages: SlidersHorizontal,
};

/** Modes qui affichent la lecture dans leur propre plan (sinon : volet commun à droite) */
const INLINE_READER = new Set<ModeKey>(["optique"]);

function vt(fn: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    try {
      doc.startViewTransition(fn);
      return;
    } catch {
      /* repli sans transition */
    }
  }
  fn();
}

export function LaboApp({ data, initialMode, initialSection }: { data: LaboData; initialMode: ModeKey | null; initialSection: SectionKey }) {
  const router = useRouter();
  const [mode, setModeState] = useState<ModeKey>(initialMode ?? DEFAULT_MODE);
  const [section, setSection] = useState<SectionKey>(initialSection);
  const [reading, setReading] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [tri, setTri] = useState(false);
  const firstIds = useRef<Set<number> | null>(null);
  if (!firstIds.current) firstIds.current = new Set(data.news.map((n) => n.id));
  const arrived = useMemo(() => new Set(data.news.filter((n) => !firstIds.current!.has(n.id)).map((n) => n.id)), [data.news]);
  const ret = useRef<HTMLElement | null>(null);

  // Mode mémorisé sur cet appareil quand l'adresse n'en donne pas
  useEffect(() => {
    if (initialMode) return;
    try {
      const m = localStorage.getItem(MODE_STORE);
      if (m && isModeKey(m)) setModeState(m);
    } catch {
      /* stockage indisponible : mode par défaut */
    }
  }, [initialMode]);

  useEffect(() => {
    const u = new URL(location.href);
    u.searchParams.set("mode", mode);
    if (section === "ensemble") u.searchParams.delete("section");
    else u.searchParams.set("section", section);
    history.replaceState(history.state, "", u);
  }, [mode, section]);

  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (!t) t = setInterval(() => router.refresh(), REFRESH_MS);
    };
    const stop = () => {
      if (t) clearInterval(t);
      t = null;
    };
    const onVis = () => (document.hidden ? stop() : (router.refresh(), start()));
    start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [router]);

  const setMode = useCallback((m: ModeKey) => {
    setMenu(false);
    try {
      localStorage.setItem(MODE_STORE, m);
    } catch {
      /* rien */
    }
    vt(() => {
      setModeState(m);
      setReading(null);
    });
  }, []);
  const open = useCallback((id: number) => {
    if (!ret.current) ret.current = document.activeElement as HTMLElement | null;
    vt(() => setReading(id));
  }, []);
  const close = useCallback(() => {
    vt(() => setReading(null));
    const r = ret.current;
    ret.current = null;
    if (r?.isConnected) r.focus({ preventScroll: true });
  }, []);
  const go = useCallback(
    (s: SectionKey) =>
      vt(() => {
        setSection(s);
        setReading(null);
      }),
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (menu) setMenu(false);
        else if (reading !== null) close();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menu, reading, close]);

  const c: Ctx = { d: data, arrived, reading, open, close, section, go, mode, setMode };
  const news = byNews(data);
  const readingNews = reading !== null ? news.get(reading) ?? null : null;
  const current = MODES.find((m) => m.key === mode)!;
  const overlay = readingNews && !INLINE_READER.has(mode);
  const fresh = data.news.filter((n) => n.isNew).length + arrived.size;

  return (
    <div className={`labo lb-m-${mode}`} data-section={section}>
      <header className="lb-top">
        <Link href="/labo" className="lb-brand" aria-label="Pulse Vision, labo">
          <span className="lb-mark" aria-hidden="true">
            <FlaskConical size={18} strokeWidth={SW} />
          </span>
          <span>
            <b>Pulse Vision</b>
            <small className={(data.pending ?? 0) > 0 ? "busy" : ""}>
              <span className="lb-beat" aria-hidden="true" />
              {data.lastCollect ? `Collecte ${hm(data.lastCollect)}` : "Collecte inconnue"}
              {data.lastScore ? ` · tri ${hm(data.lastScore)}` : ""}
              {data.pending === null ? " · attente inconnue" : data.pending > 0 ? ` · ${data.pending} en attente` : ""}
            </small>
          </span>
        </Link>
        <nav className="lb-nav" aria-label="Sections du labo">
          {SECTIONS.map((s) => {
            const I = SECTION_ICON[s.key];
            return (
              <button key={s.key} type="button" aria-current={section === s.key ? "page" : undefined} onClick={() => go(s.key)}>
                <I size={15} strokeWidth={SW} aria-hidden="true" />
                <span className="lb">{s.label}</span>
                {s.key === "ensemble" && fresh > 0 && <span className="nb">{fresh}</span>}
              </button>
            );
          })}
        </nav>
        <div className="lb-top-r">
          <button type="button" className="lb-btn ghost" onClick={() => setTri(true)} title="Tri rapide : une news à la fois, quatre directions">
            <Move size={16} strokeWidth={SW} aria-hidden="true" />
            <span className="lb-hide-s">Trier</span>
          </button>
          <div className="lb-menu">
            <button type="button" className="lb-btn" aria-expanded={menu} aria-haspopup="true" onClick={() => setMenu((m) => !m)}>
              <Compass size={16} strokeWidth={SW} aria-hidden="true" />
              <span className="lb-mode-n">{current.name}</span>
              <ChevronDown size={14} strokeWidth={SW} aria-hidden="true" />
            </button>
            {menu && (
              <div className="lb-pop" role="menu" aria-label="Mode d'accueil">
                {MODES.map((m) => (
                  <button key={m.key} type="button" role="menuitemradio" aria-checked={m.key === mode} disabled={!m.ready} onClick={() => setMode(m.key)}>
                    <b>
                      {m.name}
                      <span className="lb-chip">{m.origin}</span>
                      {!m.ready && <span className="lb-chip soon">bientôt</span>}
                    </b>
                    <small>{m.line}</small>
                  </button>
                ))}
                <div className="lb-pop-card" role="none">
                  <span>Carte de news</span>
                  <CardPrefSwitch />
                </div>
              </div>
            )}
          </div>
          <Link href="/statut" className="lb-btn ghost" title="État de la collecte et du tri">
            <Activity size={16} strokeWidth={SW} aria-hidden="true" />
            <span className="lb-hide-s">Statut</span>
          </Link>
          <Link href="/accueil" className="lb-btn ghost" title="Revenir au site actuel">
            <Undo2 size={16} strokeWidth={SW} aria-hidden="true" />
            <span className="lb-hide-s">Site actuel</span>
          </Link>
        </div>
      </header>
      {data.error && <p className="lb-alert">Une partie des news n&apos;a pas pu être lue : {data.error}</p>}
      <main className="lb-stage">{(() => {
        const View = MODE_VIEW[mode] ?? ModeStrates;
        return <View c={c} />;
      })()}</main>
      {tri && <Quadrant c={c} onClose={() => setTri(false)} />}
      {overlay && (
        <div className="lb-rdw">
          <div className="lb-scrim" onClick={close} aria-hidden="true" />
          <aside className="lb-rd-panel lb-glass" role="dialog" aria-modal="false" aria-label="Lecture">
            <Reader key={readingNews.id} n={readingNews} c={c} />
          </aside>
        </div>
      )}
    </div>
  );
}
