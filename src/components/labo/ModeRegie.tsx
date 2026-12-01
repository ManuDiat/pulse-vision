"use client";
/**
 * Mode « Régie » (maquette V30, 1/12/2026) : une console de mixage. Chaque thème est une piste, avec sa
 * tranche : un vu-mètre (à gauche le volume de news de la fenêtre, à droite la note du fait dominant),
 * un afficheur qui porte ce fait, un fader de seuil, Solo et Muet. La section maître donne l'heure et le
 * rythme réel de la collecte et du tri ; ses mémoires rappellent les sujets suivis. En bas, la tête de
 * lecture remonte les sept jours : les afficheurs montrent alors ce qui dominait à ce moment.
 * Tout vient des données du labo ; seuil, Solo et Muet sont des réglages d'affichage, sur cet appareil.
 */
import "./mode-regie.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, History, SlidersVertical } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { AMBER, Feed, Flag, SECTION_INTRO, SW, SectionBody, ago, dayLabel, hexA, hm, plural, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const H = 3600_000;
/** Fenêtre des afficheurs : 24 h à partir de la tête de lecture */
const WIN = 24;
/** Bande de temps de la tête de lecture : 7 jours, par tranches de 3 h */
const SPAN = 168;
const STEP = 3;
const NB = SPAN / STEP;
const PH_MAX = SPAN - WIN;
/** Seuil de note d'une piste (le fader) : les notes du labo vont de 35 à 100 environ */
const T_MIN = 30;
const T_MAX = 90;
const STORE = "lb-rg-console";
const TZ = "Asia/Dubai";
const DUBAI = 4 * H;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const eio = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
/** Nom court d'une piste : « LLM et modèles » donne « LLM », « Recherche IA » donne « Recherche » */
const shortName = (name: string) => {
  const a = name.split(/,| et /)[0].trim() || name;
  return a.length > 10 ? a.split(" ")[0] : a;
};
const dayKey = (ms: number) => new Date(ms).toLocaleDateString("sv-SE", { timeZone: TZ });
const midnight = (ms: number) => Math.floor((ms + DUBAI) / 86_400_000) * 86_400_000 - DUBAI;

type Strip = {
  slug: string;
  name: string;
  short: string;
  color: string;
  /** News de la fenêtre au-dessus du seuil */
  win: LaboNews[];
  /** News de la fenêtre, toutes notes */
  all: number;
  dom: LaboNews | null;
  fresh: boolean;
};
type Rect = { x: number; y: number; w: number; h: number };
type Sig = { s: string; x0: number; y0: number; x1: number; y1: number; t: number; d: number; c: string; arc: number; k: number; tr: number[][] };

export function ModeRegie({ c }: { c: Ctx }) {
  const { d } = c;
  const [ph, setPh] = useState(0);
  const [mem, setMem] = useState<number | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [muted, setMuted] = useState<string[]>([]);
  const [thr, setThr] = useState<Record<string, number>>({});
  const [phone, setPhone] = useState(false);
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const osc = useRef<HTMLCanvasElement>(null);
  const wav = useRef<HTMLDivElement>(null);
  const clk = useRef<HTMLSpanElement>(null);
  const nxt = useRef<HTMLSpanElement>(null);
  const pn = useRef<HTMLElement>(null);
  const els = useRef(new Map<string, { st?: HTMLDivElement | null; m?: HTMLDivElement | null; s?: HTMLButtonElement | null }>());

  const isFresh = (n: LaboNews) => n.isNew || c.arrived.has(n.id);
  const seuil = (slug: string) => thr[slug] ?? T_MIN;

  // Réglages d'affichage de la console (seuils, pistes muettes) : sur cet appareil seulement
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) ?? "null");
      if (v && typeof v === "object") {
        if (Array.isArray(v.muted)) setMuted(v.muted.filter((x: unknown) => typeof x === "string"));
        if (v.thr && typeof v.thr === "object") setThr(Object.fromEntries(Object.entries(v.thr).filter(([, x]) => typeof x === "number").map(([k, x]) => [k, clamp(x as number, T_MIN, T_MAX)])));
      }
    } catch {
      /* stockage indisponible : réglages par défaut */
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORE, JSON.stringify({ muted, thr }));
    } catch {
      /* rien */
    }
  }, [muted, thr, ready]);

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const topic = mem !== null ? d.topics.find((t) => t.id === mem) ?? null : null;

  // Pistes : la fenêtre de 24 h qui part de la tête de lecture
  const strips: Strip[] = useMemo(() => {
    const lo = d.now - (ph + WIN) * H;
    const hi = d.now - ph * H;
    return d.themes.map((t) => {
      const mine = d.news.filter((n) => n.theme === t.slug);
      const inWin = mine.filter((n) => n.firstAt > lo && n.firstAt <= hi);
      const s = thr[t.slug] ?? T_MIN;
      const win = inWin.filter((n) => n.score >= s).sort((a, b) => b.score - a.score || b.priority - a.priority);
      return { slug: t.slug, name: t.name, short: shortName(t.name), color: t.color, win, all: inWin.length, dom: win[0] ?? null, fresh: mine.some((n) => n.isNew || c.arrived.has(n.id)) };
    });
  }, [d, ph, thr, c.arrived]);

  // Forme d'onde : news de la sélection du labo par tranche de 3 h et par thème
  const buckets = useMemo(() => {
    const out = d.themes.map(() => new Array<number>(NB).fill(0));
    const idx = new Map(d.themes.map((t, i) => [t.slug, i]));
    for (const n of d.news) {
      const i = idx.get(n.theme);
      const b = Math.floor((d.now - n.firstAt) / (STEP * H));
      if (i !== undefined && b >= 0 && b < NB) out[i][b]++;
    }
    return out;
  }, [d]);
  // Jours (heure de Dubaï) sur la bande, avec le compte réel des archives
  const ticks = useMemo(() => {
    const m0 = midnight(d.now);
    return Array.from({ length: 7 }, (_, k) => {
      const at = m0 - k * 86_400_000;
      const key = dayKey(at + 12 * H);
      const count = d.days.find((x) => x.day === key)?.count ?? null;
      return { h: (d.now - at) / H, label: k === 0 ? "auj." : dayLabel(key).split(" ").slice(0, 2).join(" "), count };
    });
  }, [d]);
  // Questions sur la piste d'automation : à la date de leur dernière avancée, sinon de leur news la plus récente
  const marks = useMemo(() => {
    const byId = new Map(d.news.map((n) => [n.id, n]));
    return d.questions
      .map((q) => {
        const hits = q.hits.map((id) => byId.get(id)).filter((x): x is LaboNews => !!x);
        const at = q.progressAt && q.progressAt <= d.now ? q.progressAt : Math.max(0, ...hits.map((n) => n.firstAt));
        const h = (d.now - at) / H;
        return { q, h, ch: q.progressAt !== null && q.progressAt > d.since };
      })
      .filter((x) => x.h >= 0 && x.h <= SPAN);
  }, [d]);

  const live = useRef({ strips, muted, buckets, ticks, ph, mem, phone, arrived: c.arrived, d });
  live.current = { strips, muted, buckets, ticks, ph, mem, phone, arrived: c.arrived, d };

  // Échap : quitter la mémoire, puis revenir à maintenant (la lecture ouverte se ferme d'abord, dans LaboApp)
  const esc = useRef({ reading: c.reading, mem, ph });
  esc.current = { reading: c.reading, mem, ph };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || esc.current.reading !== null) return;
      if (esc.current.mem !== null) setMem(null);
      else if (esc.current.ph > 0) setPh(0);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Canvas : vu-mètres, signaux entrants, forme d'onde, oscilloscope, horloge
  useEffect(() => {
    const canvas = cv.current;
    const box = host.current;
    const oc = osc.current;
    if (!canvas || !box) return;
    const ctx = canvas.getContext("2d");
    const octx = oc?.getContext("2d") ?? null;
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0;
    let Hh = 0;
    let oW = 0;
    let oH = 0;
    const lv = new Map<string, { l: number; r: number; pl: number; pr: number; hold: number; kick: number; flash: number }>();
    const lvl = (k: string) => lv.get(k) ?? lv.set(k, { l: 0, r: 0, pl: 0, pr: 0, hold: 0, kick: 0, flash: 0 }).get(k)!;
    let rects: { m: Map<string, Rect>; st: Map<string, Rect>; scr: Map<string, Rect>; wav: Rect | null } = { m: new Map(), st: new Map(), scr: new Map(), wav: null };
    const sigs: Sig[] = [];
    const seen = new Set<number>();
    let bus = 0;
    let first = true;
    let lastSec = -1;

    const fit = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      W = r.width;
      Hh = r.height;
      if (oc && octx) {
        const o = oc.getBoundingClientRect();
        oc.width = Math.max(1, Math.round(o.width * dpr));
        oc.height = Math.max(1, Math.round(o.height * dpr));
        octx.setTransform(dpr, 0, 0, dpr, 0, 0);
        oW = o.width;
        oH = o.height;
      }
      measure();
    };
    const measure = () => {
      const b = canvas.getBoundingClientRect();
      const rel = (e: Element | null | undefined): Rect | null => {
        if (!e) return null;
        const r = e.getBoundingClientRect();
        return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height };
      };
      const m = new Map<string, Rect>();
      const st = new Map<string, Rect>();
      const scr = new Map<string, Rect>();
      for (const [k, v] of els.current) {
        const a = rel(v.m);
        const s = rel(v.st);
        const sc = rel(v.s);
        if (a) m.set(k, a);
        if (s) st.set(k, s);
        if (sc) scr.set(k, sc);
      }
      rects = { m, st, scr, wav: rel(wav.current) };
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    if (oc) ro.observe(oc);

    const glow = (x: number, y: number, r: number, col: string, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, hexA(col, a));
      g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const clockText = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const mmss = (s: number) => `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;

    let raf = 0;
    let fr = 0;
    let last = performance.now();
    const t0 = last;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const tt = (now - t0) / 1000;
      const still = rm.matches;
      const L = live.current;
      if (++fr % 30 === 0) measure();

      // Horloge : l'heure réelle (Dubaï) et le rythme réel du site, collecte à :39 et tri à :59
      const wall = Date.now();
      const sec = Math.floor(wall / 1000);
      if (sec !== lastSec) {
        lastSec = sec;
        if (clk.current) clk.current.textContent = clockText(wall);
        const into = Math.floor((wall % H) / 1000);
        const until = (m: number) => (m * 60 - into + 3600) % 3600 || 3600;
        if (nxt.current) nxt.current.textContent = `Collecte dans ${mmss(until(39))} · tri dans ${mmss(until(59))}`;
      }

      // Arrivées : les nouvelles entrent sur leur piste par le bus
      const fresh = L.d.news.filter((n) => n.isNew || L.arrived.has(n.id));
      let wave = 0;
      for (const n of fresh) {
        if (seen.has(n.id)) continue;
        seen.add(n.id);
        const st = rects.st.get(n.theme);
        if (still || !st || wave >= 24) continue;
        const col = L.d.themes.find((t) => t.slug === n.theme)?.color ?? "#8e97a8";
        sigs.push({ s: n.theme, x0: W * (L.phone ? 0.5 : 0.38) + (Math.random() - 0.5) * 160, y0: L.phone ? st.y - 60 : st.y - 46, x1: st.x + st.w / 2 + (Math.random() - 0.5) * 16, y1: st.y + 8, t: -(first ? 0.6 : 0) - wave * 0.16, d: 0.9, c: col, arc: -30, k: 0, tr: [] });
        wave++;
      }
      first = false;

      ctx.clearRect(0, 0, W, Hh);
      const tot = L.strips.map((s) => (L.muted.includes(s.slug) ? 0 : s.win.length));
      const mx = Math.max(1, ...tot);
      L.strips.forEach((s, i) => {
        const v = lvl(s.slug);
        const m = rects.m.get(s.slug);
        const off = L.muted.includes(s.slug);
        const jitter = still ? 0 : Math.sin(tt * 2.1 + i) * 0.05 + Math.sin(tt * 5.3 + i * 2) * 0.03 + (Math.random() - 0.5) * 0.04;
        const tl = off ? 0 : clamp((tot[i] / mx) * 0.72 + (tot[i] ? 0.1 : 0) + (tot[i] ? jitter : 0) + v.kick, 0, 1);
        const tr = off || !s.dom ? 0 : clamp(((s.dom.score - 30) / 70) * 0.8 + 0.1 + jitter * 0.6 + v.kick * 0.6, 0, 1);
        v.kick *= Math.exp(-dt * 2.2);
        v.flash *= Math.exp(-dt * 4);
        const att = (to: number, cur: number) => (to > cur ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 6));
        v.l = still ? tl : lerp(v.l, tl, att(tl, v.l));
        v.r = still ? tr : lerp(v.r, tr, att(tr, v.r));
        if (v.l > v.pl) {
          v.pl = v.l;
          v.hold = 1.2;
        } else {
          v.hold -= dt;
          if (v.hold < 0) v.pl = Math.max(v.l, v.pl - dt * 0.25);
        }
        v.pr = v.r > v.pr ? v.r : Math.max(v.r, v.pr - dt * 0.25);
        if (!m) return;
        const col = s.color;
        if (L.phone) {
          // Vu-mètre horizontal
          const segs = 18;
          const gw = (m.w - 4) / segs;
          for (let k = 0; k < segs; k++) {
            const on = k / segs < v.l;
            const pk = Math.floor(v.pl * segs) === k && v.pl > 0.02;
            ctx.globalAlpha = on ? 0.95 : pk ? 0.9 : 1;
            ctx.fillStyle = on || pk ? (k > segs * 0.82 ? "#f4f1ea" : col) : "rgba(255,255,255,.07)";
            ctx.fillRect(m.x + 2 + k * gw, m.y + 4, gw - 2, m.h - 8);
          }
          ctx.globalAlpha = 1;
        } else {
          // Deux colonnes de diodes : volume (gauche), note du fait dominant (droite)
          const segs = clamp(Math.round(m.h / 11), 10, 30);
          const top = m.y + 4;
          const hh = m.h - 8;
          const gh = hh / segs;
          const bw = clamp((m.w - 50) / 2, 9, 15);
          const cols: [number, number, number][] = [
            [v.l, v.pl, m.x + 6],
            [v.r, v.pr, m.x + 6 + bw + 4],
          ];
          for (const [val, pk, x] of cols) {
            for (let k = 0; k < segs; k++) {
              const y = top + hh - (k + 1) * gh;
              const on = k / segs < val;
              const isPk = Math.floor(pk * segs) === k && pk > 0.02;
              ctx.fillStyle = on || isPk ? (k > segs * 0.84 ? "#f4f1ea" : col) : "rgba(255,255,255,.055)";
              ctx.globalAlpha = on ? 0.72 + 0.28 * (k / segs) : isPk ? 0.95 : 1;
              ctx.fillRect(x, y + 1, bw, Math.max(1, gh - 2));
            }
            ctx.globalAlpha = 1;
          }
          if (v.l > 0.05) glow(m.x + 22, m.y + m.h * (1 - v.l), 46, col, 0.16);
          // Graduations
          ctx.fillStyle = "rgba(255,255,255,.22)";
          for (const f of [0, 0.5, 1]) ctx.fillRect(m.x + 6 + bw * 2 + 8, top + hh * (1 - f), 4, 1);
        }
        // Afficheur qui porte une nouvelle : liseré ambre qui respire
        const sr = rects.scr.get(s.slug);
        if (sr && s.dom && (s.dom.isNew || L.arrived.has(s.dom.id)) && !off) {
          const a = 0.18 + (still ? 0 : 0.1 * Math.sin(tt * 2 + i));
          ctx.save();
          ctx.shadowColor = hexA(AMBER, a * 2.4);
          ctx.shadowBlur = 18;
          ctx.strokeStyle = hexA(AMBER, a * 2.2);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(sr.x + 0.5, sr.y + 0.5, sr.w - 1, sr.h - 1, 10);
          ctx.stroke();
          ctx.restore();
        }
        const st = rects.st.get(s.slug);
        if (st && v.flash > 0.05) glow(st.x + st.w / 2, st.y + 4, 110, "#e8ecf3", 0.3 * v.flash);
      });

      // Signaux entrants et bus d'arrivée
      for (let i = sigs.length - 1; i >= 0; i--) {
        const p = sigs[i];
        p.t += dt / p.d;
        if (p.t >= 1) {
          sigs.splice(i, 1);
          const v = lvl(p.s);
          v.kick = Math.min(0.5, v.kick + 0.35);
          v.flash = 1;
          continue;
        }
        if (p.t < 0) continue;
        const e = eio(p.t);
        const x = lerp(p.x0, p.x1, e);
        const y = lerp(p.y0, p.y1, e) - Math.sin(e * Math.PI) * p.arc;
        p.tr.push([x, y]);
        if (p.tr.length > 14) p.tr.shift();
        ctx.strokeStyle = hexA(p.c, 0.5);
        ctx.lineWidth = 2;
        ctx.beginPath();
        p.tr.forEach(([a, b], j) => (j ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
        ctx.stroke();
        glow(x, y, 16, p.c, 0.9);
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, 7);
        ctx.fill();
      }
      bus = lerp(bus, sigs.length ? 1 : 0, 1 - Math.exp(-dt * 4));
      if (bus > 0.02 && !L.phone) {
        const ss = L.strips.map((s) => rects.st.get(s.slug)).filter((r): r is Rect => !!r);
        if (ss.length) {
          const x0 = ss[0].x;
          const x1 = ss[ss.length - 1].x + ss[ss.length - 1].w;
          const y = ss[0].y - 6;
          const u = (tt * 0.8) % 1;
          const g = ctx.createLinearGradient(x0, 0, x1, 0);
          g.addColorStop(0, "rgba(232,236,243,0)");
          g.addColorStop(clamp(u - 0.15, 0, 1), `rgba(232,236,243,${0.15 * bus})`);
          g.addColorStop(u, `rgba(255,255,255,${0.85 * bus})`);
          g.addColorStop(clamp(u + 0.15, 0, 1), `rgba(232,236,243,${0.15 * bus})`);
          g.addColorStop(1, "rgba(232,236,243,0)");
          ctx.fillStyle = g;
          ctx.fillRect(x0, y - 1, x1 - x0, 2);
        }
      }

      // Forme d'onde des 7 jours, empilée par thème ; la fenêtre des afficheurs est éclairée
      const wv = rects.wav;
      if (wv && wv.w > 10) {
        const bw = wv.w / NB;
        let mxb = 1;
        for (let b = 0; b < NB; b++) mxb = Math.max(mxb, L.buckets.reduce((s, a) => s + a[b], 0));
        const lit = (b: number) => b * STEP + STEP > L.ph && b * STEP < L.ph + WIN;
        const xl = wv.x + wv.w * (1 - (L.ph + WIN) / SPAN);
        const xr = wv.x + wv.w * (1 - L.ph / SPAN);
        ctx.fillStyle = "rgba(232,236,243,.05)";
        ctx.fillRect(xl, wv.y - 2, xr - xl, wv.h + 4);
        for (let b = 0; b < NB; b++) {
          const x = wv.x + wv.w - (b + 1) * bw;
          let y = wv.y + wv.h;
          const on = lit(b);
          L.buckets.forEach((a, i) => {
            const v = (a[b] / mxb) * (wv.h - 4);
            if (!v) return;
            ctx.fillStyle = hexA(L.strips[i]?.color ?? "#8e97a8", L.muted.includes(L.strips[i]?.slug ?? "") ? 0.12 : on ? 0.92 : 0.3);
            ctx.fillRect(x + 0.5, y - v, Math.max(1, bw - 1.5), v);
            y -= v;
          });
          if (on && y < wv.y + wv.h) {
            ctx.fillStyle = "rgba(255,255,255,.35)";
            ctx.fillRect(x + 0.5, y, Math.max(1, bw - 1.5), 1);
          }
        }
        ctx.font = `500 ${L.phone ? 9.5 : 10}px Inter, sans-serif`;
        ctx.textBaseline = "top";
        ctx.textAlign = "left";
        for (const tk of L.ticks) {
          const x = wv.x + wv.w * (1 - tk.h / SPAN);
          if (x < wv.x) continue;
          ctx.fillStyle = "rgba(255,255,255,.13)";
          ctx.fillRect(x, wv.y - 4, 1, wv.h + 8);
          const label = L.phone || tk.count === null ? tk.label : `${tk.label} · ${tk.count.toLocaleString("fr-FR")}`;
          const w = ctx.measureText(label).width;
          const room = wv.w * (Math.min(24, tk.h) / SPAN);
          if (w + 8 < room || (tk.h >= 24 && w + 8 < wv.w * (24 / SPAN))) {
            ctx.fillStyle = "rgba(142,151,168,.9)";
            ctx.fillText(label, x + 4, wv.y + wv.h + 6);
          }
        }
        // Tête de lecture
        ctx.fillStyle = "#e8ecf3";
        ctx.shadowColor = "rgba(232,236,243,.8)";
        ctx.shadowBlur = 8;
        ctx.fillRect(Math.round(xr) - 1, wv.y - 6, 2, wv.h + 24);
        ctx.shadowBlur = 0;
      }

      // Oscilloscope du maître : la somme des pistes
      if (octx && oW > 0) {
        octx.clearRect(0, 0, oW, oH);
        octx.strokeStyle = "rgba(255,255,255,.06)";
        octx.lineWidth = 1;
        for (let i = 1; i < 4; i++) {
          octx.beginPath();
          octx.moveTo(0, (oH * i) / 4);
          octx.lineTo(oW, (oH * i) / 4);
          octx.stroke();
        }
        const ts = still ? 0 : tt;
        let energy = 0;
        L.strips.forEach((s, j) => {
          const l = lvl(s.slug).l;
          energy += l / Math.max(1, L.strips.length);
          octx.strokeStyle = hexA(s.color, 0.7);
          octx.lineWidth = 1.2;
          octx.beginPath();
          for (let x = 0; x <= oW; x += 3) {
            const y = oH / 2 + Math.sin(x * (0.035 + j * 0.006) + ts * (1.4 + j * 0.3) + j) * oH * 0.34 * l * (0.6 + 0.4 * Math.sin(x * 0.01 + ts));
            if (x) octx.lineTo(x, y);
            else octx.moveTo(x, y);
          }
          octx.stroke();
        });
        octx.save();
        octx.shadowColor = "rgba(255,255,255,.7)";
        octx.shadowBlur = 8;
        octx.strokeStyle = `rgba(244,241,234,${0.5 + energy * 0.5})`;
        octx.lineWidth = 1.5;
        octx.beginPath();
        for (let x = 0; x <= oW; x += 2) {
          const y = oH / 2 + Math.sin(x * 0.05 + ts * 3) * oH * 0.3 * energy * Math.sin((x / oW) * Math.PI);
          if (x) octx.lineTo(x, y);
          else octx.moveTo(x, y);
        }
        octx.stroke();
        octx.restore();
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
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // Gestes : tête de lecture et faders
  const phFromX = (x: number) => {
    const b = wav.current?.getBoundingClientRect();
    if (!b || !b.width) return;
    setPh(clamp(Math.round((1 - (x - b.left) / b.width) * SPAN), 0, PH_MAX));
  };
  const dragHead = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    phFromX(e.clientX);
    const mv = (ev: PointerEvent) => phFromX(ev.clientX);
    const up = () => {
      el.removeEventListener("pointermove", mv);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    if (c.section !== "ensemble") c.go("ensemble");
  };
  const headKey = (e: React.KeyboardEvent) => {
    const k: Record<string, number> = { ArrowLeft: STEP, ArrowDown: STEP, ArrowRight: -STEP, ArrowUp: -STEP, PageUp: 24, PageDown: -24 };
    if (e.key === "Home") setPh(0);
    else if (e.key === "End") setPh(PH_MAX);
    else if (k[e.key] !== undefined) setPh((p) => clamp(p + k[e.key], 0, PH_MAX));
    else return;
    e.preventDefault();
    if (c.section !== "ensemble") c.go("ensemble");
  };
  const setSeuil = (slug: string, v: number) => setThr((t) => ({ ...t, [slug]: clamp(Math.round(v), T_MIN, T_MAX) }));
  const dragFader = (slug: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.focus();
    el.setPointerCapture(e.pointerId);
    const at = (y: number) => {
      const b = el.getBoundingClientRect();
      setSeuil(slug, T_MAX - ((y - b.top - 8) / Math.max(1, b.height - 16)) * (T_MAX - T_MIN));
    };
    at(e.clientY);
    const mv = (ev: PointerEvent) => at(ev.clientY);
    const up = () => {
      el.removeEventListener("pointermove", mv);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const faderKey = (slug: string) => (e: React.KeyboardEvent) => {
    const k: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 };
    if (e.key === "Home") setSeuil(slug, T_MIN);
    else if (e.key === "End") setSeuil(slug, T_MAX);
    else if (k[e.key] !== undefined) setSeuil(slug, seuil(slug) + k[e.key]);
    else return;
    e.preventDefault();
  };
  const solo = (slug: string) => {
    if (c.section === "fil" && theme === slug) setTheme(null);
    else {
      setTheme(slug);
      if (c.section !== "fil") c.go("fil");
    }
    if (phone) setTimeout(() => pn.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 80);
  };
  const mute = (slug: string) => setMuted((m) => (m.includes(slug) ? m.filter((x) => x !== slug) : [...m, slug]));
  const pickMem = (id: number) => {
    setMem((m) => (m === id ? null : id));
    if (c.section !== "ensemble") c.go("ensemble");
    if (phone && mem !== id) setTimeout(() => pn.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 80);
  };

  const soloOn = c.section === "fil" ? theme : null;
  const freshN = d.news.filter(isFresh).length;
  const phAt = d.now - ph * H;
  const phText = ph === 0 ? "maintenant" : `${dayLabel(dayKey(phAt))}, ${hm(phAt)}`;
  const memHas = (slug: string) => !topic || d.news.some((n) => n.theme === slug && n.topicIds.includes(topic.id));
  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;

  // Panneau de droite
  const doms = strips
    .filter((s) => s.dom && !muted.includes(s.slug))
    .map((s) => s.dom!)
    .sort((a, b) => Number(isFresh(b)) - Number(isFresh(a)) || b.score - a.score);
  const behind = strips
    .filter((s) => !muted.includes(s.slug))
    .flatMap((s) => s.win.slice(1))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
  let cap: string;
  let h2: string;
  let intro: string;
  let body: React.ReactNode;
  if (c.section === "ensemble" && topic) {
    const items = d.news.filter((n) => n.topicIds.includes(topic.id)).sort((a, b) => b.firstAt - a.firstAt);
    cap = "Mémoire · sujet suivi";
    h2 = topic.name;
    intro = `${plural(topic.count, "news", "news")} cette semaine${topic.fresh ? `, dont ${plural(topic.fresh, "nouvelle")}` : ""}. Les pistes sans ce sujet s'effacent.`;
    body = <Feed items={items} c={c} empty="Pas de news chargée pour ce sujet cette semaine." />;
  } else if (c.section === "ensemble" && ph > 0) {
    const items = strips.filter((s) => !muted.includes(s.slug)).flatMap((s) => s.win).sort((a, b) => b.score - a.score);
    cap = "Tête de lecture";
    h2 = `Ce qui dominait le ${phText}`;
    intro = `Les 24 heures avant ce moment : ${plural(items.length, "news", "news")} sur les pistes, la plus haute note en tête.`;
    body = (
      <>
        <div className="lb-rg-acts">
          <button type="button" className="lb-btn sm" onClick={() => setPh(0)}>
            Revenir à maintenant
          </button>
          <button type="button" className="lb-btn sm ghost" onClick={() => c.go("archives")}>
            <History size={14} strokeWidth={SW} aria-hidden="true" />
            Archives jour par jour
          </button>
        </div>
        <Feed items={items.slice(0, 40)} c={c} empty="Silence sur toutes les pistes à ce moment." />
      </>
    );
  } else if (c.section === "ensemble") {
    cap = "Vue d'ensemble";
    h2 = "Ce que la console fait remonter, piste par piste";
    intro = "Chaque afficheur porte la plus haute note des dernières 24 heures sur sa piste.";
    body = (
      <>
        <div className="lb-kpis">
          <div>
            <b className={freshN ? "am" : ""}>{freshN}</b>
            <span>{freshN > 1 ? "nouvelles depuis ta visite" : "nouvelle depuis ta visite"}</span>
          </div>
          <div>
            <b>{d.weekTotal.toLocaleString("fr-FR")}</b>
            <span>news triées cette semaine</span>
          </div>
          <div>
            <b>{d.pending ?? "?"}</b>
            <span>en attente du tri</span>
          </div>
        </div>
        <p className="lb-cap lb-pad">Les afficheurs</p>
        <Feed items={doms} c={c} empty="Toutes les pistes sont muettes ou silencieuses." />
        {behind.length > 0 && (
          <>
            <p className="lb-cap lb-pad">Juste derrière</p>
            <Feed items={behind} c={c} />
          </>
        )}
      </>
    );
  } else {
    cap = c.section === "fil" && theme ? "Solo" : secLabel;
    h2 = c.section === "fil" && theme ? `Solo · ${d.themes.find((t) => t.slug === theme)?.name ?? "Autre"}` : secLabel;
    intro = c.section === "fil" ? "Le fil complet, du plus récent au plus ancien ; Solo isole une piste." : SECTION_INTRO[c.section];
    body = (
      <div className="lb-bleed">
        <SectionBody c={c} theme={theme} onTheme={c.section === "fil" ? setTheme : undefined} />
      </div>
    );
  }

  return (
    <div className={`lb-rg${soloOn ? " solo" : ""}`}>
      <div className="lb-rg-viz" ref={host}>
        <div className="lb-rg-hd lb-glass">
          <span className="ic" aria-hidden="true">
            <SlidersVertical size={18} strokeWidth={SW} />
          </span>
          <span>
            <b>Régie</b>
            <small>
              {plural(strips.length, "piste")} · {ph === 0 ? "dernières 24 h" : `24 h avant le ${phText}`}
              {freshN > 0 && <span className="am"> · {plural(freshN, "nouvelle")}</span>}
            </small>
          </span>
        </div>
        <div className="lb-rg-con">
          <div className="lb-rg-strips" role="group" aria-label="Pistes de la console, une par thème">
            {strips.map((s) => {
              const n = s.dom;
              const nw = !!n && isFresh(n);
              const off = muted.includes(s.slug);
              const dim = off || !memHas(s.slug) || (!!soloOn && soloOn !== s.slug);
              const v = seuil(s.slug);
              const reg = (k: "st" | "m" | "s") => (el: HTMLDivElement | HTMLButtonElement | null) => {
                const e = els.current.get(s.slug) ?? {};
                (e as Record<string, unknown>)[k] = el;
                els.current.set(s.slug, e);
              };
              return (
                <div key={s.slug} ref={reg("st")} className={`lb-rg-st${soloOn === s.slug ? " on" : ""}${dim ? " dim" : ""}`}>
                  <div className="lb-rg-sth" title={s.name}>
                    <span className={`lb-rg-led${s.fresh ? " nw" : ""}`} aria-hidden="true" />
                    <span className="lb-dot" style={{ background: s.color }} aria-hidden="true" />
                    <b>{s.short}</b>
                    <small className="tn">
                      {v > T_MIN ? `${s.win.length} sur ${s.all}` : s.all} / 24 h
                    </small>
                  </div>
                  <button
                    type="button"
                    ref={reg("s")}
                    className={`lb-rg-scr${nw ? " nw" : ""}`}
                    disabled={!n}
                    onClick={() => n && c.open(n.id)}
                    aria-label={n ? `Piste ${s.name} : ${n.title}` : `Piste ${s.name} : rien au-dessus du seuil`}
                  >
                    <span className="k">
                      <span className={nw ? "am" : ""}>{!n ? "Rien à ce moment" : nw ? "Nouveau" : ph > 0 ? "Dominait" : "En tête"}</span>
                      {n && <span className="tn">{n.score}</span>}
                    </span>
                    <span key={n?.id ?? "x"} className={`t${ready ? " flip" : ""}`}>
                      {n ? n.title : "Silence sur cette piste"}
                    </span>
                    {n && (
                      <span className="m">
                        <Flag n={n} />
                        <span className="src">{n.source ?? "Source"}</span>
                        <span>{ago(n.firstAt, d.now)}</span>
                      </span>
                    )}
                  </button>
                  <div className="lb-rg-mtr" ref={reg("m")}>
                    <button type="button" className="lb-rg-phsolo" aria-label={`Solo ${s.name} : dérouler le fil de la piste`} onClick={() => solo(s.slug)} />
                    {v > T_MIN && (
                      <span className="lb-rg-thv tn" aria-hidden="true">
                        {v}+
                      </span>
                    )}
                    <button
                      type="button"
                      className="lb-rg-fad"
                      role="slider"
                      aria-label={`Seuil de note de la piste ${s.name}`}
                      aria-valuemin={T_MIN}
                      aria-valuemax={T_MAX}
                      aria-valuenow={v}
                      aria-valuetext={v > T_MIN ? `Note ${v} et plus` : "Toutes les notes"}
                      title="Seuil : note minimale pour compter sur la piste"
                      onPointerDown={dragFader(s.slug)}
                      onKeyDown={faderKey(s.slug)}
                    >
                      <i style={{ top: `calc(8px + (100% - 16px) * ${(T_MAX - v) / (T_MAX - T_MIN)})` }} />
                    </button>
                  </div>
                  <div className="lb-rg-stf">
                    <button type="button" aria-pressed={soloOn === s.slug} onClick={() => solo(s.slug)} title={`Dérouler le fil de ${s.name}`}>
                      Solo
                    </button>
                    <button type="button" aria-pressed={off} onClick={() => mute(s.slug)} title={`Couper ${s.name} sur la console`}>
                      Muet
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="lb-rg-mst">
            <div className="lb-rg-clk">
              <span className="tn" ref={clk}>
                --:--:--
              </span>
              <small ref={nxt}>Collecte à :39 · tri à :59</small>
              <small>
                {d.lastScore ? `Dernier tri ${ago(d.lastScore, d.now)}` : "Dernier tri inconnu"}
                {d.pending !== null && d.pending > 0 ? ` · ${d.pending} en attente` : ""}
              </small>
            </div>
            <canvas className="lb-rg-osc" ref={osc} aria-hidden="true" />
            <p className="lb-cap">Mémoires · sujets suivis</p>
            <div className="lb-rg-mem" role="group" aria-label="Sujets suivis">
              {d.topics.length ? (
                [...d.topics]
                  .sort((a, b) => b.fresh - a.fresh || b.count - a.count)
                  .map((t) => (
                    <button key={t.id} type="button" aria-pressed={mem === t.id} onClick={() => pickMem(t.id)} title={`${t.name} : ${plural(t.count, "news", "news")} cette semaine`}>
                      <span className={`lb-rg-led${t.fresh ? " nw" : ""}`} aria-hidden="true" />
                      <span className="n">{t.name}</span>
                      <span className="c tn">{t.fresh ? `+${t.fresh}` : t.count}</span>
                    </button>
                  ))
              ) : (
                <span className="lb-rg-none">Aucun sujet suivi</span>
              )}
            </div>
          </div>
          <div className="lb-rg-trp">
            <p className="lb-cap">Tête de lecture · 7 jours</p>
            <span className="lb-rg-ph tn" aria-live="polite">
              {phText}
            </span>
            <div className="lb-rg-track">
              <div className="lb-rg-wav" ref={wav} onPointerDown={dragHead} aria-hidden="true" />
              <div className="lb-rg-aut">
                {marks.map(({ q, h, ch }) => (
                  <button key={q.id} type="button" className={`lb-rg-q${ch ? " ch" : ""}`} style={{ left: `${(1 - h / SPAN) * 100}%` }} aria-label={`Question : ${q.text}${ch ? " (a avancé depuis ta visite)" : ""}`} title={q.text} onClick={() => c.go("questions")}>
                    <i />
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="lb-rg-head"
                role="slider"
                style={{ left: `${(1 - ph / SPAN) * 100}%` }}
                aria-label="Tête de lecture : reculer pour voir ce qui dominait"
                aria-valuemin={0}
                aria-valuemax={PH_MAX}
                aria-valuenow={ph}
                aria-valuetext={ph === 0 ? "maintenant" : `il y a ${ph} h, ${phText}`}
                onPointerDown={dragHead}
                onKeyDown={headKey}
              />
            </div>
          </div>
        </div>
        <canvas className="lb-rg-cv" ref={cv} aria-hidden="true" />
      </div>
      <aside className="lb-rg-pn lb-glass" ref={pn} aria-label={c.section === "ensemble" ? "Vue d'ensemble" : secLabel}>
        <span className="lb-rg-grab" aria-hidden="true" />
        <header className="lb-rg-pn-h">
          <p className="lb-cap">{cap}</p>
          <h2>{h2}</h2>
          <p>{intro}</p>
          {c.section === "ensemble" && topic && (
            <button type="button" className="lb-btn sm ghost lb-rg-back" onClick={() => setMem(null)}>
              <ArrowLeft size={14} strokeWidth={SW} aria-hidden="true" />
              Toute la console
            </button>
          )}
        </header>
        <div className="lb-rg-pn-b">{body}</div>
      </aside>
    </div>
  );
}
