"use client";
/**
 * Mode « Stratigraphe » (maquette V29, 1/12/2026) : l'accueil est une coupe du terrain. Six thèmes en colonnes,
 * le présent affleure en surface, chaque jour est une strate, les dates clés sont des veines. Molette, glisser
 * ou flèches pour descendre dans le temps ; toucher un nodule ouvre la news.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Mountain } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { AMBER, Feed, SECTION_INTRO, SW, SectionBody, ago, hexA, hm, plural, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const H = 3600_000;
const ZOOMS: [string, number][] = [
  ["1 jour", 1.2],
  ["4 jours", 4.5],
  ["7 jours", 7.5],
];
/** Note minimale pour qu'un titre soit écrit dans la coupe ; les autres restent des nodules */
const THRESHOLD = 55;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const jit = (id: number) => ((Math.imul(id, 2654435761) >>> 0) % 10007) / 10007;
const dubaiMidnight = (ms: number) => {
  const d = new Date(ms + 4 * H);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 4 * H;
};

type Col = { k: string; x: number; w: number; color: string };
type Lay = { phone: boolean; W: number; Hh: number; x0: number; x1: number; y0: number; bot: number; cols: Col[]; bac: { x: number; y: number; w: number; h: number } };

export function ModeStrates({ c }: { c: Ctx }) {
  const { d } = c;
  const stage = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<number, HTMLButtonElement>());
  const heads = useRef(new Map<string, HTMLButtonElement>());
  const qmarks = useRef(new Map<number, HTMLButtonElement>());
  const bacEl = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [phone, setPhone] = useState(false);
  const selRef = useRef(sel);
  selRef.current = sel;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const cam = useRef({ k: 4, kt: 4, off: 0, ot: 0, w: new Map<string, number>(), dirty: true, sig: "" });
  const dataRef = useRef({ d, arrived: c.arrived, reading: c.reading });
  dataRef.current = { d, arrived: c.arrived, reading: c.reading };

  const nodes = useMemo(() => d.news.filter((n) => d.themes.some((t) => t.slug === n.theme)), [d]);

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // Au téléphone, une seule colonne à la fois
  useEffect(() => {
    if (phone && !sel && d.themes[0]) setSel([...nodes].sort((a, b) => b.priority - a.priority)[0]?.theme ?? d.themes[0].slug);
  }, [phone, sel, nodes, d.themes]);

  useEffect(() => {
    const canvas = cv.current;
    const host = stage.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    const C = cam.current;
    let L: Lay | null = null;
    let raf = 0;
    let last = performance.now();
    const t0 = last;
    let grain: CanvasPattern | null = null;
    {
      const g = document.createElement("canvas");
      g.width = g.height = 160;
      const gx = g.getContext("2d")!;
      const id = gx.createImageData(160, 160);
      let s = 29;
      const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < id.data.length; i += 4) {
        const v = 128 + (r() - 0.5) * 90;
        id.data[i] = id.data[i + 1] = id.data[i + 2] = v;
        id.data[i + 3] = r() < 0.5 ? 22 : 8;
      }
      gx.putImageData(id, 0, 0);
      grain = ctx.createPattern(g, "repeat");
    }
    const dust = Array.from({ length: 80 }, (_, i) => ({ x: jit(i + 7), y: jit(i + 101), v: 0.004 + jit(i + 3) * 0.01, a: 0.05 + jit(i + 11) * 0.12, r: 0.5 + jit(i + 17) * 1.2 }));

    const layout = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (canvas.width !== Math.round(r.width * dpr) || canvas.height !== Math.round(r.height * dpr)) {
        canvas.width = Math.max(1, Math.round(r.width * dpr));
        canvas.height = Math.max(1, Math.round(r.height * dpr));
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = r.width;
      const Hh = r.height;
      const { d } = dataRef.current;
      const ph = W < 760;
      const selK = selRef.current;
      if (ph) {
        const k = selK ?? d.themes[0]?.slug ?? "";
        const t = d.themes.find((x) => x.slug === k);
        L = { phone: true, W, Hh, x0: 54, x1: W - 16, y0: 64, bot: Hh - 12, cols: t ? [{ k, x: 54, w: W - 70 - 70, color: t.color }] : [], bac: { x: W - 78, y: 70, w: 62, h: 120 } };
      } else {
        const x0 = 88;
        const x1 = W - 412 - 96;
        const tgt = d.themes.map((t) => (selK === t.slug ? 2.4 : 1));
        const ws = d.themes.map((t, i) => {
          const cur = C.w.get(t.slug) ?? tgt[i];
          const nw = rm.matches ? tgt[i] : lerp(cur, tgt[i], 0.18);
          C.w.set(t.slug, nw);
          return nw;
        });
        const tot = ws.reduce((a, b) => a + b, 0) || 1;
        let x = x0;
        const cols = d.themes.map((t, i) => {
          const w = ((x1 - x0) * ws[i]) / tot;
          const col = { k: t.slug, x: x + 2, w: w - 4, color: t.color };
          x += w;
          return col;
        });
        L = { phone: false, W, Hh, x0, x1, y0: 112, bot: Hh - 16, cols, bac: { x: x1 + 22, y: 112, w: 62, h: 240 } };
      }
      const days = ZOOMS[zoomRef.current][1];
      C.kt = (L.bot - L.y0 - 30) / (24 * days);
    };
    const yOf = (hr: number) => L!.y0 + (hr - C.off) * C.k;
    const hrOf = (n: LaboNews, now: number) => (now - n.firstAt) / H;
    const isNew = (n: LaboNews) => n.isNew || dataRef.current.arrived.has(n.id);

    const draw = (now: number) => {
      const { d } = dataRef.current;
      const Lx = L!;
      const tt = (now - t0) / 1000;
      const still = rm.matches;
      ctx.clearRect(0, 0, Lx.W, Lx.Hh);
      const { y0, bot } = Lx;
      const nowMs = d.now + (now - t0);
      // Limites des strates : minuit à Dubaï
      const firstMid = dubaiMidnight(nowMs);
      const bounds: { hr: number; ms: number }[] = [];
      for (let i = 0; i < 16; i++) {
        const ms = firstMid - i * 24 * H;
        bounds.push({ hr: (nowMs - ms) / H, ms });
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y0, Lx.W, bot - y0);
      ctx.clip();
      Lx.cols.forEach((col, ci) => {
        let prev = y0;
        [...bounds, { hr: 1e6, ms: 0 }].forEach((b, bi) => {
          const yy = Math.min(bot + 40, yOf(b.hr));
          if (yy <= y0 - 2) {
            prev = Math.max(y0, yy);
            return;
          }
          const top = Math.max(y0, prev);
          const depth = clamp((top - y0) / (bot - y0), 0, 1);
          const tone = 22 + ((bi * 7 + ci * 3) % 5) * 2.2 - depth * 8;
          const g = ctx.createLinearGradient(0, top, 0, yy);
          g.addColorStop(0, `rgb(${tone + 4},${tone + 6},${tone + 11})`);
          g.addColorStop(1, `rgb(${tone},${tone + 2},${tone + 6})`);
          ctx.fillStyle = g;
          ctx.fillRect(col.x, top, col.w, yy - top);
          ctx.fillStyle = hexA(col.color, 0.05 + (selRef.current === col.k ? 0.05 : 0));
          ctx.fillRect(col.x, top, col.w, yy - top);
          if (yy < bot && yy > y0) {
            ctx.strokeStyle = "rgba(255,255,255,.075)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let x = col.x; x <= col.x + col.w; x += 6) {
              const w = Math.sin(x * 0.045 + bi * 1.7) * 1.4;
              if (x === col.x) ctx.moveTo(x, yy + w);
              else ctx.lineTo(x, yy + w);
            }
            ctx.stroke();
          }
          prev = yy;
        });
        if (grain) {
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = grain;
          ctx.fillRect(col.x, y0, col.w, bot - y0);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = "rgba(0,0,0,.35)";
        ctx.fillRect(col.x + col.w, y0, 4, bot - y0);
      });
      // Veines : dates clés passées, sur toute la coupe
      if (Lx.cols.length) {
        const xa = Lx.cols[0].x;
        const xb = Lx.cols[Lx.cols.length - 1].x + Lx.cols[Lx.cols.length - 1].w;
        for (const m of d.milestones) {
          const ms = Date.parse(`${m.date}T12:00:00+04:00`);
          const hr = (nowMs - ms) / H;
          if (hr < 0) continue;
          const yy = yOf(hr);
          if (yy < y0 + 4 || yy > bot - 4) continue;
          const g = ctx.createLinearGradient(xa, 0, xb, 0);
          g.addColorStop(0, "rgba(240,188,112,0)");
          g.addColorStop(0.2, "rgba(240,188,112,.55)");
          g.addColorStop(0.8, "rgba(240,188,112,.55)");
          g.addColorStop(1, "rgba(240,188,112,0)");
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          for (let x = xa; x <= xb; x += 5) {
            const w = Math.sin(x * 0.08 + hr) * 2;
            if (x === xa) ctx.moveTo(x, yy + w);
            else ctx.lineTo(x, yy + w);
          }
          ctx.stroke();
          ctx.font = "600 10.5px Inter, sans-serif";
          ctx.fillStyle = "rgba(246,210,158,.95)";
          const lbl = m.title.length > 60 ? `${m.title.slice(0, 58)}…` : m.title;
          ctx.fillText(lbl, xa + 6, yy - 5);
        }
      }
      ctx.restore();
      // Surface : le présent, balayé par une lueur
      if (Lx.cols.length) {
        const xa = Lx.cols[0].x;
        const xb = Lx.cols[Lx.cols.length - 1].x + Lx.cols[Lx.cols.length - 1].w;
        const sy = yOf(0);
        if (sy > y0 - 2) {
          const g = ctx.createLinearGradient(0, sy - 60, 0, sy);
          g.addColorStop(0, "rgba(160,180,220,0)");
          g.addColorStop(1, "rgba(160,180,220,.07)");
          ctx.fillStyle = g;
          ctx.fillRect(xa, sy - 60, xb - xa, 60);
          ctx.strokeStyle = "rgba(230,235,245,.55)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(xa, sy + 0.5);
          ctx.lineTo(xb, sy + 0.5);
          ctx.stroke();
          if (!still) {
            const sx = xa + ((tt * 90) % (xb - xa + 200)) - 100;
            const sg = ctx.createLinearGradient(sx - 100, 0, sx + 100, 0);
            sg.addColorStop(0, "rgba(255,255,255,0)");
            sg.addColorStop(0.5, "rgba(255,255,255,.7)");
            sg.addColorStop(1, "rgba(255,255,255,0)");
            ctx.strokeStyle = sg;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(Math.max(xa, sx - 100), sy + 0.5);
            ctx.lineTo(Math.min(xb, sx + 100), sy + 0.5);
            ctx.stroke();
          }
        }
      }
      // Règle des dates
      const rx = Lx.x0 - 10;
      ctx.textAlign = "right";
      ctx.font = "500 11px Inter, sans-serif";
      for (const b of bounds) {
        const yy = yOf(b.hr);
        if (yy < y0 + 8 || yy > bot - 4) continue;
        ctx.fillStyle = "#8e97a8";
        ctx.fillText(new Date(b.ms).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short" }), rx, yy + 4);
        ctx.strokeStyle = "rgba(255,255,255,.18)";
        ctx.beginPath();
        ctx.moveTo(rx + 4, yy);
        ctx.lineTo(Lx.x0 - 2, yy);
        ctx.stroke();
        if (C.k > 3)
          for (const q of [6, 12, 18]) {
            const y2 = yOf(b.hr - q);
            if (y2 > y0 + 8 && y2 < bot) {
              ctx.strokeStyle = "rgba(255,255,255,.1)";
              ctx.beginPath();
              ctx.moveTo(Lx.x0 - 6, y2);
              ctx.lineTo(Lx.x0 - 2, y2);
              ctx.stroke();
            }
          }
      }
      const sy = yOf(0);
      if (sy > y0 - 6 && sy < bot) {
        ctx.fillStyle = "#f4f1ea";
        ctx.font = "600 11px Inter, sans-serif";
        ctx.fillText("présent", rx, sy + 4);
        if (!Lx.phone) {
          ctx.font = "500 10.5px Inter, sans-serif";
          ctx.fillStyle = "#8e97a8";
          ctx.fillText(new Date(nowMs).toLocaleTimeString("fr-FR", { timeZone: "Asia/Dubai" }), rx, sy + 18);
        }
      }
      ctx.textAlign = "left";
      // Nodules
      const reading = dataRef.current.reading;
      for (const n of nodes) {
        const col = Lx.cols.find((x) => x.k === n.theme);
        if (!col) continue;
        const y = yOf(hrOf(n, d.now));
        if (y < y0 - 10 || y > bot) continue;
        const x = col.x + 10 + jit(n.id) * Math.max(4, col.w - 34);
        const r = clamp(2.5 + (n.score - 35) / 9, 2.5, 9);
        const cl = isNew(n) ? AMBER : col.color;
        const on = reading === n.id;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
        g.addColorStop(0, hexA(cl, on ? 0.8 : 0.45));
        g.addColorStop(1, hexA(cl, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 3.2, 0, 7);
        ctx.fill();
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(0.5 + jit(n.id + 3) * 2);
        ctx.fillStyle = hexA(cl, 0.95);
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.62, 0, 0, 7);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.55)";
        ctx.beginPath();
        ctx.ellipse(-r * 0.3, -r * 0.2, r * 0.35, r * 0.18, 0, 0, 7);
        ctx.fill();
        ctx.restore();
        if (isNew(n) && !still) {
          const p = (tt * 0.8 + jit(n.id)) % 1;
          ctx.strokeStyle = `rgba(240,188,112,${0.6 * (1 - p)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(x, y, r + 3 + p * 12, 0, 7);
          ctx.stroke();
        }
      }
      // Bac d'arrivée : news brutes en attente du tri
      {
        const b = Lx.bac;
        ctx.strokeStyle = "rgba(190,200,220,.35)";
        ctx.lineWidth = 1.2;
        ctx.fillStyle = "rgba(255,255,255,.03)";
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, 10);
        ctx.fill();
        ctx.stroke();
        const lvl = Math.min(1, (d.pending ?? 0) / 400);
        if (lvl > 0) {
          const lh = (b.h - 8) * lvl;
          const g = ctx.createLinearGradient(0, b.y + b.h - lh, 0, b.y + b.h);
          g.addColorStop(0, "rgba(220,225,235,.25)");
          g.addColorStop(1, "rgba(220,225,235,.08)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.roundRect(b.x + 4, b.y + b.h - 4 - lh, b.w - 8, lh, 6);
          ctx.fill();
          if (!still)
            for (let i = 0; i < 5; i++) {
              const gy = b.y + b.h - 4 - lh + ((tt * 14 + i * 13) % Math.max(4, lh));
              ctx.fillStyle = "rgba(240,244,250,.35)";
              ctx.fillRect(b.x + 8 + ((i * 11) % (b.w - 16)), gy, 1.6, 1.6);
            }
        }
      }
      if (!still)
        for (const p of dust) {
          ctx.fillStyle = `rgba(210,220,240,${p.a})`;
          ctx.beginPath();
          ctx.arc(p.x * Lx.W, y0 - 50 + p.y * (bot - y0 + 50), p.r, 0, 7);
          ctx.fill();
        }
    };

    // Étiquettes HTML : placement glouton, les plus importantes d'abord ; recalculé seulement si la caméra bouge
    const place = () => {
      const { d } = dataRef.current;
      const Lx = L!;
      const sig = `${Math.round(C.k * 100)}|${Math.round(C.off * 10)}|${Lx.cols.map((x) => Math.round(x.x) + ":" + Math.round(x.w)).join(",")}|${Lx.Hh}|${dataRef.current.reading}`;
      if (sig === C.sig) return;
      C.sig = sig;
      const used = new Map<string, number[]>();
      const lh = Lx.phone ? 40 : 38;
      const order = [...nodes].sort((a, b) => Number(isNew(b)) - Number(isNew(a)) || b.score - a.score);
      for (const n of order) {
        const b = labels.current.get(n.id);
        if (!b) continue;
        const col = Lx.cols.find((x) => x.k === n.theme);
        const y = yOf(hrOf(n, d.now));
        if (!col || y < Lx.y0 - 10 || y > Lx.bot - 10) {
          b.style.display = "none";
          continue;
        }
        b.style.display = "";
        const u = used.get(col.k) ?? [];
        used.set(col.k, u);
        // Colonne étroite : seulement les plus importantes, sur trois lignes ; large : deux lignes
        const narrow = !Lx.phone && col.w <= 118;
        const gap = narrow ? 54 : lh;
        const free = (Lx.phone || n.score >= (narrow ? 72 : THRESHOLD)) && !u.some((v) => Math.abs(v - y) < gap) && col.w > 92;
        b.classList.toggle("l3", narrow);
        b.classList.toggle("new", isNew(n));
        b.classList.toggle("on", dataRef.current.reading === n.id);
        if (free) {
          u.push(y);
          b.classList.remove("dot", "flip");
          b.style.width = `${col.w - 14}px`;
          b.style.transform = `translate(${col.x + 4}px, ${y - 9}px)`;
        } else {
          b.classList.add("dot");
          b.classList.toggle("flip", col.x > Lx.W * 0.5);
          b.style.width = "";
          const x = col.x + 10 + jit(n.id) * Math.max(4, col.w - 34);
          b.style.transform = `translate(${x - 9}px, ${y - 9}px)`;
        }
      }
      for (const col of Lx.cols) {
        const h = heads.current.get(col.k);
        if (!h) continue;
        h.style.transform = `translate(${col.x}px, 12px)`;
        h.style.width = `${col.w}px`;
      }
      for (const q of d.questions) {
        const b = qmarks.current.get(q.id);
        if (!b) continue;
        const y = q.progressAt ? yOf((d.now - q.progressAt) / H) : -1;
        b.style.display = y < Lx.y0 || y > Lx.bot ? "none" : "";
        b.style.transform = `translate(${Lx.phone ? Lx.W - 34 : 6}px, ${y - 11}px)`;
      }
      if (bacEl.current) {
        bacEl.current.style.transform = `translate(${Lx.bac.x}px, ${Lx.bac.y + Lx.bac.h + 8}px)`;
        bacEl.current.style.width = `${Lx.bac.w}px`;
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      layout();
      const a = rm.matches ? 1 : 1 - Math.exp(-dt * 7);
      C.k = Math.exp(lerp(Math.log(C.k), Math.log(C.kt), a));
      C.off = lerp(C.off, C.ot, a);
      draw(now);
      place();
    };
    layout();
    C.k = C.kt;
    C.off = C.ot = -2;
    raf = requestAnimationFrame(frame);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    const maxOff = 15 * 24;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      C.ot = clamp(C.ot + (e.deltaY / C.k) * 0.9, -2, maxOff);
    };
    let drag: { y: number; o: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      drag = { y: e.clientY, o: C.ot };
    };
    const move = (e: PointerEvent) => {
      if (drag) C.ot = clamp(drag.o - (e.clientY - drag.y) / C.k, -2, maxOff);
    };
    const up = () => (drag = null);
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") C.ot = clamp(C.ot + 60 / C.k, -2, maxOff);
      else if (e.key === "ArrowUp") C.ot = clamp(C.ot - 60 / C.k, -2, maxOff);
      else if (e.key === "Home") C.ot = -2;
      else return;
      e.preventDefault();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("pointerdown", down);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    canvas.addEventListener("keydown", key);
    (host as HTMLDivElement & { __surface?: () => void }).__surface = () => (C.ot = -2);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      canvas.removeEventListener("keydown", key);
    };
  }, [nodes]);

  const surface = () => (stage.current as (HTMLDivElement & { __surface?: () => void }) | null)?.__surface?.();
  const pickCol = (k: string) => {
    setSel((s) => (s === k && !phone ? null : k));
    if (c.section === "ensemble" && !phone) c.go("fil");
  };

  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;
  const surfaceTop = d.themes
    .map((t) => [...nodes].filter((n) => n.theme === t.slug && d.now - n.firstAt < 30 * H).sort((a, b) => b.priority - a.priority)[0])
    .filter((n): n is LaboNews => !!n);
  const fresh = d.news.filter((n) => n.isNew || c.arrived.has(n.id)).length;
  const veins = d.milestones.filter((m) => {
    const ms = Date.parse(`${m.date}T12:00:00+04:00`);
    return ms <= d.now && d.now - ms < 10 * 24 * H;
  });

  return (
    <div className="lb-str">
      <div className="lb-str-viz" ref={stage}>
        <canvas ref={cv} tabIndex={0} aria-label="Coupe du terrain : flèches haut et bas pour descendre dans le temps, Début pour revenir au présent" />
        {phone && (
          <div className="lb-str-mini" role="group" aria-label="Colonne affichée">
            {d.themes.map((t) => (
              <button key={t.slug} type="button" aria-pressed={sel === t.slug} onClick={() => setSel(t.slug)}>
                <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
                {t.name}
              </button>
            ))}
          </div>
        )}
        <div className="lb-str-lay">
          {!phone &&
            d.themes.map((t) => {
              const items = nodes.filter((n) => n.theme === t.slug);
              const day = items.filter((n) => d.now - n.firstAt < 24 * H).length;
              const nn = items.filter((n) => n.isNew || c.arrived.has(n.id)).length;
              return (
                <button
                  key={t.slug}
                  type="button"
                  className="lb-str-h"
                  aria-pressed={sel === t.slug}
                  ref={(el) => {
                    if (el) heads.current.set(t.slug, el);
                    else heads.current.delete(t.slug);
                  }}
                  onClick={() => pickCol(t.slug)}
                >
                  <b>
                    <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
                    {t.name}
                  </b>
                  <small>
                    {day} sur 24 h{nn > 0 && <span className="am"> · {nn} nouv.</span>}
                  </small>
                </button>
              );
            })}
          {nodes.map((n) => (
            <button
              key={n.id}
              type="button"
              className="lb-str-l dot"
              style={{ display: "none" }}
              aria-label={n.title}
              ref={(el) => {
                if (el) labels.current.set(n.id, el);
                else labels.current.delete(n.id);
              }}
              onClick={() => c.open(n.id)}
            >
              <span className="t">{n.title}</span>
              <span className="tip">
                {n.title}
                <small>
                  {n.source} · {ago(n.firstAt, d.now)} · {n.score}
                </small>
              </span>
            </button>
          ))}
          {d.questions.map((q) => (
            <button
              key={q.id}
              type="button"
              className={`lb-str-q${q.progressAt && q.progressAt > d.since ? " ch" : ""}`}
              style={{ display: "none" }}
              ref={(el) => {
                if (el) qmarks.current.set(q.id, el);
                else qmarks.current.delete(q.id);
              }}
              onClick={() => c.go("questions")}
              aria-label={`Question : ${q.text}`}
            >
              <i aria-hidden="true" />
              <span>
                <b>{q.text}</b>
                {q.summary}
              </span>
            </button>
          ))}
          <div className="lb-str-bac" ref={bacEl}>
            <b>{d.pending ?? "?"}</b>
            en attente
            <br />
            <span>tri à :14</span>
          </div>
        </div>
        <div className="lb-str-ctl lb-glass">
          <div className="lb-seg" role="group" aria-label="Profondeur affichée">
            {ZOOMS.map(([l], i) => (
              <button key={l} type="button" aria-pressed={zoom === i} onClick={() => setZoom(i)}>
                {l}
              </button>
            ))}
          </div>
          <button type="button" className="lb-btn sm ghost" onClick={surface}>
            <Mountain size={15} strokeWidth={SW} aria-hidden="true" />
            Surface
          </button>
        </div>
      </div>
      <aside className="lb-str-pn lb-glass" aria-label={c.section === "ensemble" ? "Vue d'ensemble" : secLabel}>
        <header>
          <h2>{c.section === "ensemble" ? "Vue d'ensemble" : c.section === "fil" && sel ? `Fil · ${d.themes.find((t) => t.slug === sel)?.name}` : secLabel}</h2>
          <p>
            {c.section === "ensemble"
              ? `Coupe du ${new Date(d.now).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "long" })}${d.lastScore ? ` · dernier tri ${hm(d.lastScore)}` : ""}`
              : SECTION_INTRO[c.section]}
          </p>
        </header>
        <div className="lb-str-pn-b">
          {c.section === "ensemble" ? (
            <>
              <div className="lb-kpis">
                <div>
                  <b>{d.weekTotal.toLocaleString("fr-FR")}</b>
                  <span>news cette semaine</span>
                </div>
                <div>
                  <b className={fresh ? "am" : ""}>{fresh}</b>
                  <span>{d.knownVisit ? "depuis ta visite" : "sur 24 h"}</span>
                </div>
                <div>
                  <b>{d.pending ?? "?"}</b>
                  <span>{d.pending === null ? "attente inconnue" : "en attente du tri"}</span>
                </div>
              </div>
              <p className="lb-cap lb-pad">Ce qui affleure, par colonne</p>
              <div className="lb-bleed">
                <Feed items={surfaceTop} c={c} />
              </div>
              {veins.length > 0 && (
                <>
                  <p className="lb-cap lb-pad">Veines récentes</p>
                  <ul className="lb-tl">
                    {veins.slice(0, 6).map((m, i) => (
                      <li key={i}>
                        <time>{new Date(`${m.date}T12:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" })}</time>
                        {m.title}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="lb-hint">
                {plural(nodes.length, "nodule")} dans la coupe. Molette ou flèches pour descendre dans le temps ; une colonne touchée s&apos;élargit et déroule son fil.
              </p>
            </>
          ) : (
            <SectionBody c={c} theme={c.section === "fil" ? sel : null} onTheme={c.section === "fil" ? setSel : undefined} />
          )}
        </div>
      </aside>
    </div>
  );
}
