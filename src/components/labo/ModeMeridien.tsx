"use client";
/**
 * Mode « Méridien » (maquette V33, 1/12/2026) : d'où vient un fait, où il est repris dans le monde. Un planisphère
 * de points (jour et nuit réels) ; un anneau au pays du premier média qui a publié la news, un losange dans chaque
 * pays où d'autres médias l'ont reprise, reliés par des arcs. Le pays d'un média vient de la table publishers ;
 * à défaut il est estimé par la langue de l'article (ja → Japon…) ou son nom de domaine. Rien n'est inventé :
 * un média qu'on ne sait pas situer reste « non localisé ».
 */
import "./mode-meridien.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Archive, Clock, HelpCircle, MessageCircleQuestion, Route } from "lucide-react";
import type { LaboArticle, LaboNews, LaboQuestion } from "@/lib/labo";
import { Feed, Flag, SECTION_INTRO, SW, SectionBody, hm, plural, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const H = 3600_000;
/** La règle du temps couvre la semaine chargée ; la fenêtre en montre 24 h */
const SPAN = 168;
const WIDTH = 24;
const AMB = "#f0bc70";
const MEDIA = "#9ec5ff";
const REPR = "#7fe0c4";
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/* ───────── Géographie : centres approximatifs (longitude, latitude), sans prétention cartographique ───────── */
const GEO: Record<string, [number, number]> = {
  US: [-98, 39], CA: [-106, 56], MX: [-102, 23], BR: [-52, -10], AR: [-64, -34], CL: [-71, -33], CO: [-74, 4],
  GB: [-2, 53.5], IE: [-8, 53.2], FR: [2.4, 46.6], DE: [10.4, 51.2], NL: [5.3, 52.2], BE: [4.4, 50.6], LU: [6.1, 49.8], CH: [8.2, 46.8],
  AT: [14.5, 47.5], IT: [12.6, 42.6], ES: [-3.7, 40.2], PT: [-8, 39.6], SE: [15, 62], NO: [9, 61], DK: [9.5, 56], FI: [26, 64],
  PL: [19.4, 52], CZ: [15.5, 49.8], HU: [19.5, 47.2], RO: [25, 45.9], GR: [22, 39.3], UA: [31, 49.2], RU: [40, 56], TR: [35, 39],
  IL: [35, 31.5], AE: [54.3, 24], SA: [45, 24], EG: [30, 26.5], MA: [-6.5, 32], TN: [9.5, 34], SN: [-14.5, 14.5], NG: [8, 9.5],
  KE: [37.9, 0.4], ZA: [24, -29], IN: [78.9, 22], PK: [70, 30], CN: [104, 34], HK: [114.2, 22.3], TW: [121, 23.7], JP: [138.5, 36.5],
  KR: [127.8, 36.4], VN: [106, 16], TH: [101, 15], MY: [102, 4], SG: [103.8, 1.35], ID: [113, -1], PH: [122, 12.5], AU: [134, -25],
  NZ: [172, -41], EU: [4.4, 50.8],
};
/** Langue d'un article traduit → pays probable du média (estimation) */
const LANG_COUNTRY: Record<string, string> = { ja: "JP", zh: "CN", "zh-TW": "TW", ko: "KR", de: "DE", es: "ES", it: "IT", "pt-BR": "BR", pt: "PT", ru: "RU", he: "IL", vi: "VN", fr: "FR" };
/** Domaine national → pays (estimation, comme les vues Données) */
const TLD: Record<string, string> = {
  fr: "FR", de: "DE", jp: "JP", kr: "KR", cn: "CN", tw: "TW", vn: "VN", it: "IT", es: "ES", uk: "GB", ch: "CH", be: "BE", ca: "CA", au: "AU", in: "IN", br: "BR", ru: "RU",
  il: "IL", nl: "NL", za: "ZA", sg: "SG", hk: "HK", at: "AT", pl: "PL", se: "SE", no: "NO", dk: "DK", fi: "FI", pt: "PT", ie: "IE", nz: "NZ", mx: "MX", ar: "AR",
  tr: "TR", ua: "UA", sn: "SN", ma: "MA", tn: "TN", lu: "LU", gr: "GR", cz: "CZ", ro: "RO", hu: "HU", id: "ID", th: "TH", my: "MY", ph: "PH", eg: "EG",
};
/** Pays → drapeau dessiné (Flags.tsx) ; les autres pays gardent leur code */
const FLAG_OF: Record<string, string> = { JP: "ja", CN: "zh", TW: "zh-TW", KR: "ko", DE: "de", ES: "es", IT: "it", BR: "pt-BR", RU: "ru", IL: "he", VN: "vi", FR: "fr", US: "en-US", GB: "en-GB", IN: "en-IN" };
const NAME_FIX: Record<string, string> = { HK: "Hong Kong", EU: "Union européenne", US: "États-Unis", GB: "Royaume-Uni" };
const regions = (() => {
  try {
    return new Intl.DisplayNames(["fr"], { type: "region" });
  } catch {
    return null;
  }
})();
function countryName(cc: string): string {
  if (NAME_FIX[cc]) return NAME_FIX[cc];
  try {
    return regions?.of(cc) ?? cc;
  } catch {
    return cc;
  }
}

/** Continents simplifiés (longitude, latitude), repris de la maquette */
const LAND = [
  [-168,66,-162,70,-140,70,-128,70,-110,73,-95,72,-82,73,-75,68,-64,60,-56,52,-66,45,-70,42,-76,38,-81,31,-80,25,-82,28,-85,30,-90,29,-97,27,-97,22,-92,18,-87,21,-88,15,-83,9,-79,8,-85,12,-92,15,-105,20,-110,24,-113,31,-117,32,-121,35,-124,40,-124,46,-128,51,-135,57,-145,60,-155,58,-165,60],
  [-52,60,-44,60,-22,70,-18,77,-30,83,-60,82,-72,78,-58,70],
  [-79,8,-72,12,-62,11,-52,5,-50,0,-35,-6,-39,-14,-41,-22,-48,-26,-53,-34,-58,-38,-65,-42,-68,-50,-70,-55,-74,-50,-73,-40,-71,-30,-70,-18,-76,-14,-81,-5,-80,1],
  [-10,36,-9,43,-2,44,-4,48,2,51,5,53,9,57,6,58,5,62,13,68,20,70,28,71,40,67,44,68,60,70,60,55,50,47,40,45,30,46,28,41,23,40,22,37,19,40,16,38,12,44,8,44,3,43,-2,37],
  [40,67,60,70,80,73,100,77,115,73,140,72,160,70,180,68,180,64,170,60,162,56,156,51,142,53,140,47,132,43,129,40,128,35,126,35,125,39,121,31,122,25,117,23,110,21,108,16,105,9,100,13,100,7,103,1,99,8,98,16,94,17,91,22,86,20,80,15,77,8,73,17,70,21,66,25,57,26,52,29,48,30,56,24,59,22,52,16,44,12,42,16,35,28,34,32,36,36,30,36,27,37,28,41,30,46,40,45,50,47,60,55,60,70],
  [-5,50,1,51,2,53,-2,56,-3,58,-6,58,-5,55,-3,54,-5,52], [-10,52,-6,52,-6,55,-10,54],
  [-17,21,-16,28,-10,30,-6,36,10,37,11,33,20,32,30,31,33,31,35,23,38,18,43,12,51,12,48,4,41,-2,40,-10,40,-16,35,-24,33,-28,27,-34,20,-35,18,-30,15,-23,12,-15,13,-6,9,-1,9,4,4,6,-4,5,-8,4,-13,8,-17,14],
  [44,-25,47,-25,50,-15,49,-12,44,-17], [130,31,132,34,136,34,140,36,141,41,142,45,145,44,141,42,140,38,136,36,132,35],
  [114,-22,114,-34,118,-35,124,-33,131,-31,135,-35,138,-34,140,-38,146,-39,150,-37,153,-31,153,-25,146,-19,143,-11,136,-12,131,-12,126,-14,122,-18],
  [95,5,98,4,104,-2,106,-6,115,-8,120,-9,125,-9,120,-5,118,0,117,7,110,2,106,-3,100,0], [172,-34,178,-38,175,-41,168,-46,172,-41], [120,18,122,18,126,8,122,10],
];
const LAT0 = 76;
const LAT1 = -56;
/** « Non localisé » : un îlot dans le Pacifique sud, loin de tout pays */
const UNK: [number, number] = [-142, -34];

/* ───────── Pays d'une news ───────── */
function flagCountry(flag: string | null | undefined): string | null {
  if (!flag) return null;
  if (LANG_COUNTRY[flag]) return LANG_COUNTRY[flag];
  // « en-US » est le drapeau par défaut d'un média anglophone qu'on ne sait pas situer (« américain ou international ») :
  // il ne localise rien. Seuls les autres pays anglophones repérés par leur domaine (en-GB, en-IN, en-JP…) comptent.
  const m = /^en-([A-Z]{2})$/.exec(flag);
  return m && m[1] !== "US" && GEO[m[1]] ? m[1] : null;
}
function tldCountry(url: string | null): string | null {
  const m = url ? /^https?:\/\/([^/:?#]+)/i.exec(url) : null;
  if (!m) return null;
  const tld = m[1].toLowerCase().split(".").pop() ?? "";
  return TLD[tld] ?? null;
}
type Loc = { cc: string | null; est: boolean };
function articleLoc(a: LaboArticle, n: LaboNews): Loc {
  if (a.country && GEO[a.country]) return { cc: a.country, est: false };
  const l = flagCountry(a.flag) ?? (a.lead ? flagCountry(n.flag) : null) ?? tldCountry(a.url);
  return l ? { cc: l, est: true } : { cc: null, est: false };
}
type G = { n: LaboNews; o: string | null; est: boolean; rep: string[]; age: number };
function geoOf(n: LaboNews, now: number): G {
  const age = (now - n.firstAt) / H;
  if (!n.articles.length) {
    const o = flagCountry(n.flag) ?? flagCountry(n.foreignLang);
    return { n, o, est: !!o, rep: [], age };
  }
  // Les articles sont rangés par ordre d'arrivée : le premier média situé est la provenance, les autres pays sont des reprises
  const locs = n.articles.map((a) => articleLoc(a, n));
  const first = locs.find((l) => l.cc);
  const o = first?.cc ?? null;
  const rep = [...new Set(locs.map((l) => l.cc).filter((c): c is string => !!c && c !== o))];
  return { n, o, est: !!first?.est, rep, age };
}
const involves = (g: G, pc: string) => (pc === "?" ? g.o === null : g.o === pc || g.rep.includes(pc));

function CountryMark({ cc }: { cc: string }) {
  return FLAG_OF[cc] ? (
    <span className="lb-mer-fl" aria-hidden="true">
      <Flag n={{ flag: FLAG_OF[cc] }} />
    </span>
  ) : (
    <span className="lb-mer-cc" aria-hidden="true">
      {cc}
    </span>
  );
}

const dubaiDay = (ms: number) => new Date(ms).toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "short", day: "numeric" });
const dubaiMidnight = (ms: number) => Math.floor((ms + 4 * H) / (24 * H)) * 24 * H - 4 * H;

type Proj = { x0: number; x1: number; y0: number; y1: number; sx: number; sy: number; ox: number; oy: number; W: number; Hh: number; phone: boolean };
const pj = (M: Proj, lon: number, lat: number): [number, number] => [M.ox + (lon + 180) * M.sx, M.oy + (LAT0 - lat) * M.sy];

export function ModeMeridien({ c }: { c: Ctx }) {
  const { d } = c;
  const [pc, setPc] = useState<string | null>(null);
  const [topic, setTopic] = useState<number | null>(null);
  const [win, setWin] = useState(0);
  const [phone, setPhone] = useState(false);
  const [theme, setTheme] = useState<string | null>(null);
  const viz = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const rcv = useRef<HTMLCanvasElement>(null);
  const trk = useRef<HTMLDivElement>(null);
  const chips = useRef(new Map<string, HTMLButtonElement>());
  const unkEl = useRef<HTMLButtonElement>(null);
  const qEls = useRef(new Map<number, HTMLButtonElement>());

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // La provenance choisie vit dans le Fil, le parcours d'un sujet dans Sujets
  useEffect(() => {
    if (c.section !== "fil" && c.section !== "ensemble") setPc(null);
    if (c.section !== "sujets") setTopic(null);
  }, [c.section]);

  const all = useMemo(() => d.news.map((n) => geoOf(n, d.now)), [d.news, d.now]);
  const gs = useMemo(() => all.filter((g) => g.age >= win - 0.01 && g.age <= win + WIDTH), [all, win]);
  /** Par pays : news dont un média de ce pays a publié (en premier ou en reprise), et celles où il est premier */
  const counts = useMemo(() => {
    const m = new Map<string, { all: number; first: number; fresh: boolean }>();
    for (const g of gs)
      for (const cc of g.o ? [g.o, ...g.rep] : g.rep) {
        const x = m.get(cc) ?? { all: 0, first: 0, fresh: false };
        x.all++;
        if (cc === g.o) x.first++;
        if (g.n.isNew || c.arrived.has(g.n.id)) x.fresh = true;
        m.set(cc, x);
      }
    return m;
  }, [gs, c.arrived]);
  const ranked = useMemo(() => [...counts.entries()].sort((a, b) => b[1].all - a[1].all || a[0].localeCompare(b[0])), [counts]);
  const unknown = gs.filter((g) => g.o === null).length;
  const route = useMemo(() => {
    if (topic === null) return [];
    const seq: string[] = [];
    for (const g of [...all].filter((x) => x.n.topicIds.includes(topic)).sort((a, b) => a.n.firstAt - b.n.firstAt))
      for (const cc of g.o ? [g.o, ...g.rep] : g.rep) if (!seq.includes(cc)) seq.push(cc);
    return seq.slice(0, 9);
  }, [all, topic]);
  const qPins = useMemo(() => {
    const byId = new Map(all.map((g) => [g.n.id, g]));
    return d.questions
      .map((q) => {
        const g = q.hits.map((id) => byId.get(id)).filter((x): x is G => !!x).sort((a, b) => b.n.firstAt - a.n.firstAt)[0];
        return g ? { q, g } : null;
      })
      .filter((x): x is { q: LaboQuestion; g: G } => !!x);
  }, [all, d.questions]);
  const buckets = useMemo(() => {
    const b = new Array(SPAN / 3).fill(0);
    for (const g of all) if (g.age >= 0 && g.age < SPAN) b[Math.floor(g.age / 3)]++;
    return b as number[];
  }, [all]);

  // État lu par la boucle de dessin (sans la relancer à chaque rendu)
  const live = useRef({ gs, counts, pc, topic, route, reading: c.reading, phone, section: c.section, qPins, unknown, buckets, now: d.now, win, dirty: true, blooms: [] as { cc: string | null; t: number }[] });
  live.current = { ...live.current, gs, counts, pc, topic, route, reading: c.reading, phone, section: c.section, qPins, unknown, buckets, now: d.now, win, dirty: true };

  // Une news arrivée pendant la lecture fait éclore son pays d'origine
  const seen = useRef(new Set<number>());
  useEffect(() => {
    let i = 0;
    for (const id of c.arrived) {
      if (seen.current.has(id)) continue;
      seen.current.add(id);
      const g = all.find((x) => x.n.id === id);
      if (g) live.current.blooms.push({ cc: g.o, t: -0.25 * i++ });
    }
  }, [c.arrived, all]);

  useEffect(() => {
    const canvas = cv.current;
    const host = viz.current;
    const rc = rcv.current;
    if (!canvas || !host || !rc) return;
    const ctx = canvas.getContext("2d");
    const rctx = rc.getContext("2d");
    if (!ctx || !rctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    let M: Proj | null = null;
    let bg: HTMLCanvasElement | null = null;
    let bgAt = 0;
    let dots: [number, number, number, number][] = [];
    let raf = 0;
    let last = performance.now();
    const t0 = last;
    let leaders: [number, number, number, number][] = [];
    const dpr = () => Math.min(2, devicePixelRatio || 1);

    const layout = () => {
      const r = canvas.getBoundingClientRect();
      const k = dpr();
      canvas.width = Math.max(1, Math.round(r.width * k));
      canvas.height = Math.max(1, Math.round(r.height * k));
      ctx.setTransform(k, 0, 0, k, 0, 0);
      const W = r.width;
      const Hh = r.height;
      const ph = W < 760;
      const x0 = ph ? 6 : 20;
      const x1 = ph ? W - 6 : W - 432;
      const y0 = ph ? 8 : 62;
      const y1 = ph ? Hh - 8 : Hh - 112;
      const s = Math.min((x1 - x0) / 360, ((y1 - y0) / (LAT0 - LAT1)) * 1.05);
      const sx = s;
      const sy = Math.min(s * 1.42, (y1 - y0) / (LAT0 - LAT1));
      const ox = x0 + (x1 - x0 - 360 * sx) / 2;
      const oy = y0 + (y1 - y0 - (LAT0 - LAT1) * sy) / 2;
      M = { x0, x1, y0, y1, sx, sy, ox, oy, W, Hh, phone: ph };
      // Grille de points des terres
      const step = ph ? 4 : 6;
      const mw = Math.ceil(360 * sx);
      const mh = Math.ceil((LAT0 - LAT1) * sy);
      const mask = document.createElement("canvas");
      mask.width = Math.max(1, mw);
      mask.height = Math.max(1, mh);
      const m = mask.getContext("2d")!;
      m.fillStyle = "#fff";
      for (const p of LAND) {
        m.beginPath();
        for (let i = 0; i < p.length; i += 2) {
          const x = (p[i] + 180) * sx;
          const y = (LAT0 - p[i + 1]) * sy;
          if (i) m.lineTo(x, y);
          else m.moveTo(x, y);
        }
        m.closePath();
        m.fill();
      }
      const px = m.getImageData(0, 0, mask.width, mask.height).data;
      dots = [];
      for (let y = step / 2; y < mask.height; y += step)
        for (let x = step / 2; x < mask.width; x += step)
          if (px[(Math.floor(y) * mask.width + Math.floor(x)) * 4 + 3] > 100) dots.push([ox + x, oy + y, x / sx - 180, LAT0 - y / sy]);
      bg = null;
      live.current.dirty = true;
    };

    /** Fond : points des terres éclairés selon l'heure réelle (point subsolaire), graticule ; refait chaque minute */
    const paintBg = () => {
      if (!M) return;
      const k = dpr();
      const b = document.createElement("canvas");
      b.width = Math.max(1, Math.round(M.W * k));
      b.height = Math.max(1, Math.round(M.Hh * k));
      const g = b.getContext("2d")!;
      g.setTransform(k, 0, 0, k, 0, 0);
      g.strokeStyle = "rgba(255,255,255,.035)";
      g.lineWidth = 1;
      for (let lon = -150; lon <= 180; lon += 30) {
        const [x] = pj(M, lon, 0);
        g.beginPath();
        g.moveTo(x, pj(M, 0, LAT0)[1]);
        g.lineTo(x, pj(M, 0, LAT1)[1]);
        g.stroke();
      }
      for (let lat = -30; lat <= 60; lat += 30) {
        const [, y] = pj(M, 0, lat);
        g.beginPath();
        g.moveTo(M.ox, y);
        g.lineTo(M.ox + 360 * M.sx, y);
        g.stroke();
      }
      const now = new Date();
      const utc = now.getUTCHours() + now.getUTCMinutes() / 60;
      const doy = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(now.getUTCFullYear(), 0, 0)) / (24 * H);
      const sLon = (12 - utc) * 15;
      const sLat = -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10));
      const rad = Math.PI / 180;
      const r0 = (M.phone ? 4 : 6) * 0.32;
      for (const [x, y, lon, lat] of dots) {
        const cz = Math.sin(lat * rad) * Math.sin(sLat * rad) + Math.cos(lat * rad) * Math.cos(sLat * rad) * Math.cos((lon - sLon) * rad);
        const day = clamp(cz * 3 + 0.5, 0, 1);
        g.fillStyle = `rgba(${(70 + 90 * day) | 0},${(84 + 96 * day) | 0},${(110 + 100 * day) | 0},${0.34 + day * 0.36})`;
        g.fillRect(x - r0, y - r0, r0 * 2, r0 * 2);
      }
      bg = b;
      bgAt = performance.now();
    };

    /** Étiquettes des pays : la plus fournie d'abord, posée à côté de son point sans en chevaucher une autre */
    const place = () => {
      if (!M) return;
      const L = live.current;
      const taken: [number, number, number, number][] = [];
      leaders = [];
      const fits = (x: number, y: number, w: number, h: number) =>
        x >= M!.x0 - 4 && x + w <= (M!.phone ? M!.W - 4 : M!.x1 + 8) && y >= (M!.phone ? 2 : M!.y0 - 30) && y + h <= (M!.phone ? M!.Hh - 2 : M!.y1 + 30) && !taken.some(([a, b, c2, d2]) => x < c2 + 4 && x + w > a - 4 && y < d2 + 3 && y + h > b - 3);
      const u = unkEl.current;
      if (u) {
        const [ux, uy] = pj(M, UNK[0], UNK[1]);
        const w = u.offsetWidth;
        const h = u.offsetHeight;
        const x = clamp(ux - w / 2, M.x0, (M.phone ? M.W : M.x1) - w);
        u.style.transform = `translate(${x}px, ${uy - h / 2}px)`;
        taken.push([x, uy - h / 2, x + w, uy + h / 2]);
      }
      const max = M.phone ? 7 : 16;
      const order = [...L.counts.entries()].sort((a, b) => b[1].all - a[1].all);
      const shown = new Set(order.slice(0, max).map(([cc]) => cc));
      // Les pays choisis ou du parcours passent devant
      if (L.pc && L.pc !== "?") shown.add(L.pc);
      for (const cc of L.route) shown.add(cc);
      const pts = new Map<string, [number, number]>();
      for (const cc of shown) if (GEO[cc]) pts.set(cc, pj(M, ...GEO[cc]));
      // Les points eux-mêmes sont réservés, pour qu'une étiquette ne cache pas un autre pays
      for (const [x, y] of pts.values()) taken.push([x - 5, y - 5, x + 5, y + 5]);
      // Épingles des questions (section Questions) : au pays de la news qui porte la dernière réponse
      const stack = new Map<string, number>();
      for (const { q, g } of L.qPins) {
        const el = qEls.current.get(q.id);
        if (!el) continue;
        const at = g.o && GEO[g.o] ? pj(M, ...GEO[g.o]) : pj(M, UNK[0], UNK[1]);
        const key = g.o ?? "?";
        const i = stack.get(key) ?? 0;
        stack.set(key, i + 1);
        const px = Math.round(at[0] - 13 + i * 30);
        const py = Math.round(at[1] - 40);
        el.style.transform = `translate(${px}px, ${py}px)`;
        taken.push([px, py, px + 26, py + 26]);
      }
      const prio = [...shown].sort((a, b) => Number(b === L.pc) - Number(a === L.pc) || (L.counts.get(b)?.all ?? 0) - (L.counts.get(a)?.all ?? 0));
      for (const [cc, el] of chips.current) {
        if (!shown.has(cc) || !GEO[cc]) el.style.visibility = "hidden";
      }
      for (const cc of prio) {
        const el = chips.current.get(cc);
        const p = pts.get(cc);
        if (!el || !p) continue;
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        const cand: [number, number][] = [
          [10, -h - 4], [-w - 10, -h - 4], [10, 4], [-w - 10, 4], [-w / 2, -h - 12], [-w / 2, 12],
          [22, -h - 20], [-w - 22, -h - 20], [22, 18], [-w - 22, 18], [-w / 2, -h - 30], [-w / 2, 30],
          [40, -h / 2], [-w - 40, -h / 2], [36, -h - 38], [-w - 36, -h - 38], [36, 36], [-w - 36, 36],
        ];
        let ok: [number, number] | null = null;
        for (const [dx, dy] of cand) {
          if (fits(p[0] + dx, p[1] + dy, w, h)) {
            ok = [p[0] + dx, p[1] + dy];
            break;
          }
        }
        if (!ok) {
          el.style.visibility = "hidden";
          continue;
        }
        taken.push([ok[0], ok[1], ok[0] + w, ok[1] + h]);
        el.style.visibility = "visible";
        el.style.transform = `translate(${Math.round(ok[0])}px, ${Math.round(ok[1])}px)`;
        const cx = clamp(p[0], ok[0], ok[0] + w);
        const cy = clamp(p[1], ok[1], ok[1] + h);
        if (Math.hypot(cx - p[0], cy - p[1]) > 9) leaders.push([p[0], p[1], cx, cy]);
      }
    };

    const qpt = (A: number[][], t: number) => {
      const u = 1 - t;
      return [u * u * A[0][0] + 2 * u * t * A[1][0] + t * t * A[2][0], u * u * A[0][1] + 2 * u * t * A[1][1] + t * t * A[2][1]];
    };

    const drawRuler = () => {
      const r = rc.getBoundingClientRect();
      if (!r.width) return;
      const k = dpr();
      rc.width = Math.round(r.width * k);
      rc.height = Math.round(r.height * k);
      rctx.setTransform(k, 0, 0, k, 0, 0);
      const w = r.width;
      const hh = r.height;
      const L = live.current;
      rctx.clearRect(0, 0, w, hh);
      const mx = Math.max(1, ...L.buckets);
      const bw = (w / SPAN) * 3;
      L.buckets.forEach((v, i) => {
        const x = w - (i + 1) * bw;
        const bh = v ? 3 + (v / mx) * (hh - 16) : 1;
        rctx.fillStyle = v ? "rgba(158,197,255,.38)" : "rgba(158,197,255,.12)";
        rctx.fillRect(x + 0.5, hh - bh, bw - 1, bh);
      });
      rctx.font = "500 10px Inter, system-ui, sans-serif";
      for (let i = 0; i < 8; i++) {
        const mid = dubaiMidnight(L.now) - i * 24 * H;
        const age = (L.now - mid) / H;
        if (age <= 0 || age >= SPAN) continue;
        const x = w - (age / SPAN) * w;
        rctx.fillStyle = "rgba(142,151,168,.6)";
        rctx.fillRect(x, 0, 1, hh);
        rctx.fillStyle = "#8e97a8";
        if (x + 50 < w) rctx.fillText(dubaiDay(mid), x + 4, 10);
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const L = live.current;
      const still = rm.matches;
      if (!M) return;
      if (!bg || now - bgAt > 60_000) {
        paintBg();
        L.dirty = true;
      }
      if (L.dirty) {
        place();
        drawRuler();
      }
      const animating = !still || L.blooms.length > 0;
      if (!animating && !L.dirty) return;
      L.dirty = false;
      const tt = (now - t0) / 1000;
      ctx.clearRect(0, 0, M.W, M.Hh);
      if (bg) ctx.drawImage(bg, 0, 0, M.W, M.Hh);
      const P = (cc: string | null) => (cc && GEO[cc] ? pj(M!, ...GEO[cc]) : pj(M!, UNK[0], UNK[1]));
      const sel = (g: G) => (L.pc !== null && involves(g, L.pc)) || (L.topic !== null && g.n.topicIds.includes(L.topic)) || L.reading === g.n.id;
      const any = L.pc !== null || L.topic !== null || L.reading !== null;
      // Arcs : provenance vers chaque pays de reprise
      for (const g of L.gs) {
        if (!g.rep.length) continue;
        const a = P(g.o);
        const on = sel(g);
        const nw = g.n.isNew;
        const al = any ? (on ? 0.9 : 0.06) : 0.22 + clamp((g.n.score - 40) / 160, 0, 0.35);
        for (const cc of g.rep) {
          const b = P(cc);
          const dd = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const A = [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - Math.max(14, dd * 0.3)], b];
          const gr = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
          gr.addColorStop(0, `rgba(158,197,255,${al})`);
          gr.addColorStop(1, nw ? `rgba(240,188,112,${al})` : `rgba(127,224,196,${al})`);
          ctx.strokeStyle = gr;
          ctx.lineWidth = on ? 1.8 : 1;
          ctx.beginPath();
          ctx.moveTo(A[0][0], A[0][1]);
          ctx.quadraticCurveTo(A[1][0], A[1][1], A[2][0], A[2][1]);
          ctx.stroke();
          if (!still && (!any || on)) {
            const kk = Math.max(1, Math.round(g.n.score / 40));
            for (let i = 0; i < kk; i++) {
              const u = (tt * (0.1 + g.n.score / 1000) + i / kk + (g.n.id % 97) / 97) % 1;
              const [x, y] = qpt(A, u);
              ctx.fillStyle = nw ? `rgba(240,188,112,${0.9 * Math.sin(u * Math.PI)})` : `rgba(230,240,255,${0.8 * Math.sin(u * Math.PI)})`;
              ctx.beginPath();
              ctx.arc(x, y, on ? 2.2 : 1.5, 0, 7);
              ctx.fill();
            }
          }
        }
      }
      // Fils des étiquettes
      ctx.strokeStyle = "rgba(158,197,255,.28)";
      ctx.lineWidth = 1;
      for (const [x, y, x2, y2] of leaders) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      // Pays de reprise : losanges ; pays de provenance : anneaux
      const rep = new Map<string, { k: number; on: boolean; nw: boolean }>();
      const org = new Map<string, { k: number; on: boolean; nw: boolean }>();
      for (const g of L.gs) {
        const on = sel(g);
        if (g.o) {
          const x = org.get(g.o) ?? { k: 0, on: false, nw: false };
          x.k++;
          x.on ||= on;
          x.nw ||= g.n.isNew;
          org.set(g.o, x);
        }
        for (const cc of g.rep) {
          const x = rep.get(cc) ?? { k: 0, on: false, nw: false };
          x.k++;
          x.on ||= on;
          x.nw ||= g.n.isNew;
          rep.set(cc, x);
        }
      }
      for (const [cc, { k, on, nw }] of rep) {
        const [x, y] = P(cc);
        const s = 4 + Math.sqrt(k) * 1.8;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.globalAlpha = any && !on && L.pc !== cc ? 0.3 : 1;
        ctx.fillStyle = nw ? AMB : REPR;
        ctx.shadowColor = nw ? AMB : REPR;
        ctx.shadowBlur = 10;
        ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.restore();
      }
      for (const [cc, { k, on }] of org) {
        const [x, y] = P(cc);
        const r = 5 + Math.sqrt(k) * 2.6;
        const hot = L.pc === cc;
        ctx.globalAlpha = any && !on && !hot ? 0.35 : 1;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
        g.addColorStop(0, hot ? "rgba(240,188,112,.26)" : "rgba(158,197,255,.2)");
        g.addColorStop(1, "rgba(158,197,255,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 3, 0, 7);
        ctx.fill();
        ctx.strokeStyle = hot ? AMB : MEDIA;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 7);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // Les news fraîches battent doucement à leur provenance
      if (!still)
        for (const g of L.gs) {
          if (!g.n.isNew || (any && !sel(g))) continue;
          const [x, y] = P(g.o);
          const u = (tt * 0.6 + (g.n.id % 13) / 13) % 1;
          ctx.strokeStyle = `rgba(240,188,112,${0.55 * (1 - u)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(x, y, 7 + u * 18, 0, 7);
          ctx.stroke();
        }
      // Parcours médiatique d'un sujet suivi, pays par pays dans l'ordre d'arrivée
      if (L.route.length) {
        const pts = L.route.map((cc) => P(cc));
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = "rgba(240,188,112,.8)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = "700 10px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        pts.forEach(([x, y], i) => {
          ctx.fillStyle = "#1b1408";
          ctx.strokeStyle = AMB;
          ctx.beginPath();
          ctx.arc(x, y, 8, 0, 7);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = AMB;
          ctx.fillText(String(i + 1), x, y + 3.5);
        });
        ctx.textAlign = "left";
      }
      // Éclosions des news arrivées pendant la lecture
      for (let i = L.blooms.length - 1; i >= 0; i--) {
        const b = L.blooms[i];
        b.t += dt;
        if (b.t > 1.6) {
          L.blooms.splice(i, 1);
          continue;
        }
        if (b.t < 0) continue;
        const [x, y] = P(b.cc);
        const u = b.t / 1.6;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 50 * u + 4);
        g.addColorStop(0, `rgba(240,188,112,${0.7 * (1 - u)})`);
        g.addColorStop(1, "rgba(240,188,112,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 50 * u + 4, 0, 7);
        ctx.fill();
      }
    };

    layout();
    const ro = new ResizeObserver(() => {
      layout();
    });
    ro.observe(host);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        live.current.dirty = true;
        raf = requestAnimationFrame(frame);
      }
    };
    const onRm = () => (live.current.dirty = true);
    rm.addEventListener("change", onRm);
    raf = requestAnimationFrame(frame);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      rm.removeEventListener("change", onRm);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  /* ───────── Gestes ───────── */
  const pick = (cc: string) => {
    const next = pc === cc ? null : cc;
    setPc(next);
    if (next && c.section !== "fil") c.go("fil");
  };
  const setStart = (h: number) => setWin(clamp(Math.round(h), 0, SPAN - WIDTH));
  const onTrack = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = trk.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    const at = (x: number) => {
      const b = el.getBoundingClientRect();
      setStart((1 - (x - b.left) / b.width) * SPAN - WIDTH / 2);
    };
    at(e.clientX);
    el.onpointermove = (ev) => at(ev.clientX);
    el.onpointerup = () => {
      el.onpointermove = null;
      el.onpointerup = null;
    };
  };
  const onWinKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const k: Record<string, number> = { ArrowLeft: win + 3, ArrowRight: win - 3, PageUp: win + 24, PageDown: win - 24, Home: 0, End: SPAN - WIDTH };
    if (!(e.key in k)) return;
    e.preventDefault();
    setStart(k[e.key]);
  };
  const fmt = (age: number) => {
    const ms = d.now - age * H;
    return `${dubaiDay(ms)} ${hm(ms)}`;
  };
  const winText = win < 1 ? "Les dernières 24 heures" : `Du ${fmt(win + WIDTH)} au ${fmt(win)}`;

  /* ───────── Panneau ───────── */
  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;
  const reprised = gs.filter((g) => g.rep.length > 0).length;
  const top = [...gs].sort((a, b) => Number(b.n.isNew || c.arrived.has(b.n.id)) - Number(a.n.isNew || c.arrived.has(a.n.id)) || b.n.priority - a.n.priority).slice(0, 5).map((g) => g.n);
  const travel = [...gs].filter((g) => g.rep.length > 0).sort((a, b) => b.rep.length - a.rep.length || b.n.score - a.n.score).slice(0, 3);
  const estimated = gs.filter((g) => g.o && g.est).length;
  const pcName = pc === "?" ? "Non localisé" : pc ? countryName(pc) : "";
  const pcFeed = pc ? all.filter((g) => involves(g, pc)).sort((a, b) => b.n.firstAt - a.n.firstAt).map((g) => g.n) : [];
  const followed = [...d.topics].filter((t) => t.count > 0).sort((a, b) => b.count - a.count);

  const provChips = (limit: number) => (
    <div className="lb-chips" role="group" aria-label="Provenances">
      {c.section === "fil" && (
        <button type="button" className="lb-btn sm" aria-pressed={!pc} onClick={() => setPc(null)}>
          Le monde
        </button>
      )}
      {ranked.slice(0, limit).map(([cc, x]) => (
        <button key={cc} type="button" className="lb-btn sm" aria-pressed={pc === cc} onClick={() => pick(cc)} aria-label={`${countryName(cc)} : ${plural(x.all, "news")}`}>
          <CountryMark cc={cc} />
          {countryName(cc)}
          <b className="tn lb-mer-n">{x.all}</b>
        </button>
      ))}
      {unknown > 0 && (
        <button type="button" className="lb-btn sm" aria-pressed={pc === "?"} onClick={() => pick("?")}>
          <HelpCircle size={14} strokeWidth={SW} aria-hidden="true" />
          Non localisé
          <b className="tn lb-mer-n">{unknown}</b>
        </button>
      )}
    </div>
  );

  let title: string = c.section === "ensemble" ? "Vue d'ensemble" : secLabel;
  let sub = c.section === "ensemble" ? `D'où viennent les news, où elles sont reprises · ${winText.toLowerCase()}` : SECTION_INTRO[c.section];
  if (c.section === "fil" && pc) {
    title = pc === "?" ? "Non localisé" : `Provenance · ${pcName}`;
    sub = pc === "?" ? "News dont aucun média n'a pu être situé" : "News de la semaine publiées ou reprises par un média de ce pays";
  }
  if (c.section === "sujets") sub = "Choisis un sujet : la carte numérote les pays dans l'ordre où ses news sont arrivées.";

  return (
    <div className="lb-mer">
      <div className="lb-mer-viz">
       <div className="lb-mer-map" ref={viz}>
        <canvas ref={cv} aria-hidden="true" />
        <div className="lb-mer-lay">
          <div className="lb-mer-leg lb-glass" aria-hidden="true">
            <span>
              <i className="ink-m" />
              Premier média
            </span>
            <span>
              <i className="ink-r" />
              Reprise dans un autre pays
            </span>
            <span>
              <i className="ink-n" />
              Nouveau
            </span>
          </div>
          {ranked.map(([cc, x]) =>
            GEO[cc] ? (
              <button
                key={cc}
                type="button"
                className={`lb-mer-pc${x.fresh ? " nw" : ""}${pc && pc !== cc ? " dim" : ""}`}
                aria-pressed={pc === cc}
                aria-label={`${countryName(cc)} : ${plural(x.all, "news")} publiées ou reprises par des médias de ce pays, dont ${x.first} en premier`}
                style={{ visibility: "hidden" }}
                ref={(el) => {
                  if (el) chips.current.set(cc, el);
                  else chips.current.delete(cc);
                }}
                onClick={() => pick(cc)}
              >
                <CountryMark cc={cc} />
                <span className="nm">{countryName(cc)}</span>
                <small className="tn">{x.all}</small>
              </button>
            ) : null,
          )}
          <button type="button" ref={unkEl} className="lb-mer-unk" aria-pressed={pc === "?"} onClick={() => pick("?")}>
            <HelpCircle size={15} strokeWidth={SW} aria-hidden="true" />
            <span>
              Non localisé <b className="tn">{unknown}</b>
            </span>
            <small>aucun média situé</small>
          </button>
          {c.section === "questions" &&
            qPins.map(({ q, g }) => (
              <button
                key={q.id}
                type="button"
                className={`lb-mer-qp${q.progressAt && q.progressAt > d.since ? " ch" : ""}`}
                title={q.text}
                aria-label={`Question : ${q.text}. Ouvrir la dernière news qui y répond`}
                ref={(el) => {
                  if (el) qEls.current.set(q.id, el);
                  else qEls.current.delete(q.id);
                }}
                onClick={() => c.open(g.n.id)}
              >
                <MessageCircleQuestion size={13} strokeWidth={SW} aria-hidden="true" />
              </button>
            ))}
        </div>
       </div>
        <div className="lb-mer-rul lb-glass">
          <div className="lb-mer-rul-h">
            <span className="lb-cap">
              <Clock size={13} strokeWidth={SW} aria-hidden="true" />
              Règle du temps
            </span>
            <span className="t">{winText}</span>
            <button type="button" className="lb-btn sm ghost" onClick={() => c.go("archives")}>
              <Archive size={14} strokeWidth={SW} aria-hidden="true" />
              Archives
            </button>
          </div>
          <div className="lb-mer-trk" ref={trk} onPointerDown={onTrack}>
            <canvas ref={rcv} aria-hidden="true" />
            <div
              className="lb-mer-win"
              tabIndex={0}
              role="slider"
              aria-label="Fenêtre de 24 heures : flèche gauche pour remonter dans la semaine, droite pour revenir vers maintenant"
              aria-valuemin={0}
              aria-valuemax={SPAN - WIDTH}
              aria-valuenow={win}
              aria-valuetext={winText}
              onKeyDown={onWinKey}
              style={{ right: `${(win / SPAN) * 100}%`, width: `${(WIDTH / SPAN) * 100}%` }}
            />
          </div>
        </div>
      </div>
      <aside className="lb-mer-pn lb-glass" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <p>{sub}</p>
        </header>
        <div className="lb-mer-pn-b">
          {c.section === "ensemble" ? (
            <>
              <div className="lb-kpis">
                <div>
                  <b>{gs.length}</b>
                  <span>news dans la fenêtre</span>
                </div>
                <div>
                  <b>{counts.size}</b>
                  <span>pays de médias</span>
                </div>
                <div>
                  <b>{reprised}</b>
                  <span>reprises à l&apos;étranger</span>
                </div>
              </div>
              <p className="lb-cap lb-pad">Provenances</p>
              {provChips(8)}
              <p className="lb-cap lb-pad">À lire d&apos;abord</p>
              <div className="lb-bleed">
                <Feed items={top} c={c} empty="Rien dans cette fenêtre : fais glisser la règle du temps." />
              </div>
              {travel.length > 0 && (
                <>
                  <p className="lb-cap lb-pad">Les plus reprises dans le monde</p>
                  <div className="lb-mer-tr">
                    {travel.map((g) => (
                      <button key={g.n.id} type="button" className="lb-mer-tr-i" onClick={() => c.open(g.n.id)}>
                        <b>{g.n.title}</b>
                        <span className="lb-mer-path">
                          {g.o ? <CountryMark cc={g.o} /> : <HelpCircle size={13} strokeWidth={SW} aria-hidden="true" />}
                          <span>{g.o ? countryName(g.o) : "Non localisé"}</span>
                          <Route size={13} strokeWidth={SW} aria-hidden="true" />
                          <span>{g.rep.map(countryName).join(", ")}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <p className="lb-hint">
                Le pays d&apos;un média vient de la liste des rédactions ; sinon il est estimé par la langue de l&apos;article ou son domaine
                {estimated > 0 ? ` (${plural(estimated, "provenance estimée", "provenances estimées")} ici)` : ""}. Un média anglophone qu&apos;on ne sait pas situer reste non localisé.
              </p>
            </>
          ) : c.section === "fil" && pc ? (
            <>
              {provChips(10)}
              <div className="lb-bleed">
                <Feed items={pcFeed} c={c} empty="Aucune news de ce pays cette semaine." />
              </div>
            </>
          ) : c.section === "fil" ? (
            <>
              {provChips(10)}
              <SectionBody c={c} theme={theme} onTheme={setTheme} />
            </>
          ) : c.section === "sujets" ? (
            <>
              {followed.length > 0 && (
                <>
                  <p className="lb-cap lb-pad">Parcours sur la carte</p>
                  <div className="lb-chips" role="group" aria-label="Sujet dessiné sur la carte">
                    {followed.map((t) => (
                      <button key={t.id} type="button" className="lb-btn sm" aria-pressed={topic === t.id} onClick={() => setTopic(topic === t.id ? null : t.id)}>
                        <Route size={14} strokeWidth={SW} aria-hidden="true" />
                        {t.name}
                      </button>
                    ))}
                  </div>
                  {topic !== null && (
                    <ol className="lb-mer-route">
                      {route.length ? (
                        route.map((cc) => (
                          <li key={cc}>
                            <CountryMark cc={cc} />
                            {countryName(cc)}
                          </li>
                        ))
                      ) : (
                        <li className="none">Aucun média situé pour ce sujet cette semaine.</li>
                      )}
                    </ol>
                  )}
                </>
              )}
              <SectionBody c={c} />
            </>
          ) : (
            <>
              {c.section === "questions" && qPins.length > 0 && <p className="lb-hint lb-mer-top">Chaque épingle marque, sur la carte, le pays de la news qui porte la dernière réponse.</p>}
              <SectionBody c={c} />
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
