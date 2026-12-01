"use client";

/**
 * Style S3 « Plan de flux » : le plan de la chaîne (flux et comptes X, collectes, empreintes et doublons, tri IA,
 * base, archive) relié par des fils SVG. Chaque nœud est un bouton : le panneau détaille l'étape choisie.
 * Les fils s'épaississent avec le volume mesuré au dernier passage ; un passage qui arrive fait courir des points.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconCheck, IconClock, IconError, IconUnsure } from "@/components/Icons";
import { IArchive, IBase, ICollect, IEmbed, ISources, ITri, IX, useReducedMotion } from "./common";
import { daySummary, dateTime, dayFr, dur, fr, hm, HOUR, QUEUE_HIGH, type DaySummary, type Model } from "./model";
import { DB_LIMIT_MB, DB_WARN_MB, NOTATION_EVERY, SCHEDULE, type StatutRun } from "@/lib/statut-types";
import "./style3.css";

type Tone = "" | "wait" | "err" | "stale" | "run" | "future";
type Row = [string, ReactNode, ("hot" | "bad" | "")?];
type NodeDef = {
  id: string;
  name: string;
  icon: ReactNode;
  sched: string;
  alt?: string;
  tone: Tone;
  rows: Row[];
  state: string;
  small?: boolean;
  /** Panneau */
  why: ReactNode;
  kv: Row[];
  extra?: ReactNode;
  meter?: number;
};
type Edge = { from: string; to: string; label: string; vol: number; dash?: boolean; tone?: "" | "warn" | "err" };

const plural = (n: number, one: string, many: string) => `${fr(n)} ${n > 1 ? many : one}`;
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/* ---------- Lecture des étapes ---------- */
function build(m: Model, d: DaySummary): { nodes: NodeDef[]; edges: Edge[] } {
  const now = m.now;
  const runs = (m.data.runs ?? []).filter((r) => r.status !== "running");
  const last = (k: StatutRun["kind"]) => {
    const a = runs.filter((r) => r.kind === k);
    return a.length ? a[a.length - 1] : null;
  };
  const known = m.known;
  const nodes: NodeDef[] = [];

  /* Flux */
  {
    const s = m.sources, c = m.lastCollect;
    if (!s.known || s.active === null)
      nodes.push({ id: "src", name: "Flux", icon: <ISources />, sched: "nombre inconnu", tone: "stale", rows: [["En erreur", "—"]], state: "état inconnu", why: "La liste des sources n’a pas pu être lue pour l’instant. Nouvel essai à la prochaine actualisation.", kv: [] });
    else {
      const e = s.failingCount;
      nodes.push({
        id: "src",
        name: "Flux",
        icon: <ISources />,
        sched: `${fr(s.active)} actifs`,
        tone: e ? "wait" : "",
        rows: [["En erreur", fr(e), e ? "hot" : ""], ["Lus au dernier passage", c?.seen !== undefined ? fr(c.seen) : "—"], ["Dernière lecture", c ? hm(c.start) : "—"]],
        state: e ? plural(e, "flux en erreur", "flux en erreur") : "tous répondent",
        why: e ? (
          <>
            <b>{s.failing[0].name}</b> ne répond plus{s.failing[0].consecutive > 1 ? `, ${fr(s.failing[0].consecutive)} échecs d’affilée` : " depuis le dernier passage"}.{e > 1 ? ` ${plural(e - 1, "autre flux est", "autres flux sont")} dans le même cas.` : ""} Les autres flux sont lus normalement.
          </>
        ) : (
          "Tous les flux actifs ont répondu au dernier passage."
        ),
        kv: [["Flux actifs", fr(s.active)], ["En erreur", fr(e), e ? "bad" : ""], ...(c?.seen !== undefined ? ([["Lus au dernier passage", fr(c.seen)]] as Row[]) : []), ...(c?.failedCount !== undefined ? ([["Sans réponse au dernier passage", fr(c.failedCount), c.failedCount ? "hot" : ""]] as Row[]) : [])],
        extra: e ? (
          <>
            <h4>En erreur</h4>
            <ul className="s3-plain">
              {s.failing.slice(0, 6).map((f) => (
                <li key={f.name}>
                  {f.name}
                  <span className="mu">
                    {" "}
                    · {plural(f.consecutive, "échec", "échecs d’affilée")}
                    {f.lastAt ? `, dernier essai ${hm(f.lastAt)}` : ""}
                  </span>
                </li>
              ))}
              {e > 6 && <li className="mu">et {plural(e - 6, "autre", "autres")}</li>}
            </ul>
          </>
        ) : undefined,
      });
    }
  }

  /* Comptes X */
  const x = m.lastX;
  const xRead = x && x.seen !== undefined ? Math.max(0, x.seen - (x.deferred ?? 0) - (x.paused ?? 0) - (x.failedCount ?? 0)) : null;
  {
    if (!known || !x)
      nodes.push({ id: "xsrc", name: "Comptes X", icon: <IX />, sched: "comptes suivis", tone: "stale", rows: [["Lus", "—"]], state: known ? "aucun passage en 48 h" : "état inconnu", why: known ? "Aucune collecte X enregistrée sur 48 heures." : "Les passages n’ont pas pu être lus pour l’instant.", kv: [] });
    else
      nodes.push({
        id: "xsrc",
        name: "Comptes X",
        icon: <IX />,
        sched: x.followed !== undefined ? `${fr(x.followed)} suivis` : "comptes suivis",
        tone: x.xPause ? "err" : "",
        rows: [["Lus", xRead !== null ? `${fr(xRead)} sur ${fr(x.seen ?? 0)}` : "—"], ["Dernière lecture", hm(x.start)]],
        state: x.xPause ? "lecture en pause" : xRead !== null && x.seen !== undefined && xRead < x.seen ? `${plural(x.seen - xRead, "compte non lu", "comptes non lus")}` : "tous lus au dernier passage",
        why: x.xPause ? (
          <>
            <b>{x.xPause}.</b> Les comptes ne sont plus lus tant que le compte de lecture n’est pas débloqué : se connecter sur x.com pour le débloquer.
          </>
        ) : (
          <>Les comptes suivis sont passés en revue à chaque collecte X, juste après celle des flux.</>
        ),
        kv: [
          ...(x.followed !== undefined ? ([["Comptes suivis", fr(x.followed)]] as Row[]) : []),
          ...(x.seen !== undefined ? ([["Passés en revue", fr(x.seen)]] as Row[]) : []),
          ...(xRead !== null ? ([["Lus", fr(xRead)]] as Row[]) : []),
          ...(x.paused ? ([["Non lus, compte en pause", fr(x.paused), "bad"]] as Row[]) : []),
        ],
      });
  }

  /* Collecte des flux */
  const c = m.lastCollect;
  const colTone: Tone = !known ? "stale" : m.running && m.running.kind !== "notation" ? "run" : m.pendingCollect?.level === "err" || m.incidents.some((i) => i.kind === "collect" || i.kind === "miss" || i.kind === "stale") ? "err" : m.pendingCollect || c?.status === "partial" ? "wait" : "";
  {
    const steps = c?.stepErrors ?? [];
    let state: string;
    let why: ReactNode;
    if (!known) {
      state = "état inconnu";
      why = "Les passages n’ont pas pu être lus pour l’instant.";
    } else if (m.running && m.running.kind !== "notation") {
      state = `en cours depuis ${hm(m.running.start)}`;
      why = m.running.presumed ? "Le passage est probablement en cours : son compte rendu arrive à la fin, en général 3 à 4 minutes après le départ." : `Collecte en cours depuis ${dur(now - m.running.start)}.`;
    } else if (m.pendingCollect) {
      state = m.pendingCollect.level === "err" ? `manquée à ${hm(m.pendingCollect.expected)}` : `en retard de ${dur(m.pendingCollect.late)}`;
      why = (
        <>
          <b>La collecte de {hm(m.pendingCollect.expected)} n’a pas envoyé de compte rendu.</b> Rien n’est perdu, les flux gardent leurs articles. {m.lastOkCollect ? `Dernière collecte réussie à ${hm(m.lastOkCollect.start)}.` : "Aucune collecte réussie en 48 heures."} Prochaine collecte à {hm(m.next.collect)}.
        </>
      );
    } else if (c?.status === "error") {
      state = `en erreur à ${hm(c.start)}`;
      why = (
        <>
          <b>La collecte de {hm(c.start)} a échoué.</b> Prochaine collecte à {hm(m.next.collect)}, dans {dur(m.next.collect - now)}.
        </>
      );
    } else if (c?.status === "partial") {
      state = steps.length ? `partielle : étape « ${steps[0].step} » en échec` : "partielle";
      why = (
        <>
          <b>Pourquoi ça attend :</b> {steps.length ? `l’étape de fin « ${steps.map((s) => s.step).join(" », « ")} » ne passe pas` : `${plural(c.failedCount ?? 0, "source n’a", "sources n’ont")} pas répondu`}. Les articles arrivent bien : {c.newItems !== undefined ? `${plural(c.newItems, "article nouveau", "articles nouveaux")} au passage de ${hm(c.start)}` : `passage de ${hm(c.start)}`}.
        </>
      );
    } else if (c) {
      state = "à jour";
      why = `Dernier passage à ${hm(c.start)}${c.newItems !== undefined ? `, ${plural(c.newItems, "article nouveau", "articles nouveaux")}` : ""}. Prochaine collecte à ${hm(m.next.collect)}.`;
    } else {
      state = "aucune collecte en 48 h";
      why = "Aucune collecte enregistrée sur 48 heures.";
    }
    nodes.push({
      id: "col",
      name: "Collecte des flux",
      icon: <ICollect />,
      sched: `chaque heure à :${SCHEDULE.collect}`,
      tone: colTone,
      rows: [["Passages, 24 h", known ? `${fr(d.done)} sur ${fr(d.due)}` : "—", known && d.done < d.due ? "hot" : ""], ["Dernier passage", c ? hm(c.start) : "—"], ["Articles nouveaux", c?.newItems !== undefined ? fr(c.newItems) : "—"]],
      state,
      why,
      kv: known
        ? [
            ["Passages, 24 h", `${fr(d.done)} sur ${fr(d.due)}`],
            ["Partiels", fr(d.partial), d.partial ? "hot" : ""],
            ["Absents", d.missed.length ? d.missed.map(hm).join(", ") : "aucun", d.missed.length ? "bad" : ""],
            ["Partis en retard", fr(d.late), d.late ? "hot" : ""],
            ...(d.avgCollect !== null ? ([["Durée moyenne", dur(d.avgCollect)]] as Row[]) : []),
            ["Articles nouveaux, 24 h", fr(d.articles)],
          ]
        : [],
    });
  }

  /* Collecte X */
  {
    let tone: Tone = "", state = "", why: ReactNode = "";
    if (!known || !x) {
      tone = "stale";
      state = known ? "aucun passage en 48 h" : "état inconnu";
      why = known ? "Aucune collecte X enregistrée sur 48 heures." : "Les passages n’ont pas pu être lus pour l’instant.";
    } else if (x.status === "error") {
      tone = "err";
      state = `en erreur à ${hm(x.start)}`;
      why = <><b>La collecte X de {hm(x.start)} a échoué.</b> Prochaine collecte X vers {hm(m.next.x)}.</>;
    } else if (x.xPause) {
      tone = "err";
      state = "rien lu, compte en pause";
      why = <><b>{x.xPause}.</b> Aucun compte n’a été lu à {hm(x.start)}.</>;
    } else if (x.deferred) {
      tone = "wait";
      state = `attente : ${plural(x.deferred, "compte reporté", "comptes reportés")}`;
      why = <><b>Pourquoi ça attend :</b> la collecte X atteint sa limite de temps et reporte {plural(x.deferred, "compte", "comptes")} au passage suivant.</>;
    } else {
      state = "à jour";
      why = `Dernier passage à ${hm(x.start)}, tous les comptes lus.`;
    }
    nodes.push({
      id: "colx",
      name: "Collecte X",
      icon: <IX />,
      sched: `après les flux, vers :${SCHEDULE.x}`,
      tone,
      rows: [["Reportés", x?.deferred !== undefined ? fr(x.deferred) : "—", x?.deferred ? "hot" : ""], ["Posts nouveaux", x?.newItems !== undefined ? fr(x.newItems) : "—"], ["Dernier passage", x ? hm(x.start) : "—"]],
      state,
      why,
      kv: x
        ? [
            ...(xRead !== null ? ([["Comptes lus", fr(xRead)]] as Row[]) : []),
            ...(x.deferred !== undefined ? ([["Reportés", fr(x.deferred), x.deferred ? "hot" : ""]] as Row[]) : []),
            ...(x.end ? ([["Durée", dur(x.end - x.start)]] as Row[]) : []),
            ...(x.newItems !== undefined ? ([["Posts nouveaux", fr(x.newItems)]] as Row[]) : []),
            ["Passages, 24 h", fr(d.xRuns)],
            ["Posts nouveaux, 24 h", fr(d.xPosts)],
          ]
        : [],
    });
  }

  /* Empreintes et doublons */
  const em = m.lastEmbed;
  {
    const errs = (["embed", "regroup", "xlink"] as const).map(last).filter((r): r is StatutRun => !!r && r.status === "error" && now - r.start < 3 * HOUR);
    const tone: Tone = !known ? "stale" : errs.length ? "err" : "";
    nodes.push({
      id: "dedup",
      name: "Empreintes et doublons",
      icon: <IEmbed />,
      sched: "empreintes, regroupement, rattachement X",
      tone,
      rows: [["Dernier lot", em?.done !== undefined ? fr(em.done) : "—"], ["Regroupés, 24 h", known ? fr(d.regrouped + d.xLinked) : "—"], ["Dernier passage", em ? hm(em.start) : "—"]],
      state: !known ? "état inconnu" : errs.length ? "une étape en erreur" : em ? "à jour" : "aucun passage en 48 h",
      why: !known ? (
        "Les passages n’ont pas pu être lus pour l’instant."
      ) : errs.length ? (
        <>
          <b>{errs.map((r) => (r.kind === "embed" ? "Le calcul des empreintes" : r.kind === "regroup" ? "Le regroupement" : "Le rattachement X") + ` de ${hm(r.start)}`).join(" et ")} a échoué.</b> Les news restent visibles, seuls les doublons tardent à être réunis.
        </>
      ) : (
        "Chaque news reçoit une empreinte ; les news presque identiques sont regroupées et les posts X rattachés à leur news."
      ),
      kv: known
        ? [
            ...(em?.done !== undefined ? ([["Empreintes, dernier passage", fr(em.done)]] as Row[]) : []),
            ...(em?.links !== undefined ? ([["Liens trouvés, dernier passage", fr(em.links)]] as Row[]) : []),
            ["Passages d’empreintes, 24 h", fr(d.embeds)],
            ["Regroupements, 24 h", fr(d.regrouped)],
            ["Rattachements X, 24 h", fr(d.xLinked)],
          ]
        : [],
    });
  }

  /* Tri IA */
  const n = m.lastNotation;
  {
    const nRead = m.data.reads.notations;
    const q = m.queue;
    let tone: Tone = "", state = "", why: ReactNode = "";
    if (!known || !nRead) {
      tone = "stale";
      state = "état inconnu";
      why = "Les passages de tri n’ont pas pu être lus pour l’instant.";
    } else if (m.running?.kind === "notation") {
      tone = "run";
      state = `en cours depuis ${hm(m.running.start)}`;
      why = `${m.running.presumed ? "Le tri est probablement en cours" : "Le tri est en cours"} : le compte rendu et le coût arrivent à la fin du passage.`;
    } else if (n?.status === "error") {
      tone = "err";
      state = `en erreur à ${hm(n.start)}`;
      why = <><b>Le tri de {hm(n.start)} a échoué.</b> Prochain tri à {hm(m.next.notation)}.</>;
    } else if (q !== null && q > QUEUE_HIGH) {
      tone = "wait";
      state = "attente : la file grossit";
      why = <><b>Pourquoi ça attend :</b> {fr(q)} news attendent leur note. Prochain tri à {hm(m.next.notation)}.</>;
    } else if (n && n.end && n.scored === 0) {
      tone = "wait";
      state = "dernier tri vide";
      why = `Le tri de ${hm(n.start)} n’a noté aucune news. Prochain tri à ${hm(m.next.notation)}.`;
    } else {
      state = n ? "à jour" : "aucun tri en 48 h";
      why = n ? `Dernier tri à ${hm(n.start)}${n.scored !== undefined ? `, ${plural(n.scored, "news notée", "news notées")}` : ""}. Prochain tri à ${hm(m.next.notation)}.` : "Aucun tri enregistré sur 48 heures.";
    }
    nodes.push({
      id: "score",
      name: "Tri IA",
      icon: <ITri />,
      sched: `toutes les ${NOTATION_EVERY} heures, à :${SCHEDULE.notation}`,
      tone,
      rows: [["En file", q !== null ? fr(q) : "—", q !== null && q > QUEUE_HIGH ? "hot" : ""], ["Notées, dernier tri", n?.scored !== undefined ? fr(n.scored) : "—"], ["Dernier tri", n ? hm(n.start) : "—"]],
      state,
      why,
      kv: nRead
        ? [
            ["En file", q !== null ? `${fr(q)} news` : "inconnue", q !== null && q > QUEUE_HIGH ? "hot" : ""],
            ...(n ? ([["Dernier tri", `${hm(n.start)}${n.end ? ` · ${dur(n.end - n.start)}` : ""}${typeof n.cost === "number" ? ` · ${fr(n.cost, 2)} $` : ""}`]] as Row[]) : []),
            ...(d.scored !== null ? ([["News notées, 24 h", fr(d.scored)]] as Row[]) : []),
            ...(d.merged !== null ? ([["Doublons regroupés, 24 h", fr(d.merged)]] as Row[]) : []),
            ...(m.cost24 !== null ? ([["Coût, 24 h", `${fr(m.cost24, 2)} $`]] as Row[]) : []),
            ["Prochain tri", hm(m.next.notation)],
          ]
        : [],
    });
  }

  /* Base */
  {
    const mb = m.data.dbSizeMb;
    if (mb === null) nodes.push({ id: "base", name: "Base", icon: <IBase />, sched: `plafond ${DB_LIMIT_MB} Mo`, tone: "stale", rows: [["Utilisé", "—"]], state: "taille inconnue", why: "La taille de la base n’a pas pu être lue pour l’instant.", kv: [] });
    else {
      const pct = (mb / DB_LIMIT_MB) * 100;
      nodes.push({
        id: "base",
        name: "Base",
        icon: <IBase />,
        sched: `${fr(mb, 1)} Mo sur ${DB_LIMIT_MB}`,
        tone: mb > DB_WARN_MB ? "wait" : "",
        rows: [["Utilisé", `${fr(pct, 1)} %`, mb > DB_WARN_MB ? "hot" : ""], ["Seuil d’alerte", `${DB_WARN_MB} Mo`]],
        state: mb > DB_WARN_MB ? "proche du plafond gratuit" : "sans risque immédiat",
        why: mb > DB_WARN_MB ? <><b>{fr(mb, 1)} Mo utilisés sur {DB_LIMIT_MB}.</b> La base approche du plafond de l’offre gratuite.</> : `${fr(mb, 1)} Mo utilisés sur ${DB_LIMIT_MB}, loin du seuil d’alerte de ${DB_WARN_MB} Mo.`,
        kv: [["Taille", `${fr(mb, 1)} Mo`], ["Plafond gratuit", `${DB_LIMIT_MB} Mo`], ["Seuil d’alerte", `${DB_WARN_MB} Mo`], ["Utilisé", `${fr(pct, 1)} %`, mb > DB_WARN_MB ? "hot" : ""]],
        meter: pct,
      });
    }
  }

  /* Archive froide */
  {
    const a = m.data.archive;
    if (!a) nodes.push({ id: "arch", name: "Archive froide", icon: <IArchive />, sched: "news de plus de 30 jours", tone: "stale", rows: [], state: "état inconnu", why: "L’état de l’archive n’a pas pu être lu pour l’instant.", kv: [], small: true });
    else if (!a.lastDay && !a.attemptAt) nodes.push({ id: "arch", name: "Archive froide", icon: <IArchive />, sched: "news de plus de 30 jours", tone: "future", rows: [], state: "rien à archiver pour l’instant", why: "L’archive sortira de la base les jours de plus de 30 jours. Aucun jour n’a encore atteint cet âge.", kv: [["Jours archivés", "aucun"]], small: true });
    else {
      const rejected = a.attemptRejected && a.attemptAt !== null && (a.verifiedAt === null || a.attemptAt > a.verifiedAt);
      nodes.push({
        id: "arch",
        name: "Archive froide",
        icon: <IArchive />,
        sched: "news de plus de 30 jours",
        tone: rejected ? "wait" : "",
        rows: [["Dernier jour vérifié", a.lastDay ? dayFr(a.lastDay) : "aucun"], ["Dernière tentative", a.attemptAt !== null ? dateTime(a.attemptAt) : "—", rejected ? "hot" : ""]],
        state: rejected ? "dernière tentative écartée" : "à jour",
        why: rejected ? <><b>L’archive du {dayFr(a.attemptDay)} a été écartée</b>{a.attemptReason ? ` : ${lc(a.attemptReason)}` : ""}. Le jour reste dans la base.</> : `Dernier jour vérifié : ${dayFr(a.lastDay)}.`,
        kv: [["Dernier jour vérifié", a.lastDay ? dayFr(a.lastDay) : "aucun"], ...(a.bytes !== null ? ([["Taille", `${fr(a.bytes / 1_000_000, 1)} Mo`]] as Row[]) : []), ["Dernière tentative", a.attemptAt !== null ? dateTime(a.attemptAt) : "aucune", rejected ? "hot" : ""]],
      });
    }
  }

  /* Fils */
  const tone = (id: string) => nodes.find((x) => x.id === id)?.tone ?? "";
  const warnOf = (id: string): Edge["tone"] => (tone(id) === "err" ? "err" : tone(id) === "wait" ? "warn" : "");
  const edges: Edge[] = [
    { from: "src", to: "col", label: c?.seen !== undefined ? `${fr(c.seen)} flux lus` : "", vol: c?.seen ?? 0, tone: warnOf("src") },
    { from: "xsrc", to: "colx", label: xRead !== null ? `${fr(xRead)} comptes` : "", vol: xRead ?? 0, tone: warnOf("xsrc") },
    { from: "col", to: "dedup", label: c?.newItems !== undefined ? `${fr(c.newItems)} articles` : "", vol: c?.newItems ?? 0, tone: colTone === "err" ? "err" : colTone === "wait" ? "warn" : "" },
    { from: "colx", to: "dedup", label: x?.newItems !== undefined ? `${fr(x.newItems)} posts` : "", vol: x?.newItems ?? 0, tone: warnOf("colx") },
    { from: "dedup", to: "score", label: m.queue !== null ? `${fr(m.queue)} en file` : "", vol: m.queue ?? 0, tone: warnOf("score") === "warn" ? "warn" : "" },
    { from: "score", to: "base", label: n?.scored !== undefined ? `${fr(n.scored)} notées` : "", vol: n?.scored ?? 0 },
    { from: "base", to: "arch", label: "", vol: 0, dash: true },
  ];
  return { nodes, edges };
}

/* ---------- Géométrie des fils ---------- */
type Box = { l: number; t: number; r: number; b: number; w: number; h: number };
type Wire = { key: string; d: string; w: number; cls: string; mx: number; my: number; label: string };

function edgePath(a: Box, b: Box) {
  let x1: number, y1: number, x2: number, y2: number, d: string;
  if (b.l >= a.r - 4) {
    x1 = a.r; y1 = a.t + a.h / 2; x2 = b.l; y2 = b.t + b.h / 2;
    const mx = (x1 + x2) / 2;
    d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
  } else if (b.r <= a.l + 4) {
    x1 = a.l; y1 = a.t + a.h / 2; x2 = b.r; y2 = b.t + b.h / 2;
    const mx = (x1 + x2) / 2;
    d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
  } else if (b.t >= a.b - 4) {
    x1 = a.l + a.w / 2; y1 = a.b; x2 = b.l + b.w / 2; y2 = b.t;
    const my = (y1 + y2) / 2;
    d = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
  } else {
    x1 = a.l + a.w / 2; y1 = a.t; x2 = b.l + b.w / 2; y2 = b.b;
    const my = (y1 + y2) / 2;
    d = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
  }
  return { d, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
}

function StateIcon({ tone }: { tone: Tone }) {
  if (tone === "err") return <IconError size={14} className="i" />;
  if (tone === "wait" || tone === "run") return <IconClock size={14} className="i" />;
  if (tone === "stale" || tone === "future") return <IconUnsure size={14} className="i" />;
  return <IconCheck size={14} className="i" />;
}

export function Style3({ model }: { model: Model }) {
  const m = model;
  const d = useMemo(() => daySummary(m), [m]);
  const { nodes, edges } = useMemo(() => build(m, d), [m, d]);
  const [sel, setSel] = useState("col");
  const planRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const reduced = useReducedMotion();

  // Les fils suivent la position réelle des nœuds : recalculés à chaque changement de taille
  const edgesRef = useRef(edges);
  const layoutRef = useRef<() => void>(() => {});
  layoutRef.current = () => {
    const plan = planRef.current;
    if (!plan) return;
    const pr = plan.getBoundingClientRect();
    const wide = pr.width >= 860 + 36;
    const rel = (el: Element): Box => {
      const a = el.getBoundingClientRect();
      return { l: a.left - pr.left, t: a.top - pr.top, r: a.right - pr.left, b: a.bottom - pr.top, w: a.width, h: a.height };
    };
    const out: Wire[] = [];
    for (const e of edgesRef.current) {
      const A = plan.querySelector(`[data-node="${e.from}"]`), B = plan.querySelector(`[data-node="${e.to}"]`);
      if (!A || !B || !(A as HTMLElement).offsetParent || !(B as HTMLElement).offsetParent) continue;
      const ra = rel(A), rb = rel(B);
      const g = edgePath(ra, rb);
      // Étiquette seulement si elle tient entre les deux nœuds
      const span = Math.max(rb.l - ra.r, ra.l - rb.r);
      const fits = span > e.label.length * 5.8 + 16;
      const w = e.vol ? Math.max(1.5, Math.min(7, Math.log10(e.vol + 1) * 1.8)) : 1.5;
      out.push({ key: `${e.from}-${e.to}`, d: g.d, w, cls: `s3-w${e.dash ? " dash" : ""}${e.tone ? " " + e.tone : ""}`, mx: g.mx, my: g.my, label: wide && fits ? e.label : "" });
    }
    setWires((prev) => (JSON.stringify(prev) === JSON.stringify(out) ? prev : out));
  };
  useLayoutEffect(() => {
    edgesRef.current = edges;
    layoutRef.current();
  }, [edges]);
  useEffect(() => {
    const plan = planRef.current;
    if (!plan || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => layoutRef.current());
    ro.observe(plan);
    plan.querySelectorAll("[data-node]").forEach((n) => ro.observe(n));
    return () => ro.disconnect();
  }, []);

  // Un passage qui arrive (actualisation des données) fait courir des points le long de son trajet
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const runs = (m.data.runs ?? []).filter((r) => r.status !== "running");
    const ids = new Set(runs.map((r) => r.id));
    const before = seen.current;
    seen.current = ids;
    if (!before || reduced) return;
    const svg = svgRef.current;
    if (!svg) return;
    const fresh = runs.filter((r) => !before.has(r.id));
    const flow = (key: string, count: number, delay: number) => {
      const p = svg.querySelector<SVGPathElement>(`path[data-e="${key}"]`);
      if (!p || !count) return;
      const len = p.getTotalLength(), frames: Keyframe[] = [], steps = 24;
      for (let i = 0; i <= steps; i++) {
        const pt = p.getPointAtLength((len * i) / steps);
        frames.push({ transform: `translate(${pt.x}px,${pt.y}px)`, opacity: i === 0 || i === steps ? 0 : 1 });
      }
      const n = Math.max(1, Math.min(18, Math.round(count / 10)));
      for (let k = 0; k < n; k++) {
        const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        c.setAttribute("r", "3");
        c.setAttribute("class", "s3-dot");
        svg.appendChild(c);
        const a = c.animate(frames, { duration: 1400 + len * 1.4, delay: delay + k * 140, easing: "cubic-bezier(.45,0,.55,1)", fill: "both" });
        a.finished.then(() => c.remove(), () => c.remove());
      }
    };
    for (const r of fresh) {
      if (r.kind === "collect") {
        flow("src-col", Math.round((r.seen ?? 100) / 10), 0);
        flow("col-dedup", r.newItems ?? 10, 1600);
      } else if (r.kind === "collect_x") {
        flow("xsrc-colx", r.seen ?? 10, 0);
        flow("colx-dedup", r.newItems ?? 10, 1600);
      } else if (r.kind === "notation") {
        flow("dedup-score", r.scored ?? 10, 0);
        flow("score-base", r.scored ?? 10, 1600);
      }
    }
  }, [m.data, reduced]);

  const node = nodes.find((x) => x.id === sel) ?? nodes[0];
  const running = new Set<string>();
  if (m.running) running.add(m.running.kind === "notation" ? "score" : "col");
  const choose = (id: string) => {
    setSel(id);
    const p = panelRef.current;
    if (p && window.matchMedia("(max-width: 1699px)").matches) {
      const r = p.getBoundingClientRect();
      if (r.top > window.innerHeight - 80 || r.bottom < 0) p.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    }
  };

  const panelTone = node.tone === "wait" || node.tone === "run" ? "wait" : node.tone === "err" ? "err" : "";
  const levelWord = m.level === "err" ? "err" : m.level === "warn" || m.level === "run" ? "warn" : m.level === "unknown" ? "unknown" : "ok";

  return (
    <div className="s3">
      <div className="s3-head">
        <div>
          <h2>Le plan de la chaîne, avec ce qui attend où.</h2>
          <p>Chaque étape affiche sa file, son dernier passage et ce qui la retient. Une étape sans signal lisible est en pointillés. Les points ne courent que quand un passage vient d’être mesuré.</p>
          <p className="s3-verdict" data-level={levelWord}>
            <span className="s3-dotlvl" aria-hidden="true" />
            {m.title}
          </p>
        </div>
        <ul className="s3-legend" aria-label="Légende du plan">
          <li>
            <span className="ln" aria-hidden="true" />
            flux mesuré, épaisseur selon le volume du dernier passage
          </li>
          <li>
            <span className="ln d" aria-hidden="true" />
            liaison vers l’archive froide
          </li>
          <li>
            <span className="pt" aria-hidden="true" />
            un point pour environ 10 éléments d’un passage
          </li>
        </ul>
      </div>
      <div className="s3-wrap">
        <div className="s3-plan" ref={planRef}>
          <svg className="s3-wires" ref={svgRef} aria-hidden="true">
            {wires.map((w) => (
              <path key={w.key} data-e={w.key} className={w.cls + (running.has(w.key.split("-")[1]) ? " live" : "")} d={w.d} strokeWidth={w.w.toFixed(1)} />
            ))}
            {wires
              .filter((w) => w.label)
              .map((w) => {
                const tw = w.label.length * 5.8 + 10;
                return (
                  <g key={"t" + w.key} className="s3-tag">
                    <rect x={w.mx - tw / 2} y={w.my - 17} width={tw} height={14} rx={3} />
                    <text x={w.mx} y={w.my - 6.5} textAnchor="middle">
                      {w.label}
                    </text>
                  </g>
                );
              })}
          </svg>
          <div className="s3-grid">
            {nodes.map((n) => (
              <button
                key={n.id}
                type="button"
                data-node={n.id}
                className={`s3-node s3-a-${n.id}${n.tone ? " " + n.tone : ""}${n.small ? " small" : ""}${running.has(n.id) ? " live" : ""}`}
                aria-pressed={n.id === sel}
                aria-controls="s3-panel"
                onClick={() => choose(n.id)}
              >
                <span className="nh">
                  {n.icon}
                  {n.name}
                </span>
                <span className="sched">{n.sched}</span>
                {n.alt && <span className="alt">{n.alt}</span>}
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
                <span className="state">
                  <StateIcon tone={n.tone} />
                  <span>{n.state}</span>
                </span>
              </button>
            ))}
          </div>
          <ol className="sr">
            {nodes.map((n) => (
              <li key={n.id}>
                {n.name} : {n.state}.
              </li>
            ))}
            <li>Chaîne : les flux et les comptes X vont vers leurs collectes, puis vers les empreintes et doublons, le tri IA et la base ; l’archive est reliée à la base en pointillés.</li>
          </ol>
        </div>
        <aside className="s3-panel" id="s3-panel" ref={panelRef} data-tone={panelTone} tabIndex={-1} aria-label={`Détail : ${node.name}`}>
          <h3>
            {node.icon}
            {node.name}
          </h3>
          <p className="sub">{node.sched}</p>
          <div className="cols">
            <div>
              <p className="why">{node.why}</p>
              {node.meter !== undefined && (
                <div className="meter" role="img" aria-label={`${fr(node.meter, 1)} % du plafond utilisé`}>
                  <i style={{ width: `${Math.min(100, node.meter).toFixed(1)}%` }} />
                </div>
              )}
              {node.extra}
            </div>
            {node.kv.length > 0 && (
              <dl className="kv">
                {node.kv.map(([k, v, c]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd className={c || undefined}>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </aside>
      </div>
      {m.known && (
        <dl className="s3-tele" aria-label="Les 24 dernières heures">
          <div>
            <dt>Collectes, 24 h</dt>
            <dd className={d.done < d.due ? "hot" : undefined}>
              {fr(d.done)} sur {fr(d.due)}
            </dd>
          </div>
          <div>
            <dt>Articles nouveaux, 24 h</dt>
            <dd>{fr(d.articles)}</dd>
          </div>
          <div>
            <dt>News notées, 24 h</dt>
            <dd>{d.scored !== null ? fr(d.scored) : "inconnu"}</dd>
          </div>
          <div>
            <dt>Coût du tri, 24 h</dt>
            <dd>{m.cost24 !== null ? `${fr(m.cost24, 2)} $` : "inconnu"}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}
