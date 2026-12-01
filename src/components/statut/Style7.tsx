"use client";

/**
 * Style S7 « Salle des machines » : les machines de la chaîne (sources, comptes X, collecte, base, archive, tri IA)
 * reliées par des câbles dessinés sur canvas. Des impulsions y circulent selon l'état réel : collecte ou tri en cours,
 * veille, câble coupé quand une collecte manque. Sous le plan, un fil des derniers événements.
 */
import { useRef, useState, type ReactNode } from "react";
import { COL, fitCanvas, IArchive, IBase, ICollect, ISources, ITri, IX, Pins, Reserves, rgba, useCanvasLoop, Verdict } from "./common";
import { dateTime, dayFr, dur, fr, hm, MIN, QUEUE_HIGH, type Model } from "./model";
import { DB_LIMIT_MB, DB_WARN_MB, NOTATION_EVERY, SCHEDULE } from "@/lib/statut-types";
import "./style7.css";

type S = "ok" | "run" | "warn" | "err" | "idle" | "unknown";
type Row = [string, ReactNode, ("w" | "e" | "")?];
type Mach = { k: string; icon: ReactNode; name: string; st: string; sch: string; s: S; rows: Row[]; extra?: ReactNode; pg?: number };

const plural = (n: number, one: string, many: string) => `${fr(n)} ${n > 1 ? many : one}`;
const WIRES: [string, string, ("night" | "")?][] = [["src", "col"], ["x", "col"], ["col", "base"], ["base", "tri"], ["base", "arch", "night"]];

function machines(m: Model): Mach[] {
  const now = m.now, known = m.known;
  const p = m.running;
  const colRun = !!p && p.kind !== "notation";
  const triRun = p?.kind === "notation";
  const xRun = (m.data.runs ?? []).some((r) => r.kind === "collect_x" && r.status === "running");
  const out: Mach[] = [];
  const colP = colRun ? Math.min(1, (now - p!.start) / (4 * MIN)) : 0;
  const triP = triRun ? Math.min(1, (now - p!.start) / (8 * MIN)) : 0;

  /* Sources */
  {
    const s = m.sources, c = m.lastCollect;
    if (!s.known || s.active === null) out.push({ k: "src", icon: <ISources size={16} />, name: "Sources", st: "inconnu", sch: "flux actifs", s: "unknown", rows: [["En erreur", "—"]] });
    else {
      const e = s.failingCount, lots = 24;
      const lit = colRun ? Math.round(lots * Math.min(1, colP * 1.15)) : 0;
      const bad = e ? Math.max(1, Math.round((lots * e) / Math.max(1, s.active))) : 0;
      out.push({
        k: "src",
        icon: <ISources size={16} />,
        name: "Sources",
        st: e ? `${fr(e)} en erreur` : colRun ? "lecture" : "à l’écoute",
        sch: `${fr(s.active)} flux actifs, lus à chaque collecte`,
        s: colRun ? "run" : e ? "warn" : "ok",
        rows: [["En erreur", `${fr(e)} sur ${fr(s.active)}`, e ? "w" : ""], ["Lus au dernier passage", c?.seen !== undefined ? fr(c.seen) : "—"], ...(e ? ([["Par exemple", s.failing[0].name]] as Row[]) : [])],
        extra: (
          <div className="ports" aria-hidden="true">
            {Array.from({ length: lots }, (_, i) => (
              <i key={i} className={i >= lots - bad ? "e" : i < lit ? "on" : ""} />
            ))}
          </div>
        ),
      });
    }
  }

  /* Comptes X */
  {
    const x = m.lastX;
    if (!known || !x) out.push({ k: "x", icon: <IX size={16} />, name: "Comptes X", st: known ? "aucun passage" : "inconnu", sch: `:${SCHEDULE.x}, après la collecte`, s: known ? "idle" : "unknown", rows: [["Lus", "—"]] });
    else {
      const read = x.seen !== undefined ? Math.max(0, x.seen - (x.deferred ?? 0) - (x.paused ?? 0) - (x.failedCount ?? 0)) : null;
      out.push({
        k: "x",
        icon: <IX size={16} />,
        name: "Comptes X",
        st: xRun ? "lecture" : x.xPause ? "en pause" : x.status === "error" ? "en erreur" : x.deferred ? "limité" : "à jour",
        sch: `:${SCHEDULE.x}, après la collecte`,
        s: xRun ? "run" : x.xPause || x.status === "error" ? "err" : x.deferred ? "warn" : "ok",
        rows: [
          ...(x.followed !== undefined ? ([["Suivis", `${fr(x.followed)} comptes`]] as Row[]) : []),
          ["Lus", read !== null ? `${fr(read)} sur ${fr(x.seen ?? 0)}` : "—", x.xPause ? "e" : ""],
          ["Reportés", x.deferred !== undefined ? fr(x.deferred) : "—", x.deferred ? "w" : ""],
          ["Dernier passage", hm(x.start)],
        ],
      });
    }
  }

  /* Collecte */
  {
    const miss = m.pendingCollect?.level === "err" ? m.pendingCollect : null;
    const lc = m.lastCollect;
    let s: S, st: string, rows: Row[];
    if (!known) {
      s = "unknown";
      st = "inconnu";
      rows = [["Dernier passage", "—"]];
    } else if (colRun) {
      s = "run";
      st = "en cours";
      rows = [["Départ", hm(p!.start)], ["Écoulé", dur(now - p!.start), "w"], ["Compte rendu", "à la fin du passage"]];
    } else if (miss) {
      s = "err";
      st = "manquée";
      rows = [["Attendue", hm(miss.expected), "e"], ["Retard", dur(miss.late), "e"], ["Dernière réussie", m.lastOkCollect ? hm(m.lastOkCollect.start) : "aucune en 48 h"], ["Prochaine", hm(m.next.collect)]];
    } else if (m.pendingCollect) {
      s = "warn";
      st = "en retard";
      rows = [["Attendue", hm(m.pendingCollect.expected), "w"], ["Retard", dur(m.pendingCollect.late), "w"], ["Dernière réussie", m.lastOkCollect ? hm(m.lastOkCollect.start) : "aucune en 48 h"]];
    } else if (lc) {
      s = lc.status === "error" ? "err" : lc.status === "partial" ? "warn" : "ok";
      st = lc.status === "error" ? "en erreur" : lc.status === "partial" ? "partielle" : "prête";
      rows = [["Dernier passage", hm(lc.start)], ["Articles nouveaux", lc.newItems !== undefined ? fr(lc.newItems) : "—"], ["Sources sans réponse", lc.failedCount !== undefined ? fr(lc.failedCount) : "—", lc.failedCount ? "w" : ""], ["Prochaine", `${hm(m.next.collect)} · dans ${dur(m.next.collect - now)}`]];
    } else {
      s = "err";
      st = "aucune";
      rows = [["Dernier passage", "aucun en 48 h", "e"]];
    }
    out.push({ k: "col", icon: <ICollect size={16} />, name: "Collecte", st, sch: `:${SCHEDULE.collect} chaque heure`, s, rows, pg: colRun ? colP : undefined });
  }

  /* Base */
  {
    const mb = m.data.dbSizeMb;
    const steps = m.lastCollect?.stepErrors ?? [];
    out.push({
      k: "base",
      icon: <IBase size={16} />,
      name: "Base",
      st: mb === null ? "inconnu" : mb > DB_WARN_MB ? "proche du plafond" : "saine",
      sch: `plafond ${DB_LIMIT_MB} Mo, offre gratuite`,
      s: mb === null ? "unknown" : mb > DB_WARN_MB ? "warn" : triRun ? "run" : "ok",
      rows: [
        ["Taille", mb !== null ? `${fr(mb, 1)} Mo · ${fr((mb / DB_LIMIT_MB) * 100, 1)} %` : "—", mb !== null && mb > DB_WARN_MB ? "w" : ""],
        ["File du tri", m.queue !== null ? plural(m.queue, "news", "news") : "—", m.queue !== null && m.queue > QUEUE_HIGH ? "w" : ""],
        ...(known && m.lastCollect ? ([["Étapes de fin", steps.length ? `« ${steps[0].step} » en échec` : "toutes passées", steps.length ? "w" : ""]] as Row[]) : []),
      ],
    });
  }

  /* Archive froide */
  {
    const a = m.data.archive;
    if (!a) out.push({ k: "arch", icon: <IArchive size={16} />, name: "Archive froide", st: "inconnu", sch: "news de plus de 30 jours", s: "unknown", rows: [] });
    else if (!a.lastDay && !a.attemptAt) out.push({ k: "arch", icon: <IArchive size={16} />, name: "Archive froide", st: "veille", sch: "news de plus de 30 jours", s: "idle", rows: [["Jours archivés", "aucun encore"]] });
    else {
      const rejected = a.attemptRejected && a.attemptAt !== null && (a.verifiedAt === null || a.attemptAt > a.verifiedAt);
      out.push({
        k: "arch",
        icon: <IArchive size={16} />,
        name: "Archive froide",
        st: rejected ? "tentative écartée" : "veille",
        sch: "news de plus de 30 jours",
        s: rejected ? "warn" : "idle",
        rows: [["Dernier jour", a.lastDay ? `${dayFr(a.lastDay)}${a.bytes !== null ? ` · ${fr(a.bytes / 1_000_000, 1)} Mo` : ""}` : "aucun"], ["Dernière tentative", a.attemptAt !== null ? dateTime(a.attemptAt) : "aucune", rejected ? "w" : ""]],
      });
    }
  }

  /* Tri IA */
  {
    const n = m.lastNotation;
    const nRead = m.data.reads.notations;
    let s: S, st: string, rows: Row[];
    if (!known || !nRead) {
      s = "unknown";
      st = "inconnu";
      rows = [["Dernier tri", "—"]];
    } else if (triRun) {
      s = "run";
      st = "en cours";
      rows = [["Départ", hm(p!.start)], ["Écoulé", dur(now - p!.start), "w"], ["File", m.queue !== null ? plural(m.queue, "news", "news") : "—"], ["Compte rendu", "à la fin du passage"]];
    } else if (n) {
      s = n.status === "error" ? "err" : n.scored === 0 ? "warn" : "ok";
      st = n.status === "error" ? "en erreur" : n.scored === 0 ? "dernier tri vide" : "prêt";
      rows = [
        ["Dernier tri", `${hm(n.start)}${n.end ? ` · ${dur(n.end - n.start)}` : ""}`, n.status === "error" ? "e" : ""],
        ["News notées", n.scored !== undefined ? fr(n.scored) : "—", n.scored === 0 ? "w" : ""],
        ...(typeof n.cost === "number" ? ([["Coût du passage", `${fr(n.cost, 2)} $`]] as Row[]) : []),
        ["Prochain", `${hm(m.next.notation)} · dans ${dur(m.next.notation - now)}`],
      ];
    } else {
      s = "idle";
      st = "aucun tri";
      rows = [["Prochain", hm(m.next.notation)]];
    }
    out.push({ k: "tri", icon: <ITri size={16} />, name: "Tri IA", st, sch: `:${SCHEDULE.notation} toutes les ${NOTATION_EVERY} heures`, s, rows, pg: triRun ? triP : undefined });
  }
  return out;
}

/* ---------- Câbles et impulsions ---------- */
type Path = { from: string; to: string; kind: string; pts: [number, number, number][]; len: number; hot: number };
type Pulse = { w: number; u: number; sp: number; c: string; a: number; stop: number; fizz?: boolean; arrive?: boolean; dead?: boolean };

function at(p: Path, u: number): [number, number] {
  const d = u * p.len, pts = p.pts;
  for (let i = 1; i < pts.length; i++)
    if (pts[i][2] >= d) {
      const a = pts[i - 1], b = pts[i], k = (d - a[2]) / Math.max(0.001, b[2] - a[2]);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
  const l = pts[pts.length - 1];
  return [l[0], l[1]];
}

export function Style7({ model }: { model: Model }) {
  const m = model;
  const list = machines(m);
  const plantRef = useRef<HTMLDivElement>(null);
  const canRef = useRef<HTMLCanvasElement>(null);
  const st = useRef({ paths: [] as (Path | null)[], pulses: [] as Pulse[], acc: {} as Record<string, number>, waiting: 0, lastLayout: 0, lastTs: 0, burst: 0, lastRun: "" as string, seenRun: false });
  const [mountedAt] = useState(m.data.generatedAt);

  const brokenCol = m.known && (m.pendingCollect?.level === "err" || m.incidents.some((i) => i.kind === "miss" || i.kind === "collect" || i.kind === "stale"));
  const srcBad = m.sources.known && m.sources.failingCount > 0;
  // Dernier passage terminé : son arrivée (actualisation) déclenche une salve le long de la chaîne
  const finished = (m.data.runs ?? []).filter((r) => r.status !== "running" && (r.kind === "collect" || r.kind === "notation"));
  const lastRunId = finished.length ? finished[finished.length - 1].id : "";

  useCanvasLoop((ts, reduced) => {
    const plant = plantRef.current, c7 = canRef.current;
    if (!plant || !c7) return;
    const S = st.current;
    const dt = S.lastTs ? Math.min(100, ts - S.lastTs) : 16;
    S.lastTs = ts;
    const vertical = window.innerWidth < 1100;
    if (ts - S.lastLayout > 400 || reduced || !S.paths.length) {
      S.lastLayout = ts;
      const pr = plant.getBoundingClientRect(), ox = pr.left + plant.clientLeft, oy = pr.top + plant.clientTop;
      const R: Record<string, { l: number; t: number; r: number; b: number; cx: number; cy: number }> = {};
      plant.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => {
        const r = el.getBoundingClientRect();
        R[el.dataset.k!] = { l: r.left - ox, t: r.top - oy, r: r.right - ox, b: r.bottom - oy, cx: (r.left + r.right) / 2 - ox, cy: (r.top + r.bottom) / 2 - oy };
      });
      S.paths = WIRES.map(([f, t, kind]) => {
        const a = R[f], b = R[t];
        if (!a || !b) return null;
        let p0: number[], p1: number[], c0: number[], c1: number[];
        if (b.l - a.r > 8) {
          p0 = [a.r, a.cy]; p1 = [b.l, b.cy];
          const dx = (p1[0] - p0[0]) * 0.5;
          c0 = [p0[0] + dx, p0[1]]; c1 = [p1[0] - dx, p1[1]];
        } else if (b.t - a.b > 8) {
          p0 = [a.cx, a.b]; p1 = [b.cx, b.t];
          const dy = (p1[1] - p0[1]) * 0.5;
          c0 = [p0[0], p0[1] + dy]; c1 = [p1[0], p1[1] - dy];
        } else if (a.l - b.r > 8) {
          p0 = [a.l, a.cy]; p1 = [b.r, b.cy];
          const dx = (p1[0] - p0[0]) * 0.5;
          c0 = [p0[0] + dx, p0[1]]; c1 = [p1[0] - dx, p1[1]];
        } else {
          p0 = [a.cx, a.t]; p1 = [b.cx, b.b];
          const dy = (p1[1] - p0[1]) * 0.5;
          c0 = [p0[0], p0[1] + dy]; c1 = [p1[0], p1[1] - dy];
        }
        const pts: [number, number, number][] = [];
        let len = 0, prev: [number, number] | null = null;
        for (let i = 0; i <= 48; i++) {
          const q = i / 48, u = 1 - q;
          const x = u * u * u * p0[0] + 3 * u * u * q * c0[0] + 3 * u * q * q * c1[0] + q * q * q * p1[0];
          const y = u * u * u * p0[1] + 3 * u * u * q * c0[1] + 3 * u * q * q * c1[1] + q * q * q * p1[1];
          if (prev) len += Math.hypot(x - prev[0], y - prev[1]);
          pts.push([x, y, len]);
          prev = [x, y];
        }
        const old = S.paths.find((o) => o && o.from === f && o.to === t);
        return { from: f, to: t, kind: kind ?? "", pts, len: Math.max(1, len), hot: old?.hot ?? 0 };
      });
    }
    const f = fitCanvas(c7), x = f.x;
    x.clearRect(0, 0, f.w, f.h);
    const wire = (a: string, b: string) => S.paths.findIndex((p) => !!p && p.from === a && p.to === b);
    const spawn = (a: string, b: string, rate: number, color: string, opt: Partial<Pulse> = {}) => {
      const w = wire(a, b);
      if (w < 0) return;
      const key = a + b + color;
      S.acc[key] = (S.acc[key] ?? Math.random()) + (rate * dt) / 1000;
      while (S.acc[key] >= 1) {
        S.acc[key] -= 1;
        S.pulses.push({ w, u: 0, sp: 190 + Math.random() * 90, c: color, a: 1, stop: 1, ...opt });
      }
    };
    const p = m.running;
    const known = m.known;
    if (!reduced && known) {
      if (p && p.kind !== "notation") {
        const k = Math.min(1, (Date.now() - p.start) / (4 * MIN));
        spawn("src", "col", 16, COL.ice);
        spawn("x", "col", 5, COL.iceDim);
        spawn("col", "base", 3 + 12 * k, COL.amber);
        if (srcBad) spawn("src", "col", 1.5, COL.coral, { stop: 0.35, fizz: true });
      } else if (p && p.kind === "notation") {
        const k = Math.min(1, (Date.now() - p.start) / (8 * MIN));
        spawn("base", "tri", 10, COL.ice);
        spawn("base", "tri", 2 + 6 * k, COL.amber, { sp: 150 });
      } else if (brokenCol) {
        spawn("src", "col", 1.1, COL.ice, { a: 0.7, sp: 110, arrive: true });
        spawn("col", "base", 0.6, COL.coral, { stop: 0.45, fizz: true, sp: 90 });
      } else {
        spawn("src", "col", 0.45, COL.iceDim, { a: 0.55, sp: 120 });
        spawn("x", "col", 0.25, COL.iceDim, { a: 0.55, sp: 120 });
        spawn("base", "tri", 0.2, COL.iceDim, { a: 0.5, sp: 110 });
        if (srcBad) spawn("src", "col", 0.6, COL.coral, { stop: 0.35, fizz: true, sp: 110 });
      }
      if (S.seenRun && lastRunId && lastRunId !== S.lastRun) {
        ["src|col", "col|base", "base|tri"].forEach((k, i) => {
          const [a, b] = k.split("|");
          const w = wire(a, b);
          if (w >= 0) for (let j = 0; j < 4; j++) S.pulses.push({ w, u: -i * 0.25 - j * 0.06, sp: 300, c: COL.amber, a: 1, stop: 1 });
        });
      }
    }
    S.lastRun = lastRunId;
    S.seenRun = true;

    // câbles
    S.paths.forEach((pa) => {
      if (!pa) return;
      const broken = brokenCol && pa.from === "col" && pa.to === "base";
      const bad = srcBad && pa.from === "src";
      if (!pa.kind && !broken && known) {
        x.strokeStyle = "rgba(35,40,51,.9)";
        x.lineWidth = 7;
        x.setLineDash([]);
        x.beginPath();
        pa.pts.forEach((pt, j) => (j ? x.lineTo(pt[0], pt[1]) : x.moveTo(pt[0], pt[1])));
        x.stroke();
      }
      x.lineWidth = 1.5;
      if (broken) {
        x.strokeStyle = rgba(COL.coral, 0.85);
        x.setLineDash([5, 5]);
      } else if (pa.kind === "night" || !known) {
        x.strokeStyle = "rgba(133,143,160,.45)";
        x.setLineDash([2, 5]);
      } else {
        x.strokeStyle = bad ? "rgba(227,135,111,.45)" : rgba(COL.iceDim, 0.55 + Math.min(0.4, pa.hot));
        x.setLineDash([]);
      }
      x.beginPath();
      const cut0 = broken ? 0.42 : 2, cut1 = broken ? 0.58 : 2;
      let pen = false;
      pa.pts.forEach((pt, j) => {
        const u = j / 48;
        if (u > cut0 && u < cut1) {
          pen = false;
          return;
        }
        if (!pen) {
          x.moveTo(pt[0], pt[1]);
          pen = true;
        } else x.lineTo(pt[0], pt[1]);
      });
      x.stroke();
      x.setLineDash([]);
      if (broken) {
        x.fillStyle = COL.coral;
        [at(pa, 0.42), at(pa, 0.58)].forEach((q) => {
          x.beginPath();
          x.arc(q[0], q[1], 2.5, 0, 7);
          x.fill();
        });
      }
      pa.hot = Math.max(0, pa.hot - dt / 1500);
    });

    // impulsions
    for (const q of S.pulses) {
      const pa = S.paths[q.w];
      if (!pa) {
        q.dead = true;
        continue;
      }
      q.u += (q.sp * dt) / 1000 / pa.len;
      if (q.arrive && q.u >= 1) {
        q.dead = true;
        S.waiting = Math.min(16, S.waiting + 1);
        continue;
      }
      if (q.u >= q.stop + (q.fizz ? 0.12 : 0)) {
        q.dead = true;
        continue;
      }
      if (q.u < 0) continue;
      const u = Math.min(q.u, q.stop), pt = at(pa, u);
      let alpha = q.a;
      if (q.fizz && q.u > q.stop) alpha *= Math.max(0, 1 - (q.u - q.stop) / 0.12);
      pa.hot = Math.min(0.5, pa.hot + 0.02);
      const tail = at(pa, Math.max(0, u - 22 / pa.len));
      const lg = x.createLinearGradient(tail[0], tail[1], pt[0], pt[1]);
      lg.addColorStop(0, rgba(q.c, 0));
      lg.addColorStop(1, rgba(q.c, 0.8 * alpha));
      x.strokeStyle = lg;
      x.lineWidth = 2.4;
      x.lineCap = "round";
      x.beginPath();
      x.moveTo(tail[0], tail[1]);
      x.lineTo(pt[0], pt[1]);
      x.stroke();
      x.lineCap = "butt";
      const g = x.createRadialGradient(pt[0], pt[1], 0, pt[0], pt[1], 12);
      g.addColorStop(0, rgba(q.c, 0.55 * alpha));
      g.addColorStop(1, rgba(q.c, 0));
      x.fillStyle = g;
      x.beginPath();
      x.arc(pt[0], pt[1], 12, 0, 7);
      x.fill();
      x.fillStyle = rgba(q.c, alpha);
      x.beginPath();
      x.arc(pt[0], pt[1], 2.8, 0, 7);
      x.fill();
    }
    S.pulses = S.pulses.filter((q) => !q.dead);
    if (S.pulses.length > 260) S.pulses.splice(0, S.pulses.length - 260);

    // articles qui attendent devant une collecte manquée
    if (!brokenCol) S.waiting = 0;
    const ws = wire("src", "col");
    if (brokenCol && ws >= 0) {
      const pts = S.paths[ws]!.pts, end = pts[pts.length - 1];
      const n = reduced ? 8 : Math.max(5, S.waiting);
      for (let k = 0; k < n; k++) {
        const jx = reduced ? 0 : Math.sin(ts / 260 + k * 1.7) * 1.5, row = Math.floor(k / 4), ci = k % 4;
        const px = vertical ? end[0] - 9 + ci * 6 + jx : end[0] - 8 - row * 7 + jx;
        const py = vertical ? end[1] - 8 - row * 7 : end[1] - 9 + ci * 6;
        x.fillStyle = rgba(COL.ice, 0.8);
        x.beginPath();
        x.arc(px, py, 2, 0, 7);
        x.fill();
      }
    }
  }, model.now);

  const links = `Liaisons : sources et comptes X vers la collecte, collecte vers la base, base vers le tri IA, et la base vers l’archive froide.${brokenCol ? " La liaison entre la collecte et la base est coupée : la dernière collecte attendue n’est pas passée." : ""}${srcBad ? ` ${plural(m.sources.failingCount, "source est", "sources sont")} en erreur.` : ""}`;

  return (
    <div className="s7">
      <Verdict model={m} />
      <Pins model={m} />
      <Reserves list={m.reserves} />
      <div className="s7-plant" ref={plantRef}>
        <canvas ref={canRef} aria-hidden="true" />
        <p className="sr">{links}</p>
        <div className="s7-grid">
          {list.map((n) => (
            <section key={n.k} className={`s7-mc s7-a-${n.k}`} data-k={n.k} data-s={n.s} aria-labelledby={`s7-t-${n.k}`}>
              <h3 className="t" id={`s7-t-${n.k}`}>
                {n.icon}
                <span className="nm">{n.name}</span>
                <span className="st">{n.st}</span>
              </h3>
              <div className="sch">{n.sch}</div>
              {n.rows.length > 0 && (
                <dl>
                  {n.rows.map(([k, v, c]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd className={c || undefined}>{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {n.extra}
              {n.pg !== undefined && (
                <div className="pg" role="img" aria-label={`passage avancé à environ ${fr(n.pg * 100)} %`}>
                  <i style={{ width: `${(n.pg * 100).toFixed(1)}%` }} />
                </div>
              )}
            </section>
          ))}
        </div>
      </div>
      <ul className="s7-legend" aria-hidden="true">
        <li><i style={{ background: COL.ice }} />transfert</li>
        <li><i style={{ background: COL.amber }} />neuf, en cours</li>
        <li><i style={{ background: COL.coral }} />en erreur</li>
        <li><i className="d" />liaison coupée</li>
        <li><i className="n" />liaison de nuit, archive</li>
      </ul>
      <h3 className="sr">Derniers événements</h3>
      <ul className="s7-ticker">
        {!m.known && <li>Le journal des passages n’a pas pu être lu.</li>}
        {m.journal.slice(0, 10).map((l) => (
          <li key={l.key} className={l.tone === "err" ? "err" : l.t > mountedAt ? "new" : ""}>
            <b>{hm(l.t)}</b>
            {l.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
