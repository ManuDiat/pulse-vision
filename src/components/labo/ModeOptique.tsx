"use client";
/**
 * Mode « Table d'optique » (maquette V38, 1/12/2026) : trois plans de verre alignés sur un banc (thèmes,
 * événements, articles) et un plan de lecture. Un faisceau traverse ce qui est choisi. La règle du temps
 * change la focale ; une mise à jour ne fait bouger que des repères ambre, jamais le texte ouvert.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Aperture, ChevronRight, Clock, FileText, Layers, Sparkles } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { LangFlag } from "@/components/Flags";
import { Feed, Reader, SECTION_INTRO, SW, SectionBody, ago, plural, themeOf, type Ctx } from "./parts";
import { SECTIONS } from "./modes";

const RULER: [string, number][] = [
  ["3 heures", 3],
  ["Aujourd'hui", 24],
  ["48 h", 48],
  ["Semaine", 24 * 7],
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function ModeOptique({ c }: { c: Ctx }) {
  const { d } = c;
  const [ruler, setRuler] = useState(1);
  const hours = RULER[ruler][1];
  const inWindow = (n: LaboNews) => d.now - n.firstAt <= hours * 3600_000;
  const counts = useMemo(() => {
    const m = new Map<string, { all: number; fresh: number }>();
    for (const t of d.themes) m.set(t.slug, { all: 0, fresh: 0 });
    for (const n of d.news) {
      if (d.now - n.firstAt > hours * 3600_000) continue;
      const x = m.get(n.theme);
      if (!x) continue;
      x.all++;
      if (n.isNew || c.arrived.has(n.id)) x.fresh++;
    }
    return m;
  }, [d, hours, c.arrived]);
  const topTheme = useMemo(() => [...d.news].sort((a, b) => b.priority - a.priority)[0]?.theme ?? d.themes[0]?.slug ?? "", [d]);
  const [theme, setTheme] = useState(topTheme);
  const events = useMemo(
    () =>
      d.news
        .filter((n) => n.theme === theme && d.now - n.firstAt <= hours * 3600_000)
        .sort((a, b) => Number(b.isNew || c.arrived.has(b.id)) - Number(a.isNew || c.arrived.has(a.id)) || b.priority - a.priority),
    [d, theme, hours, c.arrived],
  );
  const [ev, setEv] = useState<number | null>(null);
  const evId = ev !== null && events.some((n) => n.id === ev) ? ev : (events[0]?.id ?? null);
  const evNews = d.news.find((n) => n.id === evId) ?? null;
  const [dep, setDep] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  // À l'ouverture, la news la plus prioritaire du thème est déjà déployée dans le plan de lecture
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || c.reading !== null || !events[0] || c.section !== "ensemble") return;
    opened.current = true;
    c.open(events[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickTheme = (t: string) => {
    setTheme(t);
    setEv(null);
    setDep(1);
  };
  const pickEv = (id: number) => {
    setEv(id);
    c.open(id);
    setDep(3);
  };

  // Faisceau : points pris sur les plans réels (transformations 3D comprises), lissés à chaque image
  useEffect(() => {
    const canvas = cv.current;
    const host = root.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rm = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let last = performance.now();
    let pts: number[][] | null = null;
    const motes = Array.from({ length: 46 }, (_, i) => ({ u: (i * 0.137) % 1, v: 0.02 + ((i * 7) % 10) / 200, dx: ((i * 13) % 18) - 9, dy: ((i * 5) % 14) - 7 }));
    const fit = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    const target = () => {
      const h = canvas.getBoundingClientRect();
      const at = (el: Element | null, side: "c" | "l") => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return side === "l" ? [r.left - h.left, r.top - h.top + r.height / 2] : [r.left - h.left + r.width / 2, r.bottom - h.top + 1];
      };
      const a = at(host.querySelector(".lb-p1 [aria-pressed=true]"), "c");
      if (!a) return null;
      const b = at(host.querySelector(".lb-p2 [aria-pressed=true]"), "c");
      const p3 = host.querySelector(".lb-p3 .lb-pl-b")?.getBoundingClientRect();
      const p4 = host.querySelector(".lb-p4");
      const h2 = host.querySelector(".lb-p4 h2");
      if (!p3 || !p4) return null;
      const out = [[0, a[1]], a];
      if (b) out.push(b);
      out.push([p3.left - h.left + p3.width / 2, clamp(b ? b[1] : a[1], p3.top - h.top + 40, p3.bottom - h.top - 40)]);
      const l = at(p4, "l")!;
      out.push([l[0] + 6, h2 ? h2.getBoundingClientRect().top - h.top + 16 : l[1]]);
      return out;
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = canvas.clientWidth;
      const hh = canvas.clientHeight;
      ctx.clearRect(0, 0, w, hh);
      if (w < 760) return;
      const tg = target();
      if (!tg) return;
      if (!pts || pts.length !== tg.length) pts = tg.map((p) => p.slice());
      const still = rm.matches;
      const k = still ? 1 : 1 - Math.exp(-dt * 6);
      pts.forEach((p, i) => {
        p[0] = lerp(p[0], tg[i][0], k);
        p[1] = lerp(p[1], tg[i][1], k);
      });
      const t = now / 1000;
      const s0 = pts[0];
      let g = ctx.createRadialGradient(s0[0], s0[1], 0, s0[0], s0[1], 90);
      g.addColorStop(0, "rgba(220,230,255,.45)");
      g.addColorStop(1, "rgba(220,230,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(s0[0] - 90, s0[1] - 90, 180, 180);
      const path = () => {
        ctx.beginPath();
        pts!.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      };
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      path();
      ctx.strokeStyle = "rgba(170,195,255,.08)";
      ctx.lineWidth = 26;
      ctx.stroke();
      path();
      ctx.strokeStyle = "rgba(190,210,255,.18)";
      ctx.lineWidth = 9;
      ctx.stroke();
      path();
      ctx.strokeStyle = "rgba(240,244,255,.75)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.save();
      ctx.translate(0, 3);
      path();
      ctx.strokeStyle = "rgba(143,184,255,.25)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.translate(0, -6);
      path();
      ctx.strokeStyle = "rgba(233,166,216,.2)";
      ctx.stroke();
      ctx.restore();
      pts.slice(1).forEach((p, i) => {
        const pul = still ? 1 : 0.8 + Math.sin(t * 2 + i) * 0.2;
        g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], 26);
        g.addColorStop(0, `rgba(235,242,255,${0.5 * pul})`);
        g.addColorStop(1, "rgba(235,242,255,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 26, 0, 7);
        ctx.fill();
      });
      if (still) return;
      const segs: number[] = [];
      let L = 0;
      for (let i = 1; i < pts.length; i++) {
        const dd = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        segs.push(dd);
        L += dd;
      }
      const along = (u: number) => {
        let dd = u * L;
        for (let i = 0; i < segs.length; i++) {
          if (dd <= segs[i]) {
            const f = dd / (segs[i] || 1);
            return [lerp(pts![i][0], pts![i + 1][0], f), lerp(pts![i][1], pts![i + 1][1], f)];
          }
          dd -= segs[i];
        }
        return pts![pts!.length - 1];
      };
      for (let i = 0; i < 4; i++) {
        const [x, y] = along((t * 0.12 + i / 4) % 1);
        g = ctx.createRadialGradient(x, y, 0, x, y, 10);
        g.addColorStop(0, "rgba(255,255,255,.9)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - 10, y - 10, 20, 20);
      }
      for (const m of motes) {
        m.u = (m.u + dt * m.v) % 1;
        const [x, y] = along(m.u);
        ctx.fillStyle = `rgba(220,230,250,${0.5 * Math.sin(m.u * Math.PI)})`;
        ctx.fillRect(x + m.dx, y + m.dy + Math.sin(t + m.dx) * 3, 1.4, 1.4);
      }
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    raf = requestAnimationFrame(frame);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const mx = Math.max(1, ...[...counts.values()].map((x) => x.all));
  const t = themeOf(d, theme);
  const reading = c.reading !== null ? (d.news.find((n) => n.id === c.reading) ?? null) : null;
  const secLabel = SECTIONS.find((s) => s.key === c.section)!.label;
  const top = [...d.news].filter(inWindow).sort((a, b) => b.priority - a.priority).slice(0, 8);
  const crumbs: [string, number][] = [
    ["Thèmes", 0],
    [t.name, 1],
    [evNews?.source ?? "Articles", 2],
    [c.section === "ensemble" ? "Lecture" : secLabel, 3],
  ];

  const onListKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    list[clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, list.length - 1)]?.focus();
  };

  return (
    <div className="lb-opt" ref={root} data-dep={dep}>
      <canvas className="lb-beam" ref={cv} aria-hidden="true" />
      <nav className="lb-crumb" aria-label="Profondeur">
        {crumbs.map(([l, i]) => (
          <span key={i} className="lb-crumb-i">
            {i > 0 && <ChevronRight size={13} strokeWidth={SW} aria-hidden="true" />}
            <button type="button" aria-current={dep === i} onClick={() => setDep(i)}>
              {l}
            </button>
          </span>
        ))}
      </nav>
      <div className="lb-bench">
        <section className={`lb-pl lb-glass lb-p1${dep === 0 ? " act" : ""}`} aria-label="Thèmes">
          <header className="lb-pl-h">
            <span className="lb-cap">
              <Layers size={13} strokeWidth={SW} aria-hidden="true" />
              Thèmes
            </span>
            <span className="n">{RULER[ruler][0]}</span>
          </header>
          <div className="lb-pl-b" onKeyDown={onListKey}>
            {d.themes.map((x) => {
              const k = counts.get(x.slug) ?? { all: 0, fresh: 0 };
              return (
                <button key={x.slug} type="button" className="lb-th" aria-pressed={theme === x.slug} onClick={() => pickTheme(x.slug)}>
                  <span className="lb-dot" style={{ background: x.color }} aria-hidden="true" />
                  <b>{x.name}</b>
                  {k.fresh > 0 && <span className="nb" title="Nouvelles depuis ta visite">{k.fresh}</span>}
                  <span className="c">{k.all}</span>
                  <span className="bar" style={{ background: x.color, width: `${(k.all / mx) * 80}%` }} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>
        <section className={`lb-pl lb-glass lb-p2${dep === 1 ? " act" : ""}`} aria-label="Événements">
          <header className="lb-pl-h">
            <span className="lb-cap">
              <Sparkles size={13} strokeWidth={SW} aria-hidden="true" />
              Événements
            </span>
            <span className="n">
              {events.length} · {t.name}
            </span>
          </header>
          <div className="lb-pl-b" onKeyDown={onListKey}>
            {events.length === 0 && <p className="lb-empty">Rien dans cette focale. Élargis la règle du temps.</p>}
            {events.map((n) => {
              const fresh = n.isNew || c.arrived.has(n.id);
              return (
                <button key={n.id} type="button" className={`lb-ev${fresh ? " nw" : ""}${c.arrived.has(n.id) ? " enter" : ""}`} aria-pressed={evId === n.id} onClick={() => pickEv(n.id)}>
                  <b>{n.title}</b>
                  <small>
                    {fresh && <span className="nwl">Nouveau</span>}
                    <span className="lb-src">
                      {n.flag && <LangFlag lang={n.flag} />}
                      {plural(n.sources, "source")}
                    </span>
                    <span>{ago(n.firstAt, d.now)}</span>
                    <span className="tn" title="Importance">
                      {n.score}
                    </span>
                  </small>
                </button>
              );
            })}
          </div>
        </section>
        <section className={`lb-pl lb-glass lb-p3${dep === 2 ? " act" : ""}`} aria-label="Articles">
          <header className="lb-pl-h">
            <span className="lb-cap">
              <FileText size={13} strokeWidth={SW} aria-hidden="true" />
              Articles
            </span>
            <span className="n">{evNews ? `${evNews.articles.length} alignés` : ""}</span>
          </header>
          <div className="lb-pl-b">
            {d.pending !== null && d.pending > 0 && (
              <div className="lb-ar raw">
                <Clock size={14} strokeWidth={SW} aria-hidden="true" />
                <span>
                  {plural(d.pending, "news brute", "news brutes")} en attente du tri
                  <small>Elles arrivent sur le banc au prochain passage, vers :59</small>
                </span>
              </div>
            )}
            {evNews?.articles.map((a, i) => (
              <div key={i} className={`lb-ar${a.lead ? " lead" : ""}`}>
                {a.flag ? <LangFlag lang={a.flag} /> : <span className="lb-dot sm" style={{ background: t.color }} aria-hidden="true" />}
                <span>
                  {a.title}
                  <small>
                    {a.source}
                    {a.lead ? " · référence" : ""}
                  </small>
                </span>
              </div>
            ))}
            {evNews && evNews.articles.length === 0 && <p className="lb-empty">Les articles de cette news ne sont pas détaillés.</p>}
          </div>
        </section>
        <section className={`lb-pl lb-glass lb-p4${dep === 3 ? " act" : ""}`} aria-label="Plan de lecture">
          <div className="lb-pl-b">
            {reading ? (
              <Reader
                key={reading.id}
                n={reading}
                c={c}
                back={c.section === "ensemble" ? "Retour au banc" : `Retour : ${secLabel}`}
                kicker={
                  <>
                    <Aperture size={13} strokeWidth={SW} aria-hidden="true" />
                    {plural(reading.articles.length, "article aligné", "articles alignés")}
                  </>
                }
              />
            ) : (
              <div className="lb-ov">
                <h2>{c.section === "ensemble" ? "Plan de lecture" : secLabel}</h2>
                <p>{c.section === "ensemble" ? "Touche un événement : ses sources s'alignent et la news se déploie ici." : SECTION_INTRO[c.section]}</p>
                {c.section === "ensemble" ? (
                  <div className="lb-bleed">
                    <Feed items={top} c={c} />
                  </div>
                ) : (
                  <SectionHost c={c} />
                )}
              </div>
            )}
          </div>
        </section>
      </div>
      <div className="lb-ruler lb-glass" role="group" aria-label="Règle du temps">
        <span className="lab">
          <Clock size={14} strokeWidth={SW} aria-hidden="true" />
          Règle du temps
        </span>
        <div className="track">
          {RULER.map(([l], i) => (
            <button key={l} type="button" aria-pressed={ruler === i} onClick={() => setRuler(i)}>
              {l}
            </button>
          ))}
          <button type="button" aria-pressed={c.section === "archives"} onClick={() => c.go("archives")}>
            Archives
          </button>
        </div>
      </div>
    </div>
  );
}

function SectionHost({ c }: { c: Ctx }) {
  const [theme, setTheme] = useState<string | null>(null);
  return (
    <div className="lb-bleed">
      <SectionBody c={c} theme={theme} onTheme={setTheme} />
    </div>
  );
}
