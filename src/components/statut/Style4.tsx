"use client";

/**
 * Style S4 « Journal de quart » : frise des 24 dernières heures par piste (collecte, X, tri IA, empreintes),
 * rapport de quart en prose, incidents de la journée (ouverts ou clos) et chronologie heure par heure dépliable.
 * La frise marque l'heure lue dans la chronologie ; une aiguille suit le défilement quand le navigateur sait le faire.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { IconClock } from "@/components/Icons";
import { IChevron } from "./common";
import { dateTime, daySummary, dur, fr, hm, HOUR, hourStart, journalSince, MIN, QUEUE_HIGH, type DaySummary, type HourState, type JournalLine, type Model } from "./model";
import { DB_LIMIT_MB, DB_WARN_MB, NOTATION_EVERY, NOTATION_HOUR, SCHEDULE, type StatutRun } from "@/lib/statut-types";
import "./style4.css";

const WORDS = ["Aucun", "Un", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept", "Huit", "Neuf", "Dix"];
const word = (n: number) => WORDS[n] ?? fr(n);
const plural = (n: number, one: string, many: string) => `${fr(n)} ${n > 1 ? many : one}`;
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const short = (s: string) => {
  const t = s.replace(/^ERREUR\s*:\s*/i, "").replace(/\s+/g, " ").trim();
  return t.length > 110 ? t.slice(0, 107) + "…" : t;
};

/* ---------- Incidents de la journée ---------- */
type Inc = { key: string; st: "open" | "err" | "closed"; label: string; title: string; text: ReactNode; since: number; links: [number, string][] };

/** Suites de passages consécutifs (d'un même type) qui vérifient `pred`, avec le passage qui a suivi */
function streaks(list: StatutRun[], pred: (r: StatutRun) => boolean, from: number) {
  const out: { runs: StatutRun[]; next: StatutRun | null }[] = [];
  let cur: StatutRun[] = [];
  for (const r of list) {
    if (pred(r)) cur.push(r);
    else if (cur.length) {
      out.push({ runs: cur, next: r });
      cur = [];
    }
  }
  if (cur.length) out.push({ runs: cur, next: null });
  return out.filter((s) => s.runs[s.runs.length - 1].start >= from);
}

const KIND_LABEL: Partial<Record<StatutRun["kind"], string>> = { collect: "Collecte", collect_x: "Collecte X", embed: "Calcul des empreintes", notation: "Tri IA", score: "Enregistrement des notes", regroup: "Regroupement", xlink: "Rattachement X" };

function dayIncidents(m: Model, d: DaySummary): Inc[] {
  const runs = (m.data.runs ?? []).filter((r) => r.status !== "running");
  const of = (k: StatutRun["kind"]) => runs.filter((r) => r.kind === k);
  const from = d.from;
  const out: Inc[] = [];

  /* Collectes absentes, regroupées quand elles se suivent */
  const groups: number[][] = [];
  for (const e of d.missed) {
    const g = groups[groups.length - 1];
    if (g && e - g[g.length - 1] === HOUR) g.push(e);
    else groups.push([e]);
  }
  for (const g of groups) {
    const e0 = g[0], ek = g[g.length - 1];
    const back = of("collect").find((r) => r.start > ek && r.status !== "error");
    const title = g.length > 1 ? `Collectes de ${hm(e0)} à ${hm(ek)} absentes` : `Collecte de ${hm(e0)} absente`;
    out.push(
      back
        ? { key: "miss" + e0, st: "closed", label: "clos", title, since: e0, text: <>Aucun compte rendu pendant {g.length > 1 ? `${fr(g.length)} heures` : "l’heure"}. <b>Reprise confirmée par la collecte de {hm(back.start)}</b>{back.newItems !== undefined ? ` : ${plural(back.newItems, "article nouveau", "articles nouveaux")}.` : "."}</>, links: [...g.map((e) => [hourStart(e), `voir ${hm(e)}`] as [number, string]), [hourStart(back.start), `voir la reprise à ${hm(back.start)}`]] }
        : { key: "miss" + e0, st: "err", label: `ouvert depuis ${hm(e0)}`, title, since: e0, text: <>Rien n’est perdu, les flux gardent leurs articles. Aucune collecte n’a encore confirmé la reprise : <b>la prochaine est attendue à {hm(m.next.collect)}</b>.</>, links: g.map((e) => [hourStart(e), `voir ${hm(e)}`] as [number, string]) },
    );
  }

  /* Passages en erreur, par suite */
  for (const k of ["collect", "collect_x", "embed", "notation", "score", "regroup", "xlink"] as const) {
    for (const s of streaks(of(k), (r) => r.status === "error", from)) {
      const a = s.runs[0], z = s.runs[s.runs.length - 1], n = s.runs.length;
      const title = n > 1 ? `${KIND_LABEL[k]} en erreur de ${hm(a.start)} à ${hm(z.start)}` : `${KIND_LABEL[k]} de ${hm(a.start)} en erreur`;
      const msg = a.error ? <> Motif enregistré : « {short(a.error)} ».</> : null;
      out.push(
        s.next
          ? { key: "err" + a.id, st: "closed", label: `rétabli à ${hm(s.next.start)}`, title, since: a.start, text: <>{n > 1 ? `${fr(n)} passages de suite en erreur.` : "Un passage en erreur."}{msg} <b>Le passage de {hm(s.next.start)} est reparti normalement.</b></>, links: [[hourStart(a.start), `voir ${hm(a.start)}`], [hourStart(s.next.start), `voir ${hm(s.next.start)}`]] }
          : { key: "err" + a.id, st: "err", label: `ouvert depuis ${hm(a.start)}`, title, since: a.start, text: <>{n > 1 ? `${fr(n)} passages de suite en erreur.` : "Le dernier passage est en erreur."}{msg} Aucun passage n’a encore confirmé la reprise.</>, links: [[hourStart(a.start), `voir ${hm(a.start)}`]] },
      );
    }
  }

  /* Étapes de fin de collecte en échec */
  const collects = of("collect").filter((r) => r.status !== "error");
  const stepNames = new Set(collects.filter((r) => r.start >= from).flatMap((r) => (r.stepErrors ?? []).map((e) => e.step)));
  for (const step of stepNames) {
    for (const s of streaks(collects, (r) => !!r.stepErrors?.some((e) => e.step === step), from)) {
      const a = s.runs[0], n = s.runs.length;
      const text = <>{n > 1 ? `${plural(n, "collecte partielle", "collectes partielles")} de suite depuis ${hm(a.start)}.` : `Collecte de ${hm(a.start)} partielle.`} Les articles arrivent bien ; seule l’étape « {step} » ne passe pas.{s.next ? <> <b>La collecte de {hm(s.next.start)} l’a passée.</b></> : " Aucune collecte ne confirme encore la reprise."}</>;
      out.push({ key: `step-${step}-${a.id}`, st: s.next ? "closed" : "open", label: s.next ? `rétabli à ${hm(s.next.start)}` : `ouvert depuis ${hm(a.start)}`, title: `Étape de fin « ${step} » en échec`, since: a.start, text, links: [[hourStart(a.start), `voir ${hm(a.start)}`], ...(s.next ? ([[hourStart(s.next.start), `voir ${hm(s.next.start)}`]] as [number, string][]) : [])] });
    }
  }

  /* Collecte X : lecture en pause, puis limite de temps */
  const xs = of("collect_x").filter((r) => r.status !== "error");
  for (const s of streaks(xs, (r) => !!r.xPause, from)) {
    const a = s.runs[0];
    out.push({ key: "xp" + a.id, st: s.next ? "closed" : "err", label: s.next ? `rétabli à ${hm(s.next.start)}` : `ouvert depuis ${hm(a.start)}`, title: "Lecture X en pause", since: a.start, text: <>{a.xPause}. {s.next ? <b>Les comptes sont de nouveau lus depuis {hm(s.next.start)}.</b> : "Se connecter sur x.com pour débloquer le compte de lecture."}</>, links: [[hourStart(a.start), `voir ${hm(a.start)}`], ...(s.next ? ([[hourStart(s.next.start), `voir ${hm(s.next.start)}`]] as [number, string][]) : [])] });
  }
  for (const s of streaks(xs, (r) => !r.xPause && (r.deferred ?? 0) > 0, from)) {
    const a = s.runs[0], n = s.runs.length, max = Math.max(...s.runs.map((r) => r.deferred ?? 0));
    out.push({ key: "xd" + a.id, st: s.next ? "closed" : "open", label: s.next ? `rétabli à ${hm(s.next.start)}` : `ouvert depuis ${hm(a.start)}`, title: "Collecte X à sa limite de temps", since: a.start, text: <>{n > 1 ? `${fr(n)} passages de suite ont reporté des comptes faute de temps, jusqu’à ${fr(max)} par passage.` : `${plural(max, "compte reporté", "comptes reportés")} faute de temps au passage de ${hm(a.start)}.`} Les posts continuent d’arriver.{s.next ? <> <b>Tous les comptes ont été lus à {hm(s.next.start)}.</b></> : ""}</>, links: [[hourStart(a.start), `voir ${hm(a.start)}`], ...(s.next ? ([[hourStart(s.next.start), `voir ${hm(s.next.start)}`]] as [number, string][]) : [])] });
  }
  return out.sort((a, b) => a.since - b.since);
}

/* ---------- Frise ---------- */
type Cell = "ok" | "warn" | "late" | "miss" | "unk" | "now" | "";

function collectCell(h: HourState, k: number, m: Model, runs: StatutRun[]): Cell {
  if (!m.known) return "unk";
  if (h.col === "miss" || h.col === "err") return "miss";
  if (h.col === "ok" || h.col === "sec") {
    const e = h.start + SCHEDULE.collect * MIN;
    const inH = runs.filter((r) => r.kind === "collect" && r.start >= e - 9 * MIN && r.start < e + 21 * MIN);
    if (h.col === "sec") return "late";
    return inH.some((r) => r.status === "partial") ? "warn" : "ok";
  }
  if (h.col === "late") return k === 23 ? "now" : "warn";
  return k === 23 ? "now" : "";
}
/** Le tri tourne aux heures UTC du tri (NOTATION_HOUR, toutes les NOTATION_EVERY heures) : une heure sans tri ailleurs n'est pas un manque */
const triDue = (h: HourState) => Math.floor(h.start / HOUR) % NOTATION_EVERY === NOTATION_HOUR;

/* ---------- Mise en page ---------- */
const WIDE_Q = "(min-width: 1000px)";
function subscribeWide(cb: () => void) {
  const q = window.matchMedia(WIDE_Q);
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
}

export function Style4({ model }: { model: Model }) {
  const m = model;
  const d = useMemo(() => daySummary(m), [m]);
  const incs = useMemo(() => dayIncidents(m, d), [m, d]);
  const runs = useMemo(() => (m.data.runs ?? []).filter((r) => r.status !== "running"), [m.data.runs]);
  const lines = useMemo(() => (m.hours.length ? journalSince(m, m.hours[0].start) : []), [m]);
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_Q).matches, () => false);
  const [mountedAt] = useState(m.data.generatedAt);
  const [here, setHere] = useState<number | null>(null);
  const chronoRef = useRef<HTMLDivElement>(null);

  // La frise marque l'heure lue dans la chronologie
  const hourKeys = m.hours.map((h) => h.start).join(",");
  useEffect(() => {
    const box = chronoRef.current;
    if (!box || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (es) => {
        for (const en of es) if (en.isIntersecting) setHere(Number((en.target as HTMLElement).dataset.h));
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    box.querySelectorAll("details[data-h]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [hourKeys]);

  const jump = (h: number) => {
    const el = document.getElementById(`s4-h-${h}`) as HTMLDetailsElement | null;
    if (!el) return;
    el.open = true;
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: rm ? "auto" : "smooth" });
    el.querySelector("summary")?.focus({ preventScroll: true });
    el.classList.add("s4-flash");
    window.setTimeout(() => el.classList.remove("s4-flash"), 1800);
  };

  /* Titre et rapport */
  const open = incs.filter((i) => i.st !== "closed").length;
  const title = !m.known
    ? "Journal inconnu : les passages n’ont pas pu être lus."
    : incs.length
      ? `${word(incs.length)} incident${incs.length > 1 ? "s" : ""} en 24 heures, ${open === 0 ? (incs.length > 1 ? "tous clos." : "clos.") : open === 1 ? "un encore ouvert." : `${lc(word(open))} encore ouverts.`}`
      : "Aucun incident en 24 heures.";
  const from = m.hours.length ? m.hours[0].start : m.now - 24 * HOUR;

  const prose: ReactNode[] = [];
  if (m.known) {
    const clean = d.done === d.due && d.partial === 0 && d.errors === 0;
    if (clean) prose.push(<span key="a"><b>Toutes les collectes ont abouti</b> : {fr(d.done)} sur {fr(d.due)}, sans réserve. </span>);
    else
      prose.push(
        <span key="a">
          <b>{fr(d.done)} collectes sur {fr(d.due)}</b> ont abouti{d.partial ? `, dont ${fr(d.partial)} partielle${d.partial > 1 ? "s" : ""}` : ""}.{" "}
          {d.missed.length ? `${d.missed.length > 1 ? "Absentes" : "Absente"} à ${d.missed.map(hm).join(", ")}. ` : ""}
          {d.late ? `${plural(d.late, "collecte est partie", "collectes sont parties")} en retard. ` : ""}
        </span>,
      );
    prose.push(
      <span key="b">
        Elles ont apporté <b>{plural(d.articles, "article nouveau", "articles nouveaux")}</b>
        {d.scored !== null ? (
          <>
            {" "}; le tri IA en a noté <b>{fr(d.scored)}</b> en {plural(d.notations ?? 0, "passage", "passages")}
            {m.cost24 !== null ? `, pour ${fr(m.cost24, 2)} $` : ""}.{" "}
          </>
        ) : (
          ". Les passages du tri n’ont pas pu être lus. "
        )}
      </span>,
    );
    const x = m.lastX;
    if (x && x.seen !== undefined) {
      const read = Math.max(0, x.seen - (x.deferred ?? 0) - (x.paused ?? 0) - (x.failedCount ?? 0));
      prose.push(<span key="c">Au dernier passage X, {fr(read)} comptes sur {fr(x.seen)} ont été lus{x.xPause ? `, ${lc(x.xPause)}` : x.deferred ? `, ${plural(x.deferred, "reporté", "reportés")} faute de temps` : ""}. </span>);
    }
    const errOpen = incs.some((i) => i.st === "err");
    prose.push(
      <span key="d">
        {errOpen ? (
          <>
            <b>La prochaine collecte, attendue à {hm(m.next.collect)}, dira si la reprise est là.</b>
          </>
        ) : (
          `Prochaine collecte à ${hm(m.next.collect)}, prochain tri à ${hm(m.next.notation)}.`
        )}
      </span>,
    );
  }

  /* Lacunes */
  const gaps: string[] = [];
  if (m.known && d.missed.length) gaps.push(`Collecte absente à ${d.missed.map(hm).join(", ")} : aucun article lu sur ce créneau, ils arrivent à la collecte suivante.`);
  if (m.sources.known && m.sources.failingCount) gaps.push(`${plural(m.sources.failingCount, "flux en erreur", "flux en erreur")} : ${m.sources.failing.slice(0, 3).map((s) => s.name).join(", ")}${m.sources.failingCount > 3 ? ` et ${plural(m.sources.failingCount - 3, "autre", "autres")}` : ""}.`);
  if (m.lastX?.xPause) gaps.push(`Comptes X non lus : ${lc(m.lastX.xPause)}.`);
  else if (m.lastX?.deferred) gaps.push(`${plural(m.lastX.deferred, "compte X reporté", "comptes X reportés")} au dernier passage, faute de temps.`);
  if (m.lastCollect?.failedCount) gaps.push(`${plural(m.lastCollect.failedCount, "source sans réponse", "sources sans réponse")} à la collecte de ${hm(m.lastCollect.start)}.`);

  /* Chronologie */
  const byHour = new Map<number, JournalLine[]>();
  for (const l of lines) {
    const k = hourStart(l.t);
    byHour.set(k, [...(byHour.get(k) ?? []), l]);
  }
  const lanes: { full: string; short: string; kind: "col" | "x" | "tri" | "emb" }[] = [
    { full: "Collecte", short: "Flux", kind: "col" },
    { full: "Collecte X", short: "X", kind: "x" },
    { full: "Tri IA", short: "Tri", kind: "tri" },
    { full: "Empreintes", short: "Empr.", kind: "emb" },
  ];
  const maxVal = Math.max(1, ...m.hours.map((h) => h.val));
  const nowH = hourStart(m.now);
  const nRead = m.data.reads.notations;

  const cellOf = (kind: "col" | "x" | "tri" | "emb", h: HourState, k: number): { cls: string; bar?: number } => {
    if (kind === "col") return { cls: collectCell(h, k, m, runs) };
    if (!m.known) return { cls: "unk" };
    if (kind === "x") return { cls: h.x === "ok" ? "ok" : h.x === "lim" ? "warn" : k === 23 ? "now" : "" };
    if (kind === "emb") {
      const e = runs.filter((r) => r.kind === "embed" && r.start >= h.start && r.start < h.start + HOUR);
      return { cls: e.some((r) => r.status === "error") ? "miss" : e.length ? "ok" : k === 23 ? "now" : "" };
    }
    if (!nRead) return { cls: "unk" };
    const due = triDue(h);
    const overdue = due && h.tri === "none" && m.now > h.start + (SCHEDULE.notation + 25) * MIN;
    return { cls: `bars${h.tri === "empty" ? " zero" : ""}${due ? " due" : ""}${overdue ? " overdue" : ""}`, bar: h.tri === "none" ? 0 : Math.max(8, (100 * h.val) / maxVal) };
  };

  const summary = (h: HourState, k: number) => {
    const ls = byHour.get(h.start) ?? [];
    const flags: string[] = [];
    let cls = "";
    const flag = (f: string, c: string) => {
      flags.push(f);
      if (!cls || c === "miss") cls = c;
    };
    if (h.col === "miss") flag("collecte absente", "miss");
    else if (h.col === "err") flag("collecte en erreur", "miss");
    else if (h.col === "late" && k < 23) flag("collecte sans compte rendu", "warn");
    else if (h.col === "sec") flag("collecte partie en retard", "warn");
    const e = h.start + SCHEDULE.collect * MIN;
    const part = runs.find((r) => r.kind === "collect" && r.start >= e - 9 * MIN && r.start < e + 21 * MIN && r.status === "partial");
    if (part) flag(part.stepErrors?.length ? `étape « ${part.stepErrors[0].step} » en échec` : "collecte partielle", "warn");
    if (h.x === "lim") flag("X limité", "warn");
    if (h.tri === "empty") flags.push("tri vide");
    if (ls.some((l) => l.tone === "err") && !cls) cls = "miss";
    const counts: string[] = [];
    if (h.col === "ok" || h.col === "sec") counts.push(plural(h.n, "article", "articles"));
    if (h.tri !== "none") counts.push(`${fr(h.val)} notées`);
    if (!counts.length && !flags.length) counts.push(ls.length ? plural(ls.length, "passage", "passages") : "aucun passage");
    return { flags, counts, cls, fresh: ls.some((l) => l.t > mountedAt), lines: ls };
  };

  const srLanes = [
    `Collecte des flux : ${fr(d.done)} passages sur ${fr(d.due)}${d.partial ? `, ${fr(d.partial)} partiels` : ""}${d.missed.length ? `, absente à ${d.missed.map(hm).join(", ")}` : ", aucune absence"}.`,
    `Collecte X : ${plural(d.xRuns, "passage", "passages")}, ${plural(m.hours.filter((h) => h.x === "lim").length, "heure limitée", "heures limitées")} par des comptes reportés ou une pause.`,
    nRead ? `Tri IA, toutes les ${NOTATION_EVERY} heures : ${plural(d.notations ?? 0, "passage", "passages")}, ${plural(d.scored ?? 0, "news notée", "news notées")}${d.emptyNotations ? `, ${plural(d.emptyNotations, "tri vide", "tris vides")}` : ""}.` : "Tri IA : état inconnu.",
    `Empreintes : ${plural(d.embeds, "passage", "passages")}.`,
  ];

  return (
    <div className="s4">
      <div className="s4-head">
        <span className="eyebrow">
          Journal de quart · du {dateTime(from)} au {dateTime(m.now)}
        </span>
        <h2>{title}</h2>
      </div>

      <div className="s4-frise-box">
        <h3 className="sr">Frise des 24 dernières heures</h3>
        <ul className="sr">
          {srLanes.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <div className="s4-frise" aria-hidden="true">
          {lanes.map((l) => (
            <div className="lane" key={l.kind}>
              <span className="lane-l">
                <span className="full">{l.full}</span>
                <span className="short">{l.short}</span>
              </span>
              <div className={`track${l.kind === "tri" ? " tall" : ""}`}>
                {m.hours.map((h, k) => {
                  const c = cellOf(l.kind, h, k);
                  return (
                    <span key={h.start} className={`cell ${c.cls}${here === h.start ? " here" : ""}${h.start === nowH && l.kind !== "tri" && c.cls !== "now" ? " cur" : ""}`}>
                      {c.bar !== undefined && c.bar > 0 && <span className="h" style={{ height: `${c.bar.toFixed(0)}%` }} />}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="lane">
            <span className="lane-l" />
            <div className="hours">
              {m.hours.map((h, k) => (
                <span key={h.start} className={k % 3 === 0 ? "" : "hid"}>
                  {h.label}h
                </span>
              ))}
            </div>
          </div>
          <div className="s4-needle-box">
            <span className="s4-needle" />
          </div>
        </div>
        <ul className="s4-legend" aria-hidden="true">
          <li><i className="lg-ok" />passage mesuré</li>
          <li><i className="lg-warn" />partiel, limité ou en retard</li>
          <li><i className="lg-miss" />absent ou en erreur</li>
          <li><i className="lg-bar" />news notées par le tri (hauteur)</li>
          <li><i className="lg-due" />tri prévu (toutes les {NOTATION_EVERY} h)</li>
          <li><i className="lg-now" />heure en cours</li>
          {!m.known && <li><i className="lg-unk" />non lu</li>}
        </ul>
      </div>

      <div className="s4-quart">
        <div className="s4-rapport">
          <h3>Rapport de quart</h3>
          <p className="prose">{m.known ? prose : "Les passages n’ont pas pu être lus pour l’instant : le rapport reviendra à la prochaine actualisation, dans une minute."}</p>
          {incs.length > 0 && (
            <ol className="s4-incs">
              {incs.map((i, n) => (
                <li key={i.key} className={`s4-inc ${i.st}`}>
                  <div className="ih">
                    <h4>
                      {String.fromCharCode(65 + (n % 26))}. {i.title}
                    </h4>
                    <span className="st">{i.label}</span>
                  </div>
                  <p>{i.text}</p>
                  <div className="links">
                    {i.links
                      .filter(([h], k, a) => a.findIndex(([x]) => x === h) === k && m.hours.some((x) => x.start === h))
                      .map(([h, label]) => (
                        <a
                          key={h}
                          href={`#s4-h-${h}`}
                          onClick={(e) => {
                            e.preventDefault();
                            jump(h);
                          }}
                        >
                          <IconClock size={14} className="i" />
                          {label}
                        </a>
                      ))}
                  </div>
                </li>
              ))}
            </ol>
          )}
          <div className="s4-notes">
            {m.known && (
              <div className="sn">
                <h4>Lacunes de couverture</h4>
                {gaps.length ? (
                  <ul>
                    {gaps.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                ) : (
                  <p>Aucune lacune relevée : toutes les collectes dues ont abouti et toutes les sources répondent.</p>
                )}
              </div>
            )}
            <div className="sn">
              <h4>File du tri</h4>
              <p>
                {m.queue !== null ? `${plural(m.queue, "news attend", "news attendent")} leur note (arrivées dans les 72 dernières heures)${m.queue > QUEUE_HIGH ? ", au-dessus du seuil de vigilance" : ""}. ` : "La file du tri n’a pas pu être lue. "}
                {m.lastNotation
                  ? `Dernier tri à ${hm(m.lastNotation.start)}${m.lastNotation.end ? `, en ${dur(m.lastNotation.end - m.lastNotation.start)}` : ""}${m.lastNotation.scored !== undefined ? ` : ${plural(m.lastNotation.scored, "news notée", "news notées")}` : ""}${m.lastNotation.merged ? `, ${plural(m.lastNotation.merged, "doublon regroupé", "doublons regroupés")}` : ""}${typeof m.lastNotation.cost === "number" ? `, ${fr(m.lastNotation.cost, 2)} $` : ""}. `
                  : ""}
                Le tri passe toutes les {NOTATION_EVERY} heures ; prochain à {hm(m.next.notation)}.
              </p>
            </div>
            <div className="sn">
              <h4>Saturation de la base</h4>
              {m.data.dbSizeMb !== null ? (
                <div className="sat">
                  <div>
                    {fr(m.data.dbSizeMb, 1)} Mo sur {DB_LIMIT_MB} ({fr((m.data.dbSizeMb / DB_LIMIT_MB) * 100, 0)} %)
                  </div>
                  <div className="meter" role="img" aria-label={`${fr((m.data.dbSizeMb / DB_LIMIT_MB) * 100, 0)} % du plafond utilisé`}>
                    <i className={m.data.dbSizeMb > DB_WARN_MB ? "am" : ""} style={{ width: `${Math.min(100, (m.data.dbSizeMb / DB_LIMIT_MB) * 100).toFixed(1)}%` }} />
                  </div>
                  {m.data.dbSizeMb > DB_WARN_MB ? `Au-delà du seuil d’alerte de ${DB_WARN_MB} Mo.` : `Seuil d’alerte à ${DB_WARN_MB} Mo.`}
                  {m.data.archive && !m.data.archive.lastDay ? " Aucun jour n’a encore été sorti vers l’archive froide." : ""}
                </div>
              ) : (
                <p>La taille de la base n’a pas pu être lue.</p>
              )}
            </div>
          </div>
        </div>

        <div className="s4-chrono" ref={chronoRef}>
          <h3>Chronologie</h3>
          {m.hours.map((h, k) => {
            const s = summary(h, k);
            const isNow = k === m.hours.length - 1;
            return (
              <details key={h.start} id={`s4-h-${h.start}`} data-h={h.start} className={`${s.cls}${s.fresh ? " fresh" : ""}`} open={wide || isNow || s.cls === "miss" || s.fresh}>
                <summary>
                  <span className="hh">{h.label}:00</span>
                  <span className="sum">
                    {isNow && <b>heure en cours</b>}
                    {s.flags.map((f, i) => (
                      <span key={f}>
                        {(i > 0 || isNow) && " · "}
                        <b>{f}</b>
                      </span>
                    ))}
                    {s.counts.map((c, i) => (
                      <span key={c}>
                        {(i > 0 || s.flags.length > 0 || isNow) && " · "}
                        {c}
                      </span>
                    ))}
                  </span>
                  <span className="chev">
                    <IChevron />
                  </span>
                </summary>
                <ol className="entries">
                  {s.lines.length ? (
                    s.lines.map((l) => (
                      <li key={l.key} className={`entry ${l.tone === "err" ? "miss" : l.tone === "warn" ? "warn" : ""}`}>
                        <time>{hm(l.t)}</time>
                        {l.text}
                      </li>
                    ))
                  ) : (
                    <li className="entry">{isNow ? `Collecte attendue à ${hm(h.start + SCHEDULE.collect * MIN)}.` : "Aucun passage enregistré sur cette heure."}</li>
                  )}
                </ol>
              </details>
            );
          })}
        </div>
      </div>
    </div>
  );
}
