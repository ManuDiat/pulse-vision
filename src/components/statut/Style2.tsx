"use client";

/**
 * Style S2 « Comptabilité » : la collecte tenue comme un registre. Bilan du dernier passage en cascade, bilan des
 * 24 heures, registre des passages dépliable, comptes en T (X, tri, sources), base et calendrier des écritures.
 * Uniquement des chiffres lus dans StatutData : une lecture ratée donne « inconnu », jamais une alerte.
 */
import { useState, type ReactNode } from "react";
import { IconChevron, IconClock, IconReport } from "@/components/Icons";
import { DB_LIMIT_MB, DB_WARN_MB, NOTATION_EVERY, SCHEDULE, type StatutRun } from "@/lib/statut-types";
import { IBase, ICollect, IQueue, ISources, IX, Pins, Reserves, SegText } from "./common";
import { dateTime, dayFr, dur, fr, HOUR, hm, isLate, MIN, QUEUE_HIGH, type HourState, type Model } from "./model";
import "./style2.css";

const plural = (n: number, one: string, many: string) => `${fr(n)} ${n > 1 ? many : one}`;
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** Durée précise d'un passage : « 2 min 48 s » */
function span(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return dur(ms);
}
const statusWord = (r: StatutRun) => (r.status === "error" ? "en erreur" : r.status === "partial" ? "partielle" : r.status === "running" ? "en cours" : "réussie");
const DASH = "—";

/* ---------- Écritures en cascade ---------- */
type CLine = { op: string; label: ReactNode; v: number | null; cls?: "total" | "gap" | "zero" | "sub"; unit?: string };
function Cascade({ rows, max, label }: { rows: CLine[]; max: number; label: string }) {
  return (
    <dl className="s2-cascade" aria-label={label}>
      {rows.map((r, i) => {
        const w = r.v !== null && max ? Math.max(r.v ? 0.6 : 0, (100 * r.v) / max) : 0;
        return (
          <div key={i} className={`s2-cline ${r.cls ?? ""} ${r.v === 0 ? "zero" : ""}`}>
            <dt>
              <span className="s2-op" aria-hidden="true">
                {r.op}
              </span>
              {r.label}
            </dt>
            <span className="s2-track" aria-hidden="true">
              <i style={{ width: `${w.toFixed(2)}%` }} />
            </span>
            <dd>
              {r.v === null ? DASH : fr(r.v)}
              {r.unit ? <small> {r.unit}</small> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Acct({ id, icon, title, refText, children }: { id: string; icon: ReactNode; title: string; refText?: ReactNode; children: ReactNode }) {
  return (
    <section className="s2-acct" aria-labelledby={id}>
      <header>
        <h3 id={id}>
          {icon}
          {title}
        </h3>
        {refText ? <span className="s2-ref">{refText}</span> : null}
      </header>
      {children}
    </section>
  );
}

type TRow = { k: string; v: ReactNode; tone?: "warn" | "err" };
function TAccount({ left, right }: { left: { title: string; rows: TRow[] }; right: { title: string; rows: TRow[] } }) {
  return (
    <div className="s2-taccount">
      {[left, right].map((side) => (
        <div key={side.title}>
          <h4>{side.title}</h4>
          <ul>
            {side.rows.map((r) => (
              <li key={r.k} className={r.tone ?? ""}>
                <span>{r.k}</span>
                <span>{r.v}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/* ---------- Bilan du dernier passage ---------- */
function Bilan({ m }: { m: Model }) {
  const r = m.lastCollect;
  if (!m.known || !r) {
    return (
      <Acct id="s2-bilan" icon={<IconReport size={18} />} title="Bilan du dernier passage">
        <p className="s2-note">{!m.known ? "Les passages n’ont pas pu être lus pour l’instant : aucune écriture à montrer." : "Aucune collecte enregistrée en 48 heures."}</p>
      </Acct>
    );
  }
  const seen = r.seen ?? null;
  const failed = r.failedCount ?? null;
  const ok = seen !== null && failed !== null ? Math.max(0, seen - failed) : null;
  const late = isLate(r);
  return (
    <Acct id="s2-bilan" icon={<IconReport size={18} />} title="Bilan du dernier passage" refText={`collecte de ${hm(r.start)} · ${statusWord(r)}`}>
      <dl className="s2-figs">
        <div>
          <dt>Sources lues</dt>
          <dd>{seen === null ? DASH : fr(seen)}</dd>
        </div>
        <div className={failed ? "chg" : ""}>
          <dt>Sans réponse</dt>
          <dd>{failed === null ? DASH : fr(failed)}</dd>
        </div>
        <div>
          <dt>Articles nouveaux</dt>
          <dd>{r.newItems === undefined ? DASH : fr(r.newItems)}</dd>
        </div>
        <div>
          <dt>Durée</dt>
          <dd>{r.end !== null ? span(r.end - r.start) : DASH}</dd>
        </div>
      </dl>
      <Cascade
        label="Cascade du dernier passage"
        max={seen ?? 0}
        rows={[
          { op: " ", label: "Sources interrogées", v: seen },
          { op: "−", label: "Sans réponse (délai, erreur)", v: failed, cls: failed ? "gap" : undefined },
          { op: "=", label: "Sources qui ont répondu", v: ok, cls: "total" },
          { op: "→", label: "Articles nouveaux écrits", v: r.newItems ?? null, cls: "sub" },
        ]}
      />
      <p className="s2-note">
        {r.status === "error" && (
          <>
            <b className="s2-err">Passage en erreur :</b> {r.error ?? "sans détail"}.{" "}
          </>
        )}
        {r.stepErrors?.length ? (
          <>
            <b className="s2-amber">Passage partiel :</b> {r.stepErrors.map((s) => `l’étape « ${s.step} »`).join(" et ")} échoue ; les articles sont bien écrits.{" "}
          </>
        ) : null}
        {r.failed?.length ? (
          <>
            Sans réponse : {r.failed.map((f) => `${f.name} (${lc(f.message || "sans détail")})`).join(", ")}
            {failed && failed > r.failed.length ? ` et ${plural(failed - r.failed.length, "autre", "autres")}` : ""}.{" "}
          </>
        ) : null}
        {late ? <b className="s2-amber">Partie à {hm(r.start)}, après l’heure prévue de :{SCHEDULE.collect}.</b> : `Partie à l’heure prévue, :${SCHEDULE.collect}.`}
      </p>
    </Acct>
  );
}

/* ---------- Bilan des 24 heures ---------- */
type Tally = { due: number; missed: number; waiting: number; done: number; partial: number; late: number; errors: number; articles: number };
function tally(m: Model): Tally {
  const runs = (m.data.runs ?? []).filter((r) => r.kind === "collect");
  const t: Tally = { due: 0, missed: 0, waiting: 0, done: 0, partial: 0, late: 0, errors: 0, articles: 0 };
  for (const h of m.hours) {
    const e = h.start + SCHEDULE.collect * MIN;
    if (h.col === "none" && e + 8 * MIN > m.now) continue;
    t.due++;
    if (h.col === "miss") t.missed++;
    else if (h.col === "late" || h.col === "none") t.waiting++;
    else if (h.col === "err") t.errors++;
    else {
      t.done++;
      const inS = runs.filter((r) => r.start >= e - 9 * MIN && r.start < e + 21 * MIN && r.status !== "running" && r.status !== "error");
      if (inS.some((r) => r.status === "partial")) t.partial++;
      if (h.col === "sec") t.late++;
    }
    t.articles += h.n;
  }
  return t;
}

function Day({ m, t }: { m: Model; t: Tally }) {
  if (!m.known) {
    return (
      <Acct id="s2-jour" icon={<ICollect size={18} />} title="Bilan des 24 heures">
        <p className="s2-note">Les passages n’ont pas pu être lus pour l’instant.</p>
      </Acct>
    );
  }
  const gap = t.missed + t.errors;
  return (
    <Acct id="s2-jour" icon={<ICollect size={18} />} title="Bilan des 24 heures" refText={`collecte des flux, chaque heure à :${SCHEDULE.collect}`}>
      <Cascade
        label="Collectes des 24 dernières heures"
        max={t.due}
        rows={[
          { op: " ", label: "Collectes prévues", v: t.due },
          { op: "−", label: "Manquées, sans aucun passage", v: t.missed, cls: t.missed ? "gap" : undefined },
          { op: "−", label: "En erreur", v: t.errors, cls: t.errors ? "gap" : undefined },
          ...(t.waiting ? [{ op: "−", label: "En cours ou en retard", v: t.waiting } as CLine] : []),
          { op: "=", label: "Collectes passées", v: t.done, cls: "total" },
          { op: "→", label: "dont partielles", v: t.partial, cls: "sub" },
          { op: "→", label: "dont parties en retard (après :50)", v: t.late, cls: "sub" },
        ]}
      />
      <p className="s2-note">
        <b>{plural(t.articles, "article nouveau", "articles nouveaux")}</b> écrits en 24 heures.{" "}
        {gap ? (
          <>
            Le registre ne boucle pas : <b className={t.errors && !t.missed ? "s2-err" : "s2-amber"}>{plural(gap, "heure", "heures")} sans collecte réussie</b>. Rien n’est perdu, les flux gardent leurs articles jusqu’au passage suivant.
          </>
        ) : (
          "Chaque heure a eu sa collecte : le registre boucle."
        )}
      </p>
    </Acct>
  );
}

/* ---------- Registre des passages ---------- */
type RegRow = { h: HourState; e: number; col: StatutRun | null; x: StatutRun | null; tri: StatutRun[]; state: "ok" | "warn" | "miss" | "err" | "run" };
function rows(m: Model): RegRow[] {
  const runs = m.data.runs ?? [];
  const out: RegRow[] = [];
  for (const h of m.hours) {
    const e = h.start + SCHEDULE.collect * MIN;
    if (h.col === "none" && e + 8 * MIN > m.now) continue;
    const inS = runs.filter((r) => r.kind === "collect" && r.start >= e - 9 * MIN && r.start < e + 21 * MIN);
    const col = inS.filter((r) => r.status !== "error").pop() ?? inS[inS.length - 1] ?? null;
    const x = runs.filter((r) => r.kind === "collect_x" && r.start >= h.start + 30 * MIN && r.start < h.start + 90 * MIN).pop() ?? null;
    const tri = runs.filter((r) => r.kind === "notation" && r.start >= h.start + 30 * MIN && r.start < h.start + 90 * MIN);
    let state: RegRow["state"] = "ok";
    if (h.col === "miss") state = "miss";
    else if (h.col === "err") state = "err";
    else if (h.col === "late" || h.col === "none") state = "run";
    else if (col && (col.status === "partial" || isLate(col))) state = "warn";
    out.push({ h, e, col, x, tri, state });
  }
  return out.reverse();
}

function flag(r: RegRow): string {
  const c = r.col;
  if (r.state === "miss") return "Aucun passage enregistré pour ce créneau.";
  if (r.state === "run") return c ? "Passage en cours, compte rendu à la fin." : "Compte rendu attendu.";
  if (!c) return "";
  if (c.status === "error") return `En erreur : ${c.error ?? "sans détail"}.`;
  const bits: string[] = [];
  if (isLate(c)) bits.push(`partie à ${hm(c.start)}, en retard`);
  if (c.stepErrors?.length) bits.push(`étape ${c.stepErrors.map((s) => `« ${s.step} »`).join(", ")} en échec`);
  if (!bits.length && c.status === "partial") bits.push("partielle");
  if (!bits.length) bits.push(c.failedCount ? plural(c.failedCount, "source sans réponse", "sources sans réponse") : "toutes les sources ont répondu");
  const s = bits.join(", ");
  return s.charAt(0).toUpperCase() + s.slice(1) + ".";
}

const STATE_WORD = { ok: "réussie", warn: "partielle", miss: "absente", err: "en erreur", run: "en cours" };

function Registre({ m }: { m: Model }) {
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [mountedAt] = useState(m.data.generatedAt);
  const list = m.known ? rows(m) : [];
  const toggle = (k: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  return (
    <Acct id="s2-reg" icon={<IconClock size={18} />} title="Registre des passages, 24 h" refText="le plus récent en haut, touche une ligne pour le détail">
      {!m.known ? (
        <p className="s2-note">Le registre n’a pas pu être lu pour l’instant.</p>
      ) : (
        <div className="s2-reg">
          <div className="s2-reghdr" aria-hidden="true">
            <span>Heure</span>
            <span>Statut</span>
            <span>Sources</span>
            <span>Sans rép.</span>
            <span>Articles</span>
            <span>Posts X</span>
            <span>Remarque</span>
          </div>
          <ul className="s2-reglist">
            {list.map((r) => {
              const c = r.col;
              const id = `s2-rd-${r.e}`;
              const isOpen = open.has(r.e);
              const fresh = !!c && c.start > mountedAt;
              return (
                <li key={r.e} className={`s2-rrow ${r.state}${fresh ? " fresh" : ""}`}>
                  <button type="button" aria-expanded={isOpen} aria-controls={id} onClick={() => toggle(r.e)}>
                    <span className="t num">{c ? hm(c.start) : hm(r.e)}</span>
                    <span className="lbl">{STATE_WORD[r.state]}</span>
                    <span className="c num">{c?.seen !== undefined ? fr(c.seen) : DASH}</span>
                    <span className="c num">{c?.failedCount !== undefined ? fr(c.failedCount) : DASH}</span>
                    <span className="w num">
                      {c?.newItems !== undefined ? fr(c.newItems) : DASH}
                      <span className="sr"> articles</span>
                    </span>
                    <span className="c num">{r.x?.newItems !== undefined ? fr(r.x.newItems) : DASH}</span>
                    <span className="flag">
                      <span className="sr">{STATE_WORD[r.state]}. </span>
                      {flag(r)}
                    </span>
                    <span className="chev" aria-hidden="true">
                      <IconChevron size={14} />
                    </span>
                  </button>
                  <div className="s2-rdetail" id={id} hidden={!isOpen}>
                    {c ? (
                      <dl>
                        <div><dt>Début</dt><dd>{hm(c.start)}</dd></div>
                        <div><dt>Fin</dt><dd>{c.end !== null ? hm(c.end) : DASH}</dd></div>
                        <div><dt>Durée</dt><dd>{c.end !== null ? span(c.end - c.start) : DASH}</dd></div>
                        <div><dt>Sources lues</dt><dd>{c.seen !== undefined ? fr(c.seen) : DASH}</dd></div>
                        <div><dt>Sans réponse</dt><dd>{c.failedCount !== undefined ? fr(c.failedCount) : DASH}</dd></div>
                        <div><dt>Articles nouveaux</dt><dd>{c.newItems !== undefined ? fr(c.newItems) : DASH}</dd></div>
                        {r.x && (
                          <>
                            <div><dt>X, passage de</dt><dd>{hm(r.x.start)}</dd></div>
                            <div><dt>X, comptes revus</dt><dd>{r.x.seen !== undefined ? fr(r.x.seen) : DASH}</dd></div>
                            <div><dt>X, reportés</dt><dd>{r.x.deferred !== undefined ? fr(r.x.deferred) : DASH}</dd></div>
                          </>
                        )}
                        {r.tri.map((n) => (
                          <div key={n.id}><dt>Tri IA de {hm(n.start)}</dt><dd>{n.status === "error" ? "interrompu" : `${plural(n.scored ?? 0, "news notée", "news notées")}${typeof n.cost === "number" ? `, ${fr(n.cost, 2)} $` : ""}`}</dd></div>
                        ))}
                      </dl>
                    ) : (
                      <p>
                        Aucun compte rendu de collecte entre {hm(r.e - 9 * MIN)} et {hm(r.e + 21 * MIN)}. Les articles de cette heure seront lus au passage suivant.
                      </p>
                    )}
                    {c?.failed?.length ? <p>Sans réponse : {c.failed.map((f) => `${f.name} (${lc(f.message || "sans détail")})`).join(", ")}{(c.failedCount ?? 0) > c.failed.length ? `, et ${plural((c.failedCount ?? 0) - c.failed.length, "autre", "autres")}` : ""}.</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
          <ul className="s2-legend">
            <li><i className="ok" />Réussie</li>
            <li><i className="warn" />Partielle ou partie en retard</li>
            <li><i className="miss" />Absente ou en erreur</li>
            <li><i className="fresh" />Arrivée depuis l’ouverture de la page</li>
          </ul>
        </div>
      )}
    </Acct>
  );
}

/* ---------- Comptes en T ---------- */
function XAccount({ m }: { m: Model }) {
  const x = m.lastX;
  if (!m.known || !x || x.seen === undefined) {
    return (
      <Acct id="s2-x" icon={<IX size={18} />} title="Compte X" refText={x ? `passage de ${hm(x.start)}` : undefined}>
        <p className="s2-note">{!m.known ? "Les passages n’ont pas pu être lus pour l’instant." : x ? "Le détail par compte de ce passage n’a pas pu être lu." : "Aucun passage X enregistré en 48 heures."}</p>
      </Acct>
    );
  }
  const seen = x.seen ?? 0, def = x.deferred ?? 0, paused = x.paused ?? 0, failed = x.failedCount ?? 0;
  const read = Math.max(0, seen - def - paused - failed);
  return (
    <Acct id="s2-x" icon={<IX size={18} />} title="Compte X" refText={`passage de ${hm(x.start)}${x.end !== null ? ` · ${span(x.end - x.start)}` : ""}`}>
      <TAccount
        left={{
          title: "Entrées",
          rows: [
            { k: "Comptes au programme", v: fr(seen) },
            ...(x.followed !== undefined ? [{ k: "Comptes suivis", v: fr(x.followed) }] : []),
            { k: "Posts nouveaux vus", v: x.newItems !== undefined ? fr(x.newItems) : DASH },
          ],
        }}
        right={{
          title: "Sorties",
          rows: [
            { k: "Comptes lus", v: fr(read) },
            { k: "Reportés faute de temps", v: fr(def), tone: def ? "warn" : undefined },
            { k: "En pause", v: fr(paused), tone: paused ? "err" : undefined },
            { k: "En erreur", v: fr(failed), tone: failed ? "err" : undefined },
          ],
        }}
      />
      <p className="s2-note">
        Les comptes au programme se retrouvent tous en sortie : lus, reportés, en pause ou en erreur. Un post X n’est jamais compté comme un article.{" "}
        {x.xPause ? <b className="s2-err">{x.xPause} : se connecter sur x.com pour débloquer.</b> : def ? <b className="s2-amber">{plural(def, "compte reporté", "comptes reportés")} au passage suivant, faute de temps.</b> : null}
      </p>
    </Acct>
  );
}

function TriAccount({ m }: { m: Model }) {
  const runs = m.data.runs ?? [];
  const since = m.now - 24 * HOUR;
  const col = runs.filter((r) => r.kind === "collect" && r.start > since && r.status !== "running");
  const xs = runs.filter((r) => r.kind === "collect_x" && r.start > since && r.status !== "running");
  const tri = runs.filter((r) => r.kind === "notation" && r.start > since && r.status !== "running");
  const readN = m.known && m.data.reads.notations;
  const sum = (a: StatutRun[], f: (r: StatutRun) => number | undefined) => (a.some((r) => f(r) !== undefined) ? a.reduce((s, r) => s + (f(r) ?? 0), 0) : null);
  const arts = m.known ? sum(col, (r) => r.newItems) : null;
  const posts = m.known ? sum(xs, (r) => r.newItems) : null;
  const scored = readN ? sum(tri, (r) => r.scored) : null;
  const merged = readN ? sum(tri, (r) => r.merged) : null;
  const q = m.queue;
  return (
    <Acct id="s2-tri" icon={<IQueue size={18} />} title="Compte de tri" refText={`24 h · tri toutes les ${NOTATION_EVERY} h, prochain à ${hm(m.next.notation)}`}>
      <TAccount
        left={{
          title: "Entrées",
          rows: [
            { k: "Articles nouveaux collectés", v: arts === null ? DASH : fr(arts) },
            { k: "Posts X nouveaux", v: posts === null ? DASH : fr(posts) },
          ],
        }}
        right={{
          title: "Sorties",
          rows: [
            { k: "News notées", v: scored === null ? DASH : fr(scored) },
            { k: "Doublons regroupés", v: merged === null ? DASH : fr(merged) },
            { k: "Solde en file, news en attente", v: q === null ? DASH : fr(q), tone: q !== null && q > QUEUE_HIGH ? "warn" : undefined },
          ],
        }}
      />
      <p className="s2-note">
        Ce compte ne boucle pas, et c’est normal : plusieurs articles et posts forment souvent une seule news. {readN ? `${plural(tri.length, "passage de tri", "passages de tri")} en 24 heures` : "Passages de tri illisibles pour l’instant"}
        {m.cost24 !== null ? `, pour ${fr(m.cost24, 2)} $ de coût IA.` : "."}
      </p>
    </Acct>
  );
}

function SourcesAccount({ m }: { m: Model }) {
  const s = m.sources;
  const known = s.known && s.active !== null;
  const c = m.lastCollect;
  const x = m.lastX;
  return (
    <Acct id="s2-src" icon={<ISources size={18} />} title="Sources en défaut" refText="flux et comptes X">
      <TAccount
        left={{
          title: known ? `Flux · ${fr(s.active!)} actifs` : "Flux",
          rows: [
            { k: "En erreur", v: known ? fr(s.failingCount) : DASH, tone: known && s.failingCount ? (s.failing.some((f) => f.consecutive >= 3) ? "err" : "warn") : undefined },
            { k: "Sans réponse au dernier passage", v: c?.failedCount !== undefined ? fr(c.failedCount) : DASH },
          ],
        }}
        right={{
          title: "X · dernier passage",
          rows: [
            { k: "Reportés faute de temps", v: x?.deferred !== undefined ? fr(x.deferred) : DASH, tone: x?.deferred ? "warn" : undefined },
            { k: "En pause", v: x ? fr(x.paused ?? 0) : DASH, tone: x?.paused ? "err" : undefined },
          ],
        }}
      />
      {!known ? (
        <p className="s2-note">L’état des sources n’a pas pu être lu pour l’instant.</p>
      ) : s.failingCount ? (
        <ul className="s2-errs">
          {s.failing.slice(0, 4).map((f) => (
            <li key={f.name + f.kind} className={f.consecutive >= 3 ? "err" : ""}>
              <b>{f.name}</b> : {f.error ? `« ${f.error} »` : "erreur sans détail"}, {f.consecutive > 1 ? `${fr(f.consecutive)} échecs d’affilée` : "1 échec"}.
            </li>
          ))}
          {s.failingCount > 4 && <li>Et {plural(s.failingCount - 4, "autre source", "autres sources")} en erreur.</li>}
        </ul>
      ) : (
        <p className="s2-note">Toutes les sources actives ont répondu à leur dernière lecture.</p>
      )}
    </Acct>
  );
}

function BaseAccount({ m }: { m: Model }) {
  const mb = m.data.dbSizeMb;
  const a = m.data.archive;
  const pct = mb !== null ? (mb / DB_LIMIT_MB) * 100 : 0;
  return (
    <Acct id="s2-base" icon={<IBase size={18} />} title="Bilan de la base" refText={mb !== null ? `${fr(mb, 1)} Mo sur ${DB_LIMIT_MB} · ${fr(pct)} %` : "taille inconnue"}>
      {mb !== null && (
        <div className="s2-bar" role="img" aria-label={`${fr(mb, 1)} Mo utilisés sur ${DB_LIMIT_MB} Mo, alerte à ${DB_WARN_MB} Mo.`}>
          <i className={mb > DB_WARN_MB ? "warn" : ""} style={{ width: `${Math.min(100, pct).toFixed(2)}%` }} />
          <span style={{ left: `${(DB_WARN_MB / DB_LIMIT_MB) * 100}%` }} />
        </div>
      )}
      <p className="s2-note">
        {mb === null ? "La taille de la base n’a pas pu être lue pour l’instant. " : mb > DB_WARN_MB ? <b className="s2-amber">Au-delà du seuil d’alerte de {DB_WARN_MB} Mo. </b> : `Encore ${fr(DB_WARN_MB - mb)} Mo avant le seuil d’alerte de ${DB_WARN_MB} Mo. `}
        {!a ? "État de l’archive froide inconnu." : a.lastDay ? `Archive froide : dernier jour sorti de la base, le ${dayFr(a.lastDay)}${a.bytes !== null ? ` (${fr(a.bytes / 1_000_000, 1)} Mo)` : ""}.` : "Archive froide : aucun jour archivé pour l’instant ; elle sortira les news de plus de 30 jours."}
      </p>
    </Acct>
  );
}

function Calendar({ m }: { m: Model }) {
  const c = m.lastCollect, x = m.lastX, e = m.lastEmbed, n = m.lastNotation;
  const a = m.data.archive;
  const rejected = !!a && a.attemptRejected && a.attemptAt !== null && (a.verifiedAt === null || a.attemptAt > a.verifiedAt);
  const items: { at: string; text: string; tone?: "warn" | "err" | "future" }[] = [
    { at: `:${SCHEDULE.collect}`, text: `Collecte des flux, chaque heure${c ? ` ; la dernière ${statusWord(c)}${c.stepErrors?.length ? `, ${c.stepErrors.map((s) => `« ${s.step} »`).join(", ")} en échec` : ""}` : ""}`, tone: c?.status === "error" ? "err" : c?.status === "partial" ? "warn" : undefined },
    { at: `:${SCHEDULE.x}`, text: `Collecte X, juste après${x?.deferred ? ` ; ${plural(x.deferred, "compte reporté", "comptes reportés")}` : x?.xPause ? " ; lecture en pause" : ""}`, tone: x?.xPause ? "err" : x?.deferred ? "warn" : undefined },
    { at: "puis", text: `Empreintes, si besoin${e?.done !== undefined ? ` ; ${plural(e.done, "news traitée", "news traitées")} au dernier passage` : ""}`, tone: e?.status === "error" ? "err" : undefined },
    { at: hm(m.next.notation), text: `Tri IA, toutes les ${NOTATION_EVERY} heures${n ? ` ; le dernier à ${hm(n.start)}` : ""}`, tone: n?.status === "error" ? "err" : undefined },
    { at: "nuit", text: `Archive froide${!a ? ", état inconnu" : rejected ? `, archive du ${dayFr(a.attemptDay)} écartée` : a.lastDay ? `, dernier jour ${dayFr(a.lastDay)}` : ", rien à archiver pour l’instant"}`, tone: rejected ? "warn" : !a?.lastDay ? "future" : undefined },
  ];
  return (
    <Acct id="s2-cal" icon={<IconClock size={18} />} title="Calendrier des écritures" refText="heures de Dubaï">
      <ul className="s2-sched">
        {items.map((i) => (
          <li key={i.text} className={i.tone ?? ""}>
            <b className="num">{i.at}</b>
            <span>{i.text}.</span>
          </li>
        ))}
      </ul>
    </Acct>
  );
}

/* ---------- Page ---------- */
function Headline({ m, t }: { m: Model; t: Tally }) {
  if (!m.known) return <>Registre illisible pour l’instant.</>;
  const gap = t.missed + t.errors;
  return (
    <>
      Tout ce qui entre est compté. Sur 24&nbsp;h, {plural(t.articles, "article nouveau", "articles nouveaux")}
      {gap ? (
        <>
          {" "}et <span className={t.missed ? "s2-amber" : "s2-err"}>{plural(gap, "heure sans collecte", "heures sans collecte")}</span>.
        </>
      ) : t.partial ? (
        <>
          , dont <span className="s2-amber">{plural(t.partial, "passage partiel", "passages partiels")}</span>.
        </>
      ) : (
        <>, sans écart.</>
      )}
    </>
  );
}

export function Style2({ model }: { model: Model }) {
  const t = tally(model);
  return (
    <div className="s2">
      <div className="s2-head">
        <span className="s2-eyebrow">Registre de la veille · relevé du {dateTime(model.now)}</span>
        <h2>
          <Headline m={model} t={t} />
        </h2>
        <p>
          Chaque passage est un lot : sources lues, sans réponse, articles écrits. Le registre boucle quand chaque heure a sa collecte ; sinon l’écart est en ambre.
        </p>
        <p className="s2-verdict" data-level={model.level}>
          <span className="s2-dot" aria-hidden="true" />
          <span>
            <b>{model.title}</b> <SegText segs={model.detail} />
          </span>
        </p>
      </div>
      {model.incidents.length > 0 && (
        <div className="s2-pins">
          <Pins model={model} />
        </div>
      )}
      <Reserves list={model.reserves} />
      <div className="s2-grid">
        <div className="s2-col">
          <Bilan m={model} />
          <Day m={model} t={t} />
          <Registre m={model} />
        </div>
        <div className="s2-col">
          <XAccount m={model} />
          <TriAccount m={model} />
          <SourcesAccount m={model} />
          <BaseAccount m={model} />
          <Calendar m={model} />
        </div>
      </div>
    </div>
  );
}
