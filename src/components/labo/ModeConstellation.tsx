"use client";
/**
 * Mode « Constellation » (maquettes V3 Immersive et V4 Planétarium, 1/12/2026) : le ciel de la semaine est le fond
 * de l'accueil. Une étoile par news (taille = importance, couleur = thème), une nébuleuse par thème, une étoile
 * à branches par sujet suivi. Les traits ne relient que ce qui est relié en base : même dossier, même sujet suivi,
 * même thème. Les nouveautés portent un anneau ambre et s'allument à leur arrivée. Le ciel se zoome et se déplace ;
 * le panneau de verre liste ce qui est dans le champ de vision.
 */
import "./mode-constellation.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Eye, Minus, Pin, Plus, Sparkles, Telescope } from "lucide-react";
import type { LaboData, LaboNews } from "@/lib/labo";
import { AMBER, Row, SECTION_INTRO, SW, SectionBody, ago, hexA, hm, plural, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const GA = Math.PI * (3 - Math.sqrt(5));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const jit = (id: number) => ((Math.imul(id, 2654435761) >>> 0) % 10007) / 10007;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/[\s,;:']+\S*$/, "")}…` : s);
/** Nom court d'un thème pour le ciel du téléphone : « Régulation, éthique, sécurité » devient « Régulation » */
const shortTheme = (name: string) => name.split(/,| et /)[0].trim();
const fresh = (n: LaboNews, arrived: Set<number>) => n.isNew || arrived.has(n.id);
/** Proches : la même règle que le panneau de lecture (même dossier ou sujet suivi commun) */
const linked = (a: LaboNews, b: LaboNews) => (a.dossierId != null && a.dossierId === b.dossierId) || a.topicIds.some((t) => b.topicIds.includes(t));

type Neb = { slug: string; name: string; short: string; color: string; x: number; y: number; r: number; count: number };
type Node = { n: LaboNews; x: number; y: number; ph: number; color: string; neb: number; parent: number | null };
type TStar = { id: number; name: string; x: number; y: number; members: number[] };
type Geo = { nodes: Node[]; idx: Map<number, number>; nebs: Neb[]; stars: TStar[]; dossier: [number, number][]; box: [number, number, number, number] };
type Cam = { k: number; tx: number; ty: number };
type Box = { x: number; y: number; w: number; h: number };
type TipFn = (node: number | null, star: number | null, x: number, y: number) => void;

/** Le ciel, calculé une fois par lecture des données : rien d'aléatoire, la même news reste à la même place */
function buildGeo(d: LaboData, narrow: boolean): Geo {
  const themes = [...d.themes];
  if (d.news.some((n) => !themes.some((t) => t.slug === n.theme))) themes.push({ slug: "autre", name: "Autre", color: "#8e97a8" });
  const groups = themes
    .map((t) => ({ t, items: d.news.filter((n) => n.theme === t.slug).sort((a, b) => b.score - a.score || a.id - b.id) }))
    .filter((g) => g.items.length);
  // Bureau : trois colonnes de nébuleuses ; téléphone : deux, pour remplir un écran en hauteur
  const cols = groups.length <= 4 || narrow ? 2 : 3;
  const nebs: Neb[] = groups.map((g, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      slug: g.t.slug,
      name: g.t.name,
      short: shortTheme(g.t.name),
      color: g.t.color,
      x: col * 450 + (row % 2 ? 60 : 0),
      y: row * 450 + (col % 2 ? 70 : 0),
      r: 70 + 16 * Math.sqrt(g.items.length),
      count: g.items.length,
    };
  });
  const nodes: Node[] = [];
  const members: number[][] = [];
  groups.forEach((g, gi) => {
    const nb = nebs[gi];
    const N = g.items.length;
    const seed = jit(gi + 3) * 6.28;
    members.push([]);
    g.items.forEach((n, i) => {
      // Tournesol : les plus importantes au cœur de la nébuleuse
      const rr = nb.r * 0.8 * Math.sqrt((i + 0.5) / N);
      const a = i * GA + seed;
      members[gi].push(nodes.length);
      nodes.push({ n, x: nb.x + Math.cos(a) * rr, y: nb.y + Math.sin(a) * rr * 0.92, ph: jit(n.id) * 6.28, color: g.t.color, neb: gi, parent: null });
    });
  });
  // Détente : les news reliées (dossier, sujet suivi) se rapprochent dans leur nébuleuse, sans se chevaucher
  members.forEach((m, gi) => {
    const nb = nebs[gi];
    const pairs: [number, number][] = [];
    for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) if (linked(nodes[m[i]].n, nodes[m[j]].n)) pairs.push([m[i], m[j]]);
    for (let it = 0; it < 90; it++) {
      for (const [a, b] of pairs) {
        const A = nodes[a];
        const B = nodes[b];
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const dd = Math.hypot(dx, dy) || 1;
        if (dd > 42) {
          const f = ((dd - 42) * 0.005) / dd;
          A.x += dx * f;
          A.y += dy * f;
          B.x -= dx * f;
          B.y -= dy * f;
        }
      }
      for (let i = 0; i < m.length; i++)
        for (let j = i + 1; j < m.length; j++) {
          const A = nodes[m[i]];
          const B = nodes[m[j]];
          const dx = B.x - A.x;
          const dy = B.y - A.y;
          const dd = Math.hypot(dx, dy) || 0.01;
          if (dd < 29) {
            const f = ((29 - dd) * 0.5) / dd;
            A.x -= dx * f * 0.5;
            A.y -= dy * f * 0.5;
            B.x += dx * f * 0.5;
            B.y += dy * f * 0.5;
          }
        }
      for (const i of m) {
        const p = nodes[i];
        const dx = p.x - nb.x;
        const dy = p.y - nb.y;
        const dd = Math.hypot(dx, dy);
        if (dd > nb.r * 0.88) {
          p.x = nb.x + (dx / dd) * nb.r * 0.88;
          p.y = nb.y + (dy / dd) * nb.r * 0.88;
        }
      }
    }
    // Lignes de constellation : chaque news vers la plus proche des news plus importantes de son thème
    m.forEach((i, k) => {
      if (k === 0) return;
      let best = m[0];
      let bd = Infinity;
      for (let j = 0; j < k; j++) {
        const q = nodes[m[j]];
        const dd = (q.x - nodes[i].x) ** 2 + (q.y - nodes[i].y) ** 2;
        if (dd < bd) {
          bd = dd;
          best = m[j];
        }
      }
      nodes[i].parent = best;
    });
  });
  const idx = new Map(nodes.map((p, i) => [p.n.id, i]));
  // Dossiers : les news d'une même affaire, reliées thème par thème dans l'ordre d'arrivée (un seul pont par thème)
  const dos = new Map<number, number[]>();
  nodes.forEach((p, i) => {
    if (p.n.dossierId != null) (dos.get(p.n.dossierId) ?? dos.set(p.n.dossierId, []).get(p.n.dossierId)!).push(i);
  });
  const dossier: [number, number][] = [];
  for (const arr of dos.values()) {
    arr.sort((a, b) => nodes[a].neb - nodes[b].neb || nodes[a].n.firstAt - nodes[b].n.firstAt);
    for (let i = 1; i < arr.length; i++) dossier.push([arr[i - 1], arr[i]]);
  }
  // Sujets suivis : une étoile au centre de ses news (au moins deux dans le ciel)
  const stars: TStar[] = [];
  for (const t of d.topics) {
    const m = nodes.flatMap((p, i) => (p.n.topicIds.includes(t.id) ? [i] : []));
    if (m.length < 2) continue;
    stars.push({ id: t.id, name: t.name, x: m.reduce((s, i) => s + nodes[i].x, 0) / m.length, y: m.reduce((s, i) => s + nodes[i].y, 0) / m.length, members: m });
  }
  for (let it = 0; it < 80; it++) {
    for (let i = 0; i < stars.length; i++)
      for (let j = i + 1; j < stars.length; j++) {
        const A = stars[i];
        const B = stars[j];
        const dx = B.x - A.x || 0.5;
        const dy = B.y - A.y || 0.5;
        const dd = Math.hypot(dx, dy);
        if (dd < 95) {
          const f = ((95 - dd) * 0.25) / dd;
          A.x -= dx * f;
          A.y -= dy * f;
          B.x += dx * f;
          B.y += dy * f;
        }
      }
    for (const s of stars)
      for (const p of nodes) {
        const dx = s.x - p.x || 0.3;
        const dy = s.y - p.y || 0.3;
        const dd = Math.hypot(dx, dy);
        if (dd < 18) {
          s.x += (dx / dd) * (18 - dd) * 0.5;
          s.y += (dy / dd) * (18 - dd) * 0.5;
        }
      }
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const nb of nebs) {
    x0 = Math.min(x0, nb.x - nb.r);
    y0 = Math.min(y0, nb.y - nb.r);
    x1 = Math.max(x1, nb.x + nb.r);
    y1 = Math.max(y1, nb.y + nb.r);
  }
  for (const s of stars) {
    x0 = Math.min(x0, s.x - 30);
    x1 = Math.max(x1, s.x + 30);
    y0 = Math.min(y0, s.y - 30);
    y1 = Math.max(y1, s.y + 30);
  }
  if (!nebs.length) {
    x0 = y0 = 0;
    x1 = y1 = 100;
  }
  return { nodes, idx, nebs, stars, dossier, box: [x0, y0, x1, y1] };
}

function hit(a: Box, b: Box) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Pouls (V3) : l'anneau se remplit jusqu'à la prochaine collecte (chaque heure à :39) ; ambre quand des news attendent le tri */
function Pulse({ d }: { d: LaboData }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const f = () => setNow(Date.now());
    f();
    const t = setInterval(f, 1000);
    return () => clearInterval(t);
  }, []);
  const busy = (d.pending ?? 0) > 0;
  let p = 0;
  let label = "–";
  if (now !== null) {
    const m = new Date(now);
    const s = (m.getUTCMinutes() * 60 + m.getUTCSeconds() - 39 * 60 + 3600) % 3600;
    const left = 3600 - s;
    p = (s / 3600) * 100;
    label = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  }
  return (
    <div className={`lb-cst-orb${busy ? " busy" : ""}`} style={{ ["--p" as string]: p } as React.CSSProperties} aria-hidden="true">
      <i className="halo" />
      <i className="ring" />
      <span className="core">
        <b className="tn">{label}</b>
        <small>collecte</small>
      </span>
    </div>
  );
}

type Sim = {
  geo: Geo;
  cam: Cam;
  goal: Cam | null;
  fitK: number;
  moved: boolean;
  hover: number | null;
  hoverStar: number | null;
  sel: number | null;
  hl: number | null;
  mode: "all" | "new";
  theme: string | null;
  topic: number | null;
  arrived: Set<number>;
  born: Map<number, number>;
  phone: boolean;
  reading: boolean;
};
type Api = { fit: (anim?: boolean) => void; zoom: (f: number) => void; flyNode: (i: number, closer: boolean) => void; flyBox: (x0: number, y0: number, x1: number, y1: number) => void; inView: (i: number) => boolean };

export function ModeConstellation({ c }: { c: Ctx }) {
  const { d } = c;
  const [mode, setMode] = useState<"all" | "new">("all");
  const [theme, setTheme] = useState<string | null>(null);
  const [topic, setTopic] = useState<number | null>(null);
  const [view, setView] = useState<number[]>([]);
  const [zoomPct, setZoomPct] = useState(100);
  const [phone, setPhone] = useState(false);
  const [help, setHelp] = useState(true);
  const geo = useMemo(() => buildGeo(d, phone), [d, phone]);
  const viz = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const pn = useRef<HTMLElement>(null);
  const ctl = useRef<HTMLDivElement>(null);
  const keys = useRef(new Map<number, HTMLButtonElement>());
  const api = useRef<Api | null>(null);
  const tipFn = useRef<TipFn | null>(null);
  const openRef = useRef(c.open);
  openRef.current = c.open;
  const sim = useRef<Sim>({ geo, cam: { k: 1, tx: 0, ty: 0 }, goal: null, fitK: 1, moved: false, hover: null, hoverStar: null, sel: null, hl: null, mode, theme, topic, arrived: c.arrived, born: new Map(), phone, reading: false });
  const S = sim.current;
  S.geo = geo;
  S.mode = mode;
  S.theme = theme;
  S.topic = topic;
  S.arrived = c.arrived;
  S.phone = phone;
  S.reading = c.reading !== null;

  // Les news arrivées depuis l'ouverture de la page s'allument (onde ambre) au moment où on les découvre
  useEffect(() => {
    const t = performance.now();
    for (const id of c.arrived) if (!sim.current.born.has(id)) sim.current.born.set(id, t);
  }, [c.arrived]);

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    const t = setTimeout(() => setHelp(false), 7000);
    return () => {
      mq.removeEventListener("change", on);
      clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    const canvas = cv.current;
    const host = viz.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    const P = sim.current;
    let W = 0;
    let H = 0;
    let raf = 0;
    let last = performance.now();
    let sig = "";
    let pos = new Float32Array(0);
    let starPos = new Float32Array(0);
    let viewTimer: ReturnType<typeof setTimeout> | null = null;
    const dust = Array.from({ length: 260 }, (_, i) => ({ x: jit(i + 11), y: jit(i + 503), r: 0.5 + jit(i + 7) * 1.1, a: 0.18 + jit(i + 29) * 0.45, ph: jit(i + 71) * 6.28, w: jit(i + 5) > 0.82 }));

    const safe = (): Box => {
      if (P.phone) return { x: 10, y: 12, w: W - 20, h: H - 12 - 64 };
      let right = W - 16;
      const p = pn.current;
      if (p && p.offsetWidth) right = p.offsetLeft - 16;
      if (P.reading) right = Math.min(right, W - 572);
      return { x: 24, y: 20, w: Math.max(160, right - 24), h: Math.max(160, H - 20 - 78) };
    };
    const fitCam = (): Cam => {
      const s = safe();
      const [x0, y0, x1, y1] = P.geo.box;
      const k = Math.min(s.w / ((x1 - x0) * 1.04), s.h / ((y1 - y0) * 1.04));
      return { k, tx: s.x + (s.w - (x1 - x0) * k) / 2 - x0 * k, ty: s.y + (s.h - (y1 - y0) * k) / 2 - y0 * k };
    };
    const fit = (anim = true) => {
      const g = fitCam();
      P.fitK = g.k;
      P.moved = false;
      if (anim && !rm.matches) P.goal = g;
      else {
        P.cam = g;
        P.goal = null;
      }
    };
    const flyTo = (wx: number, wy: number, k: number) => {
      const s = safe();
      k = clamp(k, P.fitK * 0.6, P.fitK * 7);
      const g = { k, tx: s.x + s.w / 2 - wx * k, ty: s.y + s.h / 2 - wy * k };
      P.moved = true;
      if (rm.matches) P.cam = g;
      else P.goal = g;
    };
    const zoomAt = (px: number, py: number, f: number) => {
      const cur = P.goal ?? P.cam;
      const k = clamp(cur.k * f, P.fitK * 0.6, P.fitK * 7);
      const q = k / cur.k;
      P.cam = { k, tx: px - (px - cur.tx) * q, ty: py - (py - cur.ty) * q };
      P.goal = null;
      P.moved = true;
    };
    const pan = (dx: number, dy: number) => {
      const cur = P.goal ?? P.cam;
      P.cam = { k: cur.k, tx: cur.tx + dx, ty: cur.ty + dy };
      P.goal = null;
      P.moved = true;
    };
    const inView = (i: number) => {
      const s = safe();
      const p = P.geo.nodes[i];
      const cam = P.goal ?? P.cam;
      const x = p.x * cam.k + cam.tx;
      const y = p.y * cam.k + cam.ty;
      return x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h;
    };
    api.current = {
      fit,
      zoom: (f) => {
        const s = safe();
        zoomAt(s.x + s.w / 2, s.y + s.h / 2, f);
      },
      flyNode: (i, closer) => {
        const p = P.geo.nodes[i];
        if (!p) return;
        const cur = P.goal ?? P.cam;
        flyTo(p.x, p.y, closer ? Math.max(cur.k, P.fitK * 2.2) : cur.k);
      },
      flyBox: (x0, y0, x1, y1) => {
        const s = safe();
        flyTo((x0 + x1) / 2, (y0 + y1) / 2, Math.min(s.w / Math.max(80, (x1 - x0) * 1.25), s.h / Math.max(80, (y1 - y0) * 1.25)));
      },
      inView,
    };

    const resize = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (r.width === W && r.height === H && canvas.width === Math.round(r.width * dpr)) return;
      W = r.width;
      H = r.height;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const prevFit = P.fitK;
      const g = fitCam();
      P.fitK = g.k;
      if (!P.moved || !prevFit) {
        P.cam = g;
        P.goal = null;
      }
    };

    const pill = (txt: string, cands: [number, number, ("left" | "right" | "c")?][], o: { color: string; font: string; bg?: string; ls?: number }, free: (b: Box) => boolean, placed: Box[]) => {
      ctx.font = o.font;
      const tw = ctx.measureText(txt).width + 12 + (o.ls ?? 0) * txt.length;
      for (const [x, y, al] of cands) {
        const bx = al === "left" ? x : al === "right" ? x - tw : x - tw / 2;
        const b = { x: bx, y: y - 9, w: tw, h: 18 };
        if (!free(b)) continue;
        ctx.globalAlpha = 1;
        ctx.fillStyle = o.bg ?? "rgba(11,13,16,.8)";
        ctx.beginPath();
        ctx.roundRect(bx, y - 9, tw, 18, 9);
        ctx.fill();
        ctx.fillStyle = o.color;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        if (o.ls) {
          let cx = bx + 6;
          for (const ch of txt) {
            ctx.fillText(ch, cx, y + 0.5);
            cx += ctx.measureText(ch).width + o.ls;
          }
        } else ctx.fillText(txt, bx + 6, y + 0.5);
        placed.push(b);
        return true;
      }
      return false;
    };

    const dimOf = (n: LaboNews) => (P.mode === "new" && !fresh(n, P.arrived)) || (P.theme !== null && n.theme !== P.theme) || (P.topic !== null && !n.topicIds.includes(P.topic));

    const draw = (now: number, dt: number) => {
      const G = P.geo;
      const still = rm.matches;
      if (P.goal) {
        const g = P.goal;
        const a = still ? 1 : 1 - Math.exp(-dt * 7);
        P.cam = { k: P.cam.k + (g.k - P.cam.k) * a, tx: P.cam.tx + (g.tx - P.cam.tx) * a, ty: P.cam.ty + (g.ty - P.cam.ty) * a };
        if (Math.abs(g.k - P.cam.k) < 0.0005 && Math.abs(g.tx - P.cam.tx) < 0.4 && Math.abs(g.ty - P.cam.ty) < 0.4) {
          P.cam = g;
          P.goal = null;
        }
      }
      const { k, tx, ty } = P.cam;
      const zr = k / P.fitK;
      const small = W < 560;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      // Poussière d'étoiles (décor), avec un léger effet de profondeur
      for (const s of dust) {
        const x = (((s.x * W * 1.3 + tx * 0.18) % (W + 20)) + W + 20) % (W + 20) - 10;
        const y = (((s.y * H * 1.3 + ty * 0.18) % (H + 20)) + H + 20) % (H + 20) - 10;
        ctx.globalAlpha = s.a * (still ? 0.7 : 0.55 + 0.45 * Math.sin(now / 1500 + s.ph)) * (P.mode === "new" ? 0.6 : 1);
        ctx.fillStyle = s.w ? "#cfd8ea" : "#f4f1ea";
        ctx.fillRect(x, y, s.r, s.r);
      }
      // Nébuleuses des thèmes, qui respirent
      const counts = new Map<string, { all: number; nw: number }>();
      for (const p of G.nodes) {
        const x = counts.get(p.n.theme) ?? { all: 0, nw: 0 };
        x.all++;
        if (fresh(p.n, P.arrived)) x.nw++;
        counts.set(p.n.theme, x);
      }
      G.nebs.forEach((nb, i) => {
        const x = nb.x * k + tx;
        const y = nb.y * k + ty;
        const br = still ? 1 : 1 + 0.05 * Math.sin(now / 2600 + i);
        const r = nb.r * 1.18 * k * br;
        if (x + r < 0 || y + r < 0 || x - r > W || y - r > H) return;
        const off = (P.theme !== null && P.theme !== nb.slug) || (P.mode === "new" && !counts.get(nb.slug)?.nw);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, hexA(nb.color, off ? 0.05 : P.theme === nb.slug ? 0.24 : 0.16));
        g.addColorStop(0.55, hexA(nb.color, off ? 0.02 : 0.06));
        g.addColorStop(1, hexA(nb.color, 0));
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 7);
        ctx.fill();
      });
      // Positions à l'écran (avec une dérive lente)
      if (pos.length !== G.nodes.length * 2) pos = new Float32Array(G.nodes.length * 2);
      G.nodes.forEach((p, i) => {
        pos[i * 2] = p.x * k + tx + (still ? 0 : Math.sin(now / 1900 + p.ph) * 1.4);
        pos[i * 2 + 1] = p.y * k + ty + (still ? 0 : Math.cos(now / 2300 + p.ph) * 1.4);
      });
      if (starPos.length !== G.stars.length * 2) starPos = new Float32Array(G.stars.length * 2);
      G.stars.forEach((s, i) => {
        starPos[i * 2] = s.x * k + tx;
        starPos[i * 2 + 1] = s.y * k + ty;
      });
      const dim = G.nodes.map((p) => dimOf(p.n));
      const rad = (n: LaboNews) => clamp((1.5 + (n.score / 100) * 4.4) * Math.sqrt(zr) * (small ? 0.92 : 1.1), 1.4, 11);
      // Lignes de constellation (même thème)
      ctx.lineWidth = 1;
      G.nodes.forEach((p, i) => {
        if (p.parent === null) return;
        const j = p.parent;
        ctx.globalAlpha = dim[i] || dim[j] ? 0.035 : 0.13;
        ctx.strokeStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(pos[i * 2], pos[i * 2 + 1]);
        ctx.lineTo(pos[j * 2], pos[j * 2 + 1]);
        ctx.stroke();
      });
      const focus = P.sel ?? P.hl ?? P.hover;
      // Dossiers : la même affaire, plus marquée
      ctx.lineWidth = 1.3;
      for (const [a, b] of G.dossier) {
        const cross = G.nodes[a].neb !== G.nodes[b].neb;
        const on = focus === a || focus === b;
        ctx.globalAlpha = on ? 0.8 : dim[a] && dim[b] ? 0.06 : cross ? 0.16 : 0.5;
        ctx.strokeStyle = "#e9e4d8";
        ctx.beginPath();
        ctx.moveTo(pos[a * 2], pos[a * 2 + 1]);
        if (cross) {
          // Pont entre deux nébuleuses : une courbe douce plutôt qu'un trait qui barre le ciel
          const mx = (pos[a * 2] + pos[b * 2]) / 2;
          const my = (pos[a * 2 + 1] + pos[b * 2 + 1]) / 2;
          const dx = pos[b * 2] - pos[a * 2];
          const dy = pos[b * 2 + 1] - pos[a * 2 + 1];
          ctx.quadraticCurveTo(mx - dy * 0.18, my + dx * 0.18, pos[b * 2], pos[b * 2 + 1]);
        } else ctx.lineTo(pos[b * 2], pos[b * 2 + 1]);
        ctx.stroke();
      }
      // Sujets suivis : fils fins vers leurs news, étoile à branches
      const fNode = focus !== null ? G.nodes[focus] : null;
      ctx.lineWidth = 1;
      G.stars.forEach((s, si) => {
        const on = P.topic === s.id || P.hoverStar === si || (fNode?.n.topicIds.includes(s.id) ?? false);
        const sx = starPos[si * 2];
        const sy = starPos[si * 2 + 1];
        const off = (P.topic !== null && P.topic !== s.id) || (P.theme !== null && !s.members.some((i) => G.nodes[i].n.theme === P.theme));
        ctx.strokeStyle = on ? AMBER : "#f4f1ea";
        ctx.globalAlpha = on ? 0.32 : off ? 0.015 : 0.045;
        for (const i of s.members) {
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(pos[i * 2], pos[i * 2 + 1]);
          ctx.stroke();
        }
        const hasNew = s.members.some((i) => fresh(G.nodes[i].n, P.arrived));
        const sz = clamp((2.4 + Math.sqrt(s.members.length) * 0.8) * Math.sqrt(zr), 2.6, 9) * (small ? 0.85 : 1);
        const tw = still ? 1 : 0.85 + 0.15 * Math.sin(now / 900 + si);
        const col = hasNew ? "240,188,112" : "244,241,234";
        const da = off ? 0.25 : 1;
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, sz * 5);
        g.addColorStop(0, `rgba(${col},${0.4 * da * tw})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.globalAlpha = 1;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, sz * 5, 0, 7);
        ctx.fill();
        ctx.strokeStyle = `rgba(${col},${0.8 * da})`;
        ctx.beginPath();
        ctx.moveTo(sx - sz * 3.2 * tw, sy);
        ctx.lineTo(sx + sz * 3.2 * tw, sy);
        ctx.moveTo(sx, sy - sz * 3.2 * tw);
        ctx.lineTo(sx, sy + sz * 3.2 * tw);
        ctx.stroke();
        ctx.globalAlpha = 0.45 * da;
        ctx.beginPath();
        ctx.moveTo(sx - sz * 1.4, sy - sz * 1.4);
        ctx.lineTo(sx + sz * 1.4, sy + sz * 1.4);
        ctx.moveTo(sx + sz * 1.4, sy - sz * 1.4);
        ctx.lineTo(sx - sz * 1.4, sy + sz * 1.4);
        ctx.stroke();
        ctx.globalAlpha = da;
        ctx.fillStyle = hasNew ? "#f6d29e" : "#ffffff";
        ctx.beginPath();
        ctx.arc(sx, sy, sz * 0.55, 0, 7);
        ctx.fill();
        if (on) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = AMBER;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(sx, sy, sz * 3.6, 0, 7);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      });
      // News en focus : traits pointillés vers ses proches (même dossier, sujet commun)
      if (focus !== null && fNode) {
        const near = G.nodes
          .map((p, i) => [p, i] as const)
          .filter(([p, i]) => i !== focus && linked(fNode.n, p.n))
          .sort((a, b) => b[0].n.priority - a[0].n.priority)
          .slice(0, 6);
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1.25;
        for (const [p, i] of near) {
          ctx.globalAlpha = 0.7;
          ctx.strokeStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(pos[focus * 2], pos[focus * 2 + 1]);
          ctx.lineTo(pos[i * 2], pos[i * 2 + 1]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      // Étoiles des news
      const tNow = performance.now();
      G.nodes.forEach((p, i) => {
        const x = pos[i * 2];
        const y = pos[i * 2 + 1];
        if (x < -24 || y < -24 || x > W + 24 || y > H + 24) return;
        const n = p.n;
        const r = rad(n);
        const born = P.born.get(n.id);
        const age = born !== undefined ? (tNow - born) / 1000 : 99;
        const nw = fresh(n, P.arrived);
        if (age < 3.2 && !still) {
          // Allumage (V3) : onde ambre à l'arrivée
          const f = age / 3.2;
          ctx.globalAlpha = (1 - f) * 0.9;
          ctx.strokeStyle = AMBER;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x, y, r + f * 34, 0, 7);
          ctx.stroke();
          const g = ctx.createRadialGradient(x, y, 0, x, y, 22);
          g.addColorStop(0, `rgba(240,188,112,${0.55 * (1 - f)})`);
          g.addColorStop(1, "rgba(240,188,112,0)");
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, 22, 0, 7);
          ctx.fill();
        }
        ctx.globalAlpha = dim[i] ? 0.13 : n.score >= 60 ? 1 : 0.82;
        if (!dim[i] && n.score >= 70 && !small) {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 10;
        }
        ctx.fillStyle = age < 2.5 ? "#f6d29e" : p.color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 7);
        ctx.fill();
        ctx.shadowBlur = 0;
        if (nw && !dim[i]) {
          const pul = still ? 1 : 0.7 + 0.3 * Math.sin(now / 700 + p.ph);
          ctx.globalAlpha = 0.95 * pul;
          ctx.strokeStyle = AMBER;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(x, y, r + 3.4, 0, 7);
          ctx.stroke();
        }
        if (i === P.hover || i === P.sel || i === P.hl) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = i === P.sel ? AMBER : "#f4f1ea";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x, y, r + 6.5, 0, 7);
          ctx.stroke();
        }
      });
      // Étiquettes, toujours sur fond opaque : aucune ne se pose sur une étoile, un panneau ou une autre étiquette
      ctx.globalAlpha = 1;
      const placed: Box[] = [];
      const dots: Box[] = [];
      G.nodes.forEach((p, i) => {
        if (dim[i]) return;
        const r = rad(p.n) + 2;
        dots.push({ x: pos[i * 2] - r, y: pos[i * 2 + 1] - r, w: 2 * r, h: 2 * r });
      });
      G.stars.forEach((_, si) => dots.push({ x: starPos[si * 2] - 5, y: starPos[si * 2 + 1] - 5, w: 10, h: 10 }));
      const hr = host.getBoundingClientRect();
      const avoid: Box[] = [];
      for (const el of [pn.current, ctl.current, document.querySelector(".lb-rd-panel"), host.querySelector(".lb-cst-help")]) {
        if (!el) continue;
        const b = el.getBoundingClientRect();
        if (b.width) avoid.push({ x: b.left - hr.left - 6, y: b.top - hr.top - 6, w: b.width + 12, h: b.height + 12 });
      }
      const free = (b: Box) => b.x >= 2 && b.y >= 2 && b.x + b.w <= W - 2 && b.y + b.h <= H - 2 && !avoid.some((q) => hit(q, b)) && !placed.some((q) => hit(q, b)) && !dots.some((q) => hit(q, b));
      for (const nb of G.nebs) {
        const x = nb.x * k + tx;
        const y = nb.y * k + ty;
        const cnt = counts.get(nb.slug) ?? { all: 0, nw: 0 };
        const off = (P.theme !== null && P.theme !== nb.slug) || (P.mode === "new" && !cnt.nw);
        const name = (small ? nb.short : nb.name).toUpperCase();
        const txt = small ? name : `${name}  ${P.mode === "new" ? (cnt.nw ? `+${cnt.nw}` : "0") : cnt.all}`;
        const dd = nb.r * 1.02 * k + 6;
        pill(
          txt,
          [[x, y - dd], [x, y + dd], [x, y - dd - 22], [x, y + dd + 22], [x - dd * 0.6, y - dd * 0.75], [x + dd * 0.6, y - dd * 0.75], [x - dd * 0.6, y + dd * 0.75], [x + dd * 0.6, y + dd * 0.75]],
          { color: off ? "#6b7487" : P.mode === "new" && cnt.nw ? "#f6d29e" : "#b0b7c5", font: `600 ${small ? 9.5 : 10.5}px Inter, system-ui, sans-serif`, ls: 0.6 },
          free,
          placed,
        );
      }
      if (!small || zr >= 1.3)
        G.stars.forEach((s, si) => {
          const x = starPos[si * 2];
          const y = starPos[si * 2 + 1];
          if (x < 0 || y < 0 || x > W || y > H) return;
          const on = P.topic === s.id || P.hoverStar === si;
          pill(s.name, [[x, y + 19], [x, y - 19], [x + 14, y, "left"], [x - 14, y, "right"]], { color: on ? "#f6d29e" : "#f4f1ea", font: `600 ${small ? 11 : 12.5}px ${getComputedStyle(host).getPropertyValue("--serif") || "Georgia, serif"}`, bg: "rgba(11,13,16,.84)" }, free, placed);
        });
      // Titres lisibles quand on zoome (V4)
      if (zr >= 1.6) {
        const s = safe();
        const cand = G.nodes
          .map((_, i) => i)
          .filter((i) => !dim[i] && pos[i * 2] > s.x && pos[i * 2] < s.x + s.w && pos[i * 2 + 1] > s.y && pos[i * 2 + 1] < s.y + s.h)
          .sort((a, b) => G.nodes[b].n.score - G.nodes[a].n.score);
        if (P.sel !== null) cand.unshift(P.sel);
        let nb = 0;
        for (const i of cand) {
          if (nb >= (small ? 6 : 16)) break;
          const n = G.nodes[i].n;
          const x = pos[i * 2];
          const y = pos[i * 2 + 1];
          const r = rad(n) + 7;
          if (pill(short(n.title, small ? 30 : 48), [[x + r, y, "left"], [x - r, y, "right"], [x, y - r - 6], [x, y + r + 6]], { color: i === P.sel ? "#f6d29e" : "#e4e6ea", font: "500 12px Inter, system-ui, sans-serif", bg: "rgba(11,13,16,.9)" }, free, placed)) nb++;
        }
      }
      ctx.globalAlpha = 1;

      // Boutons du clavier, la liste du champ et le zoom affiché : seulement quand la vue change
      const sg = `${k.toFixed(4)}|${Math.round(tx)}|${Math.round(ty)}|${W}|${H}|${P.mode}|${P.theme}|${P.topic}|${G.nodes.length}|${P.reading}`;
      if (sg !== sig) {
        sig = sg;
        G.nodes.forEach((p) => {
          const b = keys.current.get(p.n.id);
          if (b) b.style.transform = `translate(${p.x * k + tx - 12}px, ${p.y * k + ty - 12}px)`;
        });
        if (viewTimer) clearTimeout(viewTimer);
        viewTimer = setTimeout(() => {
          const ids = P.geo.nodes.flatMap((p, i) => (!dimOf(p.n) && inView(i) ? [p.n.id] : []));
          setView((v) => (v.length === ids.length && v.every((x, i) => x === ids[i]) ? v : ids));
          setZoomPct(Math.round((P.cam.k / P.fitK) * 100));
        }, 160);
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      resize();
      if (W) draw(now, dt);
    };

    const pick = (cx: number, cy: number, rr: number) => {
      const b = canvas.getBoundingClientRect();
      const mx = cx - b.left;
      const my = cy - b.top;
      let best: number | null = null;
      let bd = rr;
      let star: number | null = null;
      P.geo.nodes.forEach((p, i) => {
        if (dimOf(p.n) && P.mode === "new") return;
        const dd = Math.hypot(pos[i * 2] - mx, pos[i * 2 + 1] - my);
        if (dd < bd) {
          bd = dd;
          best = i;
        }
      });
      P.geo.stars.forEach((_, si) => {
        const dd = Math.hypot(starPos[si * 2] - mx, starPos[si * 2 + 1] - my);
        if (dd < bd) {
          bd = dd;
          star = si;
          best = null;
        }
      });
      return { node: best as number | null, star: star as number | null, mx, my };
    };
    const showTip = (node: number | null, star: number | null, x: number, y: number) => {
      const t = tip.current;
      if (!t) return;
      if (node === null && star === null) {
        t.classList.remove("on");
        return;
      }
      const sm = document.createElement("small");
      const b = document.createElement("span");
      if (node !== null) {
        const n = P.geo.nodes[node].n;
        const th = P.geo.nebs[P.geo.nodes[node].neb];
        const tops = P.geo.stars.filter((s) => n.topicIds.includes(s.id)).map((s) => s.name);
        sm.textContent = [th?.name, ...tops, `${n.score}/100`, ago(n.firstAt, d.now)].filter(Boolean).join(" · ");
        b.textContent = fresh(n, P.arrived) ? `Nouveau · ${n.title}` : n.title;
      } else if (star !== null) {
        const s = P.geo.stars[star];
        sm.textContent = "Sujet suivi";
        b.textContent = `${s.name} · ${plural(s.members.length, "news")} dans le ciel`;
      }
      t.replaceChildren(sm, b);
      const tw = Math.min(290, W - 16);
      t.style.maxWidth = `${tw}px`;
      t.style.left = `${clamp(x - tw / 2, 8, W - tw - 8)}px`;
      t.classList.add("on");
      t.style.top = `${y > H * 0.6 ? y - 18 - t.offsetHeight : y + 18}px`;
    };
    tipFn.current = showTip;

    const ptrs = new Map<number, [number, number]>();
    let moved = 0;
    let pinch: number | null = null;
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      moved = 0;
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
      }
      canvas.classList.add("grab");
    };
    const move = (e: PointerEvent) => {
      if (!ptrs.has(e.pointerId)) {
        if (e.pointerType === "touch") return;
        const p = pick(e.clientX, e.clientY, 16);
        if (p.node !== P.hover || p.star !== P.hoverStar) {
          P.hover = p.node;
          P.hoverStar = p.star;
          canvas.classList.toggle("pick", p.node !== null || p.star !== null);
        }
        showTip(p.node, p.star, p.mx, p.my);
        return;
      }
      const prev = ptrs.get(e.pointerId)!;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2 && pinch) {
        const [a, b] = [...ptrs.values()];
        const dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const r = canvas.getBoundingClientRect();
        zoomAt((a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top, dd / pinch);
        pinch = dd;
        moved += 10;
      } else if (ptrs.size === 1) {
        const dx = e.clientX - prev[0];
        const dy = e.clientY - prev[1];
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 5) {
          pan(dx, dy);
          P.hover = null;
          showTip(null, null, 0, 0);
        }
      }
    };
    const up = (e: PointerEvent) => {
      const single = ptrs.size === 1;
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      canvas.classList.remove("grab");
      if (!single || moved > 5 || e.type !== "pointerup") return;
      const p = pick(e.clientX, e.clientY, e.pointerType === "touch" ? 26 : 16);
      if (p.node !== null) openRef.current(P.geo.nodes[p.node].n.id);
      else if (p.star !== null) {
        const id = P.geo.stars[p.star].id;
        setTheme(null);
        setTopic((t) => (t === id ? null : id));
      }
    };
    const leave = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      P.hover = null;
      P.hoverStar = null;
      showTip(null, null, 0, 0);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
      P.hover = null;
      showTip(null, null, 0, 0);
    };
    const key = (e: KeyboardEvent) => {
      const m = ({ ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] } as Record<string, [number, number]>)[e.key];
      if (m) pan(m[0], m[1]);
      else if (e.key === "+" || e.key === "=") api.current?.zoom(1.25);
      else if (e.key === "-" || e.key === "_") api.current?.zoom(0.8);
      else if (e.key === "0") fit();
      else return;
      e.preventDefault();
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("keydown", key);
    resize();
    fit(false);
    raf = requestAnimationFrame(frame);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      if (viewTimer) clearTimeout(viewTimer);
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("keydown", key);
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Une lecture ouverte : son étoile est sélectionnée et le ciel s'y rend, à gauche du volet de lecture
  useEffect(() => {
    const i = c.reading !== null ? geo.idx.get(c.reading) : undefined;
    sim.current.sel = i ?? null;
    if (i !== undefined) requestAnimationFrame(() => api.current?.flyNode(i, true));
  }, [c.reading, geo]);
  // Le volet de lecture fermé, ou le téléphone tourné : le ciel se recentre s'il n'a pas été déplacé
  useEffect(() => {
    if (!sim.current.moved) requestAnimationFrame(() => api.current?.fit());
  }, [phone, c.section]);

  const pickTheme = (t: string | null) => {
    setTopic(null);
    setTheme(t);
    const nb = geo.nebs.find((x) => x.slug === t);
    if (nb) api.current?.flyBox(nb.x - nb.r, nb.y - nb.r, nb.x + nb.r, nb.y + nb.r);
    else api.current?.fit();
  };
  const pickTopic = (id: number) => {
    const next = topic === id ? null : id;
    setTheme(null);
    setTopic(next);
    const s = geo.stars.find((x) => x.id === next);
    if (!s) return api.current?.fit();
    const xs = s.members.map((i) => geo.nodes[i].x).concat(s.x);
    const ys = s.members.map((i) => geo.nodes[i].y).concat(s.y);
    api.current?.flyBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  };
  const hl = (id: number | null) => {
    const i = id !== null ? geo.idx.get(id) : undefined;
    sim.current.hl = i ?? null;
  };
  const focusKey = (n: LaboNews) => {
    const i = geo.idx.get(n.id);
    if (i === undefined) return;
    sim.current.hl = i;
    if (!api.current?.inView(i)) api.current?.flyNode(i, false);
    const p = geo.nodes[i];
    const cam = sim.current.goal ?? sim.current.cam;
    tipFn.current?.(i, null, p.x * cam.k + cam.tx, p.y * cam.k + cam.ty);
  };
  const blurKey = () => {
    sim.current.hl = null;
    tipFn.current?.(null, null, 0, 0);
  };

  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;
  const freshAll = d.news.filter((n) => fresh(n, c.arrived));
  const byId = geo.idx;
  const inField = view
    .map((id) => geo.nodes[byId.get(id) ?? -1]?.n)
    .filter((n): n is LaboNews => !!n)
    .sort((a, b) => (mode === "new" ? b.firstAt - a.firstAt : b.priority - a.priority));
  const limit = phone ? 10 : 40;
  const tabOrder = useMemo(() => [...geo.nodes].sort((a, b) => b.n.priority - a.n.priority), [geo]);
  const themeCounts = (slug: string) => d.news.filter((n) => n.theme === slug && (mode === "all" || fresh(n, c.arrived))).length;

  return (
    <div className="lb-cst">
      <div className="lb-cst-viz" ref={viz}>
        <canvas ref={cv} tabIndex={0} aria-label="Ciel de la semaine : une étoile par news. Flèches pour se déplacer, plus et moins pour zoomer, zéro pour recentrer ; les étoiles suivent au clavier" />
        <div className="lb-cst-keys" role="group" aria-label="Étoiles du ciel, de la plus prioritaire à la moins prioritaire">
          {tabOrder.map((p) => (
            <button
              key={p.n.id}
              type="button"
              className="lb-cst-key"
              aria-label={`${fresh(p.n, c.arrived) ? "Nouveau. " : ""}${p.n.title}. Importance ${p.n.score} sur 100`}
              ref={(el) => {
                if (el) keys.current.set(p.n.id, el);
                else keys.current.delete(p.n.id);
              }}
              onFocus={() => focusKey(p.n)}
              onBlur={blurKey}
              onClick={() => c.open(p.n.id)}
            />
          ))}
        </div>
        <div className="lb-cst-tip" ref={tip} aria-hidden="true" />
        {help && !phone && (
          <p className="lb-cst-help" aria-hidden="true">
            Molette pour zoomer · glisser pour se déplacer · clavier : flèches, + et −, 0
          </p>
        )}
        <div className="lb-cst-ctl" ref={ctl}>
          <div className="lb-cst-seg lb-glass" role="group" aria-label="Ce qui reste allumé">
            <button type="button" aria-pressed={mode === "all"} onClick={() => setMode("all")}>
              <Telescope size={15} strokeWidth={SW} aria-hidden="true" />
              Tout<span className="lb-cst-lg"> le ciel</span>
            </button>
            <button type="button" aria-pressed={mode === "new"} onClick={() => setMode("new")}>
              <Sparkles size={15} strokeWidth={SW} aria-hidden="true" />
              <span className="lb-cst-lg">{d.knownVisit ? "Depuis ta visite" : "Sur 24 h"}</span>
              <span className="lb-cst-sh">Nouveautés</span>
              <span className="n">{freshAll.length}</span>
            </button>
          </div>
          <div className="lb-cst-zoom lb-glass">
            <button type="button" className="lb-ib" aria-label="Dézoomer" onClick={() => api.current?.zoom(0.74)}>
              <Minus size={17} strokeWidth={SW} aria-hidden="true" />
            </button>
            <span className="z tn" aria-live="polite">
              {zoomPct} %
            </span>
            <button type="button" className="lb-ib" aria-label="Zoomer" onClick={() => api.current?.zoom(1.35)}>
              <Plus size={17} strokeWidth={SW} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="lb-ib"
              aria-label="Recentrer le ciel"
              onClick={() => {
                setTheme(null);
                setTopic(null);
                api.current?.fit();
              }}
            >
              <Crosshair size={17} strokeWidth={SW} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      <aside className="lb-cst-pn lb-glass" ref={pn} aria-label={c.section === "ensemble" ? "Vue d'ensemble" : secLabel}>
        {c.section === "ensemble" ? (
          <>
            <header className="lb-cst-hd">
              <Pulse d={d} />
              <div>
                <h2>Le ciel de la semaine</h2>
                <p className={(d.pending ?? 0) > 0 ? "am" : ""}>
                  {d.lastCollect ? `Collecte ${hm(d.lastCollect)}` : "Collecte inconnue"}
                  {d.lastScore ? ` · tri ${hm(d.lastScore)}` : ""}
                  {(d.pending ?? 0) > 0 ? ` · ${d.pending} en attente du tri` : ""}
                </p>
              </div>
            </header>
            <div className="lb-cst-pn-b">
              <div className="lb-kpis">
                <div>
                  <b>{d.news.length.toLocaleString("fr-FR")}</b>
                  <span>étoiles, les plus fortes de {d.weekTotal.toLocaleString("fr-FR")}</span>
                </div>
                <div>
                  <b className={freshAll.length ? "am" : ""}>{freshAll.length}</b>
                  <span>{d.knownVisit ? "depuis ta visite" : "sur 24 h"}</span>
                </div>
                <div>
                  <b>{geo.dossier.length}</b>
                  <span>liens de dossier</span>
                </div>
              </div>
              <p className="lb-cap lb-pad">Thèmes, en nébuleuses</p>
              <div className="lb-cst-chips" role="group" aria-label="Thème mis en avant">
                {geo.nebs.map((nb) => (
                  <button key={nb.slug} type="button" aria-pressed={theme === nb.slug} onClick={() => pickTheme(theme === nb.slug ? null : nb.slug)}>
                    <span className="lb-dot" style={{ background: nb.color }} aria-hidden="true" />
                    {nb.name}
                    <span className="n tn">{themeCounts(nb.slug)}</span>
                  </button>
                ))}
              </div>
              {geo.stars.length > 0 && (
                <>
                  <p className="lb-cap lb-pad">Sujets suivis, en étoiles</p>
                  <div className="lb-cst-chips" role="group" aria-label="Sujet suivi mis en avant">
                    {geo.stars.map((s) => (
                      <button key={s.id} type="button" aria-pressed={topic === s.id} onClick={() => pickTopic(s.id)}>
                        <Pin size={13} strokeWidth={SW} aria-hidden="true" />
                        {s.name}
                        <span className="n tn">{s.members.length}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="lb-cst-field">
                <p className="lb-cap lb-pad">
                  <Eye size={13} strokeWidth={SW} aria-hidden="true" />
                  {mode === "new" ? "Nouveautés dans ton champ" : "Dans ton champ de vision"}
                  <span className="lb-cst-fc tn">{inField.length}</span>
                </p>
                {inField.length ? (
                  <div className="lb-bleed" onPointerLeave={() => hl(null)}>
                    {inField.slice(0, limit).map((n) => (
                      <div key={n.id} onPointerEnter={() => hl(n.id)} onFocus={() => hl(n.id)} onBlur={() => hl(null)}>
                        <Row n={n} c={c} />
                      </div>
                    ))}
                    {inField.length > limit && <p className="lb-hint">Et {plural(inField.length - limit, "autre")} : zoome sur une nébuleuse pour affiner.</p>}
                  </div>
                ) : (
                  <p className="lb-empty">Aucune étoile allumée dans cette partie du ciel. Recentre avec la cible ou la touche 0.</p>
                )}
              </div>
              <ul className="lb-cst-leg" aria-label="Légende">
                <li>
                  <i className="sz" aria-hidden="true" />
                  Taille : importance
                </li>
                <li>
                  <i className="nw" aria-hidden="true" />
                  Anneau ambre : nouvelle
                </li>
                <li>
                  <i className="ds" aria-hidden="true" />
                  Trait clair : même dossier
                </li>
                <li>
                  <i className="tp" aria-hidden="true" />
                  Étoile à branches : sujet suivi
                </li>
              </ul>
            </div>
          </>
        ) : (
          <>
            <header className="lb-cst-hd plain">
              <div>
                <h2>{c.section === "fil" && theme ? `Fil · ${geo.nebs.find((x) => x.slug === theme)?.name ?? ""}` : secLabel}</h2>
                <p>{SECTION_INTRO[c.section]}</p>
              </div>
            </header>
            <div className="lb-cst-pn-b">
              <SectionBody c={c} theme={c.section === "fil" ? theme : null} onTheme={c.section === "fil" ? pickTheme : undefined} />
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
