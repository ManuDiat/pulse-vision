"use client";
/**
 * Mode « Échiquier » (maquette V35, 1/12/2026) : un plateau en perspective. L'ampleur pour le monde de l'IA
 * en rangées (mineure, notable, majeure), l'intérêt pour Emmanuel en colonnes (la note « Pour toi »,
 * rangée sur le barème fit de la notation). Sur chaque case, une tour : une pièce par news, de la couleur
 * de son thème, ambre si elle est nouvelle. Les nouvelles volent depuis la réserve jusqu'à leur case.
 */
import "./mode-echiquier.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Hand } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { AMBER, Row, SECTION_INTRO, SW, SectionBody, ago, hexA, plural, themeOf, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const H = 3600_000;
/** Taille d'une case du plateau (unités du monde) */
const C = 10;
const NA = 3;
const NF = 4;
const ROWS = [
  { name: "Mineure", pl: "mineures", sg: "mineure" },
  { name: "Notable", pl: "notables", sg: "notable" },
  { name: "Majeure", pl: "majeures", sg: "majeure" },
];
/** Colonnes : la note « Pour toi » (0 à 100) rangée sur le barème fit de la notation (0 à 3) */
const COLS = [
  { name: "Hors profil", short: "Hors profil", phrase: "hors de ton profil", range: "moins de 17 /100" },
  { name: "En lisière", short: "Lisière", phrase: "en lisière de tes sujets", range: "17 à 36 /100" },
  { name: "Dans tes thèmes", short: "Tes thèmes", phrase: "dans tes thèmes", range: "37 à 68 /100" },
  { name: "En plein dedans", short: "En plein", phrase: "en plein dans tes sujets", range: "69 /100 et plus" },
];
const PERIODS: [string, number][] = [
  ["24 h", 24],
  ["48 h", 48],
  ["Semaine", 24 * 8],
];
const A_OF: Record<string, number> = { mineure: 0, notable: 1, majeure: 2 };
/** Pertinence absente (pas encore notée) : 60, comme le calcul de priorité du site */
const fitOf = (rel: number | null) => {
  const r = rel ?? 60;
  return r < 17 ? 0 : r < 37 ? 1 : r < 69 ? 2 : 3;
};
const ampOf = (n: LaboNews) => A_OF[n.magnitude] ?? 0;
const keyOf = (a: number, f: number) => `${a}:${f}`;
const cellX = (f: number) => f * C + C / 2;
const cellZ = (a: number) => (NA - 1 - a) * C + C / 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const jit = (i: number) => ((Math.imul(i + 1, 2654435761) >>> 0) % 10007) / 10007;

type Cell = { k: string; a: number; f: number; its: LaboNews[]; n: number; nw: boolean };
type P = { x: number; y: number; s: number; z: number };
type Cam = { yaw: number; pitch: number; dist: number; tx: number; ty: number; tz: number; f: number; cx: number; cy: number };
type Flight = { id: number; t: number; d: number; tr: number[][]; c: string };

function proj(m: Cam, x: number, y: number, z: number): P {
  const dx = x - m.tx;
  const dy = y - m.ty;
  const dz = z - m.tz;
  const cy = Math.cos(m.yaw);
  const sy = Math.sin(m.yaw);
  const x1 = dx * cy - dz * sy;
  const z1 = dx * sy + dz * cy;
  const cp = Math.cos(m.pitch);
  const sp = Math.sin(m.pitch);
  const y2 = dy * cp + z1 * sp;
  const z2 = -dy * sp + z1 * cp + m.dist;
  const s = m.f / Math.max(1, z2);
  return { x: m.cx + x1 * s, y: m.cy - y2 * s, s, z: z2 };
}
function inPoly(px: number, py: number, pts: P[]) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
const area = (p: P[]) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * a.y, 0) / 2;

/** Petite carte du plateau : la case de la news allumée */
function Glyph({ n, color }: { n: LaboNews; color: string }) {
  const a = ampOf(n);
  const f = fitOf(n.relevance);
  return (
    <svg className="lb-ech-gl" width="21" height="16" viewBox="0 0 21 16" aria-hidden="true">
      {Array.from({ length: NA * NF }, (_, i) => {
        const ff = i % NF;
        const aa = NA - 1 - Math.floor(i / NF);
        const on = aa === a && ff === f;
        return <rect key={i} x={1 + ff * 5} y={1 + (NA - 1 - aa) * 5} width="4" height="4" rx="1" fill={on ? color : "rgba(120,132,152,.22)"} />;
      })}
    </svg>
  );
}

function GFeed({ items, c, empty = "Case vide." }: { items: LaboNews[]; c: Ctx; empty?: string }) {
  if (!items.length) return <p className="lb-empty">{empty}</p>;
  return (
    <div className="lb-ech-feed">
      {items.map((n) => (
        <div key={n.id} className="lb-ech-g" title={`${ROWS[ampOf(n)].name} · ${COLS[fitOf(n.relevance)].name}`}>
          <Glyph n={n} color={n.isNew || c.arrived.has(n.id) ? AMBER : themeOf(c.d, n.theme).color} />
          <div className="fr">
            <Row n={n} c={c} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ModeEchiquier({ c }: { c: Ctx }) {
  const { d } = c;
  const [period, setPeriod] = useState(2);
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [phone, setPhone] = useState(false);
  const sky = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const pn = useRef<HTMLElement>(null);
  const pcs = useRef(new Map<string, HTMLDivElement>());

  const isFresh = (n: LaboNews) => n.isNew || c.arrived.has(n.id);
  const cells = useMemo(() => {
    const m = new Map<string, Cell>();
    for (let a = 0; a < NA; a++) for (let f = 0; f < NF; f++) m.set(keyOf(a, f), { k: keyOf(a, f), a, f, its: [], n: 0, nw: false });
    const lim = PERIODS[period][1] * H;
    for (const n of d.news) {
      if (d.now - n.firstAt > lim) continue;
      const x = m.get(keyOf(ampOf(n), fitOf(n.relevance)))!;
      x.its.push(n);
      if (n.isNew || c.arrived.has(n.id)) x.nw = true;
    }
    for (const x of m.values()) {
      x.its.sort((p, q) => q.score - p.score || q.priority - p.priority);
      x.n = x.its.length;
    }
    return m;
  }, [d, period, c.arrived]);
  const inPlay = useMemo(() => [...cells.values()].flatMap((x) => x.its), [cells]);

  // Cases éclairées selon la section : les pièces citées par une question, ou liées à un sujet suivi
  const hl = useMemo(() => {
    if (c.section === "questions") {
      const ids = new Set(d.questions.flatMap((q) => q.hits));
      return new Set([...cells.values()].filter((x) => x.its.some((n) => ids.has(n.id))).map((x) => x.k));
    }
    if (c.section === "sujets") return new Set([...cells.values()].filter((x) => x.its.some((n) => n.topicIds.length > 0)).map((x) => x.k));
    return null;
  }, [c.section, cells, d.questions]);

  const live = useRef({ cells, sel, hover, hl, arrived: c.arrived, reading: c.reading, d, open: c.open, pick: (() => {}) as (k: string) => void, setHover });
  const pickCell = (k: string) => {
    setSel(k);
    if (c.section !== "ensemble") c.go("ensemble");
    if (phone) setTimeout(() => pn.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 80);
  };
  live.current = { cells, sel, hover, hl, arrived: c.arrived, reading: c.reading, d, open: c.open, pick: pickCell, setHover };

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // Échap : revenir de la case à tout l'échiquier (la lecture ouverte se ferme d'abord, dans LaboApp)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && live.current.reading === null && live.current.sel !== null) setSel(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const canvas = cv.current;
    const host = sky.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0;
    let Hh = 0;
    let ph = false;
    const cam: Cam = { yaw: -0.9, pitch: 1.15, dist: 330, tx: 20, ty: 0, tz: 15, f: 900, cx: 0, cy: 0 };
    const tgt = { tx: 20, tz: 15, dist: 205, yaw: -0.2, pitch: 0.98 };
    const landed = new Set<number>();
    const queued = new Set<number>();
    const flights: Flight[] = [];
    const towers = new Map<string, number>();
    let slab = 1;
    let polys: { k: string; poly: P[] }[] = [];
    let slabs: { id: number; faces: P[][] }[] = [];
    let hot: number | null = null;
    let first = true;
    const motes = Array.from({ length: 60 }, (_, i) => ({ x: jit(i) * 40, z: jit(i + 70) * 30, y: jit(i + 140) * 36, v: 1 + jit(i + 9) * 2 }));
    const orbs = Array.from({ length: 10 }, () => ({ y: 3 }));

    const fit = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      W = r.width;
      Hh = r.height;
      ph = W < 760;
      const avail = ph ? W : W - 470;
      cam.f = avail * (ph ? 1.06 : 0.98) * 2.3 * (ph ? 1 : Math.min(1, Hh / 800));
      cam.cx = ph ? W / 2 - 22 : avail / 2 + 30;
      cam.cy = Hh * (ph ? 0.57 : 0.6);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);

    const quad = (pts: P[], fill: string | CanvasGradient) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const glow = (x: number, y: number, r: number, col: string, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, hexA(col, a));
      g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
    };
    const pr = (x: number, y: number, z: number) => proj(cam, x, y, z);
    const railZ = (i: number) => 2 + i * 2.8;
    const fresh = (n: LaboNews) => n.isNew || live.current.arrived.has(n.id);

    let raf = 0;
    let last = performance.now();
    const t0 = last;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;
      const still = rm.matches;
      const L = live.current;
      const all = [...L.cells.values()];

      // Arrivées : les nouvelles volent depuis la réserve, les autres sont déjà en place
      let wave = 0;
      for (const x of all)
        for (const n of x.its) {
          if (landed.has(n.id) || queued.has(n.id)) continue;
          if (!still && fresh(n) && wave < 28) {
            queued.add(n.id);
            flights.push({ id: n.id, t: -(first ? 0.5 : 0) - wave * 0.07, d: 1.3, tr: [], c: AMBER });
            wave++;
          } else landed.add(n.id);
        }
      first = false;

      // Caméra
      const sc = L.sel ? L.cells.get(L.sel) : null;
      if (sc) Object.assign(tgt, { tx: lerp(20, cellX(sc.f), 0.45), tz: lerp(15, cellZ(sc.a), 0.45), dist: ph ? 190 : 180, yaw: ph ? -0.06 : -0.16 });
      else Object.assign(tgt, { tx: 20, tz: 15, dist: ph ? 200 : 205, yaw: ph ? -0.08 : -0.2 });
      const k = still ? 1 : 1 - Math.exp(-dt * 3);
      cam.tx = lerp(cam.tx, tgt.tx, k);
      cam.tz = lerp(cam.tz, tgt.tz, k);
      cam.dist = lerp(cam.dist, tgt.dist, k);
      cam.pitch = lerp(cam.pitch, tgt.pitch, k);
      cam.yaw = lerp(cam.yaw, tgt.yaw + (still ? 0 : Math.sin(t * 0.1) * 0.06), k);

      ctx.clearRect(0, 0, W, Hh);
      // Socle
      const base = [pr(-3, 0, -3), pr(43, 0, -3), pr(43, 0, NA * C + 3), pr(-3, 0, NA * C + 3)];
      quad([pr(-3, -2.5, -3), pr(43, -2.5, -3), base[1], base[0]], "rgba(30,35,46,.9)");
      quad([pr(43, -2.5, -3), pr(43, -2.5, NA * C + 3), base[2], base[1]], "rgba(22,26,34,.9)");
      quad(base, "rgba(18,21,28,.92)");
      polys = [];
      for (let a = 0; a < NA; a++)
        for (let f = 0; f < NF; f++) {
          const x0 = f * C;
          const z0 = (NA - 1 - a) * C;
          const kk = keyOf(a, f);
          const cl = L.cells.get(kk);
          const pts = [pr(x0 + 0.4, 0, z0 + 0.4), pr(x0 + C - 0.4, 0, z0 + 0.4), pr(x0 + C - 0.4, 0, z0 + C - 0.4), pr(x0 + 0.4, 0, z0 + C - 0.4)];
          polys.push({ k: kk, poly: pts });
          const on = L.sel === kk || L.hover === kk || !!L.hl?.has(kk);
          quad(pts, on ? "rgba(84,96,118,.55)" : (a + f) % 2 ? "rgba(40,46,58,.75)" : "rgba(28,32,42,.75)");
          ctx.strokeStyle = on ? "rgba(220,228,240,.55)" : "rgba(140,155,180,.14)";
          ctx.lineWidth = 1;
          ctx.stroke();
          if (cl?.nw) quad([pr(x0 + C - 0.4, 0, z0 + 0.4), pr(x0 + C - 3.2, 0, z0 + 0.4), pr(x0 + C - 0.4, 0, z0 + 3.2)], hexA(AMBER, 0.85));
        }
      // Balayage lumineux en diagonale
      if (!still) {
        const u = ((t * 0.09) % 1.4) - 0.2;
        ctx.save();
        ctx.beginPath();
        base.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.clip();
        const a0 = pr(lerp(-20, 60, u) - 10, 0, -3);
        const a1 = pr(lerp(-20, 60, u) + 10, 0, NA * C + 3);
        const g = ctx.createLinearGradient(a0.x, a0.y, a1.x, a1.y);
        g.addColorStop(0, "rgba(180,200,255,0)");
        g.addColorStop(0.5, "rgba(180,200,255,.07)");
        g.addColorStop(1, "rgba(180,200,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, Hh);
        ctx.restore();
      }
      // Légendes d'axes : ampleur à droite du plateau, intérêt devant
      ctx.textBaseline = "middle";
      ctx.font = `500 ${ph ? 10 : 11.5}px Inter, sans-serif`;
      for (let a = 0; a < NA; a++) {
        const p = pr(44.5, 0, cellZ(a));
        ctx.textAlign = "left";
        ctx.fillStyle = a === 2 ? "rgba(230,234,242,.88)" : "rgba(176,183,197,.62)";
        ctx.fillText(ROWS[a].name, p.x, p.y);
      }
      for (let f = 0; f < NF; f++) {
        const p = pr(cellX(f), 0, -6);
        ctx.textAlign = "center";
        ctx.fillStyle = f >= 2 ? "rgba(230,234,242,.88)" : "rgba(176,183,197,.62)";
        ctx.fillText(ph ? COLS[f].short : COLS[f].name, p.x, p.y);
      }
      {
        ctx.font = `600 ${ph ? 9.5 : 10.5}px Inter, sans-serif`;
        ctx.fillStyle = "rgba(142,151,168,.85)";
        const pa = pr(44.5, 0, NA * C + 2.5);
        ctx.textAlign = "left";
        ctx.fillText("AMPLEUR POUR L'IA", pa.x, pa.y);
        const pf = pr(20, 0, -10.5);
        ctx.textAlign = "center";
        ctx.fillText("INTÉRÊT POUR TOI", pf.x, pf.y);
      }
      // Réserve : news collectées en attente du tri
      const pend = L.d.pending;
      const nOrbs = Math.min(orbs.length, pend ?? 0);
      {
        const r0 = pr(-8, 0, 0);
        const r1 = pr(-8, 0, NA * C);
        ctx.strokeStyle = nOrbs ? "rgba(220,228,240,.3)" : "rgba(220,228,240,.1)";
        ctx.setLineDash([2, 5]);
        ctx.beginPath();
        ctx.moveTo(r0.x, r0.y);
        ctx.lineTo(r1.x, r1.y);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < nOrbs; i++) {
          const o = orbs[i];
          o.y = still ? 3 : lerp(o.y, 3 + Math.sin(t * 2 + i) * 0.5, 1 - Math.exp(-dt * 4));
          const p = pr(-8, o.y, railZ(i));
          glow(p.x, p.y, Math.min(10, 1.4 * p.s), "#dfe7f7", 0.55);
          ctx.fillStyle = "#fff";
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.2, 0, 7);
          ctx.fill();
        }
        const pl = pr(-8, 0, -4);
        ctx.font = `500 ${ph ? 9.5 : 10.5}px Inter, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(176,183,197,.75)";
        const rl = pend === null ? "Réserve" : `Réserve · ${pend}`;
        const tw = ctx.measureText(rl).width;
        ctx.fillText(rl, clamp(pl.x, tw / 2 + 6, W - tw / 2 - 6), pl.y + 4);
      }
      // Tours : une pièce par news, triées par profondeur
      const maxN = Math.max(1, ...all.map((x) => x.n));
      const want = clamp(26 / maxN, 0.45, 2.4);
      slab = still ? want : lerp(slab, want, 1 - Math.exp(-dt * 3));
      slabs = [];
      const order = all.map((x) => ({ x, z: pr(cellX(x.f), 0, cellZ(x.a)).z })).sort((p, q) => q.z - p.z);
      const r = 2.5;
      for (const { x } of order) {
        const its = x.its.filter((n) => landed.has(n.id)).reverse();
        const cur = towers.get(x.k) ?? 0;
        const nc = still ? its.length : lerp(cur, its.length, 1 - Math.exp(-dt * 2.6));
        towers.set(x.k, nc);
        const el = pcs.current.get(x.k);
        const cx = cellX(x.f);
        const cz = cellZ(x.a);
        const dim = !!L.hl && !L.hl.has(x.k);
        if (nc < 0.04 || !its.length) {
          if (el) el.style.visibility = "hidden";
          continue;
        }
        const top = its[its.length - 1];
        const col = themeOf(L.d, top.theme).color;
        const breathe = still ? 1 : 0.85 + Math.sin(t * 1.4 + cx + cz) * 0.15;
        const g0 = pr(cx, 0, cz);
        glow(g0.x, g0.y, 10 * g0.s, col, (dim ? 0.08 : 0.22) * breathe);
        const hTop = nc * slab;
        const count = Math.min(its.length, Math.ceil(nc));
        for (let i = 0; i < count; i++) {
          const n = its[i];
          const y0 = i * slab;
          const y1 = Math.min((i + 1) * slab, hTop);
          if (y1 - y0 < 0.02) continue;
          const sc0 = fresh(n) ? AMBER : themeOf(L.d, n.theme).color;
          const isHot = hot === n.id || L.reading === n.id;
          const nw = fresh(n);
          // Une nouvelle pulse et porte un liseré clair (l'ambre est aussi la couleur du thème Outils)
          const al = (dim ? 0.3 : 1) * (isHot ? 1.25 : nw && !still ? 0.9 + Math.sin(t * 3 + i * 0.4) * 0.25 : breathe);
          const b = [pr(cx - r, y0, cz - r), pr(cx + r, y0, cz - r), pr(cx + r, y0, cz + r), pr(cx - r, y0, cz + r)];
          const tp = [pr(cx - r, y1, cz - r), pr(cx + r, y1, cz - r), pr(cx + r, y1, cz + r), pr(cx - r, y1, cz + r)];
          const faces: P[][] = [];
          for (const [ia, ib, sh] of [
            [0, 1, 0.62],
            [1, 2, 0.44],
            [2, 3, 0.4],
            [3, 0, 0.36],
          ]) {
            const poly = [b[ia], b[ib], tp[ib], tp[ia]];
            if (area(poly) >= 0) continue;
            quad(poly, hexA(sc0, Math.min(1, sh * al)));
            faces.push(poly);
          }
          // Joint entre deux pièces
          if (slab * g0.s > 2.6 && i < count - 1) {
            ctx.strokeStyle = "rgba(8,10,14,.45)";
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(tp[0].x, tp[0].y);
            ctx.lineTo(tp[1].x, tp[1].y);
            ctx.lineTo(tp[2].x, tp[2].y);
            ctx.stroke();
          }
          if (nw && !dim && slab * g0.s > 1.4) {
            ctx.strokeStyle = "rgba(255,236,204,.8)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(tp[0].x, tp[0].y);
            ctx.lineTo(tp[1].x, tp[1].y);
            ctx.stroke();
          }
          if (isHot) {
            ctx.strokeStyle = "rgba(255,255,255,.85)";
            ctx.lineWidth = 1.2;
            for (const f of faces) {
              ctx.beginPath();
              f.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
              ctx.closePath();
              ctx.stroke();
            }
          }
          if (i === count - 1) {
            quad(tp, hexA(sc0, dim ? 0.35 : 0.92));
            ctx.strokeStyle = "rgba(255,255,255,.55)";
            ctx.lineWidth = 1;
            ctx.stroke();
            faces.push(tp);
          }
          slabs.push({ id: n.id, faces });
        }
        const tpp = pr(cx, hTop, cz);
        glow(tpp.x, tpp.y, 7 * tpp.s, x.nw ? AMBER : col, (dim ? 0.12 : x.nw ? 0.6 : 0.35) * breathe);
        if (!still && !dim)
          for (let i = 0; i < 3; i++) {
            const u = (t * 0.25 + i / 3 + cx * 0.07) % 1;
            const p = pr(cx + Math.sin(i * 2 + cx) * 1.2, u * hTop, cz - r - 0.05);
            ctx.fillStyle = `rgba(255,255,255,${0.6 * Math.sin(u * Math.PI)})`;
            ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
          }
        if (el) {
          const p = pr(cx, hTop + 1.6, cz);
          el.style.visibility = "";
          el.style.transform = `translate(${Math.round(p.x - el.offsetWidth / 2)}px, ${Math.round(p.y - el.offsetHeight)}px)`;
          el.classList.toggle("dim", dim);
        }
      }
      // Vols : de la réserve jusqu'au sommet de la tour
      for (let i = flights.length - 1; i >= 0; i--) {
        const fl = flights[i];
        fl.t += dt / fl.d;
        if (fl.t < 0) continue;
        const n = L.d.news.find((x) => x.id === fl.id);
        const x = n ? L.cells.get(keyOf(ampOf(n), fitOf(n.relevance))) : null;
        if (!n || !x || fl.t >= 1) {
          landed.add(fl.id);
          queued.delete(fl.id);
          flights.splice(i, 1);
          continue;
        }
        const u = ease(fl.t);
        const hb = (towers.get(x.k) ?? 0) * slab + 1;
        const ax = -8;
        const ay = 3;
        const az = railZ(i % 10);
        const p = pr(lerp(ax, cellX(x.f), u), lerp(ay, hb, u) + Math.sin(u * Math.PI) * 22, lerp(az, cellZ(x.a), u));
        fl.tr.push([p.x, p.y]);
        if (fl.tr.length > 16) fl.tr.shift();
        ctx.beginPath();
        fl.tr.forEach(([a, b], j) => (j ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
        ctx.strokeStyle = hexA(fl.c, 0.5);
        ctx.lineWidth = 2;
        ctx.stroke();
        glow(p.x, p.y, Math.min(14, 1.6 * p.s), fl.c, 0.8);
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, 7);
        ctx.fill();
      }
      // Poussière
      if (!still)
        for (const m of motes) {
          m.y += dt * m.v;
          if (m.y > 36) m.y = 0;
          const p = pr(m.x, m.y, m.z);
          ctx.fillStyle = `rgba(210,220,240,${0.22 * Math.sin((m.y / 36) * Math.PI)})`;
          ctx.fillRect(p.x, p.y, 1.3, 1.3);
        }
    };
    raf = requestAnimationFrame(frame);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);

    const at = (e: PointerEvent | MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      for (let i = slabs.length - 1; i >= 0; i--) if (slabs[i].faces.some((f) => inPoly(x, y, f))) return { id: slabs[i].id, k: null as string | null, x, y };
      const cl = polys.find((p) => inPoly(x, y, p.poly));
      return { id: null as number | null, k: cl && (live.current.cells.get(cl.k)?.n ?? 0) > 0 ? cl.k : null, x, y };
    };
    const showTip = (id: number | null, x: number, y: number) => {
      const el = tip.current;
      if (!el) return;
      const n = id !== null ? live.current.d.news.find((v) => v.id === id) : null;
      if (!n) {
        el.style.opacity = "0";
        return;
      }
      if (el.dataset.id !== String(id)) {
        el.dataset.id = String(id);
        (el.firstChild as HTMLElement).textContent = n.title;
        (el.lastChild as HTMLElement).textContent = `${fresh(n) ? "Nouveau · " : ""}${n.source ?? "Source"} · ${ago(n.firstAt, live.current.d.now)} · ${n.score}`;
      }
      const w = el.offsetWidth;
      const left = x + 16 + w > W ? x - 16 - w : x + 16;
      el.style.transform = `translate(${Math.round(clamp(left, 6, W - w - 6))}px, ${Math.round(clamp(y - 12, 6, Hh - el.offsetHeight - 6))}px)`;
      el.style.opacity = "1";
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const h = at(e);
      hot = h.id;
      const k = h.id !== null ? (() => {
        const n = live.current.d.news.find((v) => v.id === h.id);
        return n ? keyOf(ampOf(n), fitOf(n.relevance)) : null;
      })() : h.k;
      if (k !== live.current.hover) live.current.setHover(k);
      canvas.classList.toggle("pick", h.id !== null || h.k !== null);
      showTip(h.id, h.x, h.y);
    };
    const leave = () => {
      hot = null;
      live.current.setHover(null);
      showTip(null, 0, 0);
    };
    const click = (e: MouseEvent) => {
      const h = at(e);
      if (h.id !== null) live.current.open(h.id);
      else if (h.k) live.current.pick(h.k);
    };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("click", click);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("click", click);
    };
  }, []);

  // Flèches : passer d'une case occupée à sa voisine
  const onGridKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dir: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    const v = dir[e.key];
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cell]");
    if (!v || !b) return;
    e.preventDefault();
    let [a, f] = b.dataset.cell!.split(":").map(Number);
    for (let i = 0; i < 4; i++) {
      a += v[0];
      f += v[1];
      if (a < 0 || a >= NA || f < 0 || f >= NF) return;
      if ((cells.get(keyOf(a, f))?.n ?? 0) > 0) {
        e.currentTarget.querySelector<HTMLElement>(`[data-cell="${keyOf(a, f)}"] .lb-ech-n`)?.focus();
        return;
      }
    }
  };

  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;
  const selCell = c.section === "ensemble" && sel ? cells.get(sel) ?? null : null;
  const freshN = inPlay.filter(isFresh).length;
  const best = [...inPlay].sort((a, b) => b.score - a.score).slice(0, 6);
  const tops = [
    [2, 3],
    [2, 2],
    [1, 3],
    [1, 2],
  ].map(([a, f]) => cells.get(keyOf(a, f))!);

  let cap: string;
  let h2: string;
  let intro: string;
  if (selCell) {
    cap = `Case · ${ROWS[selCell.a].name} × ${COLS[selCell.f].name.toLowerCase()}`;
    h2 = `${plural(selCell.n, "news", "news")} ${selCell.n > 1 ? ROWS[selCell.a].pl : ROWS[selCell.a].sg}, ${COLS[selCell.f].phrase}`;
    intro = `La plus haute note en tête, puis toute la case. Pour toi : ${COLS[selCell.f].range}.`;
  } else if (c.section === "ensemble") {
    cap = "La partie du moment";
    h2 = "Ce qui compte pour l'IA, et pour toi";
    intro = `Rangées : l'ampleur pour le monde de l'IA. Colonnes : ton intérêt, la note Pour toi. Une pièce par news, à la couleur de son thème. ${plural(inPlay.length, "news", "news")} sur l'échiquier.`;
  } else {
    cap = secLabel;
    h2 = secLabel;
    intro = SECTION_INTRO[c.section];
  }

  return (
    <div className="lb-ech">
      <div className="lb-ech-sky" ref={sky}>
        <canvas ref={cv} aria-hidden="true" />
        <div className="lb-ech-hd lb-glass">
          <span className="k" aria-hidden="true">
            {Array.from({ length: NA * NF }, (_, i) => {
              const x = cells.get(keyOf(NA - 1 - Math.floor(i / NF), i % NF))!;
              return <i key={i} className={x.nw ? "nw" : x.n ? "on" : ""} />;
            })}
          </span>
          <span>
            <b>Échiquier</b>
            <small>
              {plural(inPlay.length, "pièce")} en jeu
              {freshN > 0 && <span className="am"> · {plural(freshN, "nouvelle")}</span>}
            </small>
          </span>
        </div>
        <div className="lb-ech-leg" aria-label="Couleurs des thèmes">
          {d.themes.map((t) => (
            <span key={t.slug}>
              <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
              {t.name}
            </span>
          ))}
          <span>
            <span className="lb-dot lb-ech-nwd" aria-hidden="true" />
            Nouvelle (liseré clair)
          </span>
        </div>
        <div className="lb-ech-lay" role="group" aria-label="Cases de l'échiquier : flèches pour passer d'une case à l'autre" onKeyDown={onGridKey}>
          {[...cells.values()]
            .filter((x) => x.n > 0)
            .map((x) => {
              const big = sel === x.k || hover === x.k;
              const top = x.its[0];
              return (
                <div
                  key={x.k}
                  data-cell={x.k}
                  className={`lb-ech-pc${big ? " big" : ""}${x.nw ? " nw" : ""}${sel === x.k ? " on" : ""}`}
                  style={{ visibility: "hidden" }}
                  ref={(el) => {
                    if (el) pcs.current.set(x.k, el);
                    else pcs.current.delete(x.k);
                  }}
                  onMouseEnter={() => setHover(x.k)}
                  onMouseLeave={() => setHover((h) => (h === x.k ? null : h))}
                >
                  <button
                    type="button"
                    className="lb-ech-n"
                    aria-pressed={sel === x.k}
                    aria-label={`Case ${ROWS[x.a].name}, ${COLS[x.f].name} : ${plural(x.n, "news", "news")}${x.nw ? ", dont des nouvelles" : ""}. En tête : ${top.title}`}
                    onClick={() => (sel === x.k && c.section === "ensemble" ? setSel(null) : pickCell(x.k))}
                  >
                    <span className="n tn">{x.n}</span>
                    {big && (
                      <span className="ax">
                        {ROWS[x.a].name} · {COLS[x.f].name.toLowerCase()}
                      </span>
                    )}
                  </button>
                  {big && (
                    <button type="button" className="lb-ech-tt" onClick={() => c.open(top.id)}>
                      <span>{top.title}</span>
                    </button>
                  )}
                </div>
              );
            })}
        </div>
        <div className="lb-ech-tip" ref={tip} aria-hidden="true">
          <b />
          <small />
        </div>
        <div className="lb-ech-ctl lb-glass">
          <div className="lb-seg" role="group" aria-label="Période">
            {PERIODS.map(([l], i) => (
              <button key={l} type="button" aria-pressed={period === i} onClick={() => setPeriod(i)}>
                {l}
              </button>
            ))}
          </div>
          <span className="lb-ech-hint">
            <Hand size={14} strokeWidth={SW} aria-hidden="true" />
            Une pièce, une news : touche-la pour la lire
          </span>
        </div>
      </div>
      <aside className="lb-ech-pn lb-glass" ref={pn} aria-label={selCell ? "Case choisie" : c.section === "ensemble" ? "Vue d'ensemble" : secLabel}>
        <span className="lb-ech-grab" aria-hidden="true" />
        <header className="lb-ech-pn-h">
          <p className="lb-cap">{cap}</p>
          <h2>{h2}</h2>
          <p>{intro}</p>
          {selCell && (
            <button type="button" className="lb-btn sm ghost lb-ech-back" onClick={() => setSel(null)}>
              <ArrowLeft size={14} strokeWidth={SW} aria-hidden="true" />
              Tout l&apos;échiquier
            </button>
          )}
        </header>
        <div className="lb-ech-pn-b">
          {selCell ? (
            <GFeed items={selCell.its} c={c} />
          ) : c.section === "ensemble" ? (
            <>
              <div className="lb-ech-top">
                {tops.map((x) => (
                  <button key={x.k} type="button" className={x.nw ? "nw" : ""} onClick={() => pickCell(x.k)} disabled={!x.n}>
                    <span className="c">
                      {ROWS[x.a].name} · {COLS[x.f].name.toLowerCase()}
                      <b className="tn">{x.n}</b>
                    </span>
                    <span className="t">{x.its[0]?.title ?? "Case vide"}</span>
                  </button>
                ))}
              </div>
              <p className="lb-cap lb-pad">Les plus hautes notes</p>
              <GFeed items={best} c={c} empty="Rien sur l'échiquier pour cette période." />
            </>
          ) : (
            <div className="lb-bleed">
              <SectionBody c={c} theme={theme} onTheme={c.section === "fil" ? setTheme : undefined} />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
