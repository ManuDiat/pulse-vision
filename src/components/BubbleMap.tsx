/**
 * Carte en ronds : un rond par affaire (dossier) ou par news seule. Sa taille suit l'ampleur de sa news
 * la plus lourde et le nombre d'épisodes ; sa couleur, le thème. Les petits ronds autour sont les autres
 * épisodes du dossier dans la période (titre au survol ou au toucher). Disposition calculée ici, côté serveur, en SVG.
 */
import type { Magnitude } from "@/lib/magnitude";
import { BubbleSatellites, type Satellite } from "@/components/BubbleSatellites";

export const CATEGORY_COLOR: Record<string, string> = {
  llm: "#8fb8ff",
  recherche: "#c7a6ff",
  robotique: "#8fe3c8",
  // Rose orchidée : l'ambre #f0bc70 est réservé aux nouveautés (choix d'Emmanuel le 1/12)
  outils: "#e993d8",
  business: "#f59e8b",
  regulation: "#e5d38a",
};
const OTHER = "#8e97a8";
export const colorOf = (cat: string | null | undefined) => (cat && CATEGORY_COLOR[cat]) || OTHER;

export type BubbleItem = { id: number; title: string; weight: number; editors: number; href: string };
export type Bubble = {
  key: string;
  name: string;
  category: string | null;
  magnitude: Magnitude;
  /** Poids de la news la plus lourde (0 à 6,5) */
  weight: number;
  /** Lien de la news principale (loupe, ouverte en carte par-dessus la page) */
  href: string;
  items: BubbleItem[];
  editors: number;
};

type Placed = { b: Bubble; r: number; f: number; x: number; y: number; lines: string[]; fs: number };

/** Place les ronds en spirale autour du centre, du plus gros au plus petit, sans chevauchement */
function pack(list: Omit<Placed, "x" | "y">[], W: number, H: number, gap: number): Placed[] {
  const placed: Placed[] = [];
  for (const o of list) {
    let a = 0;
    let rad = 0;
    let x = W / 2;
    let y = H / 2;
    let ok = false;
    const free = (px: number, py: number) =>
      px - o.f >= 4 && px + o.f <= W - 4 && py - o.f >= 4 && py + o.f <= H - 4 && placed.every((p) => Math.hypot(p.x - px, p.y - py) >= p.f + o.f + gap);
    if (H > W) {
      // Carte en hauteur (téléphone) : on remplit de haut en bas, en alternant les côtés
      for (let py = o.f + 4; py <= H - o.f - 4 && !ok; py += 6) {
        for (let px = o.f + 4; px <= W - o.f - 4 && !ok; px += 6) {
          const cx = placed.length % 2 ? W - px : px;
          if (free(cx, py)) {
            x = cx;
            y = py;
            ok = true;
          }
        }
      }
      if (ok) placed.push({ ...o, x, y });
      continue;
    }
    for (let s = 0; s < 6000 && !ok; s++) {
      x = W / 2 + rad * Math.cos(a) * (W / H);
      y = H / 2 + rad * Math.sin(a);
      a += 0.3;
      rad += 0.6;
      ok = free(x, y);
    }
    // Plus de place : on n'affiche pas ce rond plutôt que de le superposer
    if (ok) placed.push({ ...o, x, y });
  }
  return placed;
}

/** Coupe un texte en lignes d'au plus `max` caractères, sans jamais le tronquer */
function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  // Espaces insécables du français : « : », « ? », guillemets restent collés à leur mot
  const glued = text
    .replace(/[\t\n\r ]+/g, " ")
    .replace(/ ([:;?!»])/g, "\u00a0$1")
    .replace(/« /g, "«\u00a0")
    .replace(/(\d) (?=\d{3}\b)/g, "$1\u00a0");
  for (const w of glued.split(" ")) {
    if (!cur) cur = w;
    else if ((cur + " " + w).length <= max) cur += " " + w;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Largeur moyenne d'un caractère (serif, gras) et interligne, en proportion de la taille du texte */
const CHAR_W = 0.56;
const LINE_H = 1.18;

/**
 * Le plus petit rond qui contient le titre entier (et la ligne « n rédactions ») : on essaie
 * 1 à 7 lignes et on garde la disposition la plus compacte.
 */
function fitTitle(name: string, fs: number, meta: { h: number; w: number }) {
  let best = { r: Infinity, lines: [name] };
  for (let n = 1; n <= 7; n++) {
    const lines = wrap(name, Math.max(6, Math.ceil(name.length / n) + 2));
    const w = Math.max(Math.max(...lines.map((l) => l.length)) * fs * CHAR_W, meta.w);
    const h = lines.length * fs * LINE_H + meta.h;
    const r = Math.hypot(w / 2, h / 2) + fs * 0.6;
    if (r < best.r) best = { r, lines };
  }
  return best;
}

const META_FS = 0.78;
/** Ligne sous le titre : épisodes et médias qui reprennent, seulement si l'affaire pèse */
const metaOf = (b: Bubble) => {
  if (b.weight < 2.5 && b.items.length < 2) return null;
  const media = `repris par ${b.editors} média${b.editors > 1 ? "s" : ""}`;
  return b.items.length > 1 ? `${b.items.length} épisodes · ${media}` : media.charAt(0).toUpperCase() + media.slice(1);
};
/** Rayon d'un petit rond d'épisode, selon le nombre de médias qui le reprennent */
const SAT_MIN = 5;
const SAT_MAX = 10;

/** Satellites affichés au plus autour d'un rond */
const SATELLITES_MAX = 10;

export function BubbleMap({
  bubbles,
  width = 980,
  height = 560,
  label,
  textScale = 1,
}: {
  bubbles: Bubble[];
  width?: number;
  /** Hauteur de départ : la carte s'allonge si les ronds n'y tiennent pas */
  height?: number;
  label: string;
  /** Agrandit les textes quand la carte est affichée en petit (téléphone) */
  textScale?: number;
}) {
  const W = width;
  const fs = 15 * textScale;
  const small = fs * META_FS;
  const sat = (n: number) => (n > 1 ? 7 * textScale + 2 * SAT_MAX * textScale + 2 : 4);
  // Chaque rond fait au moins la taille de son titre entier ; l'ampleur l'agrandit au-delà.
  // On cherche le plus grand zoom où tous les ronds tiennent, en allongeant la carte s'il le faut.
  const base = bubbles.map((b) => {
    const metaText = metaOf(b);
    const t = fitTitle(b.name, fs, metaText ? { h: small * 1.6, w: metaText.length * small * 0.52 } : { h: 0, w: 0 });
    return { b, t, r0: 10 + 1.6 * b.weight ** 2 + 3 * Math.min(b.items.length - 1, 6) };
  });
  const layout = (k: number, H: number, n: number) => {
    const objs = base
      .slice(0, n)
      .map(({ b, t, r0 }) => {
        // L'ampleur grossit aussi les petits ronds, pour que la taille reste lisible d'un coup d'œil
        const r = Math.max(t.r * (1 + 0.04 * b.weight), r0 * k);
        return { b, r, f: r + sat(b.items.length), lines: t.lines, fs };
      })
      .sort((a, c) => c.r - a.r);
    return pack(objs, W, H, 6 * textScale);
  };
  // Les ronds arrivent du plus important au moins important : si tout ne tient pas même en allongeant
  // la carte (jusqu'à 1,8 fois sa hauteur), on retire les moins importants plutôt que de rapetisser le texte.
  let H = height;
  let placed: Placed[] = [];
  search: for (let n = bubbles.length; n > 0; n--) {
    for (H = height; H <= height * 1.8; H = Math.round(H * 1.15)) {
      for (let k = 3.2; k >= 0.8; k -= 0.3) {
        placed = layout(k, H, n);
        if (placed.length === n) break search;
      }
    }
  }
  // Recadre la hauteur sur ce qui est réellement occupé
  const top = Math.min(...placed.map((p) => p.y - p.f), H);
  const bottom = Math.max(...placed.map((p) => p.y + p.f), 0);
  const y0 = placed.length ? Math.max(0, top - 12) : 0;
  const VH = placed.length ? Math.min(H, bottom + 12) - y0 : H;

  // Petits ronds des autres épisodes, dessinés au-dessus de tous les ronds avec leur bulle de titre
  const tipFs = small;
  const satellites: Satellite[] = placed.flatMap(({ b, r, x, y }) => {
    const others = b.items.slice(1, 1 + SATELLITES_MAX);
    const c = colorOf(b.category);
    return others.map((it, i) => {
      const ang = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / others.length;
      const s = Math.max(SAT_MIN, Math.min(SAT_MAX, SAT_MIN + it.editors * 0.8)) * textScale;
      const d = r + 7 * textScale + s;
      const sx = x + d * Math.cos(ang);
      const sy = y + d * Math.sin(ang);
      // Titre entier, coupé en lignes qui tiennent dans la largeur de la carte
      const perLine = Math.max(12, Math.min(34, Math.floor((W - 8 - tipFs * 1.4) / (tipFs * 0.52))));
      const lines = wrap(it.title || "Sans titre", perLine);
      const w = Math.min(W - 8, Math.max(...lines.map((l) => l.length)) * tipFs * 0.52 + tipFs * 1.4);
      const h = lines.length * tipFs * 1.3 + tipFs * 0.9;
      const tx = Math.min(Math.max(4, sx - w / 2), W - w - 4);
      // Du côté qui a le plus de place (au-dessus ou en dessous du rond), toujours dans le cadre visible
      const roomAbove = sy - s - 8 - y0;
      const roomBelow = y0 + VH - (sy + s + 8);
      const wanted = roomAbove >= h || roomAbove >= roomBelow ? sy - s - 8 - h : sy + s + 8;
      const ty = Math.min(Math.max(y0 + 4, wanted), y0 + VH - h - 4);
      return { key: `${b.key}-${it.id}`, href: it.href, color: c, x: sx, y: sy, r: s, x1: x + r * Math.cos(ang), y1: y + r * Math.sin(ang), tip: { x: tx, y: ty, w, h, lines, fs: tipFs } };
    });
  });

  return (
    <>
      <ul aria-label={label} className="sr-only m-0 list-none p-3 text-sm focus-within:not-sr-only">
        {placed.map(({ b }) => (
          <li key={b.key}>
            <a href={b.href}>
              {b.name} ({b.magnitude}, {b.items.length > 1 ? `${b.items.length} épisodes, ` : ""}repris par {b.editors} média{b.editors > 1 ? "s" : ""})
            </a>
            {b.items.length > 1 && (
              <ul className="m-0 list-none pl-4">
                {b.items.map((it) => (
                  <li key={it.id}>
                    <a href={it.href}>Épisode : {it.title || "Sans titre"}</a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 ${y0} ${W} ${VH}`} aria-hidden="true" className="block h-auto w-full font-sans">
        {placed.map(({ b, r, x, y, lines }) => {
          const c = colorOf(b.category);
          const major = b.magnitude === "majeure";
          const meta = metaOf(b);
          const blockH = (lines.length - 1) * fs * LINE_H + (meta ? small * 1.6 : 0);
          const firstY = y - blockH / 2 + fs * 0.35;
          return (
            <a key={b.key} href={b.href} tabIndex={-1} className="group/bubble">
              <g className="cursor-pointer">
                <circle className="main transition-[fill-opacity] group-hover/bubble:fill-opacity-30" cx={x} cy={y} r={r} fill={c} fillOpacity={major ? 0.2 : 0.11} stroke={c} strokeWidth={major ? 2 : 1.2}>
                  <title>{b.name}</title>
                </circle>
                <text x={x} y={firstY} textAnchor="middle" fontSize={fs} fill="#f4f1ea" className="font-serif" fontWeight={600}>
                  {lines.map((l, i) => (
                    <tspan key={i} x={x} dy={i === 0 ? 0 : fs * LINE_H}>
                      {l}
                    </tspan>
                  ))}
                </text>
                {meta && (
                  <text x={x} y={firstY + (lines.length - 1) * fs * LINE_H + small * 1.6} textAnchor="middle" fontSize={small} fill="#b0b7c5">
                    {meta}
                  </text>
                )}
              </g>
            </a>
          );
        })}
        <BubbleSatellites items={satellites} />
      </svg>
    </>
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
      <li className="inline-flex items-center gap-1.5">Taille : ampleur · petits ronds : autres épisodes de l&apos;affaire, survole ou touche pour lire le titre</li>
    </ul>
  );
}
