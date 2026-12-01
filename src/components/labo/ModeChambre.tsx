"use client";
/**
 * Mode « Chambre du temps » (maquette V37, 1/12/2026) : un couloir de plans datés qui s'enfonce vers le passé.
 * Devant, thème par thème, ce qui a changé depuis une borne (par défaut ta visite précédente), en regard de ce
 * qui était là avant. Il n'existe pas encore de suivi « lu / non lu » par news : les repères sont la visite
 * précédente (cookie de visite) et ton avis (Intéressant). Une news « a bougé » quand une news plus ancienne que
 * la borne a reçu un article après elle (dernière activité). Les news arrivées pendant la visite attendent dans
 * une poignée ambre : la chambre ne bouge pas tant que tu ne les intègres pas.
 */
import "./mode-chambre.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Clock, Hand, History, Hourglass, ThumbsUp } from "lucide-react";
import type { LaboData, LaboNews, LaboTheme } from "@/lib/labo";
import { AMBER, Feed, Flag, SECTION_INTRO, SW, SectionBody, ago, dayLabel, hexA, plural, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const H = 3600_000;
const DAY = 24 * H;
const TZ = "Asia/Dubai";
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const jit = (i: number) => ((Math.imul(i + 1, 2654435761) >>> 0) % 10007) / 10007;
const dayKey = (ms: number) => new Date(ms).toLocaleDateString("sv-SE", { timeZone: TZ });
/** Heure à la française : « 20 h 30 » */
const hh = (ms: number) => {
  const [h, m] = new Date(ms).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).split(":");
  return `${Number(h)} h ${m}`;
};
/** « aujourd'hui, 9 h 05 », « hier, 20 h 30 », « ven. 27 nov., 20 h 30 » */
function when(ms: number, now: number) {
  const k = dayKey(ms);
  if (k === dayKey(now)) return `aujourd'hui, ${hh(ms)}`;
  if (k === dayKey(now - DAY)) return `hier, ${hh(ms)}`;
  return `${dayLabel(k)}, ${hh(ms)}`;
}

type Borne = { key: string; label: string; cap: string; at: number; visit: boolean };
type Change = { n: LaboNews; kind: "nouveau" | "arrivee" | "bouge" };
type ThemeState = { t: LaboTheme; changes: Change[]; arrivals: number; moved: number; was: LaboNews | null; wasLiked: boolean; nw: boolean };
type Frame = { label: string; at: number };

/** Plans du couloir : maintenant, les trois derniers tris (:59), puis un plan par jour civil (Dubaï) */
function framesOf(d: LaboData): Frame[] {
  const out: Frame[] = [{ label: "maintenant", at: d.now }];
  const tri = d.lastScore && d.lastScore <= d.now ? d.lastScore : null;
  if (tri) for (let j = 0; j < 3; j++) out.push({ label: `tri de ${hh(tri - j * H)}`, at: tri - j * H });
  d.days.forEach((x, i) => {
    const at = Date.parse(`${x.day}T00:00:00+04:00`);
    out.push({ label: i === 0 ? "aujourd'hui, 0 h" : i === 1 ? "hier" : dayLabel(x.day), at });
  });
  // Toujours du plus récent au plus ancien, sans doublon
  return out.sort((a, b) => b.at - a.at).filter((f, i, a) => i === 0 || f.at < a[i - 1].at - 60_000);
}
/** Profondeur (en plans, fractionnaire) d'un instant dans le couloir */
function depthOf(frames: Frame[], at: number) {
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (at <= a.at && at >= b.at) return i + (a.at - at) / Math.max(1, a.at - b.at);
  }
  return at > frames[0].at ? 0 : frames.length - 1;
}

function stateOf(t: LaboTheme, news: LaboNews[], at: number, fresh: (n: LaboNews) => boolean): ThemeState {
  const all = news.filter((n) => n.theme === t.slug);
  const arr = all.filter((n) => n.firstAt >= at).sort((a, b) => Number(fresh(b)) - Number(fresh(a)) || b.score - a.score);
  const mov = all.filter((n) => n.firstAt < at && n.latestAt >= at).sort((a, b) => b.latestAt - a.latestAt);
  const changes: Change[] = [...arr.map((n): Change => ({ n, kind: fresh(n) ? "nouveau" : "arrivee" })), ...mov.map((n): Change => ({ n, kind: "bouge" }))];
  // Ce qui était là avant la borne : ce que tu as jugé intéressant, sinon ce qui menait le thème
  const before = all.filter((n) => n.firstAt < at);
  const liked = before.filter((n) => n.verdict === 1).sort((a, b) => b.firstAt - a.firstAt)[0];
  const top = [...before].sort((a, b) => b.score - a.score || b.firstAt - a.firstAt)[0];
  return { t, changes, arrivals: arr.length, moved: mov.length, was: liked ?? top ?? null, wasLiked: !!liked, nw: arr.some(fresh) };
}

const KIND: Record<Change["kind"], string> = { nouveau: "Nouveau", arrivee: "Arrivée", bouge: "A bougé" };

function ChangeBtn({ ch, c }: { ch: Change; c: Ctx }) {
  const { n } = ch;
  return (
    <button type="button" className={`lb-ch-it${ch.kind === "nouveau" ? " nw" : ""}`} onClick={() => c.open(n.id)}>
      <b>{n.title}</b>
      <small>
        <span className={`k ${ch.kind}`}>{KIND[ch.kind]}</span>
        <span className="lb-src">
          <Flag n={n} />
          {n.source ?? "Source"}
        </span>
        <span>{ch.kind === "bouge" ? `nouvel article ${ago(n.latestAt, c.d.now)}` : ago(n.firstAt, c.d.now)}</span>
      </small>
    </button>
  );
}

function Card({ s, c, b, past, onPast, style }: { s: ThemeState; c: Ctx; b: Borne; past: boolean; onPast: (v: boolean | null) => void; style: React.CSSProperties }) {
  const first = s.changes[0];
  const rest = s.changes.slice(1);
  const srcs = [...new Set(rest.map((x) => x.n.source).filter((x): x is string => !!x))].slice(0, 2);
  const tm = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    held.current = false;
    tm.current = setTimeout(() => {
      held.current = true;
      onPast(true);
    }, 320);
  };
  const up = () => {
    if (tm.current) clearTimeout(tm.current);
    tm.current = null;
    if (held.current) onPast(false);
  };
  return (
    <article
      className={`lb-ch-cd lb-glass${s.nw ? " inj" : ""}${past ? " past" : ""}`}
      style={style}
      aria-label={`${s.t.name} : ${s.changes.length ? plural(s.changes.length, "changement") : "inchangé"}`}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={up}
      onContextMenu={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        // Un appui long montre l'état antérieur : il n'ouvre pas la news en relâchant
        if (held.current) {
          held.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <header>
        <span className="lb-dot" style={{ background: s.t.color }} aria-hidden="true" />
        <h3>{s.t.name}</h3>
        <span className={`lb-chip${s.nw ? " nw" : ""}`}>{s.changes.length ? `+${s.changes.length} depuis` : "inchangé"}</span>
        <button type="button" className="lb-ch-pb" aria-pressed={past} aria-label={`Voir ce qui était là avant la borne, ${s.t.name}`} title="État antérieur" onClick={() => onPast(null)}>
          <History size={15} strokeWidth={SW} aria-hidden="true" />
        </button>
      </header>
      <div className="pair">
        <div className="was">
          <span className="lbl">{b.visit ? "À ta visite" : b.cap}</span>
          {s.was ? (
            <button type="button" className="lb-ch-was" onClick={() => c.open(s.was!.id)}>
              <span className="t">{s.was.title}</span>
              <small>
                {s.wasLiked ? (
                  <>
                    <ThumbsUp size={12} strokeWidth={SW} aria-hidden="true" />
                    Tu l&apos;as jugée intéressante
                  </>
                ) : (
                  <>En tête du thème · {s.was.score}</>
                )}
              </small>
            </button>
          ) : (
            <p className="lb-ch-none">Rien de plus ancien dans la semaine chargée.</p>
          )}
        </div>
        <div className="axis" aria-hidden="true">
          <ChevronRight size={14} strokeWidth={SW} />
        </div>
        <div className="now">
          <span className="lbl">{first ? "Premier changement" : "Depuis"}</span>
          {first ? <ChangeBtn ch={first} c={c} /> : <p className="lb-ch-none">Rien de neuf dans ce thème.</p>}
          {rest.length > 0 && (
            <p className="more">
              {s.arrivals > 0 && plural(s.arrivals, "arrivée")}
              {s.arrivals > 0 && s.moved > 0 && ", "}
              {s.moved > 0 && `${s.moved} qui ${s.moved > 1 ? "ont" : "a"} bougé`}
              {srcs.length > 0 && ` · ${srcs.join(", ")}`}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

/** Cadran : temps écoulé depuis le dernier mouvement d'un sujet, sur une semaine */
function Dial({ u, nw }: { u: number; nw: boolean }) {
  const a = u * 2 * Math.PI - Math.PI / 2;
  const ex = 27 + 22 * Math.cos(a);
  const ey = 27 + 22 * Math.sin(a);
  return (
    <svg width="54" height="54" viewBox="0 0 54 54" aria-hidden="true">
      <circle cx="27" cy="27" r="22" fill="none" stroke="rgba(120,132,152,.3)" strokeWidth="1.5" />
      {u > 0.003 && <path d={`M27 5 A22 22 0 ${u > 0.5 ? 1 : 0} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`} fill="none" stroke={nw ? AMBER : "#cfd5df"} strokeWidth="2.5" strokeLinecap="round" />}
      <path d={`M27 27 L${(27 + 14 * Math.cos(a)).toFixed(2)} ${(27 + 14 * Math.sin(a)).toFixed(2)}`} stroke="#e8ecf3" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="27" cy="27" r="2" fill="#e8ecf3" />
    </svg>
  );
}

export function ModeChambre({ c }: { c: Ctx }) {
  const { d } = c;
  const [bi, setBi] = useState(0);
  const [past, setPast] = useState<Set<string>>(new Set());
  const [allPast, setAllPast] = useState(false);
  const [integrated, setIntegrated] = useState<Set<number>>(new Set());
  const [phone, setPhone] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const hdl = useRef<HTMLButtonElement>(null);

  const bornes = useMemo<Borne[]>(() => {
    const out: Borne[] = [];
    if (d.knownVisit) out.push({ key: "visite", label: "Ta dernière visite", cap: "À ta visite", at: d.since, visit: true });
    out.push({ key: "24h", label: "24 h", cap: "Il y a 24 h", at: d.now - DAY, visit: false });
    out.push({ key: "3j", label: "3 jours", cap: "Il y a 3 jours", at: d.now - 3 * DAY, visit: false });
    out.push({ key: "7j", label: "7 jours", cap: "Il y a 7 jours", at: d.now - 7 * DAY, visit: false });
    return out.sort((a, b) => b.at - a.at);
  }, [d.knownVisit, d.since, d.now]);
  const b = bornes[Math.min(bi, bornes.length - 1)];

  // Arrivées pendant la visite : elles attendent dans la poignée tant qu'elles ne sont pas intégrées
  const waiting = useMemo(() => [...c.arrived].filter((id) => !integrated.has(id)), [c.arrived, integrated]);
  const news = useMemo(() => {
    const w = new Set(waiting);
    return d.news.filter((n) => !w.has(n.id));
  }, [d.news, waiting]);
  const fresh = useMemo(() => (n: LaboNews) => n.isNew || c.arrived.has(n.id), [c.arrived]);
  const states = useMemo(() => d.themes.map((t) => stateOf(t, news, b.at, fresh)), [d.themes, news, b.at, fresh]);
  const changed = useMemo(() => news.filter((n) => n.firstAt >= b.at || n.latestAt >= b.at), [news, b.at]);
  const nArr = changed.filter((n) => n.firstAt >= b.at).length;
  const frames = useMemo(() => framesOf(d), [d]);

  const live = useRef({ frames, depth: depthOf(frames, b.at), borneLabel: "", pending: d.pending ?? 0, push: 0, phone: false });
  live.current.frames = frames;
  live.current.depth = depthOf(frames, b.at);
  live.current.borneLabel = b.visit ? `${hh(b.at)} · ta dernière visite` : `${b.label} · borne`;
  live.current.pending = d.pending ?? 0;
  live.current.phone = phone;

  useEffect(() => {
    const mq = matchMedia("(max-width: 760px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // P maintenu : toutes les cartes montrent l'état antérieur
  const reading = useRef(c.reading);
  reading.current = c.reading;
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if ((e.key === "p" || e.key === "P") && !e.repeat && reading.current === null && !el?.closest("input, textarea, [contenteditable]")) setAllPast(true);
    };
    const ku = (e: KeyboardEvent) => {
      if (e.key === "p" || e.key === "P") setAllPast(false);
    };
    const blur = () => setAllPast(false);
    document.addEventListener("keydown", kd);
    document.addEventListener("keyup", ku);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("keydown", kd);
      document.removeEventListener("keyup", ku);
      window.removeEventListener("blur", blur);
    };
  }, []);

  /* ───────── Couloir du temps (canvas) ───────── */
  useEffect(() => {
    const canvas = cv.current;
    const hostEl = host.current;
    if (!canvas || !hostEl) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0;
    let Hh = 0;
    const RR = { x: 0, y: 0, w: 1, h: 1, cx: 0, cy: 0 };
    const fit = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      W = r.width;
      Hh = r.height;
      const rmEl = room.current;
      if (live.current.phone || !rmEl) Object.assign(RR, { x: 18, y: 26, w: W - 36, h: Hh - 52 });
      else {
        const q = rmEl.getBoundingClientRect();
        Object.assign(RR, { x: q.left - r.left - 10, y: q.top - r.top - 10, w: q.width + 20, h: q.height + 20 });
      }
      RR.cx = RR.x + RR.w / 2;
      RR.cy = RR.y + RR.h / 2;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    if (room.current) ro.observe(room.current);

    const frameRect = (k: number) => {
      const s = 1 / (1 + Math.max(-0.6, k) * 0.42);
      return { x: RR.cx + (RR.x - RR.cx) * s, y: RR.cy + (RR.y - RR.cy) * s, w: RR.w * s, h: RR.h * s, s };
    };
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.max(0, r));
      else ctx.rect(x, y, w, h);
    };
    const perim = (u: number): [number, number] => {
      const P = 2 * (RR.w + RR.h);
      let q = (((u % 1) + 1) % 1) * P;
      if (q < RR.w) return [RR.x + q, RR.y];
      q -= RR.w;
      if (q < RR.h) return [RR.x + RR.w, RR.y + q];
      q -= RR.h;
      if (q < RR.w) return [RR.x + RR.w - q, RR.y + RR.h];
      q -= RR.w;
      return [RR.x, RR.y + RR.h - q];
    };
    const streaks = Array.from({ length: 90 }, (_, i) => ({ u: jit(i), v: jit(i + 300), d: jit(i + 600) * 14 }));
    // Antichambre : les news collectées qui attendent le tri tournent sur le pourtour
    const ante = Array.from({ length: 12 }, (_, i) => ({ u: i / 12 + jit(i + 900) * 0.04, t: 0 }));
    let cd = live.current.depth - 2;
    let push = 0;
    let seenPush = live.current.push;
    let raf = 0;
    let last = performance.now();
    const t0 = last;
    const frame = (nowT: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (nowT - last) / 1000);
      last = nowT;
      const t = (nowT - t0) / 1000;
      const still = rm.matches;
      const L = live.current;
      const ph = L.phone;
      const target = L.depth - 2;
      cd = still ? target : lerp(cd, target, 1 - Math.exp(-dt * 2.2));
      if (L.push !== seenPush) {
        seenPush = L.push;
        push = still ? 0 : -1;
      }
      push = still ? 0 : lerp(push, 0, 1 - Math.exp(-dt * 2.5));
      const sway = still ? 0 : Math.sin(t * 0.2) * 6;
      RR.cx += (RR.x + RR.w / 2 + sway - RR.cx) * 0.05;
      ctx.clearRect(0, 0, W, Hh);
      const busy = L.pending > 0;

      // Filets de temps qui viennent vers toi
      ctx.lineWidth = 1;
      for (const s of streaks) {
        if (!still) s.d -= dt * 0.5 * (busy ? 1.6 : 1);
        if (s.d < 0.05) s.d = 14;
        const f = frameRect(s.d);
        const f2 = frameRect(s.d + 0.25);
        ctx.strokeStyle = `rgba(200,214,240,${0.35 * (1 - s.d / 14)})`;
        ctx.beginPath();
        ctx.moveTo(f2.x + f2.w * s.u, f2.y + f2.h * s.v);
        ctx.lineTo(f.x + f.w * s.u, f.y + f.h * s.v);
        ctx.stroke();
      }

      // Plans : un état daté par plan
      ctx.font = `500 ${ph ? 10 : 11}px Inter, sans-serif`;
      ctx.textBaseline = "bottom";
      // Libellés au milieu du bord haut : la fenêtre centrale reste visible entre les cartes
      ctx.textAlign = "center";
      const F = L.frames;
      for (let k = F.length - 1; k >= 0; k--) {
        const dd = k + push - cd;
        if (dd < -0.5) continue;
        const f = frameRect(dd);
        const near = dd < 0 ? clamp(1 + dd * 2, 0, 1) : 1;
        const a = near * clamp(1 - dd / 13, 0.05, 1);
        rr(f.x, f.y, f.w, f.h, 18 * f.s);
        ctx.strokeStyle = `rgba(160,176,205,${0.4 * a})`;
        ctx.lineWidth = 1;
        ctx.stroke();
        if (dd > 0.3 && f.w > (ph ? 150 : 330) && Math.abs(k - L.depth) > (ph ? 1.2 : 0.35)) {
          ctx.fillStyle = `rgba(176,186,205,${0.75 * a})`;
          ctx.fillText(F[k].label, f.x + f.w / 2, f.y - 3);
        }
      }
      // La borne : un plan en pointillé, à sa profondeur exacte
      {
        const dd = L.depth + push - cd;
        if (dd > -0.5) {
          const f = frameRect(dd);
          const a = clamp(1 - dd / 13, 0.1, 1);
          rr(f.x, f.y, f.w, f.h, 18 * f.s);
          ctx.strokeStyle = `rgba(235,240,250,${0.85 * a})`;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([6, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = `rgba(240,244,250,${a})`;
          ctx.fillText(L.borneLabel, f.x + f.w / 2, f.y - 3);
        }
      }
      // Nouvel état intégré : il arrive par l'avant
      if (push < -0.02) {
        const f = frameRect(push);
        rr(f.x, f.y, f.w, f.h, 18);
        ctx.strokeStyle = hexA(AMBER, clamp(-push, 0, 1) * 0.8);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // Point de fuite
      const v = frameRect(14);
      const vx = v.x + v.w / 2;
      const vy = v.y + v.h / 2;
      const g = ctx.createRadialGradient(vx, vy, 0, vx, vy, 90);
      g.addColorStop(0, "rgba(190,206,240,.18)");
      g.addColorStop(1, "rgba(190,206,240,0)");
      ctx.fillStyle = g;
      ctx.fillRect(vx - 90, vy - 90, 180, 180);
      // Antichambre : une lueur par news en attente du tri (au plus 12)
      const nA = Math.min(ante.length, L.pending);
      for (let i = 0; i < nA; i++) {
        const p = ante[i];
        if (!still) p.u += dt * 0.012;
        p.t = still ? 1 : Math.min(1, p.t + dt / 2);
        const [px, py] = perim(p.u);
        const f = frameRect(lerp(13, 0, ease(p.t)));
        const x = f.x + f.w * ((px - RR.x) / RR.w);
        const y = f.y + f.h * ((py - RR.y) / RR.h);
        const gg = ctx.createRadialGradient(x, y, 0, x, y, 12);
        gg.addColorStop(0, "rgba(223,231,247,.7)");
        gg.addColorStop(1, "rgba(223,231,247,0)");
        ctx.fillStyle = gg;
        ctx.fillRect(x - 12, y - 12, 24, 24);
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, 7);
        ctx.fill();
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
  }, [phone]);

  const integrate = () => {
    if (!waiting.length) return;
    setIntegrated((s) => new Set([...s, ...waiting]));
    live.current.push++;
  };
  // Poignée : glisser vers la chambre (ou Entrée, ou un clic)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const hdDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const hdMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = drag.current;
    const el = hdl.current;
    if (!g || !el) return;
    const dd = Math.min(0, phone ? e.clientY - g.y : e.clientX - g.x);
    if (dd < -4) g.moved = true;
    el.style.transform = phone ? `translateY(${dd}px)` : `translate(${dd}px, -50%)`;
    if (dd < -70) {
      drag.current = null;
      el.style.transform = "";
      integrate();
    }
  };
  const hdUp = () => {
    if (hdl.current) hdl.current.style.transform = "";
    drag.current = null;
  };

  const togglePast = (slug: string, v: boolean | null) =>
    setPast((s) => {
      const n = new Set(s);
      const on = v === null ? !n.has(slug) : v;
      if (on) n.add(slug);
      else n.delete(slug);
      return n;
    });

  const sec = c.section;
  const secLabel = SECTIONS.find((s) => s.key === sec)!.label;
  const half = Math.ceil(states.length / 2);
  const rows = Math.max(1, half);
  const showBar = sec === "ensemble" || sec === "fil" || sec === "sujets" || sec === "questions";
  const sinceTxt = b.visit ? `ta dernière visite, ${when(b.at, d.now)}` : `${b.label} (${when(b.at, d.now)})`;

  let body: React.ReactNode = null;
  let h2: string = secLabel;
  let intro = SECTION_INTRO[sec];
  if (sec === "fil") {
    const old = news
      .filter((n) => n.firstAt < b.at)
      .sort((x, y) => y.firstAt - x.firstAt)
      .slice(0, 10);
    const arr = news.filter((n) => n.firstAt >= b.at).sort((x, y) => y.firstAt - x.firstAt);
    const mov = news.filter((n) => n.firstAt < b.at && n.latestAt >= b.at).sort((x, y) => y.latestAt - x.latestAt);
    h2 = b.visit ? "Depuis ta dernière visite" : `Depuis ${b.label}`;
    intro = `${plural(arr.length, "arrivée")} et ${mov.length} ${mov.length > 1 ? "news anciennes qui ont" : "news ancienne qui a"} bougé, en regard de ce qui était là avant (${when(b.at, d.now)}).`;
    body = (
      <div className="lb-ch-cmp">
        <div className="old">
          <h4 className="lb-cap">Avant la borne · les dix dernières</h4>
          <div className="lb-bleed">
            <Feed items={old} c={c} empty="Rien de plus ancien dans la semaine chargée." />
          </div>
        </div>
        <div>
          <h4 className="lb-cap">Arrivées depuis la borne</h4>
          <div className="lb-bleed">
            <Feed items={arr} c={c} empty="Aucune arrivée depuis la borne." />
          </div>
          {mov.length > 0 && (
            <>
              <h4 className="lb-cap lb-ch-h4">Plus anciennes, qui ont bougé depuis</h4>
              <div className="lb-ch-mv">
                {mov.slice(0, 30).map((n) => (
                  <ChangeBtn key={n.id} ch={{ n, kind: "bouge" }} c={c} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );
  } else if (sec === "sujets") {
    h2 = "Horloges des sujets suivis";
    intro = "Chaque cadran montre le temps écoulé depuis le dernier mouvement du sujet, sur une semaine. Ambre : arrivé depuis ta visite.";
    body = d.topics.length ? (
      <div className="lb-ch-two">
        {[...d.topics]
          .map((t) => {
            const its = news.filter((n) => n.topicIds.includes(t.id)).sort((x, y) => y.latestAt - x.latestAt);
            return { t, its, last: its[0]?.latestAt ?? null };
          })
          .sort((x, y) => (y.last ?? 0) - (x.last ?? 0))
          .map(({ t, its, last }) => {
            const u = last === null ? 1 : clamp((d.now - last) / (7 * DAY), 0, 1);
            const nw = its.some((n) => n.latestAt === last && fresh(n));
            const since = its.filter((n) => n.firstAt >= b.at).length;
            const ms = d.milestones.filter((m) => m.topicId === t.id).sort((x, y) => y.date.localeCompare(x.date))[0];
            return (
              <div key={t.id} className="lb-card lb-ch-clock">
                <Dial u={u} nw={nw} />
                <span className="t">
                  <b>{t.name}</b>
                  <span className="m">
                    {last === null ? "Aucune news chargée cette semaine" : `Dernier mouvement ${ago(last, d.now)}`}
                    {since > 0 && ` · ${since} depuis la borne`}
                  </span>
                  {its[0] && (
                    <button type="button" className="serif" onClick={() => c.open(its[0].id)}>
                      {its[0].title}
                    </button>
                  )}
                  {ms && (
                    <span className="j">
                      Dernier jalon, {dayLabel(ms.date)} : {ms.title}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
      </div>
    ) : (
      <SectionBody c={c} />
    );
  } else if (sec === "questions") {
    h2 = "Réponses en regard";
    intro = "Ce que la question avait à ta visite, et ce qu'elle a maintenant. L'ancienne réponse n'est pas gardée : on compare les news citées, datées.";
    body = d.questions.length ? (
      <div className="lb-cards">
        {d.questions.map((q) => {
          const hits = q.hits.map((id) => news.find((n) => n.id === id)).filter((x): x is LaboNews => !!x);
          const before = hits.filter((n) => n.firstAt < b.at);
          const after = hits.filter((n) => n.firstAt >= b.at);
          const moved = q.progressAt !== null && q.progressAt >= b.at;
          return (
            <div key={q.id} className={`lb-card lb-q${moved ? " chg" : ""}`}>
              <h4>{q.text}</h4>
              <div className="lb-ch-qr">
                <div className="a">
                  <span className="lb-cap">{b.visit ? "À ta visite" : b.cap}</span>
                  <p>{before.length ? `${plural(before.length, "news citée", "news citées")}.` : "Aucune news citée."}</p>
                  {before.length > 0 && (
                    <div className="lb-bleed">
                      <Feed items={before.slice(0, 3)} c={c} />
                    </div>
                  )}
                </div>
                <div className="b">
                  <span className="lb-cap">Maintenant{q.progressAt ? ` · mise à jour ${ago(q.progressAt, d.now)}` : ""}</span>
                  <p className="serif">{q.summary ?? "Pas encore de réponse : la question attend ses premières news."}</p>
                  {q.open && <p className="lb-q-open">Reste ouvert : {q.open}</p>}
                  <span className={`lb-chip${moved ? " nw" : ""}`}>{moved ? "A avancé depuis la borne" : "Inchangée depuis la borne"}</span>
                  {after.length > 0 && (
                    <div className="lb-bleed">
                      <Feed items={after.slice(0, 3)} c={c} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    ) : (
      <SectionBody c={c} />
    );
  } else if (sec !== "ensemble") {
    body = <SectionBody c={c} />;
  }

  return (
    <section className={`lb-ch${waiting.length ? " live" : ""}`} aria-label="Chambre du temps">
      <div className="lb-ch-tun" ref={host}>
        <canvas ref={cv} aria-hidden="true" />
        <div className="lb-ch-ph" aria-hidden="true">
          <b className="tn">{changed.length}</b>
          <span>{changed.length > 1 ? "changements" : "changement"} depuis la borne</span>
        </div>
      </div>
      <header className="lb-ch-hd">
        <div className="lb-ch-br lb-glass">
          <span className="hg" aria-hidden="true">
            <Hourglass size={19} strokeWidth={SW} />
          </span>
          <span>
            <b>Chambre du temps</b>
            <small>{d.knownVisit ? `Deux états en regard · visite précédente ${when(d.since, d.now)}` : "Visite précédente inconnue : repère sur 24 h"}</small>
          </span>
        </div>
        <p className="lb-ch-leg">
          <span>
            <i className="a" aria-hidden="true" />
            Nouveau depuis ta visite
          </span>
          <span>Repères : ta visite et ton avis, pas encore de suivi lu ou non lu</span>
        </p>
      </header>

      {showBar && (
        <div className="lb-ch-bt lb-glass" role="group" aria-label="Borne de départ">
          <span className="lab">
            <Clock size={14} strokeWidth={SW} aria-hidden="true" />
            Depuis
          </span>
          <div className="stops">
            {bornes.map((x, i) => (
              <button key={x.key} type="button" aria-pressed={x.key === b.key} title={when(x.at, d.now)} onClick={() => setBi(i)}>
                {x.visit ? `${x.label} · ${hh(x.at)}` : x.label}
              </button>
            ))}
          </div>
          {sec === "ensemble" && (
            <span className="hold">
              <Hand size={14} strokeWidth={SW} aria-hidden="true" />
              État antérieur : maintiens une carte ou la touche <span className="kbd">P</span>
            </span>
          )}
        </div>
      )}

      <div className={`lb-ch-room${sec === "ensemble" ? "" : " sec"}`} ref={room} aria-live="polite">
        {sec === "ensemble" ? (
          <div className="lb-ch-grid" style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
            {states.map((s, i) => (
              <Card
                key={s.t.slug}
                s={s}
                c={c}
                b={b}
                past={allPast || past.has(s.t.slug)}
                onPast={(v) => togglePast(s.t.slug, v)}
                style={phone ? {} : { gridColumn: i < half ? 1 : 3, gridRow: (i < half ? i : i - half) + 1 }}
              />
            ))}
            <div className="lb-ch-win" aria-hidden="true" style={phone ? {} : { gridRow: `1 / ${rows + 1}` }}>
              <span className="lb-cap">Le couloir du temps</span>
              <b className="tn">{changed.length}</b>
              <span>
                {changed.length > 1 ? "changements" : "changement"} depuis {sinceTxt}
              </span>
              <span className="d">
                {plural(nArr, "arrivée")} · {changed.length - nArr} {changed.length - nArr > 1 ? "anciennes qui ont" : "ancienne qui a"} bougé
              </span>
            </div>
          </div>
        ) : (
          <section className="lb-ch-sec lb-glass" aria-label={secLabel}>
            <div className="lb-ch-sec-h">
              <div>
                <h2>{h2}</h2>
                <p>{intro}</p>
              </div>
              <button type="button" className="lb-btn sm" onClick={() => c.go("ensemble")}>
                <ArrowLeft size={14} strokeWidth={SW} aria-hidden="true" />
                Retour à la chambre
              </button>
            </div>
            <div className="lb-ch-sec-b">{body}</div>
          </section>
        )}
      </div>

      <button
        ref={hdl}
        type="button"
        className={`lb-ch-hdl${waiting.length ? " on" : ""}`}
        aria-hidden={!waiting.length}
        tabIndex={waiting.length ? 0 : -1}
        aria-label={`Intégrer le nouvel état : ${plural(waiting.length, "news arrivée", "news arrivées")} pendant ta visite`}
        onPointerDown={hdDown}
        onPointerMove={hdMove}
        onPointerUp={hdUp}
        onPointerCancel={hdUp}
        onClick={integrate}
      >
        <b className="tn">+{waiting.length}</b>
        <span>Nouvel état</span>
        <span className="grip" aria-hidden="true" />
        <span>Glisser pour intégrer</span>
      </button>
      {/* Repère pour les lecteurs d'écran : les news arrivées ne sont pas encore dans la chambre */}
      {waiting.length > 0 && <p className="lb-ch-sr">{plural(waiting.length, "news arrivée", "news arrivées")} pendant ta visite, pas encore intégrées.</p>}
    </section>
  );
}
