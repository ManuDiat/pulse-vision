"use client";
/**
 * Petits ronds autour d'un rond de la carte : les autres épisodes de l'affaire. Au survol (souris) ou au
 * premier toucher (téléphone), le titre de l'épisode s'affiche dans une bulle ; un clic sur le rond (souris)
 * ou sur la bulle ouvre la news. Rendu à l'intérieur du SVG de la carte, au-dessus de tous les ronds.
 */
import { useState } from "react";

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
  const active = items.find((s) => s.key === (tapped ?? hover));
  return (
    <g>
      {items.map((s) => (
        <g key={s.key}>
          <line x1={s.x1} y1={s.y1} x2={s.x} y2={s.y} stroke="#343c49" />
          <a
            href={s.href}
            tabIndex={-1}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover((h) => (h === s.key ? null : h))}
            onClick={(e) => {
              // Au doigt, le premier toucher montre le titre ; on ouvre depuis la bulle
              if (window.matchMedia("(hover: none)").matches && tapped !== s.key) {
                e.preventDefault();
                setTapped(s.key);
              }
            }}
            className="cursor-pointer outline-none"
          >
            {/* Zone de clic plus large que le rond, invisible */}
            <circle cx={s.x} cy={s.y} r={s.r + 6} fill="transparent" />
            <circle cx={s.x} cy={s.y} r={s.r} fill={s.color} fillOpacity={s.key === active?.key ? 0.8 : 0.4} stroke={s.color} strokeWidth={1.2} />
          </a>
        </g>
      ))}
      {active && (
        <a href={active.href} tabIndex={-1} onMouseEnter={() => setHover(active.key)} onMouseLeave={() => setHover(null)} className="cursor-pointer outline-none">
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
