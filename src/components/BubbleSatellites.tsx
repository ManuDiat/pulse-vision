"use client";
/**
 * Petits ronds autour d'un rond de la carte : les autres épisodes de l'affaire. Au survol (souris) ou au
 * premier toucher (doigt), le titre de l'épisode s'affiche dans une bulle ; un clic sur le rond (souris),
 * un second toucher sur le même rond ou un toucher sur la bulle ouvre la news. Rendu à l'intérieur du SVG
 * de la carte, au-dessus de tous les ronds.
 */
import { useEffect, useRef, useState } from "react";

export type Satellite = {
  key: string;
  href: string;
  color: string;
  /** Rond */
  x: number;
  y: number;
  r: number;
  /** Trait depuis le bord du grand rond */
  x1: number;
  y1: number;
  /** Bulle du titre : coin haut gauche, taille, lignes */
  tip: { x: number; y: number; w: number; h: number; lines: string[]; fs: number };
};

export function BubbleSatellites({ items }: { items: Satellite[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const [tapped, setTapped] = useState<string | null>(null);
  // Type du dernier pointeur posé (souris, doigt, stylet) : un appareil hybride peut avoir les deux
  const pointer = useRef<string>("mouse");
  // Au doigt, le premier toucher ne fait que montrer le titre : CardPeek doit laisser passer ce clic (data-no-peek)
  const [touch, setTouch] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const root = useRef<SVGGElement>(null);
  const active = items.find((s) => s.key === (tapped ?? hover));

  const open = (key: string) => {
    if (closing.current) clearTimeout(closing.current);
    setHover(key);
  };
  // Court délai avant de fermer, pour laisser le temps d'aller du rond jusqu'à la bulle
  const close = () => {
    if (closing.current) clearTimeout(closing.current);
    closing.current = setTimeout(() => setHover(null), 250);
  };

  // Une bulle ouverte au doigt se ferme au toucher ailleurs ou avec Échap
  useEffect(() => {
    if (!tapped) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setTapped(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTapped(null);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [tapped]);
  useEffect(() => () => void (closing.current && clearTimeout(closing.current)), []);

  return (
    <g ref={root}>
      {items.map((s) => (
        <g key={s.key}>
          <line x1={s.x1} y1={s.y1} x2={s.x} y2={s.y} stroke="#343c49" />
          <a
            href={s.href}
            tabIndex={-1}
            data-no-peek={touch && tapped !== s.key ? "" : undefined}
            onPointerDown={(e) => {
              pointer.current = e.pointerType;
              setTouch(e.pointerType !== "mouse");
            }}
            onPointerEnter={(e) => {
              if (e.pointerType !== "mouse") return;
              // La souris reprend la main : une bulle ouverte au doigt laisse la place au survol
              setTapped(null);
              open(s.key);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") close();
            }}
            onClick={(e) => {
              // Au doigt ou au stylet, le premier toucher montre le titre ; le second ouvre
              if (pointer.current !== "mouse" && tapped !== s.key) {
                e.preventDefault();
                setTapped(s.key);
              }
            }}
            className="cursor-pointer outline-none"
          >
            {/* Zone de toucher plus large que le rond, invisible */}
            <circle cx={s.x} cy={s.y} r={s.r + 8} fill="transparent" />
            <circle cx={s.x} cy={s.y} r={s.r} fill={s.color} fillOpacity={s.key === active?.key ? 0.8 : 0.4} stroke={s.color} strokeWidth={1.2} />
          </a>
        </g>
      ))}
      {active && (
        <a
          href={active.href}
          tabIndex={-1}
          onPointerEnter={(e) => e.pointerType === "mouse" && open(active.key)}
          onPointerLeave={(e) => e.pointerType === "mouse" && close()}
          className="cursor-pointer outline-none"
        >
          <rect x={active.tip.x} y={active.tip.y} width={active.tip.w} height={active.tip.h} rx={6} fill="#1b1f27" stroke={active.color} strokeOpacity={0.7} />
          <text x={active.tip.x + active.tip.fs * 0.7} y={active.tip.y + active.tip.fs * 1.35} fontSize={active.tip.fs} fill="#f4f1ea">
            {active.tip.lines.map((l, i) => (
              <tspan key={i} x={active.tip.x + active.tip.fs * 0.7} dy={i === 0 ? 0 : active.tip.fs * 1.3}>
                {l}
              </tspan>
            ))}
          </text>
        </a>
      )}
    </g>
  );
}
