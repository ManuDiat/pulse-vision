"use client";
/**
 * Mode « Métier » (maquette V36, 1/12/2026) : la semaine tissée sur un métier à tisser. Les thèmes en trame
 * (fils horizontaux), les sujets suivis en chaîne (fils verticaux, presque tous des acteurs : Anthropic,
 * OpenAI, Google…), plus une chaîne « Hors suivis » pour le reste. Chaque nœud compte les news à son
 * croisement. En bas, la lisière : une maille par news, à son heure, à la hauteur de sa note. La navette
 * court au repos et porte les nouveautés depuis la bobine (les news en attente du tri) jusqu'à leur nœud.
 */
import "./mode-metier.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Grid3x3, Pin, Shapes, User } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { AMBER, Row, SECTION_INTRO, SW, SectionBody, ago, hexA, plural, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const DAY = 86_400_000;
const OTHER = "x";
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Chaîne : un sujet suivi, ou « Hors suivis » (key = OTHER) */
type Warp = { key: string; id: number | null; name: string; short: string };
/** Trame : un thème */
type Weft = { slug: string; name: string; color: string };
type Knot = { k: string; j: number; i: number; its: LaboNews[]; nw: boolean };
type Geo = { W: number; H: number; ph: boolean; lw: number; x0: number; x1: number; y0: number; y1: number; ly0: number; ly1: number; cw: number; rh: number; bx: number; by: number };
type Seg = { u0: number; u1: number; label: string; n: number };
type Stitch = { n: LaboNews; u: number; h: number };
type Flight = { id: number; j: number; i: number; t: number; d: number; c: string };

const kOf = (w: string, s: string) => `${w}|${s}`;

function geoOf(W: number, H: number, ph: boolean, nJ: number, nI: number): Geo {
  let g: Omit<Geo, "cw" | "rh">;
  if (ph) g = { W, H, ph, lw: 0, x0: 40, x1: W - 40, y0: 186, y1: H - 126, ly0: H - 84, ly1: H - 40, bx: W - 36, by: 30 };
  else {
    const pw = W > 1100 ? 430 : 370;
    const lw = W < 1200 ? 168 : 200;
    g = { W, H, ph, lw, x0: lw + 44, x1: W - pw - 18 - (W < 1200 ? 64 : 84), y0: 172, y1: H - 182, ly0: H - 116, ly1: H - 60, bx: 0, by: 0 };
    g.bx = g.x1 + (W < 1200 ? 34 : 52);
    g.by = (g.ly0 + g.ly1) / 2 - 6;
  }
  return { ...g, cw: (g.x1 - g.x0) / Math.max(1, nJ - 1), rh: (g.y1 - g.y0) / Math.max(1, nI - 1) };
}

const dubaiDay = (ms: number) => new Date(ms).toLocaleDateString("sv-SE", { timeZone: "Asia/Dubai" });
function dayHead(ms: number, now: number) {
  const k = dubaiDay(ms);
  if (k === dubaiDay(now)) return "Aujourd'hui";
  if (k === dubaiDay(now - DAY)) return "Hier";
  return new Date(ms).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "short" });
}

/** Nom court d'un sujet pour le téléphone et les nœuds serrés */
function shortOf(name: string) {
  return name.replace(/[()]/g, "").replace(/\s+/g, " ").trim();
}

/** La chronologie d'un nœud ou d'un fil, par jour */
function Chrono({ items, c }: { items: LaboNews[]; c: Ctx }) {
  if (!items.length) return <p className="lb-empty">Aucune news ici cette semaine.</p>;
  let last = "";
  return (
    <div className="lb-mt-chrono">
      {items.map((n) => {
        const h = dayHead(n.firstAt, c.d.now);
        const head = h !== last;
        last = h;
        return (
          <div key={n.id}>
            {head && <p className="d">{h}</p>}
            <div className="fr">
              <Row n={n} c={c} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ModeMetier({ c }: { c: Ctx }) {
  const { d } = c;
  const [sel, setSel] = useState<string | null>(null);
  const [theme, setTheme] = useState<string | null>(null);
  const [phone, setPhone] = useState(false);
  const [box, setBox] = useState({ W: 0, H: 0 });
  const [lis, setLis] = useState(-1);
  const loom = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const pn = useRef<HTMLElement>(null);
  const isFresh = (n: LaboNews) => n.isNew || c.arrived.has(n.id);

  // Chaîne : sujets suivis du plus fourni au moins fourni, puis « Hors suivis » ; trame : les thèmes
  const warps = useMemo<Warp[]>(() => {
    const cnt = new Map<number, number>();
    for (const n of d.news) for (const t of n.topicIds) cnt.set(t, (cnt.get(t) ?? 0) + 1);
    const tops = [...d.topics].sort((a, b) => (cnt.get(b.id) ?? 0) - (cnt.get(a.id) ?? 0) || a.name.localeCompare(b.name, "fr"));
    return [...tops.map((t) => ({ key: String(t.id), id: t.id, name: t.name, short: shortOf(t.name) })), { key: OTHER, id: null, name: "Hors suivis", short: "Hors suivis" }];
  }, [d.news, d.topics]);
  const wefts = useMemo<Weft[]>(() => {
    const w: Weft[] = d.themes.map((t) => ({ slug: t.slug, name: t.name, color: t.color }));
    if (d.news.some((n) => !d.themes.some((t) => t.slug === n.theme))) w.push({ slug: "autre", name: "Autre", color: "#8e97a8" });
    return w;
  }, [d.news, d.themes]);
  const known = useMemo(() => new Set(d.topics.map((t) => t.id)), [d.topics]);
  const warpsOf = (n: LaboNews) => {
    const ks = n.topicIds.filter((t) => known.has(t)).map(String);
    return ks.length ? ks : [OTHER];
  };
  const slugOf = (n: LaboNews) => (wefts.some((w) => w.slug === n.theme) ? n.theme : "autre");

  const knots = useMemo(() => {
    const m = new Map<string, Knot>();
    warps.forEach((w, j) => wefts.forEach((s, i) => m.set(kOf(w.key, s.slug), { k: kOf(w.key, s.slug), j, i, its: [], nw: false })));
    for (const n of d.news) {
      const s = wefts.some((w) => w.slug === n.theme) ? n.theme : "autre";
      const ks = n.topicIds.filter((t) => known.has(t)).map(String);
      for (const w of ks.length ? ks : [OTHER]) {
        const x = m.get(kOf(w, s));
        if (!x) continue;
        x.its.push(n);
        if (n.isNew || c.arrived.has(n.id)) x.nw = true;
      }
    }
    for (const x of m.values()) x.its.sort((a, b) => b.firstAt - a.firstAt);
    return m;
  }, [d.news, warps, wefts, known, c.arrived]);
  const live_ = [...knots.values()].filter((x) => x.its.length > 0);

  // Lisière : sept tranches de 24 h ; la largeur suit la racine du nombre de news, pour que la journée
  // pleine ne tasse pas les autres. Chaque maille à son heure dans sa tranche, à la hauteur de sa note.
  const lisiere = useMemo(() => {
    const counts = Array.from({ length: 7 }, (_, i) => d.news.filter((n) => n.firstAt >= d.now - (7 - i) * DAY && n.firstAt < d.now - (6 - i) * DAY).length);
    const wts = counts.map((n) => 0.7 + Math.sqrt(n));
    const tot = wts.reduce((a, b) => a + b, 0);
    let acc = 0;
    const segs: Seg[] = counts.map((n, i) => {
      const u0 = acc / tot;
      acc += wts[i];
      const mid = d.now - (6.5 - i) * DAY;
      const label = i === 6 ? "dernières 24 h" : new Date(mid).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "short" });
      return { u0, u1: acc / tot, label, n };
    });
    const st: Stitch[] = [];
    for (const n of d.news) {
      const i = clamp(Math.floor((n.firstAt - (d.now - 7 * DAY)) / DAY), 0, 6);
      const f = clamp((n.firstAt - (d.now - (7 - i) * DAY)) / DAY, 0, 1);
      const s = segs[i];
      st.push({ n, u: lerp(s.u0, s.u1, 0.04 + f * 0.92), h: clamp(0.18 + ((n.score - 30) / 70) * 0.82, 0.18, 1) });
    }
    st.sort((a, b) => a.u - b.u);
    return { segs, st };
  }, [d.news, d.now]);

  const g = useMemo(() => geoOf(box.W, box.H, phone, warps.length, wefts.length), [box, phone, warps.length, wefts.length]);
  const X = (j: number) => g.x0 + j * g.cw;
  const Y = (i: number) => g.y0 + i * g.rh;
  const rOf = (n: number) => Math.min(Math.min(g.cw, g.rh) * 0.36, (g.ph ? 3 : 5) + Math.sqrt(n) * (g.ph ? 2.4 : 3.8));

  // Motif des questions : les news citées, reliées dans l'ordre d'arrivée
  const motif = useMemo(() => {
    if (c.section !== "questions") return null;
    const ids = new Set(d.questions.flatMap((q) => q.hits));
    return d.news
      .filter((n) => ids.has(n.id))
      .sort((a, b) => a.firstAt - b.firstAt)
      .map((n) => kOf(warpsOf(n)[0], slugOf(n)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.section, d.questions, d.news, known, wefts]);

  const live = useRef({ g, warps, wefts, knots, sel, hl: null as Set<string> | null, motif, lis, st: lisiere.st, segs: lisiere.segs, d, reading: c.reading, arrived: c.arrived, hotKnot: null as string | null });
  const hl = useMemo(() => {
    if (c.section === "sujets") return new Set(warps.filter((w) => w.id !== null).map((w) => w.key));
    return null;
  }, [c.section, warps]);
  live.current = { ...live.current, g, warps, wefts, knots, sel, hl, motif, lis, st: lisiere.st, segs: lisiere.segs, d, reading: c.reading, arrived: c.arrived };

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // Échap : revenir du nœud ou du fil à tout le tissu (la lecture ouverte se ferme d'abord, dans LaboApp)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && live.current.reading === null && live.current.sel !== null) setSel(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Canvas : tissu, navette, lisière, bobine
  useEffect(() => {
    const canvas = cv.current;
    const host = loom.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0;
    let Hh = 0;
    let tex: HTMLCanvasElement | null = null;
    let texKey = "";
    const fit = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      W = r.width;
      Hh = r.height;
      setBox((b) => (Math.abs(b.W - W) < 0.5 && Math.abs(b.H - Hh) < 0.5 ? b : { W, H: Hh }));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);

    // Sergé précalculé hors écran (fines diagonales du tissu)
    const serge = (G: Geo) => {
      const key = `${Math.round(G.x1 - G.x0)}x${Math.round(G.y1 - G.y0)}`;
      if (key === texKey) return tex;
      texKey = key;
      const w2 = Math.max(1, Math.ceil(G.x1 - G.x0 + 48));
      const h2 = Math.max(1, Math.ceil(G.y1 - G.y0 + 48));
      tex = document.createElement("canvas");
      tex.width = w2;
      tex.height = h2;
      const c2 = tex.getContext("2d");
      if (c2) {
        c2.strokeStyle = "rgba(170,185,210,.045)";
        c2.lineWidth = 1;
        for (let i = -h2; i < w2; i += 5) {
          c2.beginPath();
          c2.moveTo(i, 0);
          c2.lineTo(i + h2 * 0.6, h2);
          c2.stroke();
        }
      }
      return tex;
    };

    const fresh = (n: LaboNews) => n.isNew || live.current.arrived.has(n.id);
    const pulse = new Map<string, number>();
    const flights: Flight[] = [];
    const sent = new Set<number>();
    let weave = rm.matches ? 1 : 0;
    const shut = { row: 0, x: -1, y: 0, dir: 1, tx: null as number | null, ty: null as number | null };
    let firstWave = true;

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
      const G = L.g;
      if (!G.W || G.x1 <= G.x0) return;
      const nJ = L.warps.length;
      const nI = L.wefts.length;
      const X = (j: number) => G.x0 + j * G.cw;
      const Y = (i: number) => G.y0 + i * G.rh;
      const [sk, sv] = L.sel ? [L.sel.slice(0, 1), L.sel.slice(2)] : ["", ""];
      const selA = sk === "a" ? sv : sk === "k" ? sv.split("|")[0] : null;
      const selS = sk === "s" ? sv : sk === "k" ? sv.split("|")[1] : null;
      const dimmed = !!L.sel || !!L.hl || !!L.motif?.length;
      const onA = (key: string) => selA === key || (!L.sel && !!L.hl?.has(key));

      // Arrivées : après le tissage, la navette porte les nouveautés (les douze plus récentes) depuis la bobine
      if (weave >= 1) {
        const pend = [...L.knots.values()].flatMap((x) => x.its.filter((n) => fresh(n) && !sent.has(n.id)).map((n) => ({ n, x })));
        pend.sort((a, b) => b.n.firstAt - a.n.firstAt);
        let wave = 0;
        for (const { n, x } of pend) {
          sent.add(n.id);
          if (still || (firstWave && wave >= 12)) continue;
          flights.push({ id: n.id, j: x.j, i: x.i, t: -wave * 0.55, d: 1.1, c: AMBER });
          wave++;
        }
        firstWave = false;
      }

      ctx.clearRect(0, 0, W, Hh);
      weave = Math.min(1, weave + dt * (still ? 99 : 0.7));
      const yCut = G.y0 - 36 + (G.y1 - G.y0 + 72) * ease(weave);
      const sg = serge(G);
      if (sg) ctx.drawImage(sg, G.x0 - 24, G.y0 - 24);
      // Ensouples (rouleaux haut et bas)
      for (const y of [G.y0 - 30, G.y1 + 30]) {
        const gr = ctx.createLinearGradient(0, y - 6, 0, y + 6);
        gr.addColorStop(0, "rgba(90,100,120,0)");
        gr.addColorStop(0.5, "rgba(150,162,186,.35)");
        gr.addColorStop(1, "rgba(90,100,120,0)");
        ctx.fillStyle = gr;
        ctx.fillRect(G.x0 - 24, y - 6, G.x1 - G.x0 + 48, 12);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, yCut);
      ctx.clip();
      const wy = (i: number, x: number) => Y(i) + (still ? 0 : Math.sin(x * 0.013 + t * 0.55 + i * 1.3) * 2.2);
      const wx = (j: number, y: number) => X(j) + (still ? 0 : Math.sin(y * 0.02 + t * 0.4 + j) * 1.2);
      // Fils fins du fond
      ctx.lineWidth = 1;
      for (let i = 0; i < (nI - 1) * 4; i++) {
        const y0 = G.y0 + ((i + 0.5) * G.rh) / 4;
        ctx.strokeStyle = `rgba(170,185,210,${dimmed ? 0.035 : 0.07})`;
        ctx.beginPath();
        for (let x = G.x0 - 24; x <= G.x1 + 24; x += 12) {
          const y = y0 + (still ? 0 : Math.sin(x * 0.013 + t * 0.55 + i * 0.4) * 1.6);
          if (x === G.x0 - 24) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      for (let j = 0; j < (nJ - 1) * 3; j++) {
        const x0 = G.x0 + ((j + 0.5) * G.cw) / 3;
        ctx.strokeStyle = `rgba(170,185,210,${dimmed ? 0.03 : 0.06})`;
        ctx.beginPath();
        ctx.moveTo(x0, G.y0 - 30);
        ctx.lineTo(x0, G.y1 + 30);
        ctx.stroke();
      }
      // Trame : un fil par thème, épaisseur selon son volume
      L.wefts.forEach((s, i) => {
        const on = selS === s.slug;
        let tot = 0;
        L.warps.forEach((w) => (tot += L.knots.get(kOf(w.key, s.slug))?.its.length ?? 0));
        ctx.beginPath();
        for (let x = G.x0 - 24; x <= G.x1 + 24; x += 6) {
          const y = wy(i, x);
          if (x === G.x0 - 24) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = hexA(s.color, dimmed ? (on ? 0.95 : 0.14) : 0.55);
        ctx.lineWidth = 1.2 + Math.min(4, Math.sqrt(tot) * 0.5);
        ctx.stroke();
        if (!still) {
          const u = (t * (0.05 + i * 0.007) + i * 0.37) % 1;
          const x = G.x0 + u * (G.x1 - G.x0);
          const y = wy(i, x);
          const gr = ctx.createRadialGradient(x, y, 0, x, y, 22);
          gr.addColorStop(0, hexA(s.color, 0.45));
          gr.addColorStop(1, hexA(s.color, 0));
          ctx.fillStyle = gr;
          ctx.fillRect(x - 22, y - 22, 44, 44);
        }
        // Repère de couleur à gauche sur le téléphone (les noms sont dans les pastilles)
        if (G.ph) {
          ctx.fillStyle = hexA(s.color, dimmed && !on ? 0.35 : 0.95);
          ctx.beginPath();
          ctx.arc(16, Y(i), 4, 0, 7);
          ctx.fill();
        }
      });
      // Chaîne : un fil par sujet suivi, dessus-dessous à chaque croisement
      L.warps.forEach((w, j) => {
        const on = onA(w.key);
        ctx.strokeStyle = dimmed ? (on ? "rgba(240,244,250,.95)" : "rgba(200,210,228,.12)") : w.id === null ? "rgba(200,210,228,.22)" : "rgba(200,210,228,.4)";
        ctx.lineWidth = on ? 2 : 1.3;
        if (w.id === null) ctx.setLineDash([3, 4]);
        let y = G.y0 - 30;
        ctx.beginPath();
        ctx.moveTo(wx(j, y), y);
        L.wefts.forEach((_, i) => {
          const yy = Y(i);
          if ((i + j) % 2 === 0) {
            ctx.lineTo(wx(j, yy - 5), yy - 5);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(wx(j, yy + 5), yy + 5);
          }
        });
        y = G.y1 + 30;
        ctx.lineTo(wx(j, y), y);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      // Nœuds
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const readingIds = L.reading;
      for (const x of L.knots.values()) {
        const n = x.its.length;
        if (!n) continue;
        const s = L.wefts[x.i];
        const w = L.warps[x.j];
        const px = wx(x.j, Y(x.i));
        const py = wy(x.i, px);
        const pl = Math.max(0, (pulse.get(x.k) ?? 0) - dt * 0.8);
        pulse.set(x.k, pl);
        const r = Math.min(Math.min(G.cw, G.rh) * 0.36, (G.ph ? 3 : 5) + Math.sqrt(n) * (G.ph ? 2.4 : 3.8)) + pl * 8;
        const hot = L.hotKnot === x.k;
        const fade = dimmed && !(onA(w.key) || selS === s.slug || (!L.sel && L.motif?.includes(x.k))) && !hot ? 0.25 : 1;
        const gr = ctx.createRadialGradient(px, py, 0, px, py, r * 2.6);
        gr.addColorStop(0, hexA(x.nw ? AMBER : s.color, 0.42 * fade));
        gr.addColorStop(1, hexA(s.color, 0));
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(px, py, r * 2.6, 0, 7);
        ctx.fill();
        ctx.fillStyle = hexA(s.color, 0.95 * fade);
        ctx.beginPath();
        ctx.arc(px, py, r, 0, 7);
        ctx.fill();
        // Nouveauté : un arc ambre en haut à droite (la couleur d'un thème peut être proche de l'ambre)
        if (x.nw) {
          ctx.strokeStyle = hexA(AMBER, fade);
          ctx.lineWidth = 2.2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.arc(px, py, r + 3.5, -Math.PI * 0.62, -Math.PI * 0.05);
          ctx.stroke();
          ctx.lineCap = "butt";
          ctx.fillStyle = hexA(AMBER, fade);
          ctx.beginPath();
          ctx.arc(px + (r + 3.5) * Math.cos(-Math.PI / 4), py + (r + 3.5) * Math.sin(-Math.PI / 4), 2.6, 0, 7);
          ctx.fill();
        }
        if (L.sel === "k:" + x.k || hot || (readingIds !== null && x.its.some((z) => z.id === readingIds))) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px, py, r + 6.5, 0, 7);
          ctx.stroke();
        }
        if (r > 8) {
          ctx.fillStyle = `rgba(15,17,22,${fade})`;
          ctx.font = `600 ${G.ph ? 9.5 : 11.5}px Inter, sans-serif`;
          ctx.fillText(String(n), px, py + 0.5);
        }
      }
      // Motif des questions : les pièces citées reliées en pointillés
      if (L.motif && L.motif.length) {
        const pts = L.motif.map((k) => {
          const x = L.knots.get(k);
          return x ? [X(x.j), Y(x.i)] : null;
        }).filter((p): p is number[] => !!p);
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = still ? 0 : -t * 16;
        ctx.strokeStyle = "rgba(245,247,252,.85)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        for (const [x, y] of pts) {
          ctx.beginPath();
          ctx.arc(x, y, G.ph ? 11 : 16, 0, 7);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
      // Ligne de tissage (à l'ouverture)
      if (weave < 1) {
        ctx.strokeStyle = "rgba(240,244,250,.7)";
        ctx.lineWidth = 2;
        ctx.shadowColor = "#fff";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(G.x0 - 24, yCut);
        ctx.lineTo(G.x1 + 24, yCut);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Lisière : une maille par news
      const lw = G.x1 - G.x0;
      const bh = G.ly1 - G.ly0;
      ctx.fillStyle = "rgba(170,185,210,.05)";
      ctx.fillRect(G.x0, G.ly0, lw, bh);
      ctx.strokeStyle = "rgba(170,185,210,.14)";
      ctx.lineWidth = 1;
      for (const s of L.segs) {
        if (s.u0 <= 0) continue;
        const x = Math.round(G.x0 + s.u0 * lw) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, G.ly0);
        ctx.lineTo(x, G.ly1);
        ctx.stroke();
      }
      const hotSt = L.lis >= 0 ? L.st[L.lis] : null;
      const sw = G.ph ? 1.5 : 2;
      for (const s of L.st) {
        const x = G.x0 + s.u * lw;
        const hh = s.h * (bh - 6);
        const nw = fresh(s.n);
        const sgl = selS ?? null;
        const off = (sgl && slugOfN(s.n, L.wefts) !== sgl) || (selA && !warpsOfN(s.n, L.warps).includes(selA)) || (!L.sel && L.hl && !s.n.topicIds.length);
        const col = nw ? AMBER : L.wefts.find((w) => w.slug === s.n.theme)?.color ?? "#8e97a8";
        ctx.fillStyle = hexA(col, off ? 0.18 : nw ? 0.95 : 0.7);
        ctx.fillRect(x - sw / 2, G.ly1 - hh, sw, hh);
      }
      if (hotSt) {
        const x = G.x0 + hotSt.u * lw;
        const hh = hotSt.h * (bh - 6);
        ctx.fillStyle = "#fff";
        ctx.fillRect(x - 1.5, G.ly1 - hh - 4, 3, hh + 4);
        ctx.beginPath();
        ctx.arc(x, G.ly1 - hh - 7, 3, 0, 7);
        ctx.fill();
      }

      // Bobine : les news collectées en attente du prochain tri
      const pend = L.d.pending;
      if (pend !== null) {
        ctx.strokeStyle = pend ? "rgba(220,228,240,.5)" : "rgba(220,228,240,.22)";
        ctx.lineWidth = 1;
        const turns = Math.min(pend, 8);
        ctx.beginPath();
        ctx.ellipse(G.bx, G.by, 6, 4, 0, 0, 7);
        ctx.stroke();
        for (let i = 1; i <= turns; i++) {
          ctx.beginPath();
          ctx.ellipse(G.bx, G.by, 6 + i * 1.6, 4 + i, 0, 0, 7);
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(220,228,240,.8)";
        ctx.font = `500 ${G.ph || G.W < 1200 ? 10 : 11}px Inter, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(pend ? `${pend} en bobine` : "bobine vide", G.bx + (G.ph ? -18 : 0), G.by + (G.ph ? 22 : 26));
      }

      // Vols : de la bobine jusqu'au nœud ; la navette suit
      let target: [number, number] | null = null;
      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i];
        f.t += dt / f.d;
        if (f.t < 0) continue;
        const tx = X(f.j);
        const ty = Y(f.i);
        if (f.t >= 1) {
          const kn = [...L.knots.values()].find((x) => x.j === f.j && x.i === f.i);
          if (kn) pulse.set(kn.k, 1);
          flights.splice(i, 1);
          continue;
        }
        target = [tx, ty];
        const u = ease(f.t);
        const x = lerp(G.bx, tx, u);
        const y = lerp(G.by, ty, u) - Math.sin(u * Math.PI) * 50;
        const dx = tx > G.bx ? 1 : -1;
        ctx.strokeStyle = hexA(f.c, 0.9);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let s = 0; s < 18; s++) {
          const qx = x - s * 3 * dx;
          const qy = y + Math.sin(s * 0.7 + t * 6) * 4;
          if (s) ctx.lineTo(qx, qy);
          else ctx.moveTo(qx, qy);
        }
        ctx.stroke();
      }
      // Navette
      if (shut.x < 0) {
        shut.x = G.x0;
        shut.y = Y(0);
      }
      if (target) {
        shut.tx = target[0];
        shut.ty = target[1];
      } else shut.tx = shut.ty = null;
      if (shut.tx !== null && shut.ty !== null) {
        const k = 1 - Math.exp(-dt * 7);
        shut.x = lerp(shut.x, shut.tx, k);
        shut.y = lerp(shut.y, shut.ty, k);
      } else if (!still) {
        shut.x += shut.dir * dt * 60;
        if (shut.x > G.x1 + 30) {
          shut.dir = -1;
          shut.row = (shut.row + 3) % nI;
        }
        if (shut.x < G.x0 - 30) {
          shut.dir = 1;
          shut.row = (shut.row + 5) % nI;
        }
        shut.y = lerp(shut.y, wy(shut.row, shut.x), 1 - Math.exp(-dt * 3));
      }
      if (!still || shut.tx !== null) {
        const x = shut.x;
        const y = shut.y;
        const lv = shut.tx !== null;
        const gr = ctx.createRadialGradient(x, y, 0, x, y, 34);
        gr.addColorStop(0, lv ? "rgba(240,188,112,.35)" : "rgba(220,230,250,.22)");
        gr.addColorStop(1, "rgba(220,230,250,0)");
        ctx.fillStyle = gr;
        ctx.fillRect(x - 34, y - 34, 68, 68);
        ctx.save();
        ctx.translate(x, y);
        const tg = ctx.createLinearGradient(-90 * shut.dir, 0, 0, 0);
        tg.addColorStop(0, "rgba(230,236,248,0)");
        tg.addColorStop(1, lv ? "rgba(246,210,158,.55)" : "rgba(230,236,248,.4)");
        ctx.fillStyle = tg;
        ctx.fillRect(Math.min(0, -90 * shut.dir), -1, 90, 2);
        const sz = G.ph ? 15 : 22;
        ctx.beginPath();
        ctx.moveTo(-sz, 0);
        ctx.quadraticCurveTo(0, -sz * 0.36, sz, 0);
        ctx.quadraticCurveTo(0, sz * 0.36, -sz, 0);
        ctx.fillStyle = lv ? "#f6d29e" : "#e8edf6";
        ctx.fill();
        ctx.restore();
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

  // Info-bulle (souris)
  const showTip = (head: string, title: string, x: number, y: number) => {
    const el = tip.current;
    if (!el) return;
    (el.firstChild as HTMLElement).textContent = head;
    (el.lastChild as HTMLElement).textContent = title;
    const w = el.offsetWidth;
    el.style.transform = `translate(${Math.round(clamp(x - w / 2, 8, g.W - w - 8))}px, ${Math.round(Math.max(6, y - el.offsetHeight - 14))}px)`;
    el.style.opacity = "1";
  };
  const hideTip = () => {
    if (tip.current) tip.current.style.opacity = "0";
  };

  const pick = (s: string | null) => {
    setSel((cur) => (cur === s && c.section === "ensemble" ? null : s));
    if (c.section !== "ensemble") c.go("ensemble");
    if (phone && s) setTimeout(() => pn.current?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" }), 80);
  };

  // Flèches : passer d'un nœud occupé à son voisin
  const onKnotKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dir: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    const v = dir[e.key];
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-knot]");
    if (!v || !b) return;
    e.preventDefault();
    const cur = knots.get(b.dataset.knot!);
    if (!cur) return;
    let [i, j] = [cur.i, cur.j];
    for (let s = 0; s < Math.max(warps.length, wefts.length); s++) {
      i += v[0];
      j += v[1];
      if (i < 0 || i >= wefts.length || j < 0 || j >= warps.length) return;
      const nx = knots.get(kOf(warps[j].key, wefts[i].slug));
      if (nx && nx.its.length) {
        e.currentTarget.querySelector<HTMLElement>(`[data-knot="${CSS.escape(nx.k)}"]`)?.focus();
        return;
      }
    }
  };

  // Lisière au clavier (curseur) et à la souris (maille la plus proche)
  const st = lisiere.st;
  const nearest = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const u = (clientX - r.left) / Math.max(1, r.width);
    let best = -1;
    let bd = 10 / Math.max(1, r.width);
    st.forEach((s, i) => {
      const dd = Math.abs(s.u - u);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    return best;
  };
  const tipStitch = (i: number) => {
    const s = st[i];
    if (!s) return hideTip();
    const th = wefts.find((w) => w.slug === s.n.theme);
    showTip(`${isFresh(s.n) ? "Nouveau · " : ""}${th?.name ?? "Autre"} · ${ago(s.n.firstAt, d.now)} · ${s.n.score}`, s.n.title, g.x0 + s.u * (g.x1 - g.x0), g.ly0);
  };
  const onLisKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!st.length) return;
    let i = lis < 0 ? st.length - 1 : lis;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") i = Math.max(0, i - 1);
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") i = Math.min(st.length - 1, i + 1);
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = st.length - 1;
    else if (e.key === "PageUp") i = Math.min(st.length - 1, i + 10);
    else if (e.key === "PageDown") i = Math.max(0, i - 10);
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (lis >= 0) c.open(st[lis].n.id);
      return;
    } else return;
    e.preventDefault();
    setLis(i);
    tipStitch(i);
  };

  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;
  const freshN = d.news.filter(isFresh).length;
  const [sk, sv] = sel ? [sel.slice(0, 1), sel.slice(2)] : ["", ""];
  const selKnot = c.section === "ensemble" && sk === "k" ? knots.get(sv) ?? null : null;
  const selWarp = c.section === "ensemble" && sk === "a" ? warps.find((w) => w.key === sv) ?? null : null;
  const selWeft = c.section === "ensemble" && sk === "s" ? wefts.find((w) => w.slug === sv) ?? null : null;
  const followedKnots = live_.filter((x) => warps[x.j].id !== null).sort((a, b) => b.its.length - a.its.length || Number(b.nw) - Number(a.nw));
  const best = [...d.news].sort((a, b) => b.priority - a.priority).slice(0, 4);

  const KList = ({ list }: { list: Knot[] }) => (
    <div className="lb-mt-kl">
      {list.map((x) => {
        const w = warps[x.j];
        const s = wefts[x.i];
        return (
          <button key={x.k} type="button" className={x.nw ? "nw" : ""} onClick={() => pick("k:" + x.k)}>
            <span className="k tn" style={{ background: s.color }}>
              {x.its.length}
            </span>
            <span className="tx">
              <b>
                {w.name} × {s.name}
              </b>
              <span className="t">{x.its[0]?.title}</span>
            </span>
          </button>
        );
      })}
    </div>
  );

  let cap: string;
  let h2: string;
  let intro: string;
  let body: React.ReactNode;
  if (selKnot) {
    const w = warps[selKnot.j];
    const s = wefts[selKnot.i];
    cap = "Croisement";
    h2 = `${w.name} × ${s.name}`;
    intro = `${plural(selKnot.its.length, "news", "news")} au nœud, de la plus récente à la plus ancienne.`;
    body = <Chrono items={selKnot.its} c={c} />;
  } else if (selWarp || selWeft) {
    const its = d.news.filter((n) => (selWarp ? warpsOf(n).includes(selWarp.key) : slugOf(n) === selWeft!.slug)).sort((a, b) => b.firstAt - a.firstAt);
    const ks = live_.filter((x) => (selWarp ? warps[x.j].key === selWarp.key : wefts[x.i].slug === selWeft!.slug)).sort((a, b) => b.its.length - a.its.length);
    cap = selWarp ? (selWarp.id === null ? "Fil de chaîne · hors de tes sujets" : "Fil de chaîne · sujet suivi") : "Fil de trame · thème";
    h2 = selWarp ? selWarp.name : selWeft!.name;
    intro = `Toute la chronologie le long du fil : ${plural(its.length, "news", "news")}, ${plural(ks.length, "croisement")}.`;
    body = (
      <>
        <p className="lb-cap lb-mt-pad">Ses croisements</p>
        <KList list={ks} />
        <p className="lb-cap lb-mt-pad">Chronologie</p>
        <Chrono items={its} c={c} />
      </>
    );
  } else if (c.section === "ensemble") {
    cap = "Le tissu de la semaine";
    h2 = `${plural(d.news.length, "fait")}, ${plural(live_.length, "croisement")}`;
    intro = "Les thèmes en trame, tes sujets suivis en chaîne. Chaque nœud compte les news à son croisement ; une news qui touche deux sujets passe dans deux nœuds.";
    body = (
      <>
        <p className="lb-cap lb-mt-pad">Tes sujets : croisements les plus serrés</p>
        {followedKnots.length ? <KList list={followedKnots.slice(0, 6)} /> : <p className="lb-empty">Aucune news de tes sujets suivis cette semaine.</p>}
        <p className="lb-cap lb-mt-pad">En tête de la semaine</p>
        <div className="lb-bleed">
          {best.map((n) => (
            <Row key={n.id} n={n} c={c} />
          ))}
        </div>
      </>
    );
  } else {
    cap = secLabel;
    h2 = secLabel;
    intro =
      c.section === "questions" && d.questions.length
        ? `${SECTION_INTRO.questions} Les pièces citées se relient en pointillés dans le tissu.`
        : c.section === "sujets"
          ? `${SECTION_INTRO.sujets} Leurs fils de chaîne sont éclairés dans le tissu.`
          : SECTION_INTRO[c.section];
    body = (
      <div className="lb-bleed">
        <SectionBody c={c} theme={theme} onTheme={c.section === "fil" ? setTheme : undefined} />
      </div>
    );
  }

  const ready = g.W > 0;
  const narrow = g.cw < 118;
  const curSt = lis >= 0 ? st[lis] : null;

  return (
    <div className="lb-mt">
      <div className="lb-mt-mob" role="group" aria-label="Choisir un fil">
        {wefts.map((s) => (
          <button key={s.slug} type="button" aria-pressed={sel === "s:" + s.slug} onClick={() => pick("s:" + s.slug)}>
            <span className="lb-dot" style={{ background: s.color }} aria-hidden="true" />
            {s.name}
          </button>
        ))}
        {warps.map((w) => (
          <button key={w.key} type="button" aria-pressed={sel === "a:" + w.key} onClick={() => pick("a:" + w.key)}>
            {w.id === null ? <Shapes size={13} strokeWidth={SW} aria-hidden="true" /> : <User size={13} strokeWidth={SW} aria-hidden="true" />}
            {w.name}
          </button>
        ))}
      </div>
      <div className="lb-mt-loom" ref={loom}>
        <canvas ref={cv} aria-hidden="true" />
        <div className="lb-mt-hd lb-glass">
          <span className="sh" aria-hidden="true">
            <Grid3x3 size={20} strokeWidth={SW} />
          </span>
          <span>
            <b>Métier</b>
            <small>
              {plural(d.news.length, "fait")} tissés
              {freshN > 0 && <span className="am"> · {plural(freshN, "nouveau", "nouveaux")}</span>}
            </small>
          </span>
        </div>
        {ready && (
          <div className="lb-mt-ov">
            <div role="group" aria-label="Fils de chaîne : tes sujets suivis">
              {warps.map((w, j) => (
                <button
                  key={w.key}
                  type="button"
                  className={`lb-mt-wp${g.ph ? " ph" : ""}${narrow ? " nr" : ""}${w.id === null ? " ot" : ""}`}
                  aria-pressed={sel === "a:" + w.key}
                  style={g.ph ? { left: X(j) - 3, top: g.y0 - 40 } : { left: X(j), top: g.y0 - (narrow && j % 2 ? 76 : 54), maxWidth: narrow ? g.cw * 2 - 10 : g.cw - 6 }}
                  onClick={() => pick("a:" + w.key)}
                  title={g.ph ? w.name : undefined}
                >
                  {g.ph ? w.short : w.name}
                </button>
              ))}
            </div>
            {!g.ph && (
              <div role="group" aria-label="Fils de trame : les thèmes">
                {wefts.map((s, i) => (
                  <button key={s.slug} type="button" className="lb-mt-wf" aria-pressed={sel === "s:" + s.slug} style={{ left: g.x0 - g.lw - 36, top: Y(i), width: g.lw }} onClick={() => pick("s:" + s.slug)}>
                    <span className="nm">{s.name}</span>
                    <span className="lb-dot" style={{ background: s.color }} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            <div role="group" aria-label="Croisements : flèches pour passer d'un nœud à l'autre" onKeyDown={onKnotKey}>
              {live_.map((x) => {
                const w = warps[x.j];
                const s = wefts[x.i];
                const r = Math.max(13, rOf(x.its.length) + 4);
                return (
                  <button
                    key={x.k}
                    type="button"
                    className="lb-mt-kn"
                    data-knot={x.k}
                    aria-pressed={sel === "k:" + x.k}
                    aria-label={`${w.name} et ${s.name} : ${plural(x.its.length, "news", "news")}${x.nw ? ", dont des nouvelles" : ""}. La plus récente : ${x.its[0].title}`}
                    style={{ left: X(x.j) - r, top: Y(x.i) - r, width: r * 2, height: r * 2 }}
                    onClick={() => pick("k:" + x.k)}
                    onMouseEnter={() => {
                      live.current.hotKnot = x.k;
                      showTip(`${w.name} × ${s.name} · ${x.its.length}`, x.its[0].title, X(x.j), Y(x.i) - r);
                    }}
                    onMouseLeave={() => {
                      live.current.hotKnot = null;
                      hideTip();
                    }}
                  />
                );
              })}
            </div>
            <div
              className="lb-mt-lis"
              role="slider"
              tabIndex={0}
              aria-label="Lisière de la semaine : une maille par news, flèches pour la parcourir, Entrée pour lire"
              aria-valuemin={0}
              aria-valuemax={Math.max(0, st.length - 1)}
              aria-valuenow={Math.max(0, lis)}
              aria-valuetext={curSt ? `${curSt.n.title}, ${ago(curSt.n.firstAt, d.now)}, note ${curSt.n.score}` : "Aucune maille choisie"}
              style={{ left: g.x0 - 4, top: g.ly0 - 6, width: g.x1 - g.x0 + 8, height: g.ly1 - g.ly0 + 10 }}
              onKeyDown={onLisKey}
              onBlur={() => {
                setLis(-1);
                hideTip();
              }}
              onPointerMove={(e) => {
                if (e.pointerType !== "mouse") return;
                const i = nearest(e.clientX, e.currentTarget);
                setLis(i);
                tipStitch(i);
              }}
              onPointerLeave={() => {
                setLis(-1);
                hideTip();
              }}
              onClick={(e) => {
                const i = nearest(e.clientX, e.currentTarget);
                if (i >= 0) c.open(st[i].n.id);
              }}
            />
            <div className="lb-mt-ls" style={{ left: g.x0, top: g.ly1 + 6, width: g.x1 - g.x0 }} aria-hidden="true">
              <b style={{ top: g.ly0 - g.ly1 - 26 }}>Lisière · la semaine, une maille par news</b>
              {lisiere.segs.map((s, i) =>
                (s.u1 - s.u0) * (g.x1 - g.x0) > (i === 6 ? 92 : 26) ? (
                  <span key={i} style={{ left: `${((s.u0 + s.u1) / 2) * 100}%` }} className={i === 6 ? "now" : ""}>
                    {s.label}
                  </span>
                ) : null,
              )}
            </div>
          </div>
        )}
        <div className="lb-mt-tip" ref={tip} aria-hidden="true">
          <small />
          <b />
        </div>
      </div>
      <aside className="lb-mt-pn lb-glass" ref={pn} aria-label={selKnot ? "Croisement choisi" : selWarp || selWeft ? "Fil choisi" : c.section === "ensemble" ? "Vue d'ensemble" : secLabel}>
        <span className="lb-mt-grab" aria-hidden="true" />
        <header className="lb-mt-pn-h">
          <p className="lb-cap">
            {selWarp && selWarp.id !== null && <Pin size={12} strokeWidth={SW} aria-hidden="true" />}
            {cap}
          </p>
          <h2>{h2}</h2>
          <p>{intro}</p>
          {(selKnot || selWarp || selWeft) && (
            <button type="button" className="lb-btn sm ghost lb-mt-back" onClick={() => setSel(null)}>
              <ArrowLeft size={14} strokeWidth={SW} aria-hidden="true" />
              Tout le tissu
            </button>
          )}
        </header>
        <div className="lb-mt-pn-b">{body}</div>
      </aside>
    </div>
  );
}

function slugOfN(n: LaboNews, wefts: Weft[]) {
  return wefts.some((w) => w.slug === n.theme) ? n.theme : "autre";
}
function warpsOfN(n: LaboNews, warps: Warp[]) {
  const ks = n.topicIds.map(String).filter((k) => warps.some((w) => w.key === k));
  return ks.length ? ks : [OTHER];
}
