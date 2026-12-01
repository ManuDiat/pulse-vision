"use client";

/**
 * Style S1 « Tableau de bord » : bandeau d'état global (trois niveaux), étapes de la chaîne avec une frise des
 * 24 derniers passages par étape, puis des cartes (file de tri, sources, comptes X, base). Uniquement des chiffres
 * lus dans StatutData : une lecture ratée donne « inconnu », jamais une alerte.
 */
import type { ReactNode } from "react";
import { IconCheck, IconClock, IconError, IconInfo, IconStatus, IconUnsure, IconWarning } from "@/components/Icons";
import { DB_LIMIT_MB, DB_WARN_MB, NOTATION_EVERY, SCHEDULE, type StatutRun, type StepKind } from "@/lib/statut-types";
import { IArchive, IBase, ICollect, IEmbed, IQueue, ISources, ITri, IX, Pins, SegText } from "./common";
import { dateTime, dayFr, dur, fr, HOUR, hm, isLate, lastAt, lastNotationAt, MIN, QUEUE_HIGH, type Model } from "./model";
import "./style1.css";

type Tone = "ok" | "warn" | "err" | "unknown";
/** État d'un carré : réussi, partiel, erreur, absent, manqué, en cours ou attendu, inconnu */
type Cell = "o" | "p" | "e" | "a" | "m" | "w" | "u";
type Slot = { t: number; c: Cell; late: boolean; run: StatutRun | null };

const CELL_WORD: Record<Cell, string> = { o: "réussi", p: "partiel", e: "en erreur", a: "aucun passage enregistré", m: "manqué", w: "en cours ou attendu", u: "inconnu" };

/** Durée précise d'un passage : « 2 min 48 s », « 14 s », « 1 h 05 » */
function span(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return dur(ms);
}
const plural = (n: number, one: string, many: string) => `${fr(n)} ${n > 1 ? many : one}`;
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * Les 24 derniers créneaux d'une étape (le plus ancien d'abord). Un créneau commence 10 minutes avant l'heure
 * prévue et dure jusqu'au créneau suivant : un passage parti en retard reste dans son créneau.
 * Le tri IA passe toutes les NOTATION_EVERY heures : ses créneaux sont espacés d'autant (`every`).
 */
function slots(m: Model, kinds: StepKind[], last: number, grace: number, missIsErr: boolean, readable: boolean, every = 1, count = 24): Slot[] {
  const runs = (m.data.runs ?? []).filter((r) => kinds.includes(r.kind));
  const out: Slot[] = [];
  for (let k = count - 1; k >= 0; k--) {
    const e = last - k * every * HOUR;
    if (!m.known || !readable) {
      out.push({ t: e, c: "u", late: false, run: null });
      continue;
    }
    const inS = runs.filter((r) => r.start >= e - 10 * MIN && r.start < e + every * HOUR - 10 * MIN);
    const fin = inS.filter((r) => r.status !== "running");
    const good = fin.filter((r) => r.status !== "error");
    let c: Cell;
    let run: StatutRun | null = null;
    if (good.length) {
      run = good[good.length - 1];
      const partial = good.some((r) => r.status === "partial" || (r.deferred ?? 0) > 0 || !!r.xPause);
      c = partial ? "p" : "o";
    } else if (inS.some((r) => r.status === "running")) {
      c = "w";
      run = inS[inS.length - 1];
    } else if (fin.length) {
      c = "e";
      run = fin[fin.length - 1];
    } else if (m.now - e < grace) c = "w";
    else c = missIsErr && m.now - e > 20 * MIN ? "m" : "a";
    out.push({ t: e, c, late: kinds[0] === "collect" && good.some(isLate), run });
  }
  return out;
}

function Frise({ name, cells, every = 1 }: { name: string; cells: Slot[]; every?: number }) {
  const what = `${cells.length} derniers passages`;
  const n: Partial<Record<Cell, number>> = {};
  for (const s of cells) n[s.c] = (n[s.c] ?? 0) + 1;
  const late = cells.filter((s) => s.late).length;
  const parts: string[] = [];
  if (n.o) parts.push(plural(n.o, "réussi", "réussis"));
  if (n.p) parts.push(plural(n.p, "partiel", "partiels"));
  if (n.e) parts.push(`${fr(n.e)} en erreur`);
  if (n.m) parts.push(plural(n.m, "manqué", "manqués"));
  if (n.a) parts.push(`${fr(n.a)} sans passage enregistré`);
  if (n.w) parts.push(`${fr(n.w)} en cours ou attendu`);
  if (late) parts.push(plural(late, "parti en retard", "partis en retard"));
  const lastCell = cells[cells.length - 1];
  const label = n.u === cells.length ? `${name} : frise des ${what} inconnue, lecture ratée.` : `${name}, ${what} (24 heures) : ${parts.join(", ")}. Le dernier, prévu à ${hm(lastCell.t)}, est ${CELL_WORD[lastCell.c]}.`;
  return (
    <div className="s1-frise">
      <div className="s1-sqrow" role="img" aria-label={label}>
        {cells.map((s, i) => (
          <span key={s.t} className={`s1-sq ${s.c}`} style={every > 1 ? { gridColumn: (i + 1) * every } : undefined} title={`${hm(s.t)} : ${CELL_WORD[s.c]}${s.late && s.run ? `, parti à ${hm(s.run.start)}` : ""}`}>
            {s.late && <span className="s1-late" />}
          </span>
        ))}
      </div>
      <div className="s1-axis" aria-hidden="true">
        <span>il y a 24 h</span>
        <span>maintenant</span>
      </div>
    </div>
  );
}

type Note = { tone: "" | "warn" | "err"; text: ReactNode };
type StageDef = { key: string; icon: ReactNode; name: string; when: string; facts: [string, ReactNode, ("warn" | "err")?][]; cells: Slot[] | null; every?: number; note: Note; tone: Tone };

function stateOf(cells: Slot[]): Tone {
  if (cells.every((s) => s.c === "u")) return "unknown";
  const l = cells[cells.length - 1].c;
  if (l === "e" || l === "m") return "err";
  if (l === "p") return "warn";
  return "ok";
}
const lastWord = (r: StatutRun) => (r.status === "error" ? "en erreur" : r.status === "partial" ? "partiel" : r.status === "running" ? "en cours" : "réussi");
function lastFact(r: StatutRun | null, known: boolean): [string, ReactNode, ("warn" | "err")?] {
  if (!known) return ["Dernier passage", "inconnu"];
  if (!r) return ["Dernier passage", "aucun en 48 h", "warn"];
  return ["Dernier passage", `${hm(r.start)} (${lastWord(r)})`, r.status === "error" ? "err" : r.status === "partial" ? "warn" : undefined];
}
function durFact(r: StatutRun | null, warnAbove?: number): [string, ReactNode, ("warn" | "err")?] {
  if (!r || r.end === null) return ["Durée", "—"];
  const d = r.end - r.start;
  return ["Durée", span(d), warnAbove && d > warnAbove ? "warn" : undefined];
}

function stages(m: Model): StageDef[] {
  const k = m.known;
  const out: StageDef[] = [];

  /* Collecte des flux */
  {
    const cells = slots(m, ["collect"], lastAt(SCHEDULE.collect, m.now), 8 * MIN, true, true);
    const r = m.lastCollect;
    let note: Note;
    if (!k) note = { tone: "", text: "Les passages n’ont pas pu être lus pour l’instant." };
    else if (!r) note = { tone: "err", text: "Aucune collecte enregistrée en 48 heures." };
    else {
      const bits: string[] = [];
      if (r.newItems !== undefined) bits.push(`${plural(r.newItems, "article nouveau", "articles nouveaux")} au dernier passage`);
      if (r.seen !== undefined) bits.push(`${plural(r.seen, "source lue", "sources lues")}${r.failedCount ? `, dont ${fr(r.failedCount)} sans réponse` : ""}`);
      const late = cells.filter((s) => s.late).length;
      const partials = cells.filter((s) => s.c === "p").length;
      let text = bits.length ? bits.join(", ") + ". " : "";
      if (r.stepErrors?.length) text += `${partials} passage${partials > 1 ? "s" : ""} sur 24 partiel${partials > 1 ? "s" : ""} : ${r.stepErrors.map((s) => `l’étape « ${s.step} »`).join(" et ")} échoue, les articles arrivent quand même. `;
      text += late ? `${plural(late, "collecte partie", "collectes parties")} en retard (après :50).` : "Aucune collecte partie en retard sur 24 heures.";
      note = { tone: r.status === "error" ? "err" : r.stepErrors?.length || r.status === "partial" ? "warn" : "", text };
    }
    out.push({ key: "collect", icon: <ICollect size={20} />, name: "Collecte des flux", when: `chaque heure à :${SCHEDULE.collect}`, facts: [lastFact(r, k), durFact(r, 10 * MIN)], cells, note, tone: stateOf(cells) });
  }

  /* Collecte X */
  {
    const cells = slots(m, ["collect_x"], lastAt(SCHEDULE.x, m.now), 40 * MIN, false, true);
    const r = m.lastX;
    let note: Note;
    if (!k) note = { tone: "", text: "Les passages n’ont pas pu être lus pour l’instant." };
    else if (!r) note = { tone: "", text: "Aucun passage X enregistré en 48 heures." };
    else if (r.xPause) note = { tone: "err", text: `Lecture en pause : ${lc(r.xPause)}. Se connecter sur x.com pour débloquer.` };
    else {
      const bits: string[] = [];
      if (r.newItems !== undefined) bits.push(`${r.newItems ? plural(r.newItems, "post nouveau", "posts nouveaux") : "Aucun post nouveau"} au dernier passage`);
      if (r.seen !== undefined) bits.push(`${plural(r.seen, "compte passé en revue", "comptes passés en revue")}`);
      let text = bits.length ? bits.join(", ") + ". " : "";
      if (r.deferred) text += `${plural(r.deferred, "compte reporté", "comptes reportés")} faute de temps : la limite de durée est atteinte.`;
      else if (r.failedCount) text += `${plural(r.failedCount, "compte en erreur", "comptes en erreur")} à ce passage.`;
      else if (r.status === "partial") text += "Passage marqué partiel, sans compte reporté.";
      else text += "Tous les comptes prévus ont été lus.";
      note = { tone: r.deferred || r.failedCount || r.status === "partial" ? "warn" : "", text };
    }
    out.push({ key: "x", icon: <IX size={20} />, name: "Collecte X", when: "après la collecte des flux", facts: [lastFact(r, k), durFact(r)], cells, note, tone: stateOf(cells) });
  }

  /* Empreintes */
  {
    const cells = slots(m, ["embed"], lastAt(SCHEDULE.collect, m.now), 12 * MIN, false, true);
    const r = m.lastEmbed;
    let note: Note;
    if (!k) note = { tone: "", text: "Les passages n’ont pas pu être lus pour l’instant." };
    else if (!r) note = { tone: "", text: "Aucun calcul d’empreintes enregistré en 48 heures." };
    else {
      const t = r.done !== undefined ? `${plural(r.done, "news traitée", "news traitées")} au dernier passage${r.links !== undefined ? `, ${plural(r.links, "lien trouvé", "liens trouvés")}` : ""}. ` : "";
      note = { tone: r.status === "error" ? "err" : "", text: t + "Un carré hachuré veut dire qu’aucun calcul n’a été enregistré cette heure-là, pas forcément une panne." };
    }
    // Pas de passage à chaque heure : un carré vide n'est pas une alerte, l'état suit le dernier passage
    const tone: Tone = !k ? "unknown" : r?.status === "error" ? "err" : "ok";
    out.push({ key: "embed", icon: <IEmbed size={20} />, name: "Empreintes", when: "après la collecte, si besoin", facts: [lastFact(r, k), durFact(r)], cells, note, tone });
  }

  /* Tri IA */
  {
    const readable = m.data.reads.notations;
    const cells = slots(m, ["notation"], lastNotationAt(m.now), 15 * MIN, false, readable, NOTATION_EVERY, 24 / NOTATION_EVERY);
    const r = readable ? m.lastNotation : null;
    let note: Note;
    if (!k || !readable) note = { tone: "", text: "Les passages de tri n’ont pas pu être lus pour l’instant." };
    else if (!r) note = { tone: "warn", text: "Aucun passage de tri enregistré en 48 heures." };
    else {
      const bits: string[] = [];
      if (r.scored !== undefined) bits.push(plural(r.scored, "news notée", "news notées"));
      if (r.merged) bits.push(plural(r.merged, "doublon regroupé", "doublons regroupés"));
      if (typeof r.cost === "number") bits.push(`${fr(r.cost, 2)} $`);
      let text = bits.length ? `Dernier passage : ${bits.join(", ")}. ` : "";
      const empty = cells.filter((s) => s.c === "a").length;
      if (empty) text += `${plural(empty, "passage prévu", "passages prévus")} sans compte rendu sur 24 heures.`;
      else text += `Un passage toutes les ${NOTATION_EVERY} heures : les heures entre deux tris restent vides, c’est normal.`;
      note = { tone: r.status === "error" ? "err" : r.scored === 0 ? "warn" : "", text };
    }
    out.push({ key: "tri", icon: <ITri size={20} />, name: "Tri IA", when: `toutes les ${NOTATION_EVERY} h, à :${SCHEDULE.notation}`, facts: [readable ? lastFact(r, k) : ["Dernier passage", "inconnu"], durFact(r)], cells, every: NOTATION_EVERY, note, tone: stateOf(cells) });
  }

  /* Archive froide : une fois par nuit, pas de frise horaire */
  {
    const a = m.data.archive;
    let facts: StageDef["facts"];
    let note: Note;
    let tone: Tone = "ok";
    if (!a) {
      facts = [["Dernier jour archivé", "inconnu"]];
      note = { tone: "", text: "L’état de l’archive n’a pas pu être lu pour l’instant." };
      tone = "unknown";
    } else if (!a.lastDay && a.attemptAt === null) {
      facts = [["Dernier jour archivé", "aucun"]];
      note = { tone: "", text: "Pas encore de jour à archiver : l’archive sort de la base les news de plus de 30 jours, chaque nuit." };
    } else {
      const rejected = a.attemptRejected && a.attemptAt !== null && (a.verifiedAt === null || a.attemptAt > a.verifiedAt);
      tone = rejected ? "warn" : "ok";
      facts = [
        ["Dernier jour archivé", a.lastDay ? dayFr(a.lastDay) : "aucun"],
        ["Dernière tentative", a.attemptAt !== null ? dateTime(a.attemptAt) : "aucune", rejected ? "warn" : undefined],
      ];
      note = rejected
        ? { tone: "warn", text: `L’archive du ${dayFr(a.attemptDay)} a été écartée${a.attemptReason ? ` : ${lc(a.attemptReason)}` : ""}. Les news restent dans la base, rien n’est perdu.` }
        : { tone: "", text: a.bytes !== null ? `Dernier jour vérifié : ${fr(a.bytes / 1_000_000, 1)} Mo mis de côté.` : "Dernier jour vérifié." };
    }
    out.push({ key: "arch", icon: <IArchive size={20} />, name: "Archive froide", when: "chaque nuit", facts, cells: null, note, tone });
  }
  return out;
}

const NOTE_ICON = { "": <IconInfo size={14} />, warn: <IconWarning size={14} />, err: <IconError size={14} /> };

function Stages({ m }: { m: Model }) {
  const list = stages(m);
  const bad = list.filter((s) => s.tone === "warn" || s.tone === "err");
  const errs = bad.filter((s) => s.tone === "err").length;
  const step = m.lastCollect?.status === "partial" && m.lastCollect.stepErrors?.length ? m.lastCollect : null;
  return (
    <section className="s1-card" aria-labelledby="s1-chaine">
      <div className="s1-head">
        <h2 id="s1-chaine">
          <IconStatus size={20} />
          Étapes de la chaîne
        </h2>
        {!m.known ? (
          <Pill tone="unknown">État inconnu</Pill>
        ) : bad.length ? (
          <Pill tone={errs ? "err" : "warn"}>{errs ? plural(errs, "étape en erreur", "étapes en erreur") : plural(bad.length, "étape à surveiller", "étapes à surveiller")}</Pill>
        ) : (
          <Pill tone="ok">Toutes les étapes répondent</Pill>
        )}
      </div>
      <ul className="s1-legend" aria-label="Légende des frises">
        <li><span className="s1-sq o" aria-hidden="true" />Réussi</li>
        <li><span className="s1-sq p" aria-hidden="true" />Partiel</li>
        <li><span className="s1-sq e" aria-hidden="true" />Erreur</li>
        <li><span className="s1-sq m" aria-hidden="true" />Manqué</li>
        <li><span className="s1-sq a" aria-hidden="true" />Aucun passage</li>
        <li><span className="s1-sq w" aria-hidden="true" />En cours ou attendu</li>
        <li><span className="s1-latedot" aria-hidden="true" />Parti en retard (après :50)</li>
      </ul>
      <ul className="s1-stages">
        {list.map((s) => (
          <li key={s.key} className="s1-stage" data-tone={s.tone}>
            <div className="s1-stname">
              {s.icon}
              <div>
                <h3>{s.name}</h3>
                <span className="s1-when">{s.when}</span>
              </div>
            </div>
            <dl className="s1-facts">
              {s.facts.map(([k, v, t]) => (
                <div key={k} className={t ?? ""}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {s.cells ? <Frise name={s.name} cells={s.cells} every={s.every} /> : <div className="s1-nofrise">Une fois par nuit, pas de frise horaire.</div>}
            <p className={`s1-note ${s.note.tone}`}>
              {NOTE_ICON[s.note.tone]}
              <span>{s.note.text}</span>
            </p>
          </li>
        ))}
      </ul>
      {step && (
        <p className="s1-action">
          <IconWarning size={16} />
          <span>
            <b>À faire :</b> la collecte finit « partielle » parce que {step.stepErrors!.map((s) => `l’étape « ${s.step} »`).join(" et ")} échoue. Les articles arrivent bien, seule cette étape de fin ne se fait plus. Une fois corrigée, le prochain carré repasse en plein.
          </span>
        </p>
      )}
      <p className="s1-meaning">
        <b>Ce que ça veut dire :</b> chaque carré est un créneau d’une heure, le plus récent à droite. Plein, le passage a réussi ; à moitié ambre, il est partiel ; rose, il a échoué ou n’a pas eu lieu ; hachuré, aucun passage n’a été enregistré.
      </p>
    </section>
  );
}

function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  const icon = tone === "ok" ? <IconCheck size={14} /> : tone === "warn" ? <IconWarning size={14} /> : tone === "err" ? <IconError size={14} /> : <IconUnsure size={14} />;
  return (
    <span className={`s1-pill ${tone}`}>
      {icon}
      {children}
    </span>
  );
}

function Stat({ label, tone, children }: { label: string; tone?: Tone; children: ReactNode }) {
  return (
    <div className={`s1-stat ${tone ?? ""}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/* ---------- Bandeau d'état global ---------- */
const LEVELS: { id: Exclude<Tone, "unknown">; label: string }[] = [
  { id: "ok", label: "Tout va bien" },
  { id: "warn", label: "À surveiller" },
  { id: "err", label: "Incident en cours" },
];

function Banner({ m }: { m: Model }) {
  const tone: Tone = m.base;
  const head = tone === "unknown" ? "État inconnu" : LEVELS.find((l) => l.id === tone)!.label;
  const icon = tone === "ok" ? <IconCheck size={22} /> : tone === "warn" ? <IconWarning size={22} /> : tone === "err" ? <IconError size={22} /> : <IconUnsure size={22} />;
  const r = m.running;
  return (
    <section className="s1-banner" data-tone={tone} aria-labelledby="s1-etat">
      <div className="s1-bhead">
        {icon}
        <div>
          <h2 id="s1-etat">{head}</h2>
          <p className="s1-btitle">{m.title}</p>
          {m.detail.length > 0 && (
            <p className="s1-btext">
              <SegText segs={m.detail} />
            </p>
          )}
        </div>
      </div>
      <ul className="s1-levels" aria-label="Niveaux d’état possibles">
        {LEVELS.map((l) => (
          <li key={l.id} className={l.id} aria-current={l.id === tone ? "true" : undefined}>
            <span className="s1-dot" aria-hidden="true" />
            {l.label}
            {l.id === tone && <span className="sr"> (état actuel)</span>}
          </li>
        ))}
      </ul>
      {m.reserves.length > 0 && (
        <ul className="s1-reserves" aria-label="Points à surveiller">
          {m.reserves.map((x) => (
            <li key={x.key}>
              <b>{x.text}</b>
              {x.meta ? <span> · {x.meta}</span> : null}
            </li>
          ))}
        </ul>
      )}
      <div className="s1-next">
        {m.known && r && (
          <span className="s1-run">
            <span className="s1-pulse" aria-hidden="true" />
            {r.kind === "notation" ? "Tri IA" : r.kind === "secours" ? "Collecte tardive" : "Collecte"} {r.presumed ? "probablement en cours" : "en cours"}, départ <b className="num">{hm(r.start)}</b>
          </span>
        )}
        <span>
          <IconClock size={16} />
          Prochaine collecte <b className="num">{hm(m.next.collect)}</b> (dans {dur(m.next.collect - m.now)})
        </span>
        <span>
          <ITri size={16} />
          Prochain tri IA <b className="num">{hm(m.next.notation)}</b> (toutes les {NOTATION_EVERY} h)
        </span>
      </div>
    </section>
  );
}

/* ---------- Cartes ---------- */
function QueueCard({ m }: { m: Model }) {
  const q = m.queue;
  const readN = m.data.reads.notations && m.known;
  // Douze derniers passages de tri terminés (le rythme a changé : chaque heure, puis toutes les 4 h)
  const passes = (m.data.runs ?? []).filter((r) => r.kind === "notation" && r.status !== "running").slice(-12);
  const tot24 = (m.data.runs ?? []).filter((r) => r.kind === "notation" && r.status !== "running" && r.start > m.now - 24 * HOUR).reduce((a, r) => a + (r.scored ?? 0), 0);
  const max = Math.max(1, ...passes.map((r) => r.scored ?? 0));
  const tone: Tone = q === null ? "unknown" : q > QUEUE_HIGH ? "warn" : "ok";
  return (
    <section className="s1-card" aria-labelledby="s1-file">
      <div className="s1-head">
        <h2 id="s1-file">
          <IQueue size={20} />
          File de tri
        </h2>
        <Pill tone={tone}>{q === null ? "File inconnue" : q > QUEUE_HIGH ? "File élevée" : "File normale"}</Pill>
      </div>
      <dl className="s1-stats">
        <Stat label="En attente" tone={tone === "warn" ? "warn" : undefined}>
          {q === null ? "—" : fr(q)} <small>news</small>
        </Stat>
        <Stat label="Notées sur 24 h">{readN ? fr(tot24) : "—"}</Stat>
        <Stat label="Coût IA sur 24 h">
          {m.cost24 === null ? "—" : fr(m.cost24, 2)} <small>$</small>
        </Stat>
      </dl>
      <div>
        <h3 className="s1-h3">News notées, derniers passages</h3>
        {!readN ? (
          <p className="s1-sub">Passages de tri illisibles pour l’instant.</p>
        ) : passes.length < 2 ? (
          <p className="s1-sub">{passes.length ? `Un seul passage de tri en 48 heures, à ${hm(passes[0].start)}.` : "Aucun passage de tri en 48 heures."}</p>
        ) : (
          <>
            <div className="s1-cols" style={{ gridTemplateColumns: `repeat(${passes.length}, minmax(0, 1fr))` }} role="img" aria-label={`News notées aux ${passes.length} derniers passages de tri, de ${dateTime(passes[0].start)} à ${dateTime(passes[passes.length - 1].start)} : ${passes.map((r) => fr(r.scored ?? 0)).join(", ")}.`}>
              {passes.map((r) => (
                <span key={r.id} className={r.status === "error" ? "err" : !r.scored ? "empty" : ""} title={`${hm(r.start)} : ${r.status === "error" ? "interrompu" : plural(r.scored ?? 0, "news notée", "news notées")}`}>
                  <i style={{ height: `${r.scored ? Math.max(6, (r.scored / max) * 100) : 0}%` }} />
                </span>
              ))}
            </div>
            <div className="s1-axis" aria-hidden="true">
              <span>{dateTime(passes[0].start)}</span>
              <span>{dateTime(passes[passes.length - 1].start)}</span>
            </div>
          </>
        )}
      </div>
      <p className="s1-meaning">
        <b>Ce que ça veut dire :</b> la file compte les news des trois derniers jours pas encore notées. Le tri IA passe toutes les {NOTATION_EVERY} heures et les note par lots ; au-delà de {QUEUE_HIGH} en attente, il prend du retard.
      </p>
    </section>
  );
}

function SourcesCard({ m }: { m: Model }) {
  const s = m.sources;
  const known = s.known && s.active !== null;
  const n = s.failingCount;
  const tone: Tone = !known ? "unknown" : n ? "warn" : "ok";
  const r = m.lastCollect;
  return (
    <section className="s1-card" aria-labelledby="s1-src">
      <div className="s1-head">
        <h2 id="s1-src">
          <ISources size={20} />
          Sources
        </h2>
        <Pill tone={tone}>{!known ? "État inconnu" : n ? `${fr(n)} en erreur` : "Toutes répondent"}</Pill>
      </div>
      <dl className="s1-stats">
        <Stat label="En erreur" tone={n && known ? "warn" : undefined}>
          {known ? fr(n) : "—"} <small>/ {s.active !== null ? fr(s.active) : "?"} actives</small>
        </Stat>
        <Stat label="Lues au dernier passage">
          {r?.seen !== undefined ? fr(r.seen) : "—"} {r ? <small>à {hm(r.start)}</small> : null}
        </Stat>
        <Stat label="Sans réponse à ce passage" tone={r?.failedCount ? "warn" : undefined}>
          {r && r.failedCount !== undefined ? fr(r.failedCount) : "—"}
        </Stat>
      </dl>
      {known && n > 0 && (
        <ul className="s1-errlist" aria-label="Sources en erreur">
          {s.failing.slice(0, 5).map((f) => (
            <li key={f.name + f.kind} className={f.consecutive >= 3 ? "err" : ""}>
              <IconError size={16} />
              <span>
                {f.name}
                <small>
                  {f.error || "erreur sans détail"} · {f.consecutive > 1 ? `${fr(f.consecutive)} échecs d’affilée` : "1 échec"}
                </small>
              </span>
            </li>
          ))}
          {n > 5 && <li className="more">et {plural(n - 5, "autre", "autres")}</li>}
        </ul>
      )}
      {known && s.failing.some((f) => f.consecutive >= 3) && (
        <p className="s1-action err">
          <IconError size={16} />
          <span>
            <b>À faire :</b> une source en échec trois passages d’affilée ou plus est sans doute cassée. Vérifier son adresse dans Réglages, ou la mettre en pause.
          </span>
        </p>
      )}
      <p className="s1-meaning">
        <b>Ce que ça veut dire :</b> une source sans réponse une fois (délai dépassé) se rattrape en général au passage suivant. Une erreur qui se répète, elle, est à corriger.
      </p>
    </section>
  );
}

function XCard({ m }: { m: Model }) {
  const x = m.lastX;
  const known = m.known && !!x && x.seen !== undefined;
  const seen = x?.seen ?? 0;
  const def = x?.deferred ?? 0;
  const paused = x?.paused ?? 0;
  const failed = x?.failedCount ?? 0;
  const read = Math.max(0, seen - def - paused - failed);
  const tone: Tone = !m.known ? "unknown" : !x ? "warn" : x.xPause || x.status === "error" ? "err" : def || failed || x.status === "partial" ? "warn" : known ? "ok" : "unknown";
  const pct = (v: number) => `${((v / Math.max(1, seen)) * 100).toFixed(2)}%`;
  return (
    <section className="s1-card" aria-labelledby="s1-x">
      <div className="s1-head">
        <h2 id="s1-x">
          <IX size={20} />
          Comptes X
        </h2>
        <Pill tone={tone}>{!m.known ? "État inconnu" : !x ? "Aucun passage" : x.xPause ? "Lecture en pause" : def ? `${fr(def)} reportés` : failed ? `${fr(failed)} en erreur` : x.status === "partial" ? "Passage partiel" : known ? "Tous lus" : "Détail inconnu"}</Pill>
      </div>
      <dl className="s1-stats">
        <Stat label="Lus au dernier passage" tone={x?.xPause ? "err" : undefined}>
          {known ? fr(read) : "—"} {known ? <small>/ {fr(seen)}</small> : null}
        </Stat>
        <Stat label="Reportés faute de temps" tone={def ? "warn" : undefined}>
          {known ? fr(def) : "—"}
        </Stat>
        <Stat label="Posts nouveaux">{x?.newItems !== undefined ? fr(x.newItems) : "—"}</Stat>
      </dl>
      {known && (
        <div>
          <div className="s1-gauge" role="img" aria-label={`${fr(read)} comptes lus sur ${fr(seen)}${def ? `, ${fr(def)} reportés` : ""}${paused ? `, ${fr(paused)} en pause` : ""}${failed ? `, ${fr(failed)} en erreur` : ""}.`}>
            <i style={{ width: pct(read) }} />
            {def > 0 && <i className="warn" style={{ width: pct(def) }} />}
            {paused + failed > 0 && <i className="err" style={{ width: pct(paused + failed) }} />}
          </div>
          <div className="s1-gaxis num" aria-hidden="true">
            <span>passage de {hm(x!.start)}</span>
            <span>{x!.followed !== undefined ? `${fr(x!.followed)} comptes suivis` : `${fr(seen)} au programme`}</span>
          </div>
        </div>
      )}
      {x?.xPause && (
        <p className="s1-action err">
          <IconError size={16} />
          <span>
            <b>À faire :</b> {lc(x.xPause)}. Se connecter sur x.com avec le compte de lecture pour le débloquer ; la collecte reprendra seule au passage suivant.
          </span>
        </p>
      )}
      <p className="s1-meaning">
        <b>Ce que ça veut dire :</b> la collecte X a un temps limité à chaque heure. Les comptes qu’elle n’a pas le temps de lire sont reportés au passage suivant, pas oubliés.
      </p>
    </section>
  );
}

function BaseCard({ m }: { m: Model }) {
  const mb = m.data.dbSizeMb;
  const pct = mb !== null ? (mb / DB_LIMIT_MB) * 100 : 0;
  const tone: Tone = mb === null ? "unknown" : mb > DB_WARN_MB ? "warn" : "ok";
  return (
    <section className="s1-card" aria-labelledby="s1-base">
      <div className="s1-head">
        <h2 id="s1-base">
          <IBase size={20} />
          Base de données
        </h2>
        <Pill tone={tone}>{mb === null ? "Taille inconnue" : `${fr(pct)} % du plafond`}</Pill>
      </div>
      {mb !== null && (
        <dl className="s1-stats">
          <Stat label="Utilisée" tone={tone === "warn" ? "warn" : undefined}>
            {fr(mb, 1)} <small>Mo</small>
          </Stat>
          <Stat label={mb > DB_WARN_MB ? "Au-delà du seuil" : "Marge avant le seuil"}>
            {fr(Math.abs(DB_WARN_MB - mb), 0)} <small>Mo</small>
          </Stat>
          <Stat label="Marge avant le plafond">
            {fr(Math.max(0, DB_LIMIT_MB - mb), 0)} <small>Mo</small>
          </Stat>
        </dl>
      )}
      {mb === null ? (
        <p className="s1-sub">La taille de la base n’a pas pu être lue pour l’instant.</p>
      ) : (
        <div>
          <div className="s1-gauge big" role="img" aria-label={`${fr(mb, 1)} Mo utilisés sur ${DB_LIMIT_MB} Mo, soit ${fr(pct)} %.`}>
            <i className={tone === "warn" ? "warn" : ""} style={{ width: `${Math.min(100, pct).toFixed(2)}%` }} />
            <span className="s1-mark" style={{ left: `${(DB_WARN_MB / DB_LIMIT_MB) * 100}%` }} aria-hidden="true" />
          </div>
          <div className="s1-gaxis num" aria-hidden="true">
            <span>{fr(mb, 1)} Mo utilisés</span>
            <span>plafond gratuit {DB_LIMIT_MB} Mo</span>
          </div>
        </div>
      )}
      <p className="s1-meaning">
        <b>Ce que ça veut dire :</b> l’offre gratuite s’arrête à {DB_LIMIT_MB} Mo. Le trait marque {DB_WARN_MB} Mo, seuil où la page passe à « à surveiller ». L’archive froide fera de la place en sortant les news de plus de 30 jours.
      </p>
    </section>
  );
}

export function Style1({ model }: { model: Model }) {
  return (
    <div className="s1">
      <header className="s1-intro">
        <p className="s1-kicker">Contrôle de la veille</p>
        <p className="s1-lede">
          Relevé de <span className="num">{hm(model.now)}</span>, heure de Dubaï. Chaque chiffre vient des comptes rendus de la chaîne.
        </p>
      </header>
      <Banner m={model} />
      {model.incidents.length > 0 && (
        <div className="s1-pins">
          <Pins model={model} />
        </div>
      )}
      <Stages m={model} />
      <div className="s1-grid">
        <QueueCard m={model} />
        <SourcesCard m={model} />
        <XCard m={model} />
        <BaseCard m={model} />
      </div>
    </div>
  );
}
