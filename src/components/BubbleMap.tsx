/**
 * Carte en ronds : un rond par affaire (dossier) ou par news seule. Sa taille suit l'ampleur de sa news
 * la plus lourde et le nombre d'épisodes ; sa couleur, le thème. Les petits ronds autour sont les autres
 * épisodes du dossier dans la période. Tout est calculé ici, côté serveur, en SVG pur.
 */
import type { Magnitude } from "@/lib/magnitude";

export const CATEGORY_COLOR: Record<string, string> = {
  llm: "#8fb8ff",
  recherche: "#c7a6ff",
  robotique: "#8fe3c8",
  outils: "#f0bc70",
  business: "#f59e8b",
  regulation: "#e5d38a",
};
const OTHER = "#8e97a8";
export const colorOf = (cat: string | null | undefined) => (cat && CATEGORY_COLOR[cat]) || OTHER;

export type BubbleItem = { id: number; title: string; weight: number; editors: number };
export type Bubble = {
  key: string;
  name: string;
  category: string | null;
  magnitude: Magnitude;
  /** Poids de la news la plus lourde (0 à 6,5) */
  weight: number;
  /** Ancre de la news principale dans la liste sous la carte */
  href: string;
  items: BubbleItem[];
  editors: number;
};

type Placed = { b: Bubble; r: number; f: number; x: number; y: number };

/** Place les ronds en spirale autour du centre, du plus gros au plus petit, sans chevauchement */
function pack(list: Omit<Placed, "x" | "y">[], W: number, H: number, gap: number): Placed[] {
  const placed: Placed[] = [];
  for (const o of list) {
    let a = 0;
    let rad = 0;
    let x = W / 2;
    let y = H / 2;
    let ok = false;
    for (let s = 0; s < 6000 && !ok; s++) {
      x = W / 2 + rad * Math.cos(a) * (W / H);
      y = H / 2 + rad * Math.sin(a);
      a += 0.3;
      rad += 0.6;
      if (x - o.f < 4 || x + o.f > W - 4 || y - o.f < 4 || y + o.f > H - 4) continue;
      ok = placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.f + o.f + gap);
    }
    // Plus de place : on n'affiche pas ce rond plutôt que de le superposer
    if (ok) placed.push({ ...o, x, y });
  }
  return placed;
}

/** Coupe un texte en lignes d'au plus `max` caractères */
function wrap(text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/)) {
    if (!cur) cur = w;
    else if ((cur + " " + w).length <= max) cur += " " + w;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = `${kept[lines - 1].replace(/[\s,;:.]+$/, "")}…`;
    return kept;
  }
  return out;
}

const HALO = { paintOrder: "stroke", stroke: "#0c0e12", strokeWidth: 4, strokeLinejoin: "round" } as const;

export function BubbleMap({ bubbles, width = 980, height = 520, label }: { bubbles: Bubble[]; width?: number; height?: number; label: string }) {
  const W = width;
  const H = height;
  // Rayon : de ~18 (mineure seule) à ~100 (majeure très reprise avec plusieurs épisodes), écart marqué
  const scale = Math.min(1, Math.sqrt((W * H) / (980 * 520)));
  const objs = bubbles.map((b) => {
    const r = (16 + 1.6 * b.weight ** 2 + 3 * Math.min(b.items.length - 1, 6)) * scale;
    const sat = b.items.length > 1 ? 9 * scale + 12 : 4;
    return { b, r, f: r + sat };
  });
  const placed = pack(objs, W, H, 8 * scale);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="block h-auto w-full font-sans">
      {placed.map(({ b, r, x, y }) => {
        const c = colorOf(b.category);
        const major = b.magnitude === "majeure";
        const others = b.items.slice(1);
        const fs = r > 70 ? 16 : r > 52 ? 13.5 : 12;
        const inside = r >= 40;
        const lines = inside ? wrap(b.name, Math.max(8, Math.floor((r * 1.55) / (fs * 0.55))), r > 60 ? 4 : 3) : wrap(b.name, 18, 2);
        const sr = (n: number) => Math.max(3, Math.min(9, 3 + n * 0.8)) * scale;
        return (
          <a key={b.key} href={b.href} aria-label={b.name}>
            <g className="cursor-pointer [&:hover>circle.main]:fill-opacity-30">
              {others.map((it, i) => {
                const ang = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / others.length;
                const s = sr(it.editors);
                const d = r + 9 * scale + s;
                const sx = x + d * Math.cos(ang);
                const sy = y + d * Math.sin(ang);
                return (
                  <g key={it.id}>
                    <line x1={x + r * Math.cos(ang)} y1={y + r * Math.sin(ang)} x2={sx} y2={sy} stroke="#343c49" />
                    <circle cx={sx} cy={sy} r={s} fill={c} fillOpacity={0.35} stroke={c}>
                      <title>{it.title}</title>
                    </circle>
                  </g>
                );
              })}
              <circle className="main" cx={x} cy={y} r={r} fill={c} fillOpacity={major ? 0.2 : 0.11} stroke={c} strokeWidth={major ? 2 : 1.2}>
                <title>{b.name}</title>
              </circle>
              {inside ? (
                <>
                  <text x={x} y={y - ((lines.length - 1) * fs * 1.15) / 2 - (r > 52 ? 6 : 0)} textAnchor="middle" fontSize={fs} fill="#f4f1ea" className="font-serif" fontWeight={600}>
                    {lines.map((l, i) => (
                      <tspan key={i} x={x} dy={i === 0 ? fs * 0.35 : fs * 1.15}>
                        {l}
                      </tspan>
                    ))}
                  </text>
                  {r > 52 && (
                    <text x={x} y={y + ((lines.length - 1) * fs * 1.15) / 2 + fs + 6} textAnchor="middle" fontSize={11} fill="#b0b7c5">
                      {b.editors} rédaction{b.editors > 1 ? "s" : ""}
                      {b.items.length > 1 ? ` · ${b.items.length} news` : ""}
                    </text>
                  )}
                </>
              ) : (
                <text x={x} y={y + r + (others.length ? 2 * sr(3) + 22 : 15)} textAnchor="middle" fontSize={11} fill="#d9dce3" {...HALO}>
                  {lines.map((l, i) => (
                    <tspan key={i} x={x} dy={i === 0 ? 0 : 13}>
                      {l}
                    </tspan>
                  ))}
                </text>
              )}
            </g>
          </a>
        );
      })}
    </svg>
  );
}

/** Légende des couleurs de thème */
export function BubbleLegend({ categories }: { categories: { slug: string; name: string }[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-subtle">
      {categories.map((c) => (
        <li key={c.slug} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2 rounded-full" style={{ background: colorOf(c.slug) }} aria-hidden="true" />
          {c.name}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">Taille : ampleur · petits ronds : autres épisodes de l&apos;affaire</li>
    </ul>
  );
}
