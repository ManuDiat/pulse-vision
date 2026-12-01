"use client";

/**
 * Style S5 « Moniteur » : verdict, incident épinglé, réserves, oscilloscope du cycle de l'heure (balayage),
 * bande des 24 dernières heures, tuiles de constantes et main courante.
 */
import { useRef, useState, type ReactNode } from "react";
import { COL, fitCanvas, hatch, IArchive, ICollect, ICost, IBase, IQueue, ISecours, ISources, ITri, IX, Pins, Reserves, rgba, sans, Soon, useCanvasLoop, Verdict } from "./common";
import { dateTime, dayFr, dur, fr, HOUR, hm, MIN, QUEUE_HIGH, type Model, type TEvent } from "./model";
import { DB_LIMIT_MB, DB_WARN_MB, SCHEDULE } from "@/lib/statut-types";

type TileState = "ok" | "warn" | "err" | "run" | "unknown";

function Tile({ icon, label, when, s, v, sub, viz }: { icon: ReactNode; label: string; when: ReactNode; s: TileState; v: ReactNode; sub: ReactNode; viz?: ReactNode }) {
  return (
    <div className="vt" data-s={s}>
      <span className="scan" aria-hidden="true" />
      <div className="h">
        {icon}
        {label}
        <span className="when">{when}</span>
      </div>
      <div className="v">{v}</div>
      <div className="sub">{sub}</div>
      <div className="viz">{viz}</div>
    </div>
  );
}

function Meter({ parts }: { parts: [number, string?][] }) {
  return (
    <div className="meter" aria-hidden="true">
      {parts.map(([w, cls], i) => (
        <i key={i} className={cls ?? ""} style={{ width: `${Math.max(0, Math.min(100, w)).toFixed(2)}%` }} />
      ))}
    </div>
  );
}

function Spark({ vals }: { vals: number[] }) {
  if (vals.length < 2) return null;
  const w = 200, h = 22, mx = Math.max(1, ...vals) * 1.1;
  const pts = vals.map((v, i) => [(i * w) / (vals.length - 1), h - 2 - (v / mx) * (h - 4)]);
  const lastPt = pts[pts.length - 1];
  return (
    <svg className="spark" viewBox="0 0 200 22" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")} fill="none" stroke={COL.iceDim} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <circle cx={lastPt[0]} cy={lastPt[1]} r={2.5} fill={COL.amber} />
    </svg>
  );
}

const UNKNOWN = { s: "unknown" as const, v: "—", sub: "lecture impossible pour l’instant" };

function Vitals({ m }: { m: Model }) {
  const now = m.now;
  const slotPct = (next: number) => 100 - ((next - now) / HOUR) * 100;
  const tiles: ReactNode[] = [];

  /* Collecte horaire */
  {
    const r = m.running;
    let t: { s: TileState; v: ReactNode; sub: ReactNode; viz?: ReactNode };
    if (!m.known) t = UNKNOWN;
    else if (r && r.kind !== "notation")
      t = { s: "run", v: <>En cours <small>depuis {hm(r.start)}</small></>, sub: r.presumed ? "probablement · compte rendu à la fin du passage" : `${dur(now - r.start)} écoulées`, viz: <Meter parts={[[((now - r.start) / (4 * MIN)) * 100, "now"]]} /> };
    else if (m.pendingCollect)
      t = {
        s: m.pendingCollect.level,
        v: <>{hm(m.pendingCollect.expected)} <small>{m.pendingCollect.level === "err" ? "manquée" : "en retard"}</small></>,
        sub: m.lastOkCollect ? `dernière réussie ${hm(m.lastOkCollect.start)} · il y a ${dur(now - m.lastOkCollect.start)}` : "aucune collecte réussie en 48 h",
        viz: <Meter parts={[[slotPct(m.next.collect)]]} />,
      };
    else if (m.lastCollect)
      t = {
        s: m.lastCollect.status === "error" ? "err" : m.lastCollect.status === "partial" ? "warn" : "ok",
        v: <>{hm(m.lastCollect.start)} <small>· {m.lastCollect.newItems !== undefined ? `${fr(m.lastCollect.newItems)} articles` : m.lastCollect.status === "error" ? "en erreur" : "terminée"}</small></>,
        sub: `prochaine ${hm(m.next.collect)} · dans ${dur(m.next.collect - now)}`,
        viz: <Meter parts={[[slotPct(m.next.collect)]]} />,
      };
    else t = { s: "err", v: "Aucune", sub: "pas de collecte en 48 h" };
    tiles.push(<Tile key="col" icon={<ICollect />} label="Collecte horaire" when={`:${SCHEDULE.collect}`} {...t} />);
  }

  /* Tri IA */
  {
    const r = m.running;
    let t: { s: TileState; v: ReactNode; sub: ReactNode; viz?: ReactNode };
    if (!m.known || !m.data.reads.notations) t = UNKNOWN;
    else if (r && r.kind === "notation")
      t = { s: "run", v: <>En cours <small>depuis {hm(r.start)}</small></>, sub: `${r.presumed ? "probablement · " : ""}${m.queue !== null ? fr(m.queue) + " news en attente" : "file inconnue"} · coût à la fin`, viz: <Meter parts={[[((now - r.start) / (8 * MIN)) * 100, "now"]]} /> };
    else if (m.lastNotation) {
      const n = m.lastNotation;
      t = {
        s: n.status === "error" ? "err" : n.scored ? "ok" : "warn",
        v: <>{fr(n.scored ?? 0)} <small>news notées</small></>,
        sub: `${hm(n.start)} · ${n.end ? dur(n.end - n.start) : "interrompu"} · prochain dans ${dur(m.next.notation - now)}`,
        viz: <Meter parts={[[slotPct(m.next.notation)]]} />,
      };
    } else t = { s: "warn", v: "Aucun", sub: "pas de tri en 48 h" };
    tiles.push(<Tile key="tri" icon={<ITri />} label="Tri IA" when={`:${SCHEDULE.notation}`} {...t} />);
  }

  /* Collecte de secours */
  {
    const r = m.running;
    let t: { s: TileState; v: ReactNode; sub: ReactNode; viz?: ReactNode };
    if (!m.known) t = UNKNOWN;
    else if (r && r.kind === "secours") t = { s: "run", v: <>Relais <small>en cours</small></>, sub: `départ ${hm(r.start)}`, viz: <Meter parts={[[((now - r.start) / (4 * MIN)) * 100, "now"]]} /> };
    else if (m.next.secoursArmed && m.pendingCollect)
      t = {
        s: "warn",
        v: <>Armée <small>pour {hm(m.next.secours)}</small></>,
        sub: m.next.secours > now ? `part dans ${dur(m.next.secours - now)}` : "prête à partir",
        viz: <Meter parts={[[((now - m.pendingCollect.expected) / ((SCHEDULE.secours - SCHEDULE.collect) * MIN)) * 100, "am"]]} />,
      };
    else
      t = {
        s: "ok",
        v: "En veille",
        sub: m.lastLate ? `dernière collecte tardive ${hm(m.lastLate.start)}${m.lastLate.newItems !== undefined ? `, ${fr(m.lastLate.newItems)} articles` : ""}` : "aucune collecte tardive en 48 h",
        viz: <Meter parts={[[0]]} />,
      };
    tiles.push(<Tile key="sec" icon={<ISecours />} label="Collecte de secours" when={`:${SCHEDULE.secours}, si besoin`} {...t} />);
  }

  /* Sources */
  {
    const src = m.sources;
    if (!src.known || src.active === null) tiles.push(<Tile key="src" icon={<ISources />} label="Sources" when="actives" {...UNKNOWN} />);
    else {
      const err = src.failingCount;
      const dots = [];
      for (let i = 0; i < src.active; i++) dots.push(<i key={i} className={i >= src.active - err ? "e" : ""} />);
      tiles.push(
        <Tile
          key="src"
          icon={<ISources />}
          label="Sources"
          when={`${fr(src.active)} actives`}
          s={err ? "warn" : "ok"}
          v={<>{fr(err)} <small>en erreur sur {fr(src.active)}</small></>}
          sub={err ? src.failing.slice(0, 3).map((s) => `${s.name}${s.consecutive > 1 ? ` (${s.consecutive} passages)` : ""}`).join(" · ") : "toutes répondent"}
          viz={
            <div className="dots" aria-hidden="true">
              {dots}
            </div>
          }
        />,
      );
    }
  }

  /* Comptes X */
  {
    const x = m.lastX;
    let t: { s: TileState; v: ReactNode; sub: ReactNode; viz?: ReactNode };
    if (!m.known) t = UNKNOWN;
    else if (!x || x.seen === undefined) t = { s: "unknown", v: "—", sub: x ? `dernier passage ${hm(x.start)}` : "aucun passage en 48 h" };
    else if (x.xPause) {
      const seen = x.seen, read = Math.max(0, seen - (x.paused ?? 0) - (x.deferred ?? 0) - (x.failedCount ?? 0));
      t = {
        s: "err",
        v: <>{fr(read)} <small>/ {fr(seen)} comptes lus</small></>,
        sub: `${x.xPause}, se connecter sur x.com · ${hm(x.start)}`,
        viz: <Meter parts={[[(read / Math.max(1, seen)) * 100]]} />,
      };
    } else {
      const seen = x.seen, def = x.deferred ?? 0, failed = x.failedCount ?? 0, read = Math.max(0, seen - def - failed);
      const suivis = x.followed !== undefined ? ` · ${fr(x.followed)} suivis` : "";
      t = {
        s: x.status === "error" ? "err" : def ? "warn" : "ok",
        v: <>{fr(read)} <small>/ {fr(seen)} comptes lus</small></>,
        sub: (def ? `${fr(def)} reportés faute de temps · ${hm(x.start)}` : `tous lus au passage de ${hm(x.start)}`) + suivis,
        viz: <Meter parts={[[(read / Math.max(1, seen)) * 100], [(def / Math.max(1, seen)) * 100, "am"]]} />,
      };
    }
    tiles.push(<Tile key="x" icon={<IX />} label="X, comptes lus" when="après la collecte" {...t} />);
  }

  /* Base */
  {
    const mb = m.data.dbSizeMb;
    tiles.push(
      mb === null ? (
        <Tile key="base" icon={<IBase />} label="Base" when={`plafond ${DB_LIMIT_MB} Mo`} {...UNKNOWN} />
      ) : (
        <Tile key="base" icon={<IBase />} label="Base" when={`plafond ${DB_LIMIT_MB} Mo`} s={mb > DB_WARN_MB ? "warn" : "ok"} v={<>{fr(mb, 1)} <small>Mo / {DB_LIMIT_MB}</small></>} sub={`${fr((mb / DB_LIMIT_MB) * 100, 1)} % du plafond gratuit`} viz={<Meter parts={[[(mb / DB_LIMIT_MB) * 100, mb > DB_WARN_MB ? "am" : undefined]]} />} />
      ),
    );
  }

  /* File de tri */
  {
    const q = m.queue;
    tiles.push(
      q === null ? (
        <Tile key="queue" icon={<IQueue />} label="File de tri" when="72 h" {...UNKNOWN} />
      ) : (
        <Tile
          key="queue"
          icon={<IQueue />}
          label="File de tri"
          when="72 h"
          s={q > QUEUE_HIGH ? "warn" : "ok"}
          v={<>{fr(q)} <small>news en attente</small></>}
          sub={`notées au prochain tri, ${hm(m.next.notation)}`}
          viz={<Meter parts={[[(q / (QUEUE_HIGH * 2)) * 100, q > QUEUE_HIGH ? "am" : undefined]]} />}
        />
      ),
    );
  }

  /* Coût IA */
  {
    const c = m.costs;
    if (!m.data.reads.notations) tiles.push(<Tile key="cost" icon={<ICost />} label="Coût IA par passage" when="8 derniers" {...UNKNOWN} />);
    else if (!c.length) tiles.push(<Tile key="cost" icon={<ICost />} label="Coût IA par passage" when="8 derniers" s="ok" v="—" sub="aucun passage en 48 h" />);
    else {
      const avg = c.reduce((a, b) => a + b, 0) / c.length;
      tiles.push(
        <Tile
          key="cost"
          icon={<ICost />}
          label="Coût IA par passage"
          when={`${c.length} derniers`}
          s="ok"
          v={<>{fr(c[c.length - 1], 2)} <small>$</small></>}
          sub={`moyenne ${fr(avg, 2)} $${m.cost24 !== null ? ` · 24 h : ${fr(m.cost24, 0)} $` : ""}`}
          viz={<Spark vals={c} />}
        />,
      );
    }
  }

  /* Archive froide */
  {
    const a = m.data.archive;
    if (!a) tiles.push(<Tile key="arch" icon={<IArchive />} label="Archive froide" when="chaque nuit" {...UNKNOWN} />);
    else if (!a.lastDay && !a.attemptAt) tiles.push(<Tile key="arch" icon={<IArchive />} label="Archive froide" when={<Soon />} s="ok" v="Aucune" sub="pas encore de jour à archiver (plus de 30 jours)" />);
    else {
      const rejected = a.attemptRejected && a.attemptAt !== null && (a.verifiedAt === null || a.attemptAt > a.verifiedAt);
      tiles.push(
        <Tile
          key="arch"
          icon={<IArchive />}
          label="Archive froide"
          when="chaque nuit"
          s={rejected ? "warn" : "ok"}
          v={a.lastDay ? <>{dayFr(a.lastDay)} <small>{a.bytes !== null ? `vérifié · ${fr(a.bytes / 1_000_000, 1)} Mo` : "vérifié"}</small></> : <>— <small>aucun jour vérifié</small></>}
          sub={a.attemptAt !== null ? `dernière tentative ${dayFr(a.attemptDay)}, le ${dateTime(a.attemptAt)}${rejected ? ", écartée" : ""}` : "aucune tentative enregistrée"}
        />,
      );
    }
  }

  return <div className="vitals">{tiles}</div>;
}

function Journal({ m }: { m: Model }) {
  const [mountedAt] = useState(m.data.generatedAt);
  const nx = m.next.collect < m.next.notation ? `collecte ${hm(m.next.collect)}` : `tri ${hm(m.next.notation)}`;
  return (
    <aside className="journal" aria-label="Main courante">
      <h3>
        Main courante <span className="num">{m.known ? `${m.journal.length} lignes` : "inconnue"}</span>
      </h3>
      <ol className="jl">
        <li className="cur" aria-hidden="true">
          <span>
            {hm(m.now)}
            {m.running ? " · en cours" : ` · prochain : ${nx}`}
          </span>
        </li>
        {!m.known && (
          <li className="je">
            <time>—</time>
            <p>Le journal des passages n’a pas pu être lu.</p>
          </li>
        )}
        {m.journal.map((l) => (
          <li key={l.key} className={`je ${l.tone}${l.t > mountedAt ? " new" : ""}`}>
            <time>{hm(l.t)}</time>
            <p>{l.text}</p>
          </li>
        ))}
      </ol>
    </aside>
  );
}

/* ---------- Oscilloscope et bande des 24 heures ---------- */
type MEv = { kind: TEvent["kind"]; t: number; dur: number; n: number; val: number; tone: TEvent["tone"]; live: boolean };

function noise(k: number) {
  const x = Math.sin(k * 127.1) * 43758.5453;
  return x - Math.floor(x);
}
function shape(e: MEv, t: number, ts: number) {
  const u = (t - e.t) / e.dur;
  if (u < 0 || u > 1) return 0;
  const env = Math.pow(Math.sin(Math.PI * u), 0.6), j = e.live ? ts * 0.004 : 0;
  if (e.kind === "col" || e.kind === "sec") {
    const A = 0.45 + 0.5 * Math.min(1, (e.n || 60) / 120);
    const spike = u < 0.06 ? Math.sin((u / 0.06) * Math.PI) : 0;
    return Math.max(spike, A * env * (0.35 + 0.65 * noise(Math.floor(t * 60 * 1.5) + Math.floor(j * 3))));
  }
  if (e.kind === "x") return 0.14 * env * (0.6 + 0.4 * Math.sin(t * 9 + j));
  if (e.kind === "tri") {
    const V = e.live ? 60 : e.val;
    return (V ? 0.35 + 0.4 * Math.min(1, V / 150) : 0.04) * env * (0.82 + 0.18 * Math.sin(t * 22 + j * 2));
  }
  return 0;
}
const colorOf = (k: string) => (k === "tri" ? COL.amber : k === "x" ? COL.iceDim : COL.ice);
const pad = (n: number) => (n < 10 ? "0" : "") + n;

export function StyleMoniteur({ model }: { model: Model }) {
  const scopeRef = useRef<HTMLCanvasElement>(null);
  const dayRef = useRef<HTMLCanvasElement>(null);
  const pat = useRef<{ c: CanvasPattern; a: CanvasPattern } | null>(null);

  useCanvasLoop((ts, reduced) => {
    const c5 = scopeRef.current, d5 = dayRef.current;
    if (!c5 || !d5) return;
    const m = model;
    const nowMs = reduced ? m.now : Date.now();
    const now = nowMs / MIN;
    const font = sans();
    const f = fitCanvas(c5), x = f.x, W = f.w, H = f.h;
    if (!pat.current) pat.current = { c: hatch(x, "rgba(227,135,111,.55)"), a: hatch(x, "rgba(240,188,112,.5)") };
    const P = pat.current;
    const L = 34, R = 14, T = 26, B = 22, pw = W - L - R, ph = H - T - B, y0 = T + ph * 0.86, amp = ph * 0.8;
    x.clearRect(0, 0, W, H);
    const Hs = Math.floor(now / 60) * 60, gap = Math.max(1.2, (60 * 26) / pw);
    const X = (t: number) => L + (((((t - Hs) % 60) + 60) % 60) / 60) * pw;
    x.font = `500 10.5px ${font}`;
    x.textBaseline = "alphabetic";
    for (let mm = 0; mm <= 60; mm += 5) {
      const gx = L + (mm / 60) * pw;
      x.strokeStyle = mm % 15 === 0 ? "rgba(52,59,72,.9)" : "rgba(38,43,53,.7)";
      x.lineWidth = 1;
      x.beginPath();
      x.moveTo(gx + 0.5, T);
      x.lineTo(gx + 0.5, y0);
      x.stroke();
      if (mm % 15 === 0 && mm < 60) {
        x.fillStyle = COL.subtle;
        x.textAlign = "left";
        x.fillText(":" + pad(mm), gx + 3, H - 6);
      }
    }
    const marks: [number, string][] = [[SCHEDULE.collect, "collecte"], [SCHEDULE.x, "X"], [SCHEDULE.secours, "secours"], [SCHEDULE.notation, "tri"]];
    x.setLineDash([2, 4]);
    marks.forEach((mk, i) => {
      const gx = L + (mk[0] / 60) * pw;
      x.strokeStyle = "rgba(166,175,189,.35)";
      x.beginPath();
      x.moveTo(gx + 0.5, T - 4);
      x.lineTo(gx + 0.5, y0);
      x.stroke();
      x.fillStyle = COL.muted;
      const al: CanvasTextAlign = i === 3 ? "right" : i % 2 ? "left" : "right";
      x.textAlign = al;
      if (pw > 420 || i === 0 || i === 3) x.fillText(":" + mk[0] + " " + mk[1], gx + (al === "left" ? 4 : -4) + (i === 3 ? 10 : 0), T - 8);
    });
    x.setLineDash([]);
    x.fillStyle = COL.subtle;
    x.textAlign = "right";
    x.fillText(hm(Hs * MIN).slice(0, 2) + "h", L - 6, y0 + 4);

    const evs: MEv[] = m.events.map((e) => ({ kind: e.kind, t: e.start / MIN, dur: e.live ? Math.max(0.01, now - e.start / MIN) : e.dur / MIN, n: e.n ?? 0, val: e.val ?? 0, tone: e.tone, live: !!e.live }));
    const win = (e: MEv, a: number, b: number, alpha: number) => {
      // Abscisse dans la fenêtre dessinée : l'heure précédente (pâle) ou l'heure en cours
      const base = a < Hs ? Hs - 60 : Hs;
      const X = (t: number) => L + ((t - base) / 60) * pw;
      if (e.kind === "miss") {
        const s = Math.max(a, e.t), en = Math.min(b, e.t + e.dur, now);
        if (en <= s) return;
        x.globalAlpha = alpha;
        x.fillStyle = e.tone === "err" ? P.c : P.a;
        const wd = Math.max(2, X(en) - X(s));
        x.fillRect(X(s), T + 6, wd, y0 - T - 6);
        x.fillStyle = e.tone === "err" ? COL.coral : COL.amber;
        x.textAlign = "left";
        x.font = `600 11px ${font}`;
        x.globalAlpha = Math.max(alpha, 0.7);
        if (wd > 56) x.fillText(e.tone === "err" ? "manquée" : "en retard", X(s) + 4, T + 20);
        x.font = `500 10.5px ${font}`;
        x.globalAlpha = 1;
        return;
      }
      const s2 = Math.max(a, e.t), e2 = Math.min(b, e.t + e.dur, now);
      if (e2 <= s2) return;
      const col = colorOf(e.kind), step = (60 / pw) * 0.75;
      x.globalAlpha = alpha;
      x.beginPath();
      x.moveTo(X(s2), y0);
      let peak = 0;
      for (let t = s2; t <= e2; t += step) {
        const v = shape(e, t, ts);
        if (v > peak) peak = v;
        x.lineTo(X(t), y0 - v * amp);
      }
      x.lineTo(X(e2), y0 - shape(e, e2, ts) * amp);
      x.lineTo(X(e2), y0);
      x.closePath();
      const g = x.createLinearGradient(0, y0 - amp, 0, y0);
      g.addColorStop(0, rgba(col, 0.38));
      g.addColorStop(1, rgba(col, 0.02));
      x.fillStyle = g;
      x.fill();
      x.beginPath();
      for (let t2 = s2; t2 <= e2; t2 += step) {
        const v2 = shape(e, t2, ts);
        if (t2 === s2) x.moveTo(X(t2), y0 - v2 * amp);
        else x.lineTo(X(t2), y0 - v2 * amp);
      }
      x.strokeStyle = col;
      x.lineWidth = e.kind === "x" ? 1 : 1.5;
      x.stroke();
      if (alpha > 0.5 && e.kind !== "x" && e.t >= a && !e.live) {
        x.fillStyle = e.kind === "tri" ? COL.amber : COL.fg;
        x.textAlign = "center";
        x.font = `600 11px ${font}`;
        x.fillText(e.kind === "tri" ? e.val + " notées" : e.n + " art.", X(e.t) + (e.kind === "tri" ? 18 : 6), y0 - peak * amp - 6);
        x.font = `500 10.5px ${font}`;
      }
      x.globalAlpha = 1;
    };
    for (const e of evs) {
      if (e.t + e.dur < now - 62) continue;
      win(e, now - 60 + gap, Hs, 0.26);
      win(e, Hs, now, 1);
    }
    x.strokeStyle = "rgba(93,111,143,.55)";
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(L, y0 + 0.5);
    x.lineTo(W - R, y0 + 0.5);
    x.stroke();
    // tête de balayage
    const hx = X(now), gx2 = Math.min(W - R, hx + (gap / 60) * pw);
    const eg = x.createLinearGradient(hx, 0, gx2, 0);
    eg.addColorStop(0, "rgba(12,14,18,1)");
    eg.addColorStop(1, "rgba(12,14,18,0)");
    x.fillStyle = eg;
    x.fillRect(hx + 1, T - 2, gx2 - hx, y0 - T + 4);
    const lv = m.level, hc = lv === "err" ? COL.coral : lv === "run" ? COL.amber : lv === "unknown" ? COL.subtle : COL.ice;
    let hv = 0;
    for (const e of evs) {
      const v = e.t <= now && now <= e.t + e.dur ? shape(e, now, ts) : 0;
      if (v > hv) hv = v;
    }
    const hy = y0 - hv * amp;
    const lg = x.createLinearGradient(0, T, 0, y0);
    lg.addColorStop(0, rgba(hc, 0));
    lg.addColorStop(1, rgba(hc, 0.5));
    x.strokeStyle = lg;
    x.beginPath();
    x.moveTo(hx + 0.5, T);
    x.lineTo(hx + 0.5, y0);
    x.stroke();
    const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(ts / 380);
    const rg = x.createRadialGradient(hx, hy, 0, hx, hy, 14);
    rg.addColorStop(0, rgba(hc, 0.55 * pulse + 0.2));
    rg.addColorStop(1, rgba(hc, 0));
    x.fillStyle = rg;
    x.beginPath();
    x.arc(hx, hy, 14, 0, 7);
    x.fill();
    x.fillStyle = hc;
    x.beginPath();
    x.arc(hx, hy, 3, 0, 7);
    x.fill();
    x.textAlign = hx > W - 80 ? "right" : "left";
    x.font = `600 11px ${font}`;
    x.fillText(hm(nowMs), hx + (hx > W - 80 ? -8 : 8), y0 + 15);

    /* bande des 24 heures */
    const g2 = fitCanvas(d5), y = g2.x, DW = g2.w, DH = g2.h;
    y.clearRect(0, 0, DW, DH);
    const cw = (DW - L - 14) / 24, top = 2, bh = 26;
    const maxN = Math.max(120, ...m.hours.map((h) => h.n));
    y.font = `500 10px ${font}`;
    y.fillStyle = COL.subtle;
    y.textAlign = "right";
    y.fillText("24 h", L - 6, top + 16);
    m.hours.forEach((s, k) => {
      const gx = L + k * cw, w = Math.max(2, cw - 2);
      y.fillStyle = "#1b1f27";
      y.fillRect(gx, top, w, bh);
      if (s.col === "miss" || s.col === "err") {
        y.fillStyle = P.c;
        y.fillRect(gx, top, w, bh);
      } else if (s.col === "late") {
        y.fillStyle = P.a;
        y.fillRect(gx, top, w, bh);
      }
      if (s.n) {
        const hh = Math.max(3, Math.min(1, s.n / maxN) * bh);
        y.fillStyle = s.col === "sec" ? COL.ice : COL.iceDim;
        y.fillRect(gx, top + bh - hh, w, hh);
      }
      if (s.col === "sec") {
        y.strokeStyle = COL.amber;
        y.lineWidth = 1;
        y.strokeRect(gx + 0.5, top + 0.5, w - 1, bh - 1);
      }
      if (s.tri === "ok") {
        y.fillStyle = COL.amber;
        y.fillRect(gx, top + bh + 3, w, 3);
      } else if (s.tri === "empty") {
        y.fillStyle = COL.coral;
        y.fillRect(gx, top + bh + 3, w, 1);
      }
      if (k === 23) {
        y.strokeStyle = COL.muted;
        y.lineWidth = 1;
        y.strokeRect(gx - 0.5, top - 0.5, w + 1, bh + 1);
      }
      if (+s.label % 3 === 0 && cw * 3 > 26) {
        y.fillStyle = COL.subtle;
        y.textAlign = "left";
        y.fillText(s.label + "h", gx, DH - 2);
      }
    });
  }, model.now);

  const missed = model.hours.filter((h) => h.col === "miss").length;
  const secours = model.hours.filter((h) => h.col === "sec").length;
  const dayLabel = `Les 24 dernières heures, une colonne par heure : ${missed ? `${missed} collecte${missed > 1 ? "s" : ""} manquée${missed > 1 ? "s" : ""}` : "aucune collecte manquée"}, ${secours ? `${secours} rattrapée${secours > 1 ? "s" : ""} par le secours` : "aucun secours"}.`;

  return (
    <>
      <Verdict model={model} />
      <Pins model={model} />
      <Reserves list={model.reserves} />
      <div className="s5-grid">
        <div style={{ minWidth: 0 }}>
          <div className="scope">
            <div className="scope-h">
              <h3>Cycle de l’heure, balayage</h3>
              <div className="lg" aria-hidden="true">
                <span><i style={{ background: COL.ice }} />collecte</span>
                <span><i style={{ background: COL.iceDim }} />X</span>
                <span><i style={{ background: COL.amber }} />tri IA</span>
                <span><i style={{ background: COL.coral }} />manqué</span>
              </div>
            </div>
            <canvas ref={scopeRef} className="c5" role="img" aria-label={`Tracé du cycle horaire : collecte à :${SCHEDULE.collect}, X juste après, secours à :${SCHEDULE.secours} si besoin, tri à :${SCHEDULE.notation}.`} />
            <div className="day">
              <canvas ref={dayRef} role="img" aria-label={dayLabel} />
            </div>
          </div>
          <Vitals m={model} />
        </div>
        <Journal m={model} />
      </div>
    </>
  );
}
