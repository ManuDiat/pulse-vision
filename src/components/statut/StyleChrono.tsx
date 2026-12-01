"use client";

/**
 * Style S6 « Chronographe » : cadran sur canvas. Anneau extérieur : les 24 dernières heures, une case par heure.
 * Cadran intérieur : l'heure en cours, repères des départs prévus et traces de ce qui a réellement tourné.
 * Au cœur, le verdict ; à droite, les prochains départs et les constantes.
 */
import { useRef, type ReactNode } from "react";
import { COL, fitCanvas, hatch, IArchive, ICost, IBase, IQueue, ISources, IX, Pins, Reserves, rgba, sans, Soon, useCanvasLoop, Verdict } from "./common";
import { dateTime, dayFr, dubaiHour, dur, fr, hm, MIN, QUEUE_HIGH, type Model, type NextRow } from "./model";
import { DB_LIMIT_MB, DB_WARN_MB, SCHEDULE } from "@/lib/statut-types";

const pad = (n: number) => (n < 10 ? "0" : "") + n;

function Gauge({ frac, color }: { frac: number; color: string }) {
  const r = 12, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac));
  return (
    <svg className="arc" viewBox="0 0 30 30" aria-hidden="true">
      <circle cx="15" cy="15" r="12" fill="none" stroke="#232833" strokeWidth="3" />
      <circle cx="15" cy="15" r="12" fill="none" stroke={color} strokeWidth="3" strokeDasharray={`${(c * f).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 15 15)" strokeLinecap="round" />
    </svg>
  );
}

function Core({ m }: { m: Model }) {
  const now = m.now, p = m.running, nc = m.next.collect, nt = m.next.notation;
  const inc = m.incidents[0];
  const k = `Cycle de ${hm(now).slice(0, 2)} h`;
  let big: string;
  let sm: ReactNode;
  let lvl: string;
  if (!m.known) {
    big = "Inconnu";
    sm = "lecture impossible";
    lvl = "unknown";
  } else if (p && m.level === "run") {
    big = p.kind === "notation" ? "Tri IA" : p.kind === "secours" ? "Secours" : "Collecte";
    sm = (
      <>
        {p.presumed ? "probablement en cours" : "en cours"}
        <br />
        départ {hm(p.start)} · {dur(now - p.start)}
      </>
    );
    lvl = "run";
  } else if (inc && inc.key.startsWith("miss")) {
    big = "En retard";
    sm = (
      <>
        collecte de {hm(inc.since)} absente
        <br />
        prochaine à {hm(nc)}
      </>
    );
    lvl = "err";
  } else if (inc) {
    big = "Incident";
    sm = (
      <>
        {inc.title.toLowerCase()}
        <br />
        prochaine collecte {hm(nc)}
      </>
    );
    lvl = "err";
  } else {
    big = "Tout tourne";
    sm = (
      <>
        {nc < nt ? `collecte dans ${dur(nc - now)}` : `tri dans ${dur(nt - now)}`}
        <br />
        {nc < nt ? `puis tri à ${hm(nt)}` : `puis collecte à ${hm(nc)}`}
      </>
    );
    lvl = m.base === "warn" ? "warn" : "ok";
  }
  return (
    <div className="dial-core" data-level={lvl}>
      <div className="k">{k}</div>
      <div className="big">{big}</div>
      <div className="sm">{sm}</div>
    </div>
  );
}

function Nexts({ m }: { m: Model }) {
  const now = m.now;
  const rows: NextRow[] = [];
  const p = m.running;
  if (p) rows.push({ key: "run", t: p.start, label: p.kind === "notation" ? "Tri IA" : p.kind === "secours" ? "Collecte de secours" : "Collecte", note: p.presumed ? "probablement en cours" : `en cours, ${dur(now - p.start)}`, cls: "run" });
  if (m.pendingCollect) rows.push({ key: "late", t: m.pendingCollect.expected, label: m.pendingCollect.level === "err" ? "Collecte manquée" : "Collecte en retard", note: `retard ${dur(m.pendingCollect.late)}`, cls: "late" });
  rows.push({ key: "col", t: m.next.collect, label: "Collecte horaire", note: `dans ${dur(m.next.collect - now)}`, cls: "" });
  const x = m.lastX;
  rows.push({ key: "x", t: m.next.collect + (SCHEDULE.x - SCHEDULE.collect) * MIN, label: "Comptes X", note: x && x.xPause ? "en pause, compte verrouillé" : x && x.seen !== undefined ? (x.deferred ? `${fr(Math.max(0, x.seen - x.deferred - (x.failedCount ?? 0)))} lus, ${fr(x.deferred)} reportés` : `${fr(x.seen)} comptes`) : "juste après la collecte", cls: "" });
  rows.push({ key: "sec", t: m.next.secours, label: "Collecte de secours", note: m.next.secoursArmed && m.pendingCollect ? "armée" : "seulement si besoin", cls: m.next.secoursArmed && m.pendingCollect ? "run" : "" });
  rows.push({ key: "tri", t: m.next.notation, label: "Tri IA", note: m.queue !== null ? `file ${fr(m.queue)} news` : `dans ${dur(m.next.notation - now)}`, cls: "" });
  rows.sort((a, b) => a.t - b.t);
  return (
    <ul className="nexts">
      {rows.slice(0, 6).map((r) => (
        <li key={r.key} className={r.cls}>
          <b>{hm(r.t)}</b>
          <span>{r.label}</span>
          <span>{r.note}</span>
        </li>
      ))}
    </ul>
  );
}

function Band({ m }: { m: Model }) {
  type Item = { key: string; icon: ReactNode; label: string; n: ReactNode; d: ReactNode; s: "" | "warn" | "err"; gauge: ReactNode };
  const items: Item[] = [];
  const src = m.sources;
  if (src.known && src.active !== null) {
    const e = src.failingCount;
    items.push({ key: "src", icon: <ISources size={14} />, label: "Sources", n: <>{fr(e)} <small>en erreur / {fr(src.active)}</small></>, d: e ? src.failing.slice(0, 2).map((s) => s.name).join(", ") : "toutes répondent", s: e ? "warn" : "", gauge: <Gauge frac={(src.active - e) / Math.max(1, src.active)} color={e ? COL.amber : COL.iceDim} /> });
  } else items.push({ key: "src", icon: <ISources size={14} />, label: "Sources", n: "—", d: "inconnu", s: "", gauge: null });
  const x = m.lastX;
  if (x && x.seen !== undefined) {
    const def = x.deferred ?? 0, read = Math.max(0, x.seen - def - (x.paused ?? 0) - (x.failedCount ?? 0));
    items.push({ key: "x", icon: <IX size={14} />, label: "X", n: <>{fr(read)} <small>/ {fr(x.seen)}</small></>, d: x.xPause ? "en pause, compte verrouillé" : def ? `${fr(def)} comptes reportés` : "tous lus", s: x.xPause ? "err" : def ? "warn" : "", gauge: <Gauge frac={read / Math.max(1, x.seen)} color={def ? COL.amber : COL.iceDim} /> });
  } else items.push({ key: "x", icon: <IX size={14} />, label: "X", n: "—", d: m.known ? "aucun passage lu" : "inconnu", s: "", gauge: null });
  const mb = m.data.dbSizeMb;
  items.push(
    mb === null
      ? { key: "base", icon: <IBase size={14} />, label: "Base", n: "—", d: "inconnu", s: "", gauge: null }
      : { key: "base", icon: <IBase size={14} />, label: "Base", n: <>{fr(mb, 1)} <small>Mo / {DB_LIMIT_MB}</small></>, d: `${fr((mb / DB_LIMIT_MB) * 100, 1)} % du plafond`, s: mb > DB_WARN_MB ? "warn" : "", gauge: <Gauge frac={mb / DB_LIMIT_MB} color={mb > DB_WARN_MB ? COL.amber : COL.iceDim} /> },
  );
  const q = m.queue;
  items.push(
    q === null
      ? { key: "q", icon: <IQueue size={14} />, label: "File de tri", n: "—", d: "inconnu", s: "", gauge: null }
      : { key: "q", icon: <IQueue size={14} />, label: "File de tri", n: <>{fr(q)} <small>news</small></>, d: `tri à ${hm(m.next.notation)}`, s: q > QUEUE_HIGH ? "warn" : "", gauge: <Gauge frac={q / (QUEUE_HIGH * 2)} color={q > QUEUE_HIGH ? COL.amber : COL.iceDim} /> },
  );
  const c = m.costs;
  if (c.length) {
    const avg = c.reduce((a, b) => a + b, 0) / c.length;
    items.push({ key: "cost", icon: <ICost size={14} />, label: "Coût IA", n: <>{fr(c[c.length - 1], 2)} <small>$ / passage</small></>, d: `moyenne ${fr(avg, 2)} $`, s: "", gauge: <Gauge frac={c[c.length - 1] / 5} color={COL.amber} /> });
  } else items.push({ key: "cost", icon: <ICost size={14} />, label: "Coût IA", n: "—", d: m.data.reads.notations ? "aucun passage" : "inconnu", s: "", gauge: null });
  const a = m.data.archive;
  if (!a) items.push({ key: "arch", icon: <IArchive size={14} />, label: "Archive", n: "—", d: "inconnu", s: "", gauge: null });
  else if (!a.lastDay && !a.attemptAt) items.push({ key: "arch", icon: <IArchive size={14} />, label: "Archive", n: <>Aucune <Soon /></>, d: "rien à archiver encore", s: "", gauge: null });
  else {
    const rejected = a.attemptRejected && a.attemptAt !== null && (a.verifiedAt === null || a.attemptAt > a.verifiedAt);
    items.push({
      key: "arch",
      icon: <IArchive size={14} />,
      label: "Archive",
      n: a.lastDay ? <>{dayFr(a.lastDay)} <small>vérifié</small></> : "—",
      d: a.attemptAt !== null ? `tentative du ${dateTime(a.attemptAt)}${rejected ? ", écartée" : ""}` : "aucune tentative",
      s: rejected ? "warn" : "",
      gauge: <Gauge frac={a.lastDay ? 1 : 0} color={rejected ? COL.amber : COL.iceDim} />,
    });
  }
  return (
    <div className="band">
      {items.map((b) => (
        <div key={b.key} className="bd" data-s={b.s}>
          {b.gauge}
          <div className="l">
            {b.icon}
            {b.label}
          </div>
          <div className="n">{b.n}</div>
          <div className="d">{b.d}</div>
        </div>
      ))}
    </div>
  );
}

type Spark = { a: number; r: number; v: number; life: number; c: string };

export function StyleChrono({ model }: { model: Model }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pat = useRef<{ c: CanvasPattern; a: CanvasPattern } | null>(null);
  const sparks = useRef<Spark[]>([]);
  const lastSpark = useRef(0);

  useCanvasLoop((ts, reduced) => {
    const c6 = ref.current;
    if (!c6) return;
    const m = model;
    const nowMs = reduced ? m.now : Date.now();
    const now = nowMs / MIN;
    const font = sans();
    const f = fitCanvas(c6), x = f.x, S = Math.min(f.w, f.h), cx = f.w / 2, cy = f.h / 2, R = S / 2 - 2;
    if (!pat.current) pat.current = { c: hatch(x, "rgba(227,135,111,.6)"), a: hatch(x, "rgba(240,188,112,.55)") };
    const P = pat.current;
    const A = (min: number) => (min / 60) * Math.PI * 2 - Math.PI / 2;
    const arcBand = (r0: number, r1: number, a0: number, a1: number) => {
      x.beginPath();
      x.arc(cx, cy, r1, a0, a1);
      x.arc(cx, cy, r0, a1, a0, true);
      x.closePath();
    };
    x.clearRect(0, 0, f.w, f.h);
    const Hs = Math.floor(now / 60) * 60, mnow = now - Hs, lv = m.level;
    const fs = Math.max(9.5, R * 0.036);

    // anneau des 24 heures (position : heure de Dubaï)
    const d0 = R * 0.915, d1 = R * 0.985;
    m.hours.forEach((s, k) => {
      const hr = dubaiHour(s.start);
      const a0 = (hr / 24) * Math.PI * 2 - Math.PI / 2 + 0.012, a1 = ((hr + 1) / 24) * Math.PI * 2 - Math.PI / 2 - 0.012;
      arcBand(d0, d1, a0, a1);
      if (s.col === "miss" || s.col === "err") x.fillStyle = P.c;
      else if (s.col === "late") x.fillStyle = P.a;
      else if (s.col === "sec") x.fillStyle = rgba(COL.ice, 0.75);
      else if (s.n) x.fillStyle = rgba(COL.ice, 0.18 + 0.45 * Math.min(1, s.n / 120));
      else x.fillStyle = "#1b1f27";
      x.fill();
      if (s.col === "sec") {
        x.strokeStyle = COL.amber;
        x.lineWidth = 1;
        x.stroke();
      }
      if (k === 23) {
        x.strokeStyle = COL.fg;
        x.lineWidth = 1.2;
        x.stroke();
      }
      const tr0 = d0 - R * 0.022;
      if (s.tri !== "none") {
        arcBand(tr0, d0 - R * 0.008, a0, a1);
        x.fillStyle = s.tri === "ok" ? rgba(COL.amber, 0.5) : COL.coral;
        x.fill();
      }
    });
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = `600 ${Math.max(8.5, R * 0.03)}px ${font}`;
    [0, 3, 6, 9, 12, 15, 18, 21].forEach((h) => {
      const a = ((h + 0.5) / 24) * Math.PI * 2 - Math.PI / 2, rr = (d0 + d1) / 2;
      x.fillStyle = "rgba(16,18,22,.85)";
      x.fillText(pad(h), cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    });
    x.font = `500 ${fs}px ${font}`;
    x.fillStyle = COL.subtle;
    [0, 15, 30, 45].forEach((mm) => {
      const a = A(mm), rr = R * 0.865;
      x.fillText(":" + pad(mm), cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    });
    // graduation des minutes
    const t0 = R * 0.8, t1 = R * 0.83;
    for (let mm = 0; mm < 60; mm++) {
      const a = A(mm), big = mm % 5 === 0;
      x.strokeStyle = big ? "rgba(166,175,189,.55)" : "rgba(93,111,143,.4)";
      x.lineWidth = big ? 1.4 : 1;
      const r0 = big ? t0 - R * 0.015 : t0;
      x.beginPath();
      x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      x.lineTo(cx + Math.cos(a) * t1, cy + Math.sin(a) * t1);
      x.stroke();
    }
    // traces : heure précédente pâle devant l'aiguille, heure en cours vive derrière
    const b0 = R * 0.7, b1 = R * 0.77, xr0 = R * 0.655, xr1 = R * 0.675;
    const seg = (e: (typeof m.events)[number], a: number, b: number, alpha: number) => {
      const t = e.start / MIN, d = e.live ? Math.max(0.05, now - t) : e.dur / MIN;
      const s = Math.max(a, t), en = Math.min(b, t + d, now);
      if (en <= s) return;
      const a0 = A(s - Hs);
      let a1 = A(en - Hs);
      if (a1 - a0 < 0.02) a1 = a0 + 0.02;
      x.globalAlpha = alpha;
      if (e.kind === "miss") {
        arcBand(xr0, b1, a0, a1);
        x.fillStyle = e.tone === "err" ? P.c : P.a;
        x.fill();
      } else if (e.kind === "x") {
        arcBand(xr0, xr1, a0, a1);
        x.fillStyle = e.rep ? rgba(COL.amber, 0.55) : COL.iceDim;
        x.fill();
      } else {
        arcBand(b0, b1, a0, a1);
        const col = e.kind === "tri" ? COL.amber : COL.ice;
        x.fillStyle = e.live ? rgba(col, 0.9) : rgba(col, e.kind === "tri" && e.val === 0 ? 0.25 : 0.7);
        x.fill();
        if (e.kind === "sec") {
          x.strokeStyle = COL.amber;
          x.lineWidth = 1;
          x.stroke();
        }
      }
      x.globalAlpha = 1;
    };
    const gap = 1.2;
    for (const e of m.events) {
      const t = e.start / MIN, d = e.live ? now - t : e.dur / MIN;
      if (t + d < now - 62) continue;
      seg(e, now - 60 + gap, Hs, 0.22);
      seg(e, Hs, now, 1);
    }
    // repères prévus
    const armed = m.next.secoursArmed && !!m.pendingCollect;
    const MK: [number, string][] = [[SCHEDULE.collect, "collecte"], [SCHEDULE.x, "X"], [SCHEDULE.secours, "secours"], [SCHEDULE.notation, "tri IA"]];
    MK.forEach(([mm, label]) => {
      const a = A(mm), r = R * 0.815, isSec = mm === SCHEDULE.secours, on = isSec && armed;
      const pul = on && !reduced ? 0.6 + 0.4 * Math.sin(ts / 300) : 1;
      x.save();
      x.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      x.rotate(a + Math.PI / 4);
      const sz = R * 0.022;
      x.fillStyle = on ? rgba(COL.amber, pul) : isSec ? "#101216" : COL.fg;
      x.strokeStyle = isSec ? COL.amber : COL.fg;
      x.lineWidth = 1.2;
      x.fillRect(-sz, -sz, sz * 2, sz * 2);
      x.strokeRect(-sz, -sz, sz * 2, sz * 2);
      x.restore();
      const lr = R * 0.6, lx = cx + Math.cos(a) * lr, ly = cy + Math.sin(a) * lr;
      x.fillStyle = on ? COL.amber : COL.muted;
      x.font = `600 ${fs}px ${font}`;
      x.textAlign = Math.cos(a) > 0.3 ? "left" : Math.cos(a) < -0.3 ? "right" : "center";
      const dy = mm === SCHEDULE.notation ? -fs * 0.6 : isSec ? -fs * 0.2 : mm === SCHEDULE.x ? fs * 0.3 : 0;
      x.fillText(":" + mm + " " + label, lx, ly + dy);
    });
    // anneau de progression autour du centre
    const rc = R * 0.5, p = m.running;
    x.strokeStyle = "rgba(52,59,72,.9)";
    x.lineWidth = 1;
    x.beginPath();
    x.arc(cx, cy, rc, 0, 7);
    x.stroke();
    if (p) {
      const span = p.kind === "notation" ? 8 : 4;
      const k = Math.min(1, (nowMs - p.start) / (span * MIN));
      x.strokeStyle = COL.amber;
      x.lineWidth = 3;
      x.lineCap = "round";
      x.beginPath();
      x.arc(cx, cy, rc, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      x.stroke();
      x.lineCap = "butt";
    } else if (m.pendingCollect) {
      const k2 = Math.min(1, m.pendingCollect.late / (20 * MIN));
      x.strokeStyle = rgba(COL.coral, 0.8);
      x.lineWidth = 2;
      x.setLineDash([3, 4]);
      x.beginPath();
      x.arc(cx, cy, rc, -Math.PI / 2, -Math.PI / 2 + k2 * Math.PI * 2);
      x.stroke();
      x.setLineDash([]);
    }
    // aiguille
    const ah = A(mnow), hc = lv === "err" ? COL.coral : lv === "run" ? COL.amber : lv === "unknown" ? COL.subtle : COL.fg;
    const g = x.createLinearGradient(cx + Math.cos(ah) * rc, cy + Math.sin(ah) * rc, cx + Math.cos(ah) * R * 0.9, cy + Math.sin(ah) * R * 0.9);
    g.addColorStop(0, rgba(hc, 0));
    g.addColorStop(1, rgba(hc, 0.95));
    x.strokeStyle = g;
    x.lineWidth = 1.6;
    x.beginPath();
    x.moveTo(cx + Math.cos(ah) * (rc + 4), cy + Math.sin(ah) * (rc + 4));
    x.lineTo(cx + Math.cos(ah) * R * 0.895, cy + Math.sin(ah) * R * 0.895);
    x.stroke();
    const hx = cx + Math.cos(ah) * R * 0.735, hy = cy + Math.sin(ah) * R * 0.735;
    const pul2 = reduced ? 0.6 : 0.6 + 0.4 * Math.sin(ts / 420);
    const rg = x.createRadialGradient(hx, hy, 0, hx, hy, R * 0.07);
    rg.addColorStop(0, rgba(hc, 0.45 * pul2));
    rg.addColorStop(1, rgba(hc, 0));
    x.fillStyle = rg;
    x.beginPath();
    x.arc(hx, hy, R * 0.07, 0, 7);
    x.fill();
    x.fillStyle = hc;
    x.beginPath();
    x.arc(hx, hy, Math.max(2.5, R * 0.011), 0, 7);
    x.fill();
    // étincelles pendant un passage
    if (p && !reduced && ts - lastSpark.current > 45) {
      lastSpark.current = ts;
      for (let n = 0; n < 2; n++) sparks.current.push({ a: ah + (Math.random() - 0.5) * 0.05, r: R * (0.7 + Math.random() * 0.07), v: R * (0.0015 + Math.random() * 0.002), life: 1, c: p.kind === "notation" ? COL.amber : COL.ice });
    }
    sparks.current = sparks.current.filter((s) => s.life > 0);
    for (const s of sparks.current) {
      s.r -= s.v * 16;
      s.life -= 0.018;
      s.a -= 0.002;
      if (s.r < R * 0.56) s.life = Math.min(s.life, (s.r - R * 0.5) / (R * 0.06));
      x.fillStyle = rgba(s.c, Math.max(0, s.life) * 0.8);
      x.beginPath();
      x.arc(cx + Math.cos(s.a) * s.r, cy + Math.sin(s.a) * s.r, 1.4, 0, 7);
      x.fill();
    }
  }, model.now);

  const missed = model.hours.filter((h) => h.col === "miss").length;
  return (
    <>
      <Verdict model={model} />
      <Pins model={model} />
      <div className="s6-wrap">
        <div style={{ minWidth: 0 }}>
          <div className="dial-box">
            <canvas ref={ref} role="img" aria-label={`Cadran : l’heure en cours et les 24 dernières heures. ${missed ? `${missed} collecte${missed > 1 ? "s" : ""} manquée${missed > 1 ? "s" : ""} en 24 h.` : "Aucune collecte manquée en 24 h."}`} />
            <Core m={model} />
          </div>
          <p className="cap">
            Anneau extérieur : les 24 dernières heures, une case par heure (hachures pour un passage manqué, liseré ambre pour une collecte partie après :50, trait ambre pour le tri). Cadran intérieur : l’heure en cours, repères prévus à :{SCHEDULE.collect}, :{SCHEDULE.x}, :{SCHEDULE.secours} et :{SCHEDULE.notation}, traces de ce qui a réellement tourné.
          </p>
        </div>
        <div className="side6">
          <div>
            <h3 className="h6">Prochains départs</h3>
            <Nexts m={model} />
          </div>
          <div>
            <h3 className="h6">Constantes</h3>
            <Band m={model} />
          </div>
          <Reserves list={model.reserves} />
        </div>
      </div>
    </>
  );
}
