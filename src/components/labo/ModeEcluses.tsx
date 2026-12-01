"use client";
/**
 * Mode « Écluses » (maquette V32, 1/12/2026) : du signal au fait documenté. Un sas d'entrée (news en attente du
 * tri), puis trois bassins de plus en plus hauts : Signaux, Événements, Jalons, une ligne par thème. Chaque news
 * est un bateau, rangé selon le nombre de médias distincts qui la reprennent et son ampleur. Rien n'est simulé :
 * une porte ne s'ouvre que si une news change vraiment de bassin entre deux mises à jour de la page.
 */
import "./mode-ecluses.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Clock, MessageCircleQuestion, Pin, Waves } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { AMBER, Feed, Flag, SECTION_INTRO, SW, SectionBody, hexA, hm, plural, themeOf, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const H = 3600_000;
const BASINS = [
  { key: "sig", name: "Signaux", line: "une source ou peu" },
  { key: "evt", name: "Événements", line: "plusieurs médias" },
  { key: "jal", name: "Jalons", line: "ampleur majeure" },
] as const;
type Rules = { evt: number; jal: number };
const DEFAULT_RULES: Rules = { evt: 3, jal: 8 };
const RULES_STORE = "pv_labo_ecluses_regles";
/** Niveau d'eau de chaque bassin : une écluse monte d'un bassin à l'autre */
const LEVELS = [0.55, 0.72, 0.88];
const TINTS = ["110,160,200", "105,175,205", "120,195,215"];
const BOAT_H = 62;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Bassin d'une news : 0 signaux, 1 événements, 2 jalons */
const basinOf = (n: LaboNews, r: Rules) => (n.editors >= r.jal && n.magnitude === "majeure" ? 2 : n.editors >= r.evt ? 1 : 0);
const media = (k: number) => (k === 0 ? "sans média" : plural(k, "média"));

type Box = { x: number; y: number; w: number; h: number };
type Passage = { from: number; to: number; motif: string };

export function ModeEcluses({ c }: { c: Ctx }) {
  const { d } = c;
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [sub, setSub] = useState<number | null>(null);
  const [qSel, setQSel] = useState<number | null>(null);
  const [flt, setFlt] = useState<{ theme: string | null; basin: number | null }>({ theme: null, basin: null });
  const [phone, setPhone] = useState(false);
  const [cap, setCap] = useState(1);
  const [passages, setPassages] = useState<Map<number, Passage>>(() => new Map());
  const viz = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const lane0 = useRef<HTMLDivElement>(null);

  // Règles des portes mémorisées sur cet appareil
  useEffect(() => {
    try {
      const r = JSON.parse(localStorage.getItem(RULES_STORE) ?? "null") as Rules | null;
      if (r && r.evt >= 2 && r.evt <= 6 && r.jal >= 4 && r.jal <= 14) setRules(r);
    } catch {
      /* stockage indisponible : règles par défaut */
    }
  }, []);
  const saveRules = (r: Rules) => {
    setRules(r);
    try {
      localStorage.setItem(RULES_STORE, JSON.stringify(r));
    } catch {
      /* rien */
    }
  };

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // Combien de bateaux tiennent dans une ligne de bassin (bureau)
  useEffect(() => {
    const el = lane0.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCap(Math.max(1, Math.floor((el.clientHeight - 14) / BOAT_H))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone]);

  const isFresh = (n: LaboNews) => n.isNew || c.arrived.has(n.id);
  const known = useMemo(() => new Set(d.themes.map((t) => t.slug)), [d.themes]);
  const boats = useMemo(() => d.news.filter((n) => known.has(n.theme)), [d.news, known]);

  // Passages réels : une news qui monte de bassin entre deux lectures des données (nouvelles reprises)
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const prevBasin = useRef<Map<number, number> | null>(null);
  const gateKick = useRef<number[]>([]);
  useEffect(() => {
    const r = rulesRef.current;
    const now = new Map(d.news.map((n) => [n.id, basinOf(n, r)]));
    const prev = prevBasin.current;
    prevBasin.current = now;
    if (!prev) return;
    const found: [number, Passage][] = [];
    for (const n of d.news) {
      const a = prev.get(n.id);
      const b = now.get(n.id)!;
      if (a === undefined || b <= a) continue;
      found.push([n.id, { from: a, to: b, motif: b === 2 ? `Passage : ${media(n.editors)}, ampleur majeure` : `Passage : ${media(n.editors)} distincts` }]);
      for (let g = a + 1; g <= b; g++) gateKick.current.push(g);
    }
    if (found.length) setPassages((m) => new Map([...m, ...found]));
  }, [d.news]);
  // Changer une règle reclasse sans compter de passage
  useEffect(() => {
    prevBasin.current = new Map(d.news.map((n) => [n.id, basinOf(n, rules)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules]);

  const qActive = c.section === "questions" ? qSel : null;
  const qHits = useMemo(() => new Set(qActive !== null ? (d.questions.find((q) => q.id === qActive)?.hits ?? []) : []), [qActive, d.questions]);
  const focus = (n: LaboNews) => (sub !== null && n.topicIds.includes(sub)) || qHits.has(n.id);

  const lanes = useMemo(() => {
    const out = BASINS.map(() => new Map<string, LaboNews[]>());
    for (const n of boats) {
      const m = out[basinOf(n, rules)];
      (m.get(n.theme) ?? m.set(n.theme, []).get(n.theme)!).push(n);
    }
    // Un sujet ou une question choisis font remonter leurs bateaux en tête de ligne
    const rank = (n: LaboNews) => (focus(n) ? 4 : 0) + (passages.has(n.id) ? 2 : 0) + (n.isNew || c.arrived.has(n.id) ? 1 : 0);
    for (const m of out) for (const arr of m.values()) arr.sort((a, b) => rank(b) - rank(a) || b.priority - a.priority);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boats, rules, passages, c.arrived, sub, qHits]);
  const dimmed = (n: LaboNews) => (sub !== null && !n.topicIds.includes(sub)) || (qActive !== null && !qHits.has(n.id));

  // État lu par le canevas sans relancer la boucle
  const live = useRef({ sub, qActive, qHits, fresh: new Set<number>(), pass: new Set<number>(), color: new Map<number, string>(), boatTopics: new Map<number, number[]>(), pending: d.pending ?? 0, dirty: true });
  live.current = {
    ...live.current,
    sub,
    qActive,
    qHits,
    fresh: new Set(boats.filter(isFresh).map((n) => n.id)),
    pass: new Set(passages.keys()),
    color: new Map(boats.map((n) => [n.id, themeOf(d, n.theme).color])),
    boatTopics: new Map(boats.map((n) => [n.id, n.topicIds])),
    pending: d.pending ?? 0,
  };
  useEffect(() => {
    live.current.dirty = true;
  });

  // Gouttes : chaque news arrivée depuis l'ouverture tombe dans le sas, puis la porte d'entrée s'ouvre
  const drops = useRef<{ x: number; y: number; vy: number; t: number; c: string }[]>([]);
  const seenArrived = useRef<Set<number>>(new Set());
  const started = useRef(false);
  useEffect(() => {
    const fresh = [...c.arrived].filter((id) => !seenArrived.current.has(id));
    fresh.forEach((id) => seenArrived.current.add(id));
    const cols: string[] = fresh.map((id) => themeOf(d, d.news.find((n) => n.id === id)?.theme ?? "").color);
    // À l'ouverture : quelques gouttes neutres pour les news brutes qui attendent le tri
    if (!started.current) {
      started.current = true;
      for (let i = 0; i < Math.min(8, d.pending ?? 0); i++) cols.push("#b8c6d8");
    }
    cols.forEach((col, i) => {
      for (let j = 0; j < 3; j++) drops.current.push({ x: Math.random(), y: -10, vy: 80, t: -(i * 0.22 + j * 0.07), c: col });
    });
    if (fresh.length) gateKick.current.push(0);
  }, [c.arrived, d]);

  useEffect(() => {
    const canvas = cv.current;
    const host = viz.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let last = performance.now();
    const t0 = last;
    let W = 0;
    let Hh = 0;
    let P = false;
    let R: { sas: Box; bas: Box[]; gates: Box[]; boats: Map<number, Box>; pins: Map<number, Box>; qs: Map<number, Box> } | null = null;
    const gates = [0, 0, 0];
    const gT = [0, 0, 0];
    const gUntil = [0, 0, 0];
    const flows: { g: number; t: number; d: number }[] = [];
    const rings: { x: number; y: number; t: number; c: string }[] = [];
    let sasLv = 0;
    let lastMeasure = 0;

    const measure = () => {
      const vb = host.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      W = vb.width;
      Hh = vb.height;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(Hh * dpr)) {
        canvas.width = Math.max(1, Math.round(W * dpr));
        canvas.height = Math.max(1, Math.round(Hh * dpr));
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      P = W < 760;
      const rel = (e: Element): Box => {
        const b = e.getBoundingClientRect();
        return { x: b.left - vb.left, y: b.top - vb.top, w: b.width, h: b.height };
      };
      const sas = host.querySelector(".lb-ec-sas");
      if (!sas) return;
      const map = (sel: string, attr: string) => {
        const m = new Map<number, Box>();
        host.querySelectorAll<HTMLElement>(sel).forEach((e) => m.set(Number(e.dataset[attr]), rel(e)));
        return m;
      };
      R = {
        sas: rel(sas),
        bas: [...host.querySelectorAll(".lb-ec-bas")].map(rel),
        gates: [...host.querySelectorAll<HTMLElement>(".lb-ec-gate")].sort((a, b) => Number(a.dataset.g) - Number(b.dataset.g)).map(rel),
        boats: map(".lb-ec-bt[data-id]", "id"),
        pins: map(".lb-ec-pin[data-sub]", "sub"),
        qs: map(".lb-ec-qb[data-q]", "q"),
      };
    };
    const ro = new ResizeObserver(() => (live.current.dirty = true));
    ro.observe(host);

    const water = (r: Box, lvl: number, tt: number, tint: string, rad: number | number[], still: boolean) => {
      const top = r.y + r.h * (1 - lvl);
      const surf = (x: number) => top + Math.sin(x * 0.03 + tt * 1.4) * 2.2 + Math.sin(x * 0.011 - tt) * 1.6;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, rad);
      ctx.clip();
      ctx.fillStyle = "rgba(255,255,255,.02)";
      ctx.fillRect(r.x, r.y, r.w, r.h);
      const g = ctx.createLinearGradient(0, top, 0, r.y + r.h);
      g.addColorStop(0, `rgba(${tint},.26)`);
      g.addColorStop(1, `rgba(${tint},.1)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y + r.h);
      for (let x = r.x; x <= r.x + r.w + 6; x += 6) ctx.lineTo(x, surf(x));
      ctx.lineTo(r.x + r.w, r.y + r.h);
      ctx.fill();
      if (!still) {
        ctx.strokeStyle = `rgba(${tint},.16)`;
        ctx.lineWidth = 1;
        for (let i = 0; i < 9; i++) {
          const y0 = top + 20 + (i * (r.h - (top - r.y))) / 9;
          ctx.beginPath();
          for (let x = r.x; x <= r.x + r.w; x += 8) {
            const y = y0 + Math.sin(x * 0.04 + tt * 0.9 + i * 1.7) * 4 + Math.sin(x * 0.017 + i - tt * 0.6) * 3;
            if (x === r.x) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      ctx.strokeStyle = "rgba(220,235,245,.35)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let x = r.x; x <= r.x + r.w; x += 6) {
        if (x === r.x) ctx.moveTo(x, surf(x));
        else ctx.lineTo(x, surf(x));
      }
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = "rgba(255,255,255,.1)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, rad);
      ctx.stroke();
      return top;
    };

    const draw = (now: number, dt: number) => {
      if (!R) return;
      const L = live.current;
      const still = rm.matches;
      const tt = still ? 0 : (now - t0) / 1000;
      ctx.clearRect(0, 0, W, Hh);
      const sasTarget = 0.18 + Math.min(1, L.pending / 60) * 0.7;
      sasLv = still ? sasTarget : lerp(sasLv, sasTarget, 1 - Math.exp(-dt * 2.5));
      const sasTop = water(R.sas, sasLv, tt, "150,175,200", P ? [16, 16, 0, 0] : [16, 0, 0, 16], still);
      R.bas.forEach((r, i) => water(r, LEVELS[i], tt + i, TINTS[i], P ? (i === 2 ? [0, 0, 16, 16] : 0) : i === 2 ? [0, 16, 16, 0] : 0, still));
      // Portes busquées : fermées, sauf pendant un vrai passage
      while (gateKick.current.length) {
        const g = gateKick.current.shift()!;
        if (g < 0 || g > 2) continue;
        gT[g] = 1;
        gUntil[g] = now + 1800;
        flows.push({ g, t: 0, d: 1.6 });
      }
      R.gates.forEach((g, i) => {
        if (gUntil[i] && now > gUntil[i]) {
          gT[i] = 0;
          gUntil[i] = 0;
        }
        gates[i] = still ? gT[i] : lerp(gates[i], gT[i], 1 - Math.exp(-dt * 4));
        ctx.save();
        ctx.beginPath();
        ctx.rect(g.x - 12, g.y, g.w + 24, g.h);
        ctx.clip();
        ctx.translate(g.x + g.w / 2, g.y + g.h / 2);
        if (P) ctx.rotate(Math.PI / 2);
        const len = P ? g.w : g.h;
        const op = gates[i];
        const half = len / 2;
        if (op > 0.05) {
          const gg = ctx.createLinearGradient(0, -half * op, 0, half * op);
          gg.addColorStop(0, "rgba(240,188,112,0)");
          gg.addColorStop(0.5, `rgba(240,188,112,${0.5 * op})`);
          gg.addColorStop(1, "rgba(240,188,112,0)");
          ctx.fillStyle = gg;
          ctx.fillRect(-10, -half * op, 20, half * op * 2);
        }
        for (const sg of [-1, 1]) {
          ctx.save();
          ctx.translate(0, sg * op * half * 0.55);
          const y0 = sg < 0 ? -half + 4 : 0;
          const hh = half - 4;
          // Vantail légèrement busqué : la pointe vers l'amont
          ctx.rotate(sg * 0.025 * (1 - op));
          const gr = ctx.createLinearGradient(-4, 0, 4, 0);
          gr.addColorStop(0, "#5a6270");
          gr.addColorStop(0.5, "#aab2c0");
          gr.addColorStop(1, "#5a6270");
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.roundRect(-3.5, y0, 7, hh, 3);
          ctx.fill();
          ctx.fillStyle = op > 0.1 ? "rgba(240,188,112,.9)" : "rgba(30,34,40,.9)";
          for (let k = 1; k < 6; k++) ctx.fillRect(-3.5, y0 + (hh * k) / 6, 7, 1.2);
          ctx.restore();
        }
        ctx.restore();
      });
      // Filet d'eau à travers une porte ouverte
      for (let i = flows.length - 1; i >= 0; i--) {
        const f = flows[i];
        f.t += dt;
        const g = R.gates[f.g];
        if (f.t > f.d || !g) {
          flows.splice(i, 1);
          continue;
        }
        if (still) continue;
        for (let k = 0; k < 6; k++) {
          const u = (f.t * 0.8 + k / 6) % 1;
          const j = ((k * 37) % 10) / 10;
          const x = P ? g.x + j * g.w : g.x - 20 + u * (g.w + 40);
          const y = P ? g.y - 20 + u * (g.h + 40) : g.y + g.h * (0.3 + j * 0.4);
          ctx.fillStyle = `rgba(200,225,240,${0.5 * (1 - u)})`;
          ctx.beginPath();
          ctx.arc(x, y, 1.6, 0, 7);
          ctx.fill();
        }
      }
      // Gouttes de la collecte, puis ronds dans l'eau du sas
      const ds = drops.current;
      for (let i = ds.length - 1; i >= 0; i--) {
        const dr = ds[i];
        if (still) {
          ds.splice(i, 1);
          continue;
        }
        dr.t += dt;
        if (dr.t < 0) continue;
        const r = R.sas;
        const x = r.x + 12 + dr.x * Math.max(1, r.w - 24);
        if (dr.y < 0) dr.y = r.y - 10;
        dr.vy += 1200 * dt;
        dr.y += dr.vy * dt;
        if (dr.y > sasTop) {
          ds.splice(i, 1);
          rings.push({ x, y: sasTop, t: 0, c: dr.c });
          continue;
        }
        ctx.fillStyle = hexA(dr.c, 0.9);
        ctx.beginPath();
        ctx.ellipse(x, dr.y, 2, 5, 0, 0, 7);
        ctx.fill();
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const g = rings[i];
        g.t += dt;
        if (g.t > 1) {
          rings.splice(i, 1);
          continue;
        }
        const rr = 4 + g.t * 26;
        ctx.strokeStyle = hexA(g.c, 0.7 * (1 - g.t));
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(g.x, g.y, rr, rr * 0.3, 0, 0, 7);
        ctx.stroke();
      }
      // Amarres : du sujet suivi (rive du haut) à ses bateaux
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.2;
      if (L.sub !== null && R.pins.has(L.sub)) {
        const p = R.pins.get(L.sub)!;
        ctx.strokeStyle = "rgba(240,188,112,.5)";
        R.boats.forEach((b, id) => {
          if (!L.boatTopics.get(id)?.includes(L.sub!)) return;
          ctx.beginPath();
          ctx.moveTo(p.x + p.w / 2, p.y + p.h);
          ctx.bezierCurveTo(p.x + p.w / 2, p.y + 80, b.x + b.w / 2, b.y - 60, b.x + b.w / 2, b.y);
          ctx.stroke();
        });
      }
      // Balise : de la question (rive du bas) aux news qu'elle cite
      if (L.qActive !== null && R.qs.has(L.qActive)) {
        const p = R.qs.get(L.qActive)!;
        ctx.strokeStyle = "rgba(240,188,112,.5)";
        R.boats.forEach((b, id) => {
          if (!L.qHits.has(id)) return;
          ctx.beginPath();
          ctx.moveTo(p.x + p.w / 2, p.y);
          ctx.bezierCurveTo(p.x + p.w / 2, p.y - 80, b.x + b.w / 2, b.y + b.h + 60, b.x + b.w / 2, b.y + b.h);
          ctx.stroke();
        });
      }
      ctx.setLineDash([]);
      // Sillage ambre des bateaux neufs et de ceux qui viennent de passer une porte
      R.boats.forEach((b, id) => {
        const pass = L.pass.has(id);
        if (!pass && !L.fresh.has(id)) return;
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, b.w * 0.7);
        g.addColorStop(0, hexA(AMBER, (pass ? 0.16 : 0.1) + (still ? 0 : 0.05 * Math.sin(tt * 2 + id))));
        g.addColorStop(1, hexA(AMBER, 0));
        ctx.fillStyle = g;
        ctx.fillRect(b.x - b.w * 0.3, b.y - b.h, b.w * 1.6, b.h * 3);
      });
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const L = live.current;
      // Les bateaux bougent peu : mesure après un rendu, un redimensionnement, ou toutes les secondes
      if (L.dirty || now - lastMeasure > 1000) {
        measure();
        lastMeasure = now;
        L.dirty = false;
      } else if (rm.matches && !drops.current.length && !flows.length && gT.every((g) => !g)) return;
      draw(now, dt);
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

  const pickSub = (id: number) => {
    const next = sub === id ? null : id;
    setSub(next);
    if (next !== null && c.section !== "sujets" && c.section !== "ensemble") c.go("sujets");
  };
  const pickQ = (id: number) => {
    setQSel(qActive === id ? null : id);
    if (c.section !== "questions") c.go("questions");
  };
  const more = (theme: string, basin: number) => {
    setFlt({ theme, basin });
    c.go("fil");
  };

  // Clavier : flèches haut et bas dans un bassin, gauche et droite d'un bassin à l'autre sur la même ligne
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = document.activeElement as HTMLElement | null;
    if (!el?.dataset.bx || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const bx = Number(el.dataset.bx);
    const ln = el.dataset.ln!;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-bx]")];
    let to: HTMLElement | undefined;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const col = all.filter((x) => x.dataset.bx === String(bx));
      to = col[col.indexOf(el) + (e.key === "ArrowDown" ? 1 : -1)];
    } else {
      const step = e.key === "ArrowRight" ? 1 : -1;
      for (let b = bx + step; b >= 0 && b <= 2 && !to; b += step) to = all.find((x) => x.dataset.bx === String(b) && x.dataset.ln === ln) ?? undefined;
    }
    if (to) {
      e.preventDefault();
      to.focus();
    }
  };

  const fresh = boats.filter(isFresh).length;
  const counts = lanes.map((m) => [...m.values()].reduce((a, b) => a + b.length, 0));
  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;
  const lim = phone ? 1 : cap;
  const subT = sub !== null ? d.topics.find((t) => t.id === sub) : undefined;
  const nextTri = (() => {
    const m = new Date(d.now).getUTCMinutes();
    return m < 59 ? "vers :59" : "en cours";
  })();

  const boat = (n: LaboNews, bx: number) => {
    const t = themeOf(d, n.theme);
    const p = passages.get(n.id);
    const fr = isFresh(n);
    return (
      <button
        key={n.id}
        type="button"
        className={`lb-ec-bt${fr ? " nw" : ""}${p ? " pass" : ""}${dimmed(n) ? " dim" : ""}${c.reading === n.id ? " on" : ""}`}
        style={{ "--c": t.color } as React.CSSProperties}
        data-id={n.id}
        data-bx={bx}
        data-ln={n.theme}
        onClick={() => c.open(n.id)}
      >
        <span className="t">{n.title}</span>
        <span className="m">
          {fr && <span className="lb-ec-sr">Nouveau, </span>}
          <Flag n={n} />
          <span className="s">{n.source ?? "Source"}</span>
          <span>· {media(n.editors)}</span>
          <span className="tn sc">· {n.score}</span>
        </span>
        {p && <span className="mo">{p.motif}</span>}
      </button>
    );
  };

  const filItems = boats
    .filter((n) => (!flt.theme || n.theme === flt.theme) && (flt.basin === null || basinOf(n, rules) === flt.basin))
    .sort((a, b) => b.firstAt - a.firstAt);

  const panel = () => {
    if (c.section === "ensemble" && !subT) {
      const arrivals = boats
        .filter((n) => passages.has(n.id) || isFresh(n))
        .sort((a, b) => Number(passages.has(b.id)) - Number(passages.has(a.id)) || b.priority - a.priority)
        .slice(0, 5);
      const first = boats
        .filter((n) => d.now - n.firstAt < 30 * H)
        .sort((a, b) => b.priority - a.priority)
        .slice(0, 4);
      return (
        <>
          <div className="lb-kpis">
            <div>
              <b className={fresh ? "am" : ""}>{fresh}</b>
              <span>{d.knownVisit ? "depuis ta visite" : "sur 24 h"}</span>
            </div>
            <div>
              <b>{d.weekTotal.toLocaleString("fr-FR")}</b>
              <span>news cette semaine</span>
            </div>
            <div>
              <b>{d.pending ?? "?"}</b>
              <span>{d.pending === null ? "attente inconnue" : "dans le sas"}</span>
            </div>
          </div>
          <p className="lb-cap lb-pad">Bassins</p>
          <div className="lb-kpis">
            {BASINS.map((b, i) => (
              <div key={b.key}>
                <b>{counts[i]}</b>
                <span>{b.name.toLowerCase()}</span>
              </div>
            ))}
          </div>
          <p className="lb-cap lb-pad">{passages.size ? "Passages et arrivées" : "Arrivées récentes"}</p>
          <div className="lb-bleed">
            <Feed items={arrivals} c={c} empty="Rien de neuf depuis ta visite : les portes restent fermées." />
          </div>
          <p className="lb-cap lb-pad">À lire d&apos;abord</p>
          <div className="lb-bleed">
            <Feed items={first} c={c} />
          </div>
          <p className="lb-hint">
            Une news devient un événement à partir de {media(rules.evt)} distincts, un jalon à partir de {media(rules.jal)} avec une ampleur majeure. Un passage dit la
            maturité d&apos;un fait, pas sa véracité.
          </p>
        </>
      );
    }
    if (subT && (c.section === "ensemble" || c.section === "sujets"))
      return (
        <>
          <button type="button" className="lb-btn sm ghost" onClick={() => setSub(null)}>
            <ArrowLeft size={14} strokeWidth={SW} aria-hidden="true" />
            {c.section === "sujets" ? "Tous les sujets" : "Vue d'ensemble"}
          </button>
          <Feed items={boats.filter((n) => n.topicIds.includes(subT.id)).sort((a, b) => b.firstAt - a.firstAt)} c={c} empty="Pas de news chargée pour ce sujet cette semaine." />
        </>
      );
    if (c.section === "fil")
      return (
        <>
          <div className="lb-ec-seg" role="group" aria-label="Bassin">
            <button type="button" aria-pressed={flt.basin === null} onClick={() => setFlt((f) => ({ ...f, basin: null }))}>
              Tous
            </button>
            {BASINS.map((b, i) => (
              <button key={b.key} type="button" aria-pressed={flt.basin === i} onClick={() => setFlt((f) => ({ ...f, basin: i }))}>
                {b.name}
              </button>
            ))}
          </div>
          <div className="lb-chips" role="group" aria-label="Thème">
            <button type="button" className="lb-btn sm" aria-pressed={!flt.theme} onClick={() => setFlt((f) => ({ ...f, theme: null }))}>
              Tous
            </button>
            {d.themes.map((t) => (
              <button key={t.slug} type="button" className="lb-btn sm" aria-pressed={flt.theme === t.slug} onClick={() => setFlt((f) => ({ ...f, theme: t.slug }))}>
                <span className="lb-dot" style={{ background: t.color }} aria-hidden="true" />
                {t.name}
              </button>
            ))}
          </div>
          <div className="lb-bleed">
            <Feed items={filItems} c={c} empty="Aucune news dans ce bassin pour ce thème." />
          </div>
        </>
      );
    if (c.section === "reglages")
      return (
        <>
          <div className="lb-ec-rules">
            <p className="lb-cap">Règles des portes, sur cet appareil</p>
            <label>
              <span>
                Porte des événements <b className="tn">{media(rules.evt)}</b>
              </span>
              <input type="range" min={2} max={6} value={rules.evt} onChange={(e) => saveRules({ ...rules, evt: Number(e.target.value) })} />
              <small>Médias distincts pour qu&apos;un signal devienne un événement.</small>
            </label>
            <label>
              <span>
                Porte des jalons <b className="tn">{media(rules.jal)}</b>
              </span>
              <input type="range" min={4} max={14} value={rules.jal} onChange={(e) => saveRules({ ...rules, jal: Number(e.target.value) })} />
              <small>Il faut aussi une ampleur majeure. Maturité ne veut pas dire véracité.</small>
            </label>
          </div>
          <SectionBody c={c} />
        </>
      );
    return <SectionBody c={c} />;
  };

  const title =
    c.section === "ensemble" && !subT
      ? "Vue d'ensemble"
      : subT && (c.section === "ensemble" || c.section === "sujets")
        ? subT.name
        : c.section === "fil"
          ? "Le quai"
          : secLabel;
  const intro =
    c.section === "ensemble" && !subT
      ? `Le quai : ce qui vient d'arriver, puis le plus important${d.lastScore ? ` · dernier tri ${hm(d.lastScore)}` : ""}`
      : subT && (c.section === "ensemble" || c.section === "sujets")
        ? `Amarré sur la rive : ${plural(subT.count, "news", "news")} cette semaine`
        : c.section === "fil"
          ? "Le fil longe les bassins, du plus récent au plus ancien."
          : c.section === "reglages"
            ? "Les règles des portes, puis le mode d'accueil et quelques repères."
            : SECTION_INTRO[c.section];

  return (
    <div className="lb-ec">
      <div className="lb-ec-viz" ref={viz}>
        <canvas ref={cv} aria-hidden="true" />
        <div className="lb-ec-can" onKeyDown={onKey} style={{ "--n": Math.max(1, d.themes.length) } as React.CSSProperties}>
          <div className="lb-ec-bank" role="group" aria-label="Rive des sujets suivis">
            <span className="lb-cap">
              <Pin size={13} strokeWidth={SW} aria-hidden="true" />
              Rive · suivis
            </span>
            {d.topics.length === 0 && <span className="lb-ec-none">Aucun sujet suivi</span>}
            {d.topics.map((t) => (
              <button key={t.id} type="button" className="lb-ec-pin" data-sub={t.id} aria-pressed={sub === t.id} onClick={() => pickSub(t.id)}>
                {t.name}
                {t.fresh > 0 && <span className="am tn">{t.fresh}</span>}
              </button>
            ))}
          </div>
          <div className="lb-ec-lanes" aria-hidden="true">
            <div />
            {d.themes.map((t) => (
              <div key={t.slug}>
                <span className="lb-dot" style={{ background: t.color }} />
                <span>{t.name}</span>
              </div>
            ))}
          </div>
          <section className="lb-ec-sas" aria-label="Sas d'entrée">
            <div className="lb-ec-bh">
              <b>Sas</b>
              <small>collecte :39</small>
            </div>
            <div className="lb-ec-sas-b">
              <b className="tn">{d.pending ?? "?"}</b>
              <span>{d.pending === null ? "attente inconnue" : `${d.pending > 1 ? "news brutes" : "news brute"} en attente du tri`}</span>
              <small>
                <Clock size={12} strokeWidth={SW} aria-hidden="true" />
                tri {nextTri}
              </small>
              {d.lastCollect && <small>collecte {hm(d.lastCollect)}</small>}
            </div>
          </section>
          {BASINS.map((b, i) => (
            <div key={b.key} className="lb-ec-pair">
              <div className="lb-ec-gate" data-g={i} aria-hidden="true" />
              <section className="lb-ec-bas" aria-label={`Bassin ${b.name}`}>
                <div className="lb-ec-bh">
                  <b>{b.name}</b>
                  <small>{b.line}</small>
                  <span className="lv tn">{counts[i]}</span>
                </div>
                {d.themes.map((t, ti) => {
                  const arr = lanes[i].get(t.slug) ?? [];
                  return (
                    <div key={t.slug} className={`lb-ec-ln${arr.length ? "" : " empty"}`} data-l={t.name} ref={i === 0 && ti === 0 ? lane0 : undefined}>
                      {arr.slice(0, lim).map((n) => boat(n, i))}
                      {arr.length > lim && (
                        <button type="button" className="lb-ec-more" onClick={() => more(t.slug, i)}>
                          + {arr.length - lim} dans ce bassin
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            </div>
          ))}
          <div className="lb-ec-qbank" role="group" aria-label="Balises des questions">
            <span className="lb-cap">
              <MessageCircleQuestion size={13} strokeWidth={SW} aria-hidden="true" />
              Balises · questions
            </span>
            {d.questions.length === 0 && <span className="lb-ec-none">Aucune question suivie</span>}
            {d.questions.map((q) => (
              <button
                key={q.id}
                type="button"
                className={`lb-ec-qb${q.progressAt && q.progressAt > d.since ? " ch" : ""}`}
                data-q={q.id}
                aria-pressed={qActive === q.id}
                title={q.summary ?? q.text}
                onClick={() => pickQ(q.id)}
              >
                <span>{q.text}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <aside className="lb-ec-pn lb-glass" aria-label={title}>
        <header>
          <h2>
            <Waves size={17} strokeWidth={SW} aria-hidden="true" />
            {title}
          </h2>
          <p>{intro}</p>
        </header>
        <div className="lb-ec-pn-b">{panel()}</div>
      </aside>
    </div>
  );
}
