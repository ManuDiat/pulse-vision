/**
 * Lecture de l'état de la chaîne à partir de StatutData et de l'heure courante. Pur et sans dépendance :
 * recalculé chaque seconde côté client, partagé par tous les styles de la page Statut.
 * Heures affichées en heure de Dubaï (UTC+4, sans heure d'été), comme formatTime dans CollectStatus.
 */
import { DB_LIMIT_MB, DB_WARN_MB, NOTATION_EVERY, NOTATION_HOUR, SCHEDULE, type FailingSource, type StatutData, type StatutRun } from "@/lib/statut-types";

export const MIN = 60_000;
export const HOUR = 3_600_000;
const DUBAI_OFFSET_MIN = 240;
/**
 * File de tri au-delà de laquelle une réserve s'affiche. Le tri passe toutes les 4 heures et note jusqu'à 400 news :
 * la file monte normalement vers 400 juste avant un passage.
 */
export const QUEUE_HIGH = 600;
/** Retard toléré avant de déclarer une collecte manquée (incident) */
const MISS_AFTER = 20 * MIN;
/** Une collecte dure 3 à 4 minutes et n'écrit son compte rendu qu'à la fin : avant, on la présume en cours */
const COLLECT_PRESUMED = 8 * MIN;
const NOTATION_PRESUMED = 15 * MIN;

export type Level = "ok" | "warn" | "err" | "run" | "unknown";
export type Seg = string | { b: string };
export type Reserve = { key: string; text: string; meta?: string };
export type Incident = { key: string; kind: StatutRun["kind"] | "miss" | "stale"; next: number; title: string; effect: string; since: number; facts: [string, string][]; steps: [number, string][] };
export type Running = { kind: "collect" | "secours" | "notation"; start: number; presumed: boolean };
export type HourState = {
  start: number;
  label: string;
  col: "ok" | "sec" | "miss" | "late" | "err" | "none";
  n: number;
  tri: "ok" | "empty" | "none";
  val: number;
  x: "ok" | "lim" | "none";
};
export type TEvent = { kind: "col" | "sec" | "x" | "tri" | "miss"; start: number; dur: number; n?: number; val?: number; rep?: number; tone: "" | "warn" | "err"; live?: boolean };
export type JournalLine = { key: string; t: number; tone: "" | "warn" | "err" | "ok2"; text: string };
export type NextRow = { key: string; t: number; label: string; note: string; cls: "" | "run" | "late" };

export type Model = {
  now: number;
  known: boolean;
  level: Level;
  /** Niveau sans l'état « en cours » (couleur de fond de l'horloge, du cadran) */
  base: Exclude<Level, "run">;
  title: string;
  detail: Seg[];
  incidents: Incident[];
  reserves: Reserve[];
  running: Running | null;
  pendingCollect: { expected: number; late: number; level: "warn" | "err" } | null;
  lastCollect: StatutRun | null;
  lastOkCollect: StatutRun | null;
  /** Dernière collecte partie après :50 (secours ou rattrapage) */
  lastLate: StatutRun | null;
  lastNotation: StatutRun | null;
  lastX: StatutRun | null;
  lastEmbed: StatutRun | null;
  next: { collect: number; x: number; secours: number; secoursArmed: boolean; notation: number };
  hours: HourState[];
  events: TEvent[];
  journal: JournalLine[];
  costs: number[];
  cost24: number | null;
  sources: { known: boolean; active: number | null; failing: FailingSource[]; failingCount: number };
  queue: number | null;
  data: StatutData;
};

/* ---------- Heures ---------- */
const pad = (n: number) => (n < 10 ? "0" : "") + Math.floor(n);
const dubaiMin = (t: number) => ((((Math.floor(t / MIN) + DUBAI_OFFSET_MIN) % 1440) + 1440) % 1440);
/** HH:MM à Dubaï */
export function hm(t: number) {
  const m = dubaiMin(t);
  return pad(m / 60) + ":" + pad(m % 60);
}
/** HH:MM:SS à Dubaï */
export function hms(t: number) {
  const s = ((Math.floor(t / 1000) + DUBAI_OFFSET_MIN * 60) % 86400 + 86400) % 86400;
  return pad(s / 3600) + ":" + pad((s % 3600) / 60) + ":" + pad(s % 60);
}
/** HH:MM en UTC */
export function hmUtc(t: number) {
  const m = ((Math.floor(t / MIN) % 1440) + 1440) % 1440;
  return pad(m / 60) + ":" + pad(m % 60);
}
/** « 1 déc. 04:12 » à Dubaï */
export function dateTime(t: number) {
  const d = new Date(t + DUBAI_OFFSET_MIN * MIN);
  const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${hm(t)}`;
}
/** Heure de Dubaï (0 à 23) */
export const dubaiHour = (t: number) => Math.floor(dubaiMin(t) / 60);
export const minuteOf = (t: number) => ((Math.floor(t / MIN) % 60) + 60) % 60;
export function dur(ms: number) {
  const min = Math.max(0, Math.round(ms / MIN));
  if (min < 60) return min + " min";
  return Math.floor(min / 60) + " h " + pad(min % 60);
}
export const fr = (n: number, d = 0) => n.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
export const hourStart = (t: number) => Math.floor(t / HOUR) * HOUR;
/** Dernière occurrence (passée ou présente) de la minute m */
export function lastAt(m: number, now: number) {
  const t = hourStart(now) + m * MIN;
  return t > now ? t - HOUR : t;
}
/** Prochaine occurrence (strictement future) de la minute m */
export function nextAt(m: number, now: number) {
  const t = hourStart(now) + m * MIN;
  return t <= now ? t + HOUR : t;
}
/** Dernier départ prévu du tri IA (minute SCHEDULE.notation des heures UTC du tri, voir NOTATION_HOUR) */
export function lastNotationAt(now: number) {
  let t = lastAt(SCHEDULE.notation, now);
  while (Math.floor(t / HOUR) % NOTATION_EVERY !== NOTATION_HOUR) t -= HOUR;
  return t;
}
/** Prochain départ prévu du tri IA */
export function nextNotationAt(now: number) {
  let t = nextAt(SCHEDULE.notation, now);
  while (Math.floor(t / HOUR) % NOTATION_EVERY !== NOTATION_HOUR) t += HOUR;
  return t;
}
const plural = (n: number, one: string, many: string) => `${fr(n)} ${n > 1 ? many : one}`;
/**
 * Collecte partie après :50 : rattrapage tardif. Qui l'a lancée (le secours de :54 ou un lancement à la main) n'est pas
 * encore enregistré dans runs (champ secours toujours null) : on dit « tardive », sans deviner. Si le champ est rempli
 * un jour, « secours » s'affichera.
 */
export const isLate = (r: StatutRun) => r.secours === true || (r.secours !== false && minuteOf(r.start) >= 50);
const lateWord = (r: StatutRun) => (r.secours === true ? "secours" : "tardive");
/** Seuil d'incident partagé par le verdict et la bande */
const missed = (expected: number, now: number) => now - expected > MISS_AFTER;
const COUNT_WORDS = ["", "une", "deux", "trois", "quatre", "cinq"];

/* ---------- Lecture ---------- */
export function deriveModel(data: StatutData, now: number): Model {
  // Ordre chronologique garanti ici : tous les « dernier passage » en dépendent
  const runs = [...(data.runs ?? [])].sort((a, b) => a.start - b.start);
  const known = data.reads.runs;
  const of = (k: StatutRun["kind"]) => runs.filter((r) => r.kind === k);
  const collects = of("collect");
  const notations = of("notation");
  const xs = of("collect_x");
  const embeds = of("embed");
  const last = <T,>(a: T[]) => (a.length ? a[a.length - 1] : null);
  const done = (a: StatutRun[]) => a.filter((r) => r.status !== "running");

  const lastCollect = last(done(collects));
  const lastOkCollect = last(collects.filter((r) => r.status === "ok" || r.status === "partial"));
  const lastLate = last(done(collects).filter(isLate));
  const lastNotation = last(done(notations));
  const lastX = last(done(xs));
  const lastEmbed = last(done(embeds));

  /* Collecte attendue de l'heure : trouvée entre :30 et :00 ? */
  const E = lastAt(SCHEDULE.collect, now);
  const inSlot = (t: number, a: number, b: number) => t >= a && t < b;
  const slotCollects = collects.filter((r) => inSlot(r.start, E - 9 * MIN, E + 21 * MIN));
  const lateBy = now - E;
  let pendingCollect: Model["pendingCollect"] = null;
  let running: Running | null = null;
  // Une ligne « en cours » ne compte que si aucun passage du même type n'a fini après son départ
  const actualRun = last(runs.filter((r) => r.status === "running" && (r.kind === "collect" || r.kind === "notation") && !runs.some((o) => o.kind === r.kind && o.status !== "running" && o.start > r.start)));
  if (actualRun) running = { kind: actualRun.kind === "notation" ? "notation" : actualRun.secours === true ? "secours" : "collect", start: actualRun.start, presumed: false };
  const S = E + (SCHEDULE.secours - SCHEDULE.collect) * MIN;
  if (known && !slotCollects.length) {
    // Plus de collecte de secours depuis le 2026-12-01 : rien n'est présumé à :54
    if (lateBy < COLLECT_PRESUMED) running ??= { kind: "collect", start: E, presumed: true };
    if (lateBy >= COLLECT_PRESUMED) pendingCollect = { expected: E, late: lateBy, level: missed(E, now) ? "err" : "warn" };
  }
  /* Tri attendu : passage commencé entre :49 et :24 */
  const N = lastNotationAt(now);
  const notationFound = notations.some((r) => inSlot(r.start, N - 10 * MIN, N + 25 * MIN)) || (!data.reads.notations && runs.some((r) => r.kind === "score" && inSlot(r.start, N - 10 * MIN, N + 25 * MIN)));
  if (known && data.reads.notations && !notationFound && now - N < NOTATION_PRESUMED) running ??= { kind: "notation", start: N, presumed: true };
  const notationLate = known && data.reads.notations && !notationFound && now - N > 25 * MIN ? N : null;

  /* Incidents */
  const incidents: Incident[] = [];
  const failingSources = data.sources.failing ?? [];
  const failingCount = Math.max(data.sources.failingTotal ?? 0, failingSources.length);
  const activeSources = data.sources.active;
  if (pendingCollect?.level === "err") {
    incidents.push({
      key: "miss-" + E,
      kind: "miss",
      next: nextAt(SCHEDULE.collect, now),
      title: `Collecte de ${hm(E)} manquée`,
      effect: lastOkCollect ? `aucune news fraîche depuis ${hm(lastOkCollect.start)}` : "aucune collecte réussie en 48 h",
      since: E,
      facts: [
        ["Prévue", hm(E)],
        ["Retard", dur(lateBy)],
        ["Dernière collecte réussie", lastOkCollect ? hm(lastOkCollect.start) : "aucune en 48 h"],
        ["Prochaine collecte", hm(nextAt(SCHEDULE.collect, now))],
      ],
      steps: [
        [E, "Collecte attendue, aucun compte rendu."],
        [E + MISS_AFTER, "Incident ouvert : 20 minutes sans collecte."],
      ],
    });
  }
  const recent = (r: StatutRun | null) => r && now - r.start < 3 * HOUR;
  const errLabel: Record<string, string> = { collect: "La collecte", collect_x: "La collecte X", embed: "Le calcul des empreintes", notation: "Le tri IA", score: "L'enregistrement des notes", xlink: "Le rattachement X", regroup: "Le regroupement" };
  for (const k of ["collect", "collect_x", "embed", "notation", "score", "regroup", "xlink"] as const) {
    const r = last(done(of(k)));
    if (r && r.status === "error" && recent(r)) {
      const nx = k === "notation" || k === "score" || k === "regroup" || k === "xlink" ? nextNotationAt(now) : nextAt(k === "collect_x" ? SCHEDULE.x : SCHEDULE.collect, now);
      incidents.push({
        key: "err-" + r.id,
        kind: k,
        next: nx,
        title: `${errLabel[k]} de ${hm(r.start)} a échoué`,
        effect: r.error ? simplify(r.error) : "sans détail",
        since: r.start,
        facts: [
          ["Début", hm(r.start)],
          ["Fin", r.end ? hm(r.end) : "aucune"],
          ...(k === "collect" && lastOkCollect ? ([["Dernière collecte réussie", hm(lastOkCollect.start)]] as [string, string][]) : []),
          ["Prochain passage", hm(nx)],
        ],
        steps: [[r.start, r.error ? `Erreur : ${r.error}` : "Passage en erreur."]],
      });
    }
  }
  if (known && !pendingCollect && running?.kind !== "collect" && running?.kind !== "secours" && (!lastOkCollect || now - lastOkCollect.start > 80 * MIN) && !incidents.some((i) => i.kind === "collect")) {
    incidents.push({
      key: "stale",
      kind: "stale",
      next: nextAt(SCHEDULE.collect, now),
      title: lastOkCollect ? `Aucune collecte réussie depuis ${hm(lastOkCollect.start)}` : "Aucune collecte réussie en 48 h",
      effect: "les news ne se renouvellent plus",
      // Sans collecte réussie connue : depuis le premier passage observé (pas une durée inventée)
      since: lastOkCollect?.start ?? runs[0]?.start ?? now,
      facts: [
        ["Dernière collecte réussie", lastOkCollect ? hm(lastOkCollect.start) : "aucune"],
        ["Prochaine collecte", hm(nextAt(SCHEDULE.collect, now))],
      ],
      steps: [],
    });
  }

  /* Réserves */
  const reserves: Reserve[] = [];
  if (pendingCollect?.level === "warn") reserves.push({ key: "late", text: `Collecte de ${hm(E)} en retard`, meta: `retard ${dur(lateBy)}` });
  if (notationLate !== null) reserves.push({ key: "nlate", text: `Tri de ${hm(notationLate)} pas encore passé`, meta: `retard ${dur(now - notationLate)}` });
  if (lastCollect && lastCollect.status === "partial" && recent(lastCollect)) {
    for (const s of lastCollect.stepErrors ?? []) {
      let since = lastCollect.start;
      for (let i = collects.length - 1; i >= 0; i--) {
        if (collects[i].stepErrors?.some((e) => e.step === s.step)) since = collects[i].start;
        else if (collects[i].status !== "running") break;
      }
      reserves.push({ key: "step-" + s.step, text: `Collecte : étape « ${s.step} » en échec`, meta: `depuis ${hm(since)}` });
    }
    const f = lastCollect.failedCount ?? 0;
    if (f && lastCollect.seen && f > lastCollect.seen * 0.1) reserves.push({ key: "nofeed", text: `Collecte partielle : ${plural(f, "source sans réponse", "sources sans réponse")}`, meta: hm(lastCollect.start) });
  }
  if (data.reads.sources && failingCount) {
    const names = failingSources.slice(0, 2).map((s) => s.name).join(", ") + (failingCount > 2 ? `, +${failingCount - 2}` : "");
    reserves.push({ key: "src", text: `${plural(failingCount, "source en erreur", "sources en erreur")}`, meta: names });
  }
  if (lastX && recent(lastX) && lastX.xPause) {
    let since = lastX.start;
    for (let i = xs.length - 1; i >= 0; i--) {
      if (xs[i].xPause) since = xs[i].start;
      else if (xs[i].status !== "running") break;
    }
    reserves.push({ key: "xlock", text: `X : lecture en pause, ${lastX.xPause.charAt(0).toLowerCase() + lastX.xPause.slice(1)}`, meta: `depuis ${hm(since)} · se connecter sur x.com pour débloquer` });
  }
  if (lastX && recent(lastX) && (lastX.deferred ?? 0) > 0) {
    let since = lastX.start;
    for (let i = xs.length - 1; i >= 0; i--) {
      if ((xs[i].deferred ?? 0) > 0) since = xs[i].start;
      else if (xs[i].status !== "running") break;
    }
    reserves.push({ key: "xdef", text: `X : ${plural(lastX.deferred ?? 0, "compte reporté", "comptes reportés")} faute de temps`, meta: `depuis ${hm(since)}` });
  }
  if (data.dbSizeMb !== null && data.dbSizeMb > DB_WARN_MB) reserves.push({ key: "db", text: `Base à ${fr(data.dbSizeMb)} Mo sur ${DB_LIMIT_MB}`, meta: "proche de la limite gratuite" });
  const ar = data.archive;
  if (ar && ar.attemptRejected && ar.attemptAt !== null && (ar.verifiedAt === null || ar.attemptAt > ar.verifiedAt)) reserves.push({ key: "arch", text: `Archive du ${dayFr(ar.attemptDay)} écartée`, meta: ar.attemptReason ?? `tentative de ${hm(ar.attemptAt)}` });
  if (known && !data.reads.notations) reserves.push({ key: "nread", text: "Tri IA : état inconnu", meta: "lecture des passages de tri ratée" });
  if (data.queue !== null && data.queue > QUEUE_HIGH) reserves.push({ key: "queue", text: `File de tri élevée : ${fr(data.queue)} news en attente` });

  // Réserves de routine de la collecte (étape en échec, sources en erreur, comptes X reportés) : une seule ligne
  // quand il y en a plusieurs (choix d'Emmanuel le 1/12), le détail reste dans la ligne
  const routine = (r: Reserve) => r.key.startsWith("step-") || r.key === "nofeed" || r.key === "src" || r.key === "xdef";
  const minor = reserves.filter(routine);
  if (minor.length > 1) {
    const at = reserves.findIndex(routine);
    const merged: Reserve = { key: "collect-routine", text: `Collecte : ${plural(minor.length, "point à surveiller", "points à surveiller")}`, meta: minor.map((r) => r.text.replace(/^Collecte : /, "")).join(" · ") };
    const rest = reserves.filter((r) => !routine(r));
    rest.splice(Math.min(at, rest.length), 0, merged);
    reserves.splice(0, reserves.length, ...rest);
  }

  /* Niveau */
  const base: Model["base"] = !known ? "unknown" : incidents.length ? "err" : reserves.length ? "warn" : "ok";
  // Un passage présumé (pas encore de compte rendu) ne masque pas un incident ; un passage réellement en cours, si
  // Un incident établi reste le verdict ; l'activité en cours s'affiche à côté (bande, cadran)
  const showRun = !!running && !incidents.length;
  const level: Level = known && showRun ? "run" : base;

  /* Prochains départs */
  const nextCollect = nextAt(SCHEDULE.collect, now);
  const secoursArmed = false;
  const next = {
    collect: nextCollect,
    x: nextAt(SCHEDULE.x, now),
    secours: secoursArmed ? S : nextAt(SCHEDULE.secours, now),
    secoursArmed,
    notation: nextNotationAt(now),
  };

  /* Verdict */
  let title: string;
  let detail: Seg[];
  if (!known) {
    title = "État inconnu.";
    detail = ["Les passages n’ont pas pu être lus pour l’instant. Nouvel essai à la prochaine actualisation, dans une minute."];
  } else if (running && showRun) {
    const p = running.presumed;
    if (running.kind === "notation") {
      title = p ? "Tri IA probablement en cours." : "Tri IA en cours.";
      detail = ["Départ ", { b: hm(running.start) }, " · ", data.queue !== null ? `${fr(data.queue)} news en attente` : "file inconnue", p ? " · le compte rendu et le coût arrivent à la fin du passage." : ` · en cours depuis ${dur(now - running.start)}.`];
    } else {
      const sec = running.kind === "secours";
      title = (sec ? "Collecte de secours" : "Collecte") + (p ? " probablement en cours." : " en cours.");
      detail = ["Départ ", { b: hm(running.start) }, p ? " · le compte rendu arrive à la fin du passage, en général 3 à 4 minutes." : ` · en cours depuis ${dur(now - running.start)}.`];
      if (lastOkCollect) detail.push(" Dernière collecte réussie ", { b: hm(lastOkCollect.start) }, ".");
    }
  } else if (incidents.length) {
    const i = incidents[0];
    title = i.title + ".";
    if (i.key.startsWith("miss")) {
      detail = ["Rien n’est perdu, les flux gardent leurs articles. "];
      detail.push({ b: `Prochaine collecte à ${hm(nextCollect)}` }, `, dans ${dur(nextCollect - now)}. `);
      detail.push(lastOkCollect ? `Dernière collecte réussie ${hm(lastOkCollect.start)}.` : "Aucune collecte réussie en 48 h.");
    } else {
      const what = i.kind === "notation" || i.kind === "score" || i.kind === "regroup" || i.kind === "xlink" ? "Prochain tri " : i.kind === "collect_x" ? "Prochaine collecte X " : "Prochaine collecte ";
      detail = [i.effect.charAt(0).toUpperCase() + i.effect.slice(1) + ". ", what, { b: hm(i.next) }, `, dans ${dur(i.next - now)}.`];
    }
    if (incidents.length > 1) detail.push(` ${COUNT_WORDS[incidents.length - 1] ?? incidents.length - 1} autre${incidents.length > 2 ? "s" : ""} incident${incidents.length > 2 ? "s" : ""} plus bas.`);
  } else {
    const w = reserves.length;
    title = w ? `Tout tourne, ${COUNT_WORDS[w] ?? fr(w)} réserve${w > 1 ? "s" : ""}.` : "Tout tourne.";
    detail = [];
    if (lastOkCollect) {
      detail.push("Dernière collecte ", { b: hm(lastOkCollect.start) }, isLate(lastOkCollect) ? ` (${lateWord(lastOkCollect)})` : "");
      if (lastNotation?.end && lastNotation.status === "ok") detail.push(" · dernier tri terminé ", { b: hm(lastNotation.end) });
      else if (!data.reads.notations) detail.push(", tri inconnu");
      detail.push(". ");
    }
    detail.push(`Prochaine collecte dans ${dur(nextCollect - now)}.`);
  }

  /* Bande des 24 heures */
  const hours: HourState[] = [];
  const H0 = hourStart(now);
  for (let k = 23; k >= 0; k--) {
    const H = H0 - k * HOUR;
    // Même créneau que le verdict : la collecte de H:39 est celle partie entre H:30 et H+1:00
    const e = H + SCHEDULE.collect * MIN;
    const inH = collects.filter((r) => r.start >= e - 9 * MIN && r.start < e + 21 * MIN);
    const fin = inH.filter((r) => r.status !== "running");
    let col: HourState["col"] = "none";
    if (fin.some((r) => r.status === "error")) col = "err";
    if (fin.some((r) => r.status !== "error")) col = fin.some((r) => !isLate(r) && r.status !== "error") ? "ok" : "sec";
    if (!fin.length && inH.length) col = "late";
    if (!inH.length && known) {
      if (missed(e, now)) col = "miss";
      else if (now >= H + SCHEDULE.collect * MIN + COLLECT_PRESUMED) col = "late";
    }
    const nt = notations.filter((r) => r.start >= H + 30 * MIN && r.start < H + 90 * MIN && r.status !== "running");
    const val = nt.reduce((a, r) => a + (r.scored ?? 0), 0);
    const xh = xs.filter((r) => r.start >= H && r.start < H + HOUR && r.status !== "running");
    hours.push({
      start: H,
      label: pad(dubaiHour(H)),
      col,
      n: inH.reduce((a, r) => a + (r.newItems ?? 0), 0),
      tri: nt.length ? (val > 0 ? "ok" : "empty") : "none",
      val,
      x: xh.length ? (xh.some((r) => (r.deferred ?? 0) > 0 || !!r.xPause || r.status === "error" || r.status === "partial") ? "lim" : "ok") : "none",
    });
  }

  /* Événements datés (oscilloscope, cadran) */
  const events: TEvent[] = [];
  const from = now - 26 * HOUR;
  for (const r of runs) {
    if (r.start < from) continue;
    const live = r.status === "running";
    const d = Math.max(MIN, (r.end ?? now) - r.start);
    if (r.kind === "collect") events.push({ kind: isLate(r) ? "sec" : "col", start: r.start, dur: d, n: r.newItems ?? 0, tone: r.status === "error" ? "err" : "", live });
    else if (r.kind === "collect_x") events.push({ kind: "x", start: r.start, dur: d, rep: r.deferred ?? 0, tone: "", live });
    else if (r.kind === "notation") events.push({ kind: "tri", start: r.start, dur: d, val: r.scored ?? 0, tone: "", live });
  }
  for (const h of hours) {
    if (h.col !== "miss") continue;
    const e = h.start + SCHEDULE.collect * MIN;
    const nx = collects.find((r) => r.start > e);
    events.push({ kind: "miss", start: e, dur: Math.min(HOUR, (nx ? nx.start : now) - e), tone: "err" });
  }
  if (pendingCollect && pendingCollect.expected >= H0 - HOUR && !hours.some((h) => h.col === "miss" && h.start === hourStart(pendingCollect.expected))) {
    events.push({ kind: "miss", start: pendingCollect.expected, dur: now - pendingCollect.expected, tone: pendingCollect.level === "err" ? "err" : "warn" });
  }
  if (running?.presumed) events.push({ kind: running.kind === "notation" ? "tri" : running.kind === "secours" ? "sec" : "col", start: running.start, dur: Math.max(1000, now - running.start), tone: "", live: true, n: 0, val: 0 });
  events.sort((a, b) => a.start - b.start);

  /* Main courante */
  const journal: JournalLine[] = [];
  for (const r of runs) {
    if (r.attached) continue;
    const line = journalLine(r);
    if (line) journal.push(line);
  }
  for (const h of hours) {
    if (h.col !== "miss") continue;
    const e = h.start + SCHEDULE.collect * MIN;
    journal.push({ key: "miss" + e, t: e, tone: "err", text: `Collecte de ${hm(e)} manquée.` });
  }
  journal.sort((a, b) => b.t - a.t);

  /* Coût IA */
  const withCost = notations.filter((r) => typeof r.cost === "number");
  const costs = withCost.slice(-8).map((r) => r.cost as number);
  const cost24 = data.reads.notations ? withCost.filter((r) => r.start > now - 24 * HOUR).reduce((a, r) => a + (r.cost ?? 0), 0) : null;

  return {
    now,
    known,
    level,
    base,
    title,
    detail,
    incidents,
    reserves,
    running: known ? running : null,
    pendingCollect,
    lastCollect,
    lastOkCollect,
    lastLate,
    lastNotation,
    lastX,
    lastEmbed,
    next,
    hours,
    events,
    journal: journal.slice(0, 40),
    costs,
    cost24,
    sources: { known: data.reads.sources, active: activeSources, failing: failingSources, failingCount },
    queue: data.queue,
    data,
  };
}

/** Jour d'archive (AAAA-MM-JJ) en « 3 nov. » */
export function dayFr(d: string | null) {
  if (!d) return "?";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (!m) return d;
  const months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  return `${+m[3]} ${months[+m[2] - 1]}`;
}

/** Message d'erreur brut, ramené à une phrase courte */
function simplify(msg: string) {
  const m = msg.replace(/^ERREUR\s*:\s*/i, "").replace(/\s+/g, " ").trim();
  return m.length > 120 ? m.slice(0, 117) + "…" : m;
}

function journalLine(r: StatutRun): JournalLine | null {
  const key = r.id;
  const t = r.start;
  if (r.status === "running") {
    const what = r.kind === "collect" ? (isLate(r) ? "Collecte tardive" : "Collecte") : r.kind === "collect_x" ? "Collecte X" : r.kind === "notation" ? "Tri IA" : r.kind === "embed" ? "Empreintes" : null;
    return what ? { key, t, tone: "", text: `${what} en cours.` } : null;
  }
  switch (r.kind) {
    case "collect": {
      const sec = isLate(r);
      const name = sec ? (r.secours === true ? "Collecte de secours" : "Collecte tardive") : "Collecte";
      if (r.status === "error") return { key, t, tone: "err", text: `${name} en erreur : ${simplify(r.error ?? "sans détail")}.` };
      const parts = [`${name} : ${r.newItems !== undefined ? plural(r.newItems, "article nouveau", "articles nouveaux") : "terminée"}`];
      if (r.failedCount) parts.push(plural(r.failedCount, "source sans réponse", "sources sans réponse"));
      for (const s of r.stepErrors ?? []) parts.push(`étape « ${s.step} » en échec`);
      return { key, t, tone: sec ? "ok2" : r.status === "partial" ? "warn" : "", text: parts.join(", ") + "." };
    }
    case "collect_x": {
      if (r.status === "error") return { key, t, tone: "err", text: `X en erreur : ${simplify(r.error ?? "sans détail")}.` };
      if (r.xPause) return { key, t, tone: "err", text: `X : rien lu, ${r.xPause.charAt(0).toLowerCase() + r.xPause.slice(1)}${r.paused ? ` (${plural(r.paused, "compte non lu", "comptes non lus")})` : ""}.` };
      const parts = [`X : ${r.newItems !== undefined ? plural(r.newItems, "post nouveau", "posts nouveaux") : "passage terminé"}`];
      if (r.deferred) parts.push(`${plural(r.deferred, "compte reporté", "comptes reportés")} faute de temps`);
      return { key, t, tone: r.deferred ? "warn" : "", text: parts.join(", ") + "." };
    }
    case "embed":
      if (r.status === "error") return { key, t, tone: "err", text: `Empreintes en erreur : ${simplify(r.error ?? "sans détail")}.` };
      return { key, t, tone: "", text: `Empreintes : ${r.done !== undefined ? plural(r.done, "news traitée", "news traitées") : "passage terminé"}.` };
    case "notation": {
      if (r.status === "error") return { key, t, tone: "err", text: `Tri IA interrompu : ${simplify(r.error ?? "sans détail")}.` };
      const cost = typeof r.cost === "number" ? `, ${fr(r.cost, 2)} $` : "";
      if (!r.scored) return { key, t, tone: "warn", text: `Tri IA vide : aucune news notée${cost}.` };
      return { key, t, tone: "", text: `Tri IA : ${plural(r.scored, "news notée", "news notées")}${r.merged ? `, ${plural(r.merged, "doublon regroupé", "doublons regroupés")}` : ""}${cost}.` };
    }
    case "score":
      return { key, t, tone: r.status === "error" ? "err" : "", text: `Notes enregistrées : ${plural(r.scored ?? 0, "news", "news")}.` };
    case "regroup":
    case "xlink":
      return { key, t, tone: r.status === "error" ? "err" : "", text: `${r.kind === "xlink" ? "Rattachement X" : "Regroupement"} : ${plural(r.merged ?? 0, "doublon regroupé", "doublons regroupés")}.` };
    default:
      return null;
  }
}

/* ---------- Ajouts pour S3, S4 et S7 (lectures dérivées, sans effet sur deriveModel) ---------- */

/**
 * Toutes les lignes de journal des passages partis depuis `from` (sans le plafond de 40 de model.journal),
 * collectes manquées comprises, du plus ancien au plus récent. Sert à la chronologie heure par heure de S4.
 */
export function journalSince(m: Model, from: number): JournalLine[] {
  const out: JournalLine[] = [];
  const runs = m.data.runs ?? [];
  for (const r of runs) {
    if (r.start < from || r.attached) continue;
    const line = journalLine(r);
    if (line) out.push(line);
  }
  for (const h of m.hours) {
    if (h.col !== "miss") continue;
    const e = h.start + SCHEDULE.collect * MIN;
    if (e < from) continue;
    // Plus de collecte de secours depuis le 2026-12-01 : la ligne ne parle que du créneau manqué
    out.push({ key: "miss" + e, t: e, tone: "err", text: `Collecte de ${hm(e)} manquée.` });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Bilan des 24 dernières heures, lu dans les passages (null quand la lecture correspondante a échoué) */
export type DaySummary = {
  from: number;
  /** Créneaux de collecte déjà dus, et ceux qui ont abouti (à l'heure ou tardifs) */
  due: number;
  done: number;
  partial: number;
  late: number;
  missed: number[];
  errors: number;
  articles: number;
  /** Durée moyenne d'une collecte terminée, en ms (null sans passage) */
  avgCollect: number | null;
  xRuns: number;
  xPosts: number;
  notations: number | null;
  scored: number | null;
  merged: number | null;
  emptyNotations: number | null;
  embeds: number;
  embedDone: number;
  regrouped: number;
  xLinked: number;
};

export function daySummary(m: Model): DaySummary {
  const from = m.now - 24 * HOUR;
  const runs = (m.data.runs ?? []).filter((r) => r.start >= from && r.status !== "running");
  const of = (k: StatutRun["kind"]) => runs.filter((r) => r.kind === k);
  const collects = of("collect");
  const fin = collects.filter((r) => r.end !== null);
  const notes = of("notation");
  const nRead = m.data.reads.notations;
  return {
    from,
    due: m.hours.filter((h) => h.col !== "none").length,
    done: m.hours.filter((h) => h.col === "ok" || h.col === "sec").length,
    partial: collects.filter((r) => r.status === "partial").length,
    late: collects.filter((r) => r.status !== "error" && isLate(r)).length,
    missed: m.hours.filter((h) => h.col === "miss").map((h) => h.start + SCHEDULE.collect * MIN),
    errors: collects.filter((r) => r.status === "error").length,
    articles: collects.reduce((a, r) => a + (r.newItems ?? 0), 0),
    avgCollect: fin.length ? fin.reduce((a, r) => a + ((r.end as number) - r.start), 0) / fin.length : null,
    xRuns: of("collect_x").length,
    xPosts: of("collect_x").reduce((a, r) => a + (r.newItems ?? 0), 0),
    notations: nRead ? notes.length : null,
    scored: nRead ? notes.reduce((a, r) => a + (r.scored ?? 0), 0) : null,
    merged: nRead ? notes.reduce((a, r) => a + (r.merged ?? 0), 0) : null,
    emptyNotations: nRead ? notes.filter((r) => r.end !== null && r.scored === 0).length : null,
    embeds: of("embed").length,
    embedDone: of("embed").reduce((a, r) => a + (r.done ?? 0), 0),
    regrouped: of("regroup").reduce((a, r) => a + (r.merged ?? 0), 0),
    xLinked: of("xlink").reduce((a, r) => a + (r.merged ?? 0), 0),
  };
}
