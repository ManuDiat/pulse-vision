"use client";

/**
 * Pièces partagées par les styles de la page Statut : icônes (Lucide, trait 1,5), verdict, incident épinglé,
 * réserves, outils de dessin sur canvas et boucle d'animation (coupée si l'appareil demande moins de mouvement
 * ou si l'onglet est caché).
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  Archive,
  ArrowDownToLine,
  AtSign,
  ChevronRight,
  CircleDollarSign,
  Database,
  Fingerprint,
  ListOrdered,
  Rss,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { dur, hm, type Incident, type Model, type Reserve, type Seg } from "./model";

/* ---------- Icônes ---------- */
function icon(I: LucideIcon) {
  const Wrapped = ({ size = 16 }: { size?: number }) => <I size={size} strokeWidth={1.5} className="i" aria-hidden="true" focusable="false" />;
  return Wrapped;
}
export const ICollect = icon(ArrowDownToLine);
export const ITri = icon(Sparkles);
export const ISecours = icon(ShieldCheck);
export const ISources = icon(Rss);
export const IX = icon(AtSign);
export const IBase = icon(Database);
export const ICost = icon(CircleDollarSign);
export const IQueue = icon(ListOrdered);
export const IEmbed = icon(Fingerprint);
export const IArchive = icon(Archive);
export const IChevron = icon(ChevronRight);

/* ---------- Verdict, incident, réserves ---------- */
export function SegText({ segs }: { segs: Seg[] }) {
  return (
    <>
      {segs.map((s, i) => (typeof s === "string" ? <span key={i}>{s}</span> : <b key={i}>{s.b}</b>))}
    </>
  );
}

export function Verdict({ model }: { model: Model }) {
  return (
    <div className="verdict" data-level={model.level}>
      <span className="orb" aria-hidden="true" />
      <div>
        <h2>{model.title}</h2>
        <p>
          <SegText segs={model.detail} />
        </p>
      </div>
    </div>
  );
}

function Pin({ inc, now }: { inc: Incident; now: number }) {
  return (
    <details className="pin">
      <summary>
        <span className="tag">Incident actif</span>
        <span className="what">
          {inc.title} <span>· {inc.effect}</span>
        </span>
        <span className="since num">
          depuis {hm(inc.since)} · {dur(now - inc.since)}
        </span>
        <span className="chev">
          <IChevron />
        </span>
      </summary>
      <div className="more">
        <dl>
          {inc.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {inc.steps.length > 0 && (
          <ol>
            {inc.steps.map(([t, s], i) => (
              <li key={i}>
                <time>{hm(t)}</time>
                {s}
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}

export function Pins({ model }: { model: Model }) {
  if (!model.incidents.length) return null;
  return (
    <>
      {model.incidents.slice(0, 3).map((i) => (
        <Pin key={i.key} inc={i} now={model.now} />
      ))}
    </>
  );
}

export function Reserves({ list }: { list: Reserve[] }) {
  if (!list.length) return null;
  return (
    <ul className="reserves" aria-label="Réserves suivies">
      {list.map((r) => (
        <li key={r.key}>
          {r.text}
          {r.meta ? <span className="mu"> · {r.meta}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Pastille discrète pour une mesure pas encore disponible */
export function Soon() {
  return <span className="soon">bientôt</span>;
}

/* ---------- Mouvement ---------- */
const RM_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeRM(cb: () => void) {
  const m = window.matchMedia(RM_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
export function useReducedMotion() {
  return useSyncExternalStore(
    subscribeRM,
    () => window.matchMedia(RM_QUERY).matches,
    () => false,
  );
}

/**
 * Boucle de dessin : à chaque image tant que l'onglet est visible ; une fois par seconde (au changement de `tick`)
 * quand l'appareil demande moins de mouvement. `draw` reçoit l'horodatage d'animation et l'indicateur « réduit ».
 */
export function useCanvasLoop(draw: (ts: number, reduced: boolean) => void, tick: unknown) {
  const ref = useRef(draw);
  useEffect(() => {
    ref.current = draw;
  });
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    let on = false;
    const loop = (ts: number) => {
      ref.current(ts, false);
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (on || document.hidden) return;
      on = true;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      on = false;
      cancelAnimationFrame(raf);
    };
    const vis = () => (document.hidden ? stop() : start());
    start();
    document.addEventListener("visibilitychange", vis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", vis);
    };
  }, [reduced]);
  useEffect(() => {
    if (!reduced) return;
    ref.current(performance.now(), true);
    const onResize = () => ref.current(performance.now(), true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [reduced, tick]);
  return reduced;
}

/* ---------- Canvas ---------- */
export const COL = { bg: "#101216", ice: "#9fb3d6", iceDim: "#5d6f8f", amber: "#F0BC70", coral: "#E3876F", line: "#262b35", line2: "#343b48", fg: "#f2f0ea", muted: "#a6afbd", subtle: "#858fa0" };
export function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
export function fitCanvas(c: HTMLCanvasElement) {
  const r = c.getBoundingClientRect();
  const d = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * d));
  const h = Math.max(1, Math.round(r.height * d));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const x = c.getContext("2d")!;
  x.setTransform(d, 0, 0, d, 0, 0);
  return { x, w: r.width, h: r.height };
}
export function hatch(x: CanvasRenderingContext2D, color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 8;
  const g = c.getContext("2d")!;
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(-2, 10);
  g.lineTo(10, -2);
  g.moveTo(-2, 2);
  g.lineTo(2, -2);
  g.moveTo(6, 10);
  g.lineTo(10, 6);
  g.stroke();
  return x.createPattern(c, "repeat")!;
}
/** Police sans de la page (Inter chargée par next/font, dont le nom de famille est généré), lue une fois */
let sansCache: string | null = null;
export function sans() {
  if (sansCache === null) sansCache = getComputedStyle(document.body).fontFamily || "Inter, ui-sans-serif, system-ui, sans-serif";
  return sansCache;
}
