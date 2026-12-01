"use client";
/**
 * Vues « site vivant » (maquettes V12, V13, V19, V20, V23 du 01/12), partie navigateur. Les données arrivent
 * toutes prêtes de ViewsVivant.tsx (aucun texte d'origine en écriture non latine). Styles : vivant.css,
 * classes préfixées v12-, v13-, v19-, v20-, v23- et vv- (communes).
 */
import "./vivant.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LangFlag } from "./Flags";
import {
  IconCheck,
  IconChevron,
  IconClock,
  IconEmpty,
  IconError,
  IconInteresting,
  IconNotForMe,
  IconUndo,
  IconVChevronLeft,
  IconVChevronRight,
  IconVDone,
  IconVFullscreen,
  IconVHalf,
  IconVLock,
  IconVOpen,
  IconVPause,
  IconVPlay,
  IconVSkip,
  IconVSun,
} from "./Icons";
import { restore, useVote } from "@/lib/vote-store";
import type { BancRow, Edition, Inconnue, InconnueStatus, Poster, UneData, VItem } from "@/lib/vivant";

const TZ = "Asia/Dubai";
const H = 3600_000;
const hm = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const hOnly = (ms: number) => `${Number(new Date(ms).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit" }).slice(0, 2))} h`;
const dayLong = (ms: number) => new Date(ms).toLocaleDateString("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const dayShort = (ms: number) => new Date(ms).toLocaleDateString("fr-FR", { timeZone: TZ, day: "numeric", month: "short" });
const plural = (n: number, w: string, ws = `${w}s`) => `${n} ${n > 1 ? ws : w}`;
function ago(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} jours`;
}
const prefersReduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Une touche tapée dans un champ, ou pendant qu'une carte est ouverte par-dessus la vue, ne compte pas */
const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t?.closest?.("input, textarea, select, [contenteditable='true']") || !!document.querySelector("dialog[open]");
};

function Src({ it, time = true }: { it: VItem; time?: boolean }) {
  return (
    <>
      {it.lang && <LangFlag lang={it.lang} />}
      {it.source && <span className="vv-src">{it.source}</span>}
      {time && <span>{hm(it.at)}</span>}
    </>
  );
}

// ======================================================================== V12 La Une

function UneArticle({ it, kind, no, priority }: { it: VItem; kind: "lead" | "std"; no: number; priority?: number }) {
  return (
    <article className={`v12-art v12-${kind}`}>
      <div className="v12-art-in">
        <span className="v12-no" aria-hidden="true">
          {no}
        </span>
        {it.themeName && <p className="v12-kick">{it.themeName}</p>}
        <h2>
          <a href={it.href} data-peek={it.id}>
            {it.title}
          </a>
        </h2>
        <p className="vv-meta">
          <Src it={it} />
          {it.sources > 1 && <span>{plural(it.sources, "source")}</span>}
          {priority != null && (
            <span className="vv-score">
              priorité <b>{priority}</b>
            </span>
          )}
        </p>
        {it.summary && <p className="v12-deck">{it.summary}</p>}
        {it.why && <p className="v12-body">{it.why}</p>}
      </div>
    </article>
  );
}

/** Ce qui a bougé dans le haut de la page depuis l'édition précédente */
function UneDiff({ ed, prev, items }: { ed: Edition; prev: Edition | undefined; items: Record<number, VItem> }) {
  if (!prev) return null;
  const top = ed.ids.slice(0, 7);
  const ptop = prev.ids.slice(0, 7);
  const rows: { key: number; mv: string; inn: boolean }[] = [];
  top.forEach((id, r) => {
    const o = prev.ids.indexOf(id);
    if (o === -1) rows.push({ key: id, mv: "entre", inn: true });
    else if (o > 6) rows.push({ key: id, mv: `${o + 1} → ${r + 1}`, inn: true });
    else if (o !== r) rows.push({ key: id, mv: `${o + 1} → ${r + 1}`, inn: false });
  });
  const out = ptop.filter((id) => !top.includes(id));
  return (
    <div className="v12-diff">
      <h3 className="vv-cap">Depuis l&apos;édition de {hOnly(prev.at)}</h3>
      {!rows.length && !out.length ? (
        <p className="vv-meta">Même hiérarchie qu&apos;à l&apos;édition précédente.</p>
      ) : (
        <ul>
          {rows.slice(0, 5).map((r) => (
            <li key={r.key}>
              <span className={`v12-mv ${r.inn ? "in" : ""}`}>{r.mv}</span>
              <span>{items[r.key]?.title}</span>
            </li>
          ))}
          {out.slice(0, 2).map((id) => (
            <li key={`o${id}`}>
              <span className="v12-mv">sort</span>
              <span className="v12-out">{items[id]?.title ?? "News retirée depuis"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LaUne({ data }: { data: UneData }) {
  const eds = data.editions.filter((e) => e.ids.length);
  const lastI = eds.length - 1;
  const [cur, setCur] = useState(lastI);
  const [turn, setTurn] = useState(0);
  const rail = useRef<HTMLDivElement>(null);
  const ed = eds[cur];
  const last = cur === lastI;
  const show = (i: number) => {
    setCur(i);
    setTurn((t) => t + 1);
  };
  // L'édition choisie reste visible dans la frise (la dernière au chargement)
  useEffect(() => {
    const r = rail.current;
    if (!r) return;
    // Dernière édition : la frise montre aussi l'édition en préparation, au bout
    if (cur === lastI) r.scrollLeft = r.scrollWidth;
    else {
      const b = r.querySelector<HTMLElement>(`[data-ed="${cur}"]`);
      if (b && (b.offsetLeft < r.scrollLeft || b.offsetLeft + b.offsetWidth > r.scrollLeft + r.clientWidth)) r.scrollLeft = b.offsetLeft - 8;
    }
  }, [cur, lastI]);
  const onRailKey = (e: React.KeyboardEvent) => {
    const j = { ArrowRight: cur + 1, ArrowLeft: cur - 1, Home: 0, End: lastI }[e.key];
    if (j == null) return;
    e.preventDefault();
    const k = Math.max(0, Math.min(lastI, j));
    show(k);
    rail.current?.querySelector<HTMLElement>(`[data-ed="${k}"]`)?.focus();
  };
  const N = ed.ids.map((id) => data.items[id]).filter(Boolean);
  const [lead, s1, s2, ...rest] = N;
  const row = rest.slice(0, 4);
  const bref = rest.slice(4);
  const p = (it: VItem) => ed.priority[it.id];
  return (
    <section className="v12" aria-label="La Une">
      <header className="v12-mast">
        <p className="v12-kicker">Pulse Vision · veille IA personnelle</p>
        <p className="v12-title" aria-hidden="true">
          La Une <em>de l&apos;heure</em>
        </p>
        <div className="v12-dl">
          <span>
            <b>Édition de {hOnly(ed.at)}</b>
          </span>
          <span>{dayLong(ed.at)}</span>
          <span>bouclée à {hm(ed.at)}</span>
          <span>{plural(N.length, "news retenue", "news retenues")}</span>
        </div>
      </header>
      <div className="v12-rail" ref={rail} role="toolbar" aria-label="Éditions" onKeyDown={onRailKey}>
        {eds.map((e, i) => (
          <button key={e.at} type="button" className="v12-ed" data-ed={i} aria-current={i === cur ? "true" : undefined} tabIndex={i === cur ? 0 : -1} onClick={() => show(i)}>
            <b>{hOnly(e.at)}</b>
            <small>
              {i === lastI ? "dernière" : "archive"} · {e.ids.length} news
            </small>
          </button>
        ))}
        <span className={`v12-ed v12-prep-chip ${data.arrivalsTotal ? "chg" : ""}`}>
          <b>{hOnly(eds[lastI].at + H)}</b>
          <small>en préparation · {plural(data.arrivalsTotal, "arrivée")}</small>
        </span>
      </div>
      <p className={`v12-frozen ${last ? "" : "old"}`}>
        <IconVLock size={15} />
        {last
          ? "Édition figée : rien ne bouge avant le prochain bouclage, à la prochaine collecte. Les arrivées vont dans l'édition en préparation."
          : "Archive rouverte avec sa hiérarchie d'origine : la page est telle qu'elle était au bouclage."}
      </p>
      <div key={turn} className={`v12-page ${turn ? "turn" : ""}`}>
        {lead && (
          <div className="v12-cell v12-leadcell first">
            <UneArticle it={lead} kind="lead" no={1} priority={p(lead)} />
            <UneDiff ed={ed} prev={eds[cur - 1]} items={data.items} />
          </div>
        )}
        <div className="v12-som">
          <h3>Sommaire</h3>
          {s1 && (
            <div className="v12-cell v12-side s1">
              <UneArticle it={s1} kind="std" no={2} priority={p(s1)} />
            </div>
          )}
          {s2 && (
            <div className="v12-cell v12-side">
              <UneArticle it={s2} kind="std" no={3} priority={p(s2)} />
            </div>
          )}
          {row.length > 0 && (
            <div className="v12-row">
              {row.map((it, j) => (
                <div key={it.id} className={`v12-cell ${j === 0 ? "first" : ""}`}>
                  <UneArticle it={it} kind="std" no={j + 4} priority={p(it)} />
                </div>
              ))}
            </div>
          )}
        </div>
        {bref.length > 0 && (
          <section className="v12-bref" aria-labelledby="v12-bref-h">
            <h3 id="v12-bref-h">En bref</h3>
            <ol>
              {bref.map((it) => (
                <li key={it.id}>
                  <span className="v12-t">{hm(it.at)}</span>
                  <a href={it.href} data-peek={it.id}>
                    {it.lang && <LangFlag lang={it.lang} className="mr-1.5 align-[-2px]" />}
                    {it.title}
                  </a>
                </li>
              ))}
            </ol>
          </section>
        )}
        {last && data.arrivalsTotal > 0 && (
          <div className="v12-prep" id="v12-prep">
            <b className="v12-prep-h">
              <IconClock size={15} /> Pour l&apos;édition suivante
            </b>
            <span>
              {plural(data.arrivalsTotal, "arrivée")} depuis le bouclage
              {data.pending ? ` ; ${data.pending} ${data.pending > 1 ? "attendent" : "attend"} encore leur note` : ""}.
            </span>
            {data.arrivals.length > 0 && (
              <ul>
                {data.arrivals.map((it) => (
                  <li key={it.id}>
                    {it.lang && <LangFlag lang={it.lang} />}
                    <a href={it.href} data-peek={it.id}>
                      {it.title}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// ======================================================================== V13 Une à la fois

type Decision = "plus" | "moins" | "passe";
const DEC: Record<Decision, { label: string; past: string }> = {
  plus: { label: "Plus comme ça", past: "Plus" },
  moins: { label: "Moins comme ça", past: "Moins" },
  passe: { label: "Passer", past: "Passée" },
};
const MAG_LABEL = { majeure: "Majeure", notable: "Notable", mineure: "Mineure" } as const;

/** Garde l'état d'avis d'une news du lot en mémoire toute la séance (sinon vote-store l'oublie quand sa carte disparaît) */
function VoteKeeper({ id }: { id: number }) {
  useVote(id, null);
  return null;
}

/** Une news votée de la séance : garde son état d'avis en mémoire (pour Annuler) et montre si l'envoi a échoué */
function PileItem({ it, d, last }: { it: VItem; d: Decision; last: boolean }) {
  const v = useVote(it.id, null);
  const ok = d === "passe" || (d === "plus" ? v.verdict === 1 : v.verdict === -1);
  return (
    <li className={last ? "last" : ""}>
      <a href={it.href} data-peek={it.id}>
        {it.title}
      </a>
      {v.error ? (
        <span className="v13-err" role="alert">
          <IconError size={13} /> Vote non enregistré.
          <button type="button" className="v13-retry" onClick={() => restore(it.id, { verdict: d === "plus" ? 1 : -1, reason: null })}>
            Réessayer
          </button>
        </span>
      ) : d !== "passe" && v.pending ? (
        <span className="v13-state">envoi…</span>
      ) : d !== "passe" && ok ? (
        <span className="v13-state">
          <IconCheck size={13} /> enregistré
        </span>
      ) : null}
    </li>
  );
}

function VoteCard({ it, n, total, onSwipe }: { it: VItem; n: number; total: number; onSwipe: (d: Decision) => void }) {
  // Enregistre la news dans vote-store (sans quoi restore() ne saurait pas l'envoyer)
  useVote(it.id, null);
  const ref = useRef<HTMLElement>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const [dx, setDx] = useState(0);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("a, button")) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    ref.current?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current || start.current.id !== e.pointerId) return;
    setDx(e.clientX - start.current.x);
  };
  const onUp = (e: React.PointerEvent) => {
    if (!start.current) return;
    const d = e.clientX - start.current.x;
    start.current = null;
    setDx(0);
    if (Math.abs(d) > 110) onSwipe(d > 0 ? "plus" : "moins");
  };
  const hint = dx > 40 ? "plus" : dx < -40 ? "moins" : null;
  return (
    <article
      ref={ref}
      className="v13-card"
      tabIndex={0}
      aria-label={`News ${n} sur ${total} : ${it.title}`}
      aria-describedby="v13-keys"
      style={dx ? { transform: `translateX(${dx}px) rotate(${dx / 40}deg)`, transition: "none" } : undefined}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => {
        start.current = null;
        setDx(0);
      }}
    >
      <span className={`v13-hint r ${hint === "plus" ? "on" : ""}`} aria-hidden="true">
        Plus
      </span>
      <span className={`v13-hint l ${hint === "moins" ? "on" : ""}`} aria-hidden="true">
        Moins
      </span>
      <div className="v13-kick">
        {it.themeName && <span className="v13-th">{it.themeName}</span>}
        <Src it={it} />
      </div>
      <h2>{it.title}</h2>
      {it.summary && <p className="v13-s">{it.summary}</p>}
      <p className="v13-why">
        <b>Pourquoi elle est là :</b> priorité {it.priority}
        {it.m ? `, ampleur ${MAG_LABEL[it.m].toLowerCase()}` : ""}, {plural(it.sources, "source")}
        {it.why ? `. ${it.why}` : "."}
      </p>
      <div className="v13-foot">
        <span className="vv-score">
          poids <b>{it.score}</b>/100
        </span>
        <a className="vv-lnk" href={it.href} data-peek={it.id}>
          Ouvrir la carte <kbd className="vv-kbd">O</kbd>
        </a>
      </div>
    </article>
  );
}

export function UneALaFois({ lot, before, scope }: { lot: VItem[]; before: { plus: number; moins: number } | null; scope: string }) {
  const router = useRouter();
  const [idx, setIdx] = useState(0);
  const [hist, setHist] = useState<{ id: number; d: Decision }[]>([]);
  const busy = useRef(false);
  const stack = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(lot.map((it) => [it.id, it])), [lot]);
  const cur = lot[idx];

  const decide = useCallback(
    (d: Decision) => {
      if (busy.current || !cur) return;
      busy.current = true;
      // Le vote part tout de suite (action setFeedbackState, comme les boutons Plus / Moins comme ça)
      if (d === "plus") restore(cur.id, { verdict: 1, reason: null });
      if (d === "moins") restore(cur.id, { verdict: -1, reason: null });
      const commit = () => {
        setHist((h) => [...h, { id: cur.id, d }]);
        setIdx((i) => i + 1);
        busy.current = false;
      };
      const card = stack.current?.querySelector<HTMLElement>(".v13-card");
      if (!card || prefersReduced() || !card.animate) return commit();
      const x = d === "plus" ? 520 : d === "moins" ? -520 : 0;
      const y = d === "passe" ? 380 : -20;
      const r = d === "plus" ? 12 : d === "moins" ? -12 : 0;
      const a = card.animate([{ transform: card.style.transform || "none", opacity: 1 }, { transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(.85)`, opacity: 0 }], {
        duration: 320,
        easing: "cubic-bezier(.5,0,.3,1)",
        fill: "forwards",
      });
      a.finished.then(commit, commit);
    },
    [cur],
  );

  const undo = useCallback(() => {
    if (busy.current) return;
    const lastH = hist[hist.length - 1];
    if (!lastH) return;
    if (lastH.d !== "passe") restore(lastH.id, { verdict: null, reason: null });
    setHist((h) => h.slice(0, -1));
    setIdx((i) => Math.max(0, i - 1));
  }, [hist]);

  // La carte suivante prend le focus, pour enchaîner au clavier
  useEffect(() => {
    if (idx > 0 || hist.length) stack.current?.querySelector<HTMLElement>(".v13-card, .v13-done button")?.focus({ preventScroll: true });
  }, [idx, hist.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const k = e.key.toLowerCase();
      const map: Record<string, Decision> = { "+": "plus", i: "plus", arrowright: "plus", "-": "moins", p: "moins", arrowleft: "moins", s: "passe", arrowdown: "passe" };
      if (map[k] && !e.repeat) {
        e.preventDefault();
        decide(map[k]);
      } else if (k === "z" || k === "backspace") {
        e.preventDefault();
        undo();
      } else if ((k === "o" || (k === "enter" && (e.target as HTMLElement).classList?.contains("v13-card"))) && cur) {
        e.preventDefault();
        stack.current?.querySelector<HTMLAnchorElement>(".v13-card a[data-peek]")?.click();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [decide, undo, cur]);

  const count = { plus: 0, moins: 0, passe: 0 };
  for (const h of hist) count[h.d]++;
  const lastH = hist[hist.length - 1];
  const pile = (d: Decision) => hist.filter((h) => h.d === d);
  // Appelée comme une fonction (pas un composant) : les lignes gardent leur état d'avis d'un rendu à l'autre
  const renderPile = (d: Decision) => {
    const list = pile(d);
    return (
      <div className="v13-pile">
        <div className="v13-pile-hd">
          {d === "plus" ? <IconInteresting size={17} /> : d === "moins" ? <IconNotForMe size={17} /> : <IconVSkip size={17} />}
          <b>{d === "plus" ? "Plus comme ça" : d === "moins" ? "Moins comme ça" : "Passées"}</b>
          <span className={`v13-n ${lastH?.d === d ? "chg" : ""}`}>{list.length}</span>
        </div>
        {list.length ? (
          <ul>
            {[...list].reverse().map((h) => (
              <PileItem key={h.id} it={byId.get(h.id)!} d={d} last={lastH?.id === h.id} />
            ))}
          </ul>
        ) : (
          <p className="v13-e">{d === "plus" ? "Le tri en montrera davantage." : d === "moins" ? "Le tri en montrera moins." : "Sans vote : elles reviennent au prochain lot."}</p>
        )}
      </div>
    );
  };

  return (
    <section className="v13" aria-label="Une à la fois">
      {lot.map((it) => (
        <VoteKeeper key={it.id} id={it.id} />
      ))}
      <div className="v13-mid">
        <div className="v13-top">
          <p className="v13-lot">
            Lot de <b>{lot.length}</b> news pas encore jugées, {scope} · <b>{Math.min(idx + 1, lot.length)}</b> sur {lot.length}
          </p>
          {before && (
            <p className="v13-before">
              Avant cette séance, sur 24 h : {before.plus} plus · {before.moins} moins
            </p>
          )}
        </div>
        <div className="v13-mini" aria-label="Compteurs de la séance">
          <span>
            <b className={lastH?.d === "plus" ? "chg" : ""}>{count.plus}</b>plus
          </span>
          <span>
            <b className={lastH?.d === "moins" ? "chg" : ""}>{count.moins}</b>moins
          </span>
          <span>
            <b className={lastH?.d === "passe" ? "chg" : ""}>{count.passe}</b>passées
          </span>
        </div>
        <div className="v13-prog" aria-hidden="true">
          {lot.map((it, i) => (
            <i key={it.id} className={i < idx ? "done" : i === idx ? "cur" : ""} />
          ))}
        </div>
        <div className="v13-stack" ref={stack}>
          {cur ? (
            <>
              {lot[idx + 2] && <div className="v13-ghost g2" aria-hidden="true" />}
              {lot[idx + 1] && <div className="v13-ghost" aria-hidden="true" />}
              <VoteCard key={cur.id} it={cur} n={idx + 1} total={lot.length} onSwipe={decide} />
            </>
          ) : (
            <div className="v13-done">
              <p className="vv-cap">Pile vide</p>
              <h2>Lot terminé.</h2>
              <div className="v13-sum">
                <div>
                  <b>{count.plus}</b>
                  <span>plus comme ça</span>
                </div>
                <div>
                  <b>{count.moins}</b>
                  <span>moins comme ça</span>
                </div>
                <div>
                  <b>{count.passe}</b>
                  <span>passées</span>
                </div>
              </div>
              <p>Les votes sont enregistrés comme ceux des boutons des cartes : le prochain tri en tient compte. Les news passées reviennent dans le lot suivant.</p>
              <div className="v13-done-acts">
                <button type="button" className="vv-btn on" onClick={() => router.refresh()}>
                  <IconEmpty size={16} />
                  Charger un nouveau lot
                </button>
                <button type="button" className="vv-btn" onClick={undo}>
                  <IconUndo size={16} />
                  Annuler la dernière
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="v13-acts" role="group" aria-label="Ton avis sur cette news">
          <button type="button" className="v13-act" disabled={!cur} onClick={() => decide("moins")} aria-keyshortcuts="- p ArrowLeft">
            <IconNotForMe size={18} />
            <span>Moins comme ça</span>
            <kbd className="vv-kbd">←</kbd>
          </button>
          <button type="button" className="v13-act" disabled={!cur} onClick={() => decide("passe")} aria-keyshortcuts="s ArrowDown">
            <IconVSkip size={18} />
            <span>Passer</span>
            <kbd className="vv-kbd">↓</kbd>
          </button>
          <button type="button" className="v13-act main" disabled={!cur} onClick={() => decide("plus")} aria-keyshortcuts="+ i ArrowRight">
            <IconInteresting size={18} />
            <span>Plus comme ça</span>
            <kbd className="vv-kbd">→</kbd>
          </button>
        </div>
        <p className="v13-undo" aria-live="polite">
          {lastH ? (
            <>
              <span>
                {DEC[lastH.d].past} : {byId.get(lastH.id)!.title.slice(0, 64)}
                {byId.get(lastH.id)!.title.length > 64 ? "…" : ""}
              </span>
              <button type="button" className="vv-btn sm" onClick={undo}>
                <IconUndo size={15} />
                Annuler <kbd className="vv-kbd v13-keys">Z</kbd>
              </button>
            </>
          ) : null}
        </p>
        <p className="v13-keys v13-keyline" id="v13-keys">
          Clavier : <kbd className="vv-kbd">→</kbd> ou <kbd className="vv-kbd">+</kbd> plus · <kbd className="vv-kbd">←</kbd> ou <kbd className="vv-kbd">-</kbd> moins · <kbd className="vv-kbd">↓</kbd> passer ·{" "}
          <kbd className="vv-kbd">Z</kbd> annuler · <kbd className="vv-kbd">O</kbd> ouvrir. Au doigt : balaie la carte à droite ou à gauche.
        </p>
      </div>
      <aside className="v13-side" aria-label="Votes de la séance">
        {renderPile("plus")}
        {renderPile("moins")}
        {renderPile("passe")}
      </aside>
    </section>
  );
}

// ======================================================================== V19 Bureau des inconnues

const ST: Record<InconnueStatus, string> = { ouverte: "Pas encore de réponse", partielle: "Réponse partielle", repondue: "Répondue" };
const StIcon = ({ s, size = 18 }: { s: InconnueStatus; size?: number }) => (s === "repondue" ? <IconVDone size={size} /> : s === "partielle" ? <IconVHalf size={size} /> : <IconVOpen size={size} />);
const VISIT_KEY = "pv-inconnues-visite";

function Answer({ q, moved, now }: { q: Inconnue; moved: boolean; now: number }) {
  const [latest, ...older] = q.hits;
  return (
    <div className="v19-ans-in">
      <div className="v19-ans-h">
        <span className={`v19-status ${q.status === "repondue" ? "done" : ""} ${moved ? "chg" : ""}`}>
          <StIcon s={q.status} size={15} />
          {ST[q.status]}
        </span>
        <h2>{q.text}</h2>
      </div>
      {q.waiting > 0 && (
        <div className="v19-cand">
          <span>
            <IconEmpty size={16} /> <b>{plural(q.waiting, "news en attente", "news en attente")}</b> du prochain tri
          </span>
          <span>Présélectionnées par le sens ; le tri dira si elles font avancer la réponse.</span>
        </div>
      )}
      <div className={`v19-reply ${moved ? "chg" : ""}`}>
        <div className="v19-when">
          <IconClock size={14} />
          {q.progressAt ? `Réponse du ${dayShort(q.progressAt)} à ${hm(q.progressAt)} · ${ago(now - q.progressAt)}` : "Aucune news n'a encore fait avancer la question"}
          {moved && <span className="vv-new">A bougé depuis ta visite</span>}
        </div>
        <p>{q.summary ?? "Pas encore de réponse : la question attend une news qui l'éclaire."}</p>
      </div>
      <div className="v19-two">
        {latest ? (
          <figure className="v19-proof">
            <h3 className="vv-cap">Dernier apport</h3>
            <blockquote>{latest.contribution}</blockquote>
            <figcaption className="vv-meta">
              <span>{dayShort(latest.at)}</span>
              {latest.title &&
                (latest.href ? (
                  <a className="vv-lnk" href={latest.href} data-peek={latest.id}>
                    {latest.title}
                  </a>
                ) : (
                  <span>{latest.title}</span>
                ))}
            </figcaption>
          </figure>
        ) : (
          <div className="v19-proof">
            <h3 className="vv-cap">Dernier apport</h3>
            <p className="vv-meta">Aucun pour l&apos;instant.</p>
          </div>
        )}
        <div className={`v19-miss ${q.open ? "" : "got"}`}>
          <h3 className="vv-cap">{q.open ? "Ce qui manque pour trancher" : q.status === "repondue" ? "Rien ne manque" : "Ce qui manque"}</h3>
          <p className="v19-fact">{q.open ?? (q.status === "repondue" ? "La question est tranchée." : "Pas encore précisé : il faut d'abord une première réponse.")}</p>
        </div>
      </div>
      {older.length > 0 && (
        <div className="v19-hist">
          <h3 className="vv-cap">Ce qui a fait avancer la réponse</h3>
          <ol>
            {older.map((h) => (
              <li key={h.id}>
                <b>{dayShort(h.at)}</b>
                {h.contribution}
                {h.title &&
                  (h.href ? (
                    <a className="vv-lnk v19-hl" href={h.href} data-peek={h.id}>
                      {h.title}
                    </a>
                  ) : (
                    <span className="v19-hl">{h.title}</span>
                  ))}
              </li>
            ))}
          </ol>
          {q.hitCount > q.hits.length && <p className="vv-meta">{q.hits.length} plus récents sur {q.hitCount}.</p>}
        </div>
      )}
    </div>
  );
}

export function Inconnues({ questions, now }: { questions: Inconnue[]; now: number }) {
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");
  const [sel, setSel] = useState(questions[0]?.id);
  const [visit, setVisit] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  // Dernière visite, retenue dans ce navigateur seulement : sert à marquer ce qui a bougé depuis
  useEffect(() => {
    let prev: number | null = null;
    try {
      const v = Number(window.localStorage.getItem(VISIT_KEY));
      prev = Number.isFinite(v) && v > 0 ? v : null;
      window.localStorage.setItem(VISIT_KEY, String(now));
    } catch {
      /* stockage indisponible : rien n'est marqué */
    }
    setVisit(prev);
  }, [now]);
  const moved = (q: Inconnue) => visit != null && q.progressAt != null && q.progressAt > visit;
  const rank = { partielle: 1, ouverte: 2, repondue: 3 };
  const shown = questions
    .filter((q) => filter === "all" || (filter === "done" ? q.status === "repondue" : q.status !== "repondue"))
    .sort((a, b) => Number(moved(b)) - Number(moved(a)) || rank[a.status] - rank[b.status] || (b.progressAt ?? 0) - (a.progressAt ?? 0));
  const cur = shown.find((q) => q.id === sel) ?? shown[0];
  const done = questions.filter((q) => q.status === "repondue").length;
  const nMoved = questions.filter(moved).length;
  const onKey = (e: React.KeyboardEvent) => {
    const d = { ArrowDown: 1, ArrowUp: -1, Home: -999, End: 999 }[e.key];
    if (!d || !cur) return;
    e.preventDefault();
    const i = shown.findIndex((q) => q.id === cur.id);
    const nx = shown[Math.max(0, Math.min(shown.length - 1, i + d))];
    setSel(nx.id);
    list.current?.querySelector<HTMLElement>(`[data-q="${nx.id}"]`)?.focus();
  };
  const meta = (q: Inconnue) => (
    <>
      {moved(q) ? <span className="chg">Réponse révisée {ago(now - (q.progressAt ?? now))}</span> : q.waiting > 0 ? <span className="chg">{q.waiting} en attente du tri</span> : null}
      <span>{q.progressAt ? `Réponse du ${dayShort(q.progressAt)}` : "Sans réponse"}</span>
      <span>{plural(q.hitCount, "apport")}</span>
      {q.open && <span className="v19-miss-l">Manque : {q.open}</span>}
    </>
  );
  return (
    <section className="v19" aria-label="Bureau des inconnues">
      <div className="v19-head">
        <p className="v19-sub">
          <b>{plural(questions.length, "question permanente", "questions permanentes")}</b>, {plural(done, "répondue")}.{" "}
          {visit == null ? "" : nMoved ? <b className="v19-moved">{nMoved} {nMoved > 1 ? "ont bougé" : "a bougé"} depuis ta visite.</b> : "Rien n'a bougé depuis ta visite."} Chaque réponse dit ce qui lui manque.{" "}
          <a className="vv-lnk" href="/questions">
            Gérer mes questions
          </a>
        </p>
        <div className="vv-seg" role="group" aria-label="Filtrer les questions">
          {(
            [
              ["all", "Toutes", questions.length],
              ["open", "À trancher", questions.length - done],
              ["done", "Répondues", done],
            ] as const
          ).map(([k, l, n]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {l} <span className="vv-n">{n}</span>
            </button>
          ))}
        </div>
      </div>
      {!shown.length ? (
        <p className="vv-empty">Aucune question dans ce filtre.</p>
      ) : (
        <>
          <div className="v19-grid">
            <ol className="v19-list" ref={list} role="listbox" aria-label="Questions permanentes" onKeyDown={onKey}>
              {shown.map((q) => (
                <li key={q.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    data-q={q.id}
                    aria-selected={q.id === cur?.id}
                    tabIndex={q.id === cur?.id ? 0 : -1}
                    className={`v19-q ${moved(q) || q.waiting > 0 ? "moved" : ""}`}
                    onClick={() => setSel(q.id)}
                  >
                    <span className={`v19-st ${q.status === "repondue" ? "done" : ""}`} aria-hidden="true">
                      <StIcon s={q.status} />
                    </span>
                    <span className="v19-qt">
                      {q.text}
                      <span className="sr-only">, {ST[q.status]}</span>
                    </span>
                    <span className="v19-qm">{meta(q)}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="v19-ans" aria-live="polite">
              {cur && <Answer key={cur.id} q={cur} moved={moved(cur)} now={now} />}
            </div>
          </div>
          <div className="v19-acc">
            {shown.map((q, i) => (
              <details key={q.id} name="inconnues" className={moved(q) || q.waiting > 0 ? "moved" : ""} open={i === 0}>
                <summary>
                  <span className={`v19-st ${q.status === "repondue" ? "done" : ""}`} aria-hidden="true">
                    <StIcon s={q.status} />
                  </span>
                  <span className="v19-qt">
                    {q.text}
                    <span className="sr-only">, {ST[q.status]}</span>
                  </span>
                  <IconChevron size={18} className="v19-chev" />
                  <span className="v19-qm">{meta(q)}</span>
                </summary>
                <Answer q={q} moved={moved(q)} now={now} />
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// ======================================================================== V20 Banc d'essai du tri

type WKey = "portee" | "consequence" | "reprise" | "pertinence" | "suivi" | "fraicheur";
type Weights = Record<WKey, number>;
const W0: Weights = { portee: 1, consequence: 1, reprise: 1, pertinence: 1, suivi: 1, fraicheur: 1 };
/** Parts de la note : la fraîcheur multiplie le tout, elle n'a pas de part à elle */
type PKey = "portee" | "consequence" | "reprise" | "pertinence" | "suivi" | "avis";
const PARTS: { k: PKey; l: string; col: string }[] = [
  { k: "portee", l: "Portée", col: "#8fb3e0" },
  { k: "consequence", l: "Conséquence", col: "#b4a2e0" },
  { k: "reprise", l: "Reprise", col: "#7cc4bb" },
  { k: "pertinence", l: "Pertinence", col: "#c3c9d4" },
  { k: "suivi", l: "Sujet suivi", col: "#df9aab" },
  { k: "avis", l: "Ton avis", col: "#9fd39a" },
];
const CRIT: { k: WKey; l: string; d: string; part?: PKey }[] = [
  { k: "portee", l: "Portée", d: "Jusqu'où l'annonce porte, notée par l'IA de 0 à 2", part: "portee" },
  { k: "consequence", l: "Conséquence", d: "Ce qu'elle change, notée par l'IA de 0 à 2", part: "consequence" },
  { k: "reprise", l: "Reprise", d: "Plancher du score Monde dès 5 rédactions indépendantes", part: "reprise" },
  { k: "pertinence", l: "Pertinence pour toi", d: "Note Toi donnée par l'IA (0 à 100)", part: "pertinence" },
  { k: "suivi", l: "Sujet suivi", d: "+15 sur la note Toi si la news touche un sujet suivi", part: "suivi" },
  { k: "fraicheur", l: "Fraîcheur", d: "Exposant de la fraîcheur (de 1 à 0,5 avec l'âge)" },
];
const dec = (n: number, d = 1) => n.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
type Scored = { id: number; s: number; rank: number; fresh: number; parts: Record<PKey, number> };

/**
 * La priorité du site (src/lib/priority.ts), chaque critère multiplié par son poids ; avec tous les poids à 1,
 * on retrouve exactement le classement enregistré.
 *   priorité = fraîcheur^f × (0,9 × max(Monde, Toi) + 0,1 × min(Monde, Toi))
 */
function scoreOf(r: BancRow, w: Weights, halfLife: number, now: number): Omit<Scored, "rank"> {
  const ai = 25 * (w.portee * (r.scope ?? 0) + w.consequence * (r.consequence ?? 0));
  const floor = r.editors >= 5 ? w.reprise * Math.min(100, 10 * (r.editors + 1)) : 0;
  let world = Math.max(ai, floor);
  const unconfirmed = r.editors <= 1 && r.pr != null && r.pr <= 2;
  if (unconfirmed) world = Math.min(world, 50 * Math.max(1, w.portee, w.consequence));
  const rel = w.pertinence * (r.relevance ?? 50);
  const fol = r.followed ? w.suivi * 15 : 0;
  const capMe = 100 * Math.max(1, w.pertinence, w.suivi);
  const me = r.verdict === 1 ? 100 : Math.min(capMe, rel + fol);
  const age = Math.max(0, (now - r.firstAt) / H);
  const fresh = (0.5 + 0.5 * 2 ** (-age / halfLife)) ** w.fraicheur;
  const [cw, cm] = world >= me ? [0.9, 0.1] : [0.1, 0.9];
  const s = fresh * (cw * world + cm * me);
  // Parts : le Monde se répartit entre portée et conséquence, ou vient de la reprise ; Toi entre pertinence et suivi
  const wPart = fresh * cw * world;
  const mPart = fresh * cm * me;
  const parts: Record<PKey, number> = { portee: 0, consequence: 0, reprise: 0, pertinence: 0, suivi: 0, avis: 0 };
  if (world > 0) {
    if (floor > ai) parts.reprise = wPart;
    else if (ai > 0) {
      parts.portee = (wPart * 25 * w.portee * (r.scope ?? 0)) / ai;
      parts.consequence = (wPart * 25 * w.consequence * (r.consequence ?? 0)) / ai;
    }
  }
  if (me > 0) {
    if (r.verdict === 1) parts.avis = mPart;
    else {
      parts.pertinence = (mPart * rel) / (rel + fol || 1);
      parts.suivi = (mPart * fol) / (rel + fol || 1);
    }
  }
  return { id: r.id, s, fresh, parts };
}
function rankAll(rows: BancRow[], w: Weights, halfLife: number, now: number): Map<number, Scored> {
  const list = rows.map((r) => scoreOf(r, w, halfLife, now)).sort((a, b) => b.s - a.s || b.id - a.id);
  return new Map(list.map((x, i) => [x.id, { ...x, rank: i }]));
}

export function BancTri({ rows, halfLife, now, scope }: { rows: BancRow[]; halfLife: number; now: number; scope: string }) {
  const [w, setW] = useState<Weights>(W0);
  const [sel, setSel] = useState(rows[Math.min(2, rows.length - 1)].id);
  const [show, setShow] = useState<"saved" | "trial">("trial");
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const saved = useMemo(() => rankAll(rows, W0, halfLife, now), [rows, halfLife, now]);
  const trial = useMemo(() => rankAll(rows, w, halfLife, now), [rows, w, halfLife, now]);
  const changed = CRIT.filter((c) => Math.abs(w[c.k] - 1) > 1e-9).map((c) => c.k);
  const chParts = new Set(CRIT.filter((c) => changed.includes(c.k) && c.part).map((c) => c.part!));
  const n = rows.length;
  const moved = rows.filter((r) => saved.get(r.id)!.rank !== trial.get(r.id)!.rank);
  const jump = rows.reduce<{ id: number; d: number } | null>((best, r) => {
    const d = saved.get(r.id)!.rank - trial.get(r.id)!.rank;
    return !best || Math.abs(d) > Math.abs(best.d) ? { id: r.id, d } : best;
  }, null);
  const TOP = 5;
  const enter = rows.filter((r) => trial.get(r.id)!.rank < TOP && saved.get(r.id)!.rank >= TOP).length;
  const lists = useRef<HTMLDivElement>(null);

  // Appelée comme une fonction : chaque ligne garde son élément, et glisse vers sa nouvelle place
  const row = (r: BancRow, list: "saved" | "trial") => {
    const sc = (list === "saved" ? saved : trial).get(r.id)!;
    const d = saved.get(r.id)!.rank - trial.get(r.id)!.rank;
    const tot = sc.s || 1;
    return (
      <button
        key={r.id}
        type="button"
        role="option"
        data-id={r.id}
        aria-selected={r.id === sel}
        tabIndex={r.id === sel ? 0 : -1}
        className="v20-row"
        style={{ transform: `translateY(calc(${sc.rank} * var(--v20-rh)))` }}
        onClick={() => setSel(r.id)}
        aria-label={`${sc.rank + 1}e, ${r.title}, note ${dec(sc.s)}${list === "trial" && d ? `, ${d > 0 ? "monte" : "descend"} de ${Math.abs(d)}` : ""}`}
      >
        <span className="v20-rk">{sc.rank + 1}</span>
        <span className="v20-tt">
          {r.lang && <LangFlag lang={r.lang} className="mr-1.5 align-[-2px]" />}
          {r.title}
        </span>
        <span className="v20-sc">{dec(sc.s)}</span>
        <span className="v20-stk" aria-hidden="true">
          {PARTS.map((p) => (
            <i key={p.k} style={{ width: `${(sc.parts[p.k] / tot) * 100}%`, background: list === "trial" && chParts.has(p.k) ? "var(--color-accent)" : p.col }} />
          ))}
        </span>
        {list === "trial" ? (
          <span className={`v20-dl ${d ? "mv" : ""}`}>{d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "="}</span>
        ) : (
          <span className="v20-dl">{plural(r.editors, "réd.", "réd.")}</span>
        )}
      </button>
    );
  };
  const onListKey = (e: React.KeyboardEvent, list: "saved" | "trial") => {
    const d = { ArrowDown: 1, ArrowUp: -1, Home: -999, End: 999 }[e.key];
    if (!d) return;
    e.preventDefault();
    const m = list === "saved" ? saved : trial;
    const r = m.get(sel)!.rank;
    const target = [...m.values()].find((x) => x.rank === Math.max(0, Math.min(n - 1, r + d)))!;
    setSel(target.id);
    (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-id="${target.id}"]`)?.focus();
  };
  const s0 = saved.get(sel)!;
  const t0 = trial.get(sel)!;
  const cur = byId.get(sel)!;
  const dSel = s0.rank - t0.rank;
  const deltas = PARTS.map((p) => ({ p, dd: t0.parts[p.k] - s0.parts[p.k] })).sort((a, b) => Math.abs(b.dd) - Math.abs(a.dd));
  const passed = dSel > 0 ? rows.filter((r) => trial.get(r.id)!.rank > t0.rank && saved.get(r.id)!.rank < s0.rank) : dSel < 0 ? rows.filter((r) => trial.get(r.id)!.rank < t0.rank && saved.get(r.id)!.rank > s0.rank) : [];
  const mx = Math.max(...PARTS.map((p) => Math.max(s0.parts[p.k], t0.parts[p.k])), 0.01);

  return (
    <section className="v20" aria-label="Banc d'essai du tri">
      <p className="v20-sub">
        <b>Lot figé de {n} news</b> ({scope}, une par affaire), au moment de l&apos;ouverture. Bouge un poids : le classement d&apos;essai se recalcule dans ton navigateur. Rien n&apos;est enregistré, le site
        garde son réglage.
      </p>
      <div className="v20-grid">
        <aside className="v20-w" aria-label="Poids du tri">
          <h2>Poids de la priorité</h2>
          <p>
            La formule du site : fraîcheur × (0,9 × le plus fort de Monde et Toi + 0,1 × l&apos;autre). Chaque curseur multiplie un critère ; à 1, c&apos;est le réglage enregistré.
          </p>
          {CRIT.map((c) => {
            const on = changed.includes(c.k);
            return (
              <div key={c.k} className={`v20-wt ${on ? "chg" : ""}`}>
                <label htmlFor={`v20-${c.k}`}>
                  <span>
                    {c.part && <span className="v20-sw" style={{ background: PARTS.find((p) => p.k === c.part)!.col }} />}
                    {c.l}
                  </span>
                  <output htmlFor={`v20-${c.k}`}>× {dec(w[c.k])}</output>
                </label>
                <input
                  type="range"
                  id={`v20-${c.k}`}
                  min={0}
                  max={3}
                  step={0.1}
                  value={w[c.k]}
                  aria-describedby={`v20-${c.k}-d`}
                  style={{ "--p": `${(w[c.k] / 3) * 100}%` } as React.CSSProperties}
                  onChange={(e) => setW((x) => ({ ...x, [c.k]: Number(e.target.value) }))}
                />
                <span className="v20-was" id={`v20-${c.k}-d`}>
                  {on ? `Enregistré : × 1 → essai : × ${dec(w[c.k])}` : c.k === "fraicheur" ? `${c.d}, demi-vie ${dec(halfLife, 0)} h` : c.d}
                </span>
              </div>
            );
          })}
          <div className="v20-act">
            <button type="button" className="vv-btn" disabled={!changed.length} onClick={() => setW(W0)}>
              <IconUndo size={16} />
              Revenir au réglage du site
            </button>
            <span className={`v20-state ${changed.length ? "chg" : ""}`} aria-live="polite">
              {changed.length ? `${plural(changed.length, "poids modifié", "poids modifiés")} pour l'essai. Le site continue d'utiliser le réglage enregistré.` : "Réglage du site : tous les poids à 1."}
            </span>
          </div>
        </aside>
        <div className="v20-main">
          <div className="v20-harm">
            <div>
              <b>{moved.length}</b>
              <span>{moved.length > 1 ? "news changent de place" : "news change de place"}</span>
            </div>
            <div>
              <b>{jump && jump.d ? `${jump.d > 0 ? "+" : "−"}${Math.abs(jump.d)}` : "0"}</b>
              <span>plus grand saut{jump && jump.d ? ` : ${byId.get(jump.id)!.title.slice(0, 48)}${byId.get(jump.id)!.title.length > 48 ? "…" : ""}` : ""}</span>
            </div>
            <div>
              <b>{enter}</b>
              <span>
                {enter > 1 ? "nouvelles" : "nouvelle"} dans les {TOP} premières
              </span>
            </div>
          </div>
          <div className="vv-seg v20-tog" role="group" aria-label="Classement affiché">
            <button type="button" aria-pressed={show === "saved"} onClick={() => setShow("saved")}>
              Enregistré
            </button>
            <button type="button" aria-pressed={show === "trial"} onClick={() => setShow("trial")}>
              Essai
            </button>
          </div>
          <div className="v20-board">
            <div className="v20-cols" data-show={show} ref={lists}>
              <div className="v20-saved">
                <div className="v20-ch">
                  <h3>Classement enregistré</h3>
                  <span>utilisé par le site</span>
                </div>
                <div className="v20-list" role="listbox" aria-label="Classement enregistré" style={{ height: `calc(${n} * var(--v20-rh))` }} onKeyDown={(e) => onListKey(e, "saved")}>
                  {rows.map((r) => (
                    row(r, "saved")
                  ))}
                </div>
              </div>
              <div className="v20-slope-col" aria-hidden="true">
                <div className="v20-ch">&nbsp;</div>
                <svg className="v20-slope" viewBox={`0 0 72 ${n * 58}`} preserveAspectRatio="none" style={{ height: `calc(${n} * var(--v20-rh))` }}>
                  {rows.map((r) => {
                    const y1 = saved.get(r.id)!.rank * 58 + 29;
                    const y2 = trial.get(r.id)!.rank * 58 + 29;
                    return <path key={r.id} d={`M0 ${y1} C36 ${y1} 36 ${y2} 72 ${y2}`} className={`${y1 !== y2 ? "mv" : ""} ${r.id === sel ? "sel" : ""}`} />;
                  })}
                </svg>
              </div>
              <div className="v20-trial">
                <div className="v20-ch">
                  <h3>Classement d&apos;essai</h3>
                  <span>{moved.length ? plural(moved.length, "déplacement") : "identique"}</span>
                </div>
                <div className="v20-list" role="listbox" aria-label="Classement d'essai" style={{ height: `calc(${n} * var(--v20-rh))` }} onKeyDown={(e) => onListKey(e, "trial")}>
                  {rows.map((r) => (
                    row(r, "trial")
                  ))}
                </div>
              </div>
            </div>
            <p className="v20-legend" aria-hidden="true">
              {PARTS.map((p) => (
                <span key={p.k}>
                  <i style={{ background: p.col }} />
                  {p.l}
                </span>
              ))}
            </p>
          </div>
          <div className="v20-exp" aria-live="polite">
            <p className="vv-meta">
              {cur.lang && <LangFlag lang={cur.lang} />}
              <span>{hm(cur.firstAt)}</span>
              <span>{plural(cur.editors, "rédaction")}</span>
              <span>fraîcheur × {dec(t0.fresh, 2)}</span>
            </p>
            <h3>
              <a href={cur.href} data-peek={cur.id}>
                {cur.title}
              </a>
            </h3>
            <p className="v20-verdict">
              {!changed.length ? (
                "Aucun poids modifié : les deux classements sont identiques. Bouge un curseur pour voir l'effet."
              ) : dSel === 0 ? (
                <>
                  Reste <b>{t0.rank + 1}e</b> : sa note passe de {dec(s0.s)} à {dec(t0.s)}, comme celles de ses voisins.
                </>
              ) : (
                <>
                  <b>
                    {dSel > 0 ? "Monte" : "Descend"} de {plural(Math.abs(dSel), "place")}
                  </b>{" "}
                  ({s0.rank + 1}e → {t0.rank + 1}e).{" "}
                  {Math.abs(deltas[0].dd) < 0.05 ? (
                    "Sa note ne bouge pas : ce sont les autres qui changent."
                  ) : (
                    <>
                      Ce qui pèse le plus : <b>{deltas[0].p.l.toLowerCase()}</b>, {deltas[0].dd >= 0 ? "+" : "−"}
                      {dec(Math.abs(deltas[0].dd))} point{Math.abs(deltas[0].dd) >= 2 ? "s" : ""}.
                    </>
                  )}
                  {passed.length > 0 && ` ${dSel > 0 ? "Passe devant" : "Passe derrière"} ${plural(passed.length, "news", "news")}.`}
                </>
              )}
            </p>
            <table className="v20-tab">
              <thead>
                <tr>
                  <th scope="col">Part de la note</th>
                  <th scope="col">Enregistré</th>
                  <th scope="col">Essai</th>
                  <th scope="col">Écart</th>
                  <th scope="col" className="v20-bcol">
                    <span className="sr-only">Barre</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {PARTS.filter((p) => s0.parts[p.k] > 0.005 || t0.parts[p.k] > 0.005).map((p) => {
                  const a = s0.parts[p.k];
                  const b = t0.parts[p.k];
                  return (
                    <tr key={p.k} className={chParts.has(p.k) ? "chg" : ""}>
                      <th scope="row">{p.l}</th>
                      <td>{dec(a)}</td>
                      <td>{dec(b)}</td>
                      <td>
                        {b - a >= 0.05 ? "+" : b - a <= -0.05 ? "−" : ""}
                        {dec(Math.abs(b - a))}
                      </td>
                      <td className="v20-bcol">
                        <span className="v20-bar" style={{ width: `${(b / mx) * 100}%` }} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Priorité</th>
                  <td>{dec(s0.s)}</td>
                  <td>{dec(t0.s)}</td>
                  <td>
                    {t0.s - s0.s >= 0 ? "+" : "−"}
                    {dec(Math.abs(t0.s - s0.s))}
                  </td>
                  <td className="v20-bcol" />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

// ======================================================================== V23 Écran mural ambiant

const ROLE: Record<Poster["role"], string> = { majeure: "Fait majeur", signal: "Signal précoce", question: "Une question avance" };
const ROLE_SHORT: Record<Poster["role"], string> = { majeure: "Majeur", signal: "Signal", question: "Question" };
const DWELL = 20_000;

export function EcranAmbiant({ posters, now: now0, scope }: { posters: Poster[]; now: number; scope: string }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(now0);
  const [desk, setDesk] = useState(true);
  const [lock, setLock] = useState<"off" | "on" | "lost" | "refused">("off");
  const [canLock, setCanLock] = useState(false);
  const [canFs, setCanFs] = useState(false);
  const [fade, setFade] = useState(false);
  const root = useRef<HTMLElement>(null);
  const bar = useRef<HTMLElement>(null);
  const sentinel = useRef<WakeLockSentinel | null>(null);
  const wantLock = useRef(false);
  const L = posters.length;
  const go = useCallback(
    (k: number) => {
      const ni = ((k % L) + L) % L;
      if (prefersReduced()) return setI(ni);
      setFade(true);
      window.setTimeout(() => {
        setI(ni);
        setFade(false);
      }, 350);
    },
    [L],
  );

  // Capacités du navigateur et largeur : lues après le premier rendu (absentes côté serveur)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 861px)");
    const upd = () => setDesk(mq.matches);
    upd();
    mq.addEventListener("change", upd);
    setCanLock("wakeLock" in navigator);
    setCanFs(!!document.fullscreenEnabled);
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      mq.removeEventListener("change", upd);
      window.clearInterval(t);
    };
  }, []);

  // Rotation lente, sur grand écran seulement ; la barre de progression suit (par paliers si moins d'animation)
  const auto = desk && !paused && L > 1;
  useEffect(() => {
    if (!auto) {
      if (bar.current) bar.current.style.transform = "scaleX(0)";
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / DWELL);
      if (bar.current) bar.current.style.transform = `scaleX(${prefersReduced() ? Math.floor(k * 4) / 4 : k})`;
      if (k >= 1) go(i + 1);
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [auto, i, go]);

  const acquire = useCallback(async () => {
    try {
      const s = await navigator.wakeLock.request("screen");
      sentinel.current = s;
      setLock("on");
      s.addEventListener("release", () => {
        sentinel.current = null;
        setLock(wantLock.current ? "lost" : "off");
      });
    } catch {
      wantLock.current = false;
      setLock("refused");
    }
  }, []);
  // Le verrou tombe quand l'onglet est caché : il est repris au retour, si on l'avait demandé
  useEffect(() => {
    const onVis = () => {
      if (!document.hidden && wantLock.current && !sentinel.current) void acquire();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      wantLock.current = false;
      void sentinel.current?.release().catch(() => {});
    };
  }, [acquire]);
  const toggleLock = () => {
    if (wantLock.current) {
      wantLock.current = false;
      void sentinel.current?.release().catch(() => {});
      setLock("off");
    } else {
      wantLock.current = true;
      void acquire();
    }
  };
  const fs = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.current?.requestFullscreen();
    } catch {
      /* refusé par le navigateur : la page reste telle quelle */
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        go(i + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(i - 1);
      } else if (e.key === " " && !(e.target as HTMLElement).closest("button, a")) {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (e.key === "f" || e.key === "F") void fs();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [go, i, fs]);

  const sx = useRef<number | null>(null);
  const p = posters[i];
  const it = p.item;
  const score = it.score ?? 0;
  const lvl = score >= 80 ? 5 : score >= 65 ? 4 : score >= 50 ? 3 : score >= 35 ? 2 : 1;
  const lvlLabel = ["faible", "faible", "moyenne", "forte", "élevée", "très élevée"][lvl];
  const since = p.since ?? it.at;
  const age = Math.max(0, now - since);
  const isNew = age < H;
  const C = 2 * Math.PI * 31;
  const k = Math.max(0, Math.min(1, 1 - age / (24 * H)));
  const headline = p.question ? p.question.text : it.title;
  const body = p.role === "question" ? p.note : p.role === "signal" ? (p.note ? `${p.note} en a parlé avant toutes les rédactions. ${it.summary ?? ""}` : it.summary) : (it.why ?? it.summary);

  return (
    <section className="v23" ref={root} aria-roledescription="écran mural" aria-label={`Écran mural, ${scope}`}>
      <div className="v23-bar">
        <span className="v23-role">
          {ROLE[p.role]}
          <span className="v23-pos">
            {i + 1} / {L}
          </span>
        </span>
        <div className="v23-ctrl" role="group" aria-label="Commandes de l'écran">
          <button type="button" className="vv-btn sm" onClick={() => go(i - 1)} aria-label="Affiche précédente">
            <IconVChevronLeft size={16} />
            <span className="v23-desk">Précédente</span>
          </button>
          <button type="button" className="vv-btn sm v23-desk" aria-pressed={paused} onClick={() => setPaused((x) => !x)}>
            {paused ? <IconVPlay size={16} /> : <IconVPause size={16} />}
            {paused ? "Reprendre" : "Pause"}
          </button>
          <button type="button" className="vv-btn sm" onClick={() => go(i + 1)} aria-label="Affiche suivante">
            <span className="v23-desk">Suivante</span>
            <IconVChevronRight size={16} />
          </button>
          {canFs && (
            <button type="button" className="vv-btn sm v23-desk" onClick={() => void fs()} aria-keyshortcuts="f">
              <IconVFullscreen size={16} />
              Plein écran
            </button>
          )}
          <button type="button" className={`vv-btn sm ${lock === "on" ? "on" : ""}`} disabled={!canLock} aria-pressed={lock === "on"} onClick={toggleLock}>
            <IconVSun size={16} />
            {!canLock ? "Écran allumé : non pris en charge" : lock === "on" ? "Écran maintenu allumé" : "Garder l'écran allumé"}
          </button>
        </div>
      </div>
      <div
        className="v23-stage"
        onPointerDown={(e) => (sx.current = e.clientX)}
        onPointerUp={(e) => {
          if (sx.current == null) return;
          const dx = e.clientX - sx.current;
          sx.current = null;
          if (Math.abs(dx) > 50) go(i + (dx < 0 ? 1 : -1));
        }}
      >
        <div className={`v23-pst ${p.role === "signal" ? "signal" : ""} ${fade ? "out" : ""}`} aria-live="polite">
          {isNew && <span className="vv-new v23-newb">Nouveau · {hm(since)}</span>}
          {p.question && <p className="v23-q">Question suivie · {ST[p.question.status].toLowerCase()}</p>}
          <h2>{headline}</h2>
          {body && <p className="v23-why">{body}</p>}
          {p.question && <p className="v23-via">D&apos;après : {it.title}</p>}
        </div>
        <div className="v23-gauges">
          {it.score != null && (
          <div className="v23-gauge">
            <span className="v23-k">Importance</span>
            <span className="v23-vv">
              {score}
              <small>/100</small>
            </span>
            <div className="v23-imp" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((x) => (
                <i key={x} className={x <= lvl ? "on" : ""} />
              ))}
            </div>
            <span className="v23-lv">
              {lvlLabel} · {plural(it.sources, "source")}
              {it.m ? ` · ${MAG_LABEL[it.m].toLowerCase()}` : ""}
            </span>
          </div>
          )}
          <div className="v23-gauge">
            <span className="v23-k">Fraîcheur</span>
            <div className={`v23-fresh ${isNew ? "new" : ""}`}>
              <svg viewBox="0 0 74 74" aria-hidden="true">
                <circle className="v23-ring-bg" cx="37" cy="37" r="31" />
                <circle className="v23-ring" cx="37" cy="37" r="31" strokeDasharray={C} strokeDashoffset={C * (1 - k)} />
              </svg>
              <div>
                <span className="v23-vv v23-age">{ago(age).replace("il y a ", "")}</span>
                <span className="v23-lv">{age < 3 * H ? "toute fraîche" : age < 12 * H ? "du jour" : age < 24 * H ? "d'hier" : "plus d'un jour"}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="v23-foot">
        <span>
          {it.lang && <LangFlag lang={it.lang} />}
          {it.source && <b>{it.source}</b>}
        </span>
        <span>
          <IconClock size={18} />
          {p.question ? "réponse révisée à" : "repérée à"} <b>{hm(since)}</b>
        </span>
        {it.priority != null && <span className="v23-sub">priorité {it.priority}</span>}
        <a className="vv-lnk v23-read" href={it.href} data-peek={it.id}>
          Lire la news
        </a>
      </div>
      <div className="v23-prog" aria-hidden="true">
        <i ref={bar} />
      </div>
      <div className="v23-queue" role="group" aria-label="File des affiches">
        {posters.map((x, j) => (
          <button key={`${x.role}-${x.item.id}`} type="button" aria-current={j === i ? "true" : undefined} className={now - (x.since ?? x.item.at) < H ? "new" : ""} onClick={() => go(j)}>
            <small>{ROLE_SHORT[x.role]}</small>
            <span>{x.question ? x.question.text : x.item.title}</span>
          </button>
        ))}
      </div>
      <div className="v23-dots" aria-hidden="true">
        {posters.map((x, j) => (
          <i key={`${x.role}-${x.item.id}`} className={`${j === i ? "on" : ""} ${now - (x.since ?? x.item.at) < H ? "new" : ""}`} />
        ))}
      </div>
      <p className={`v23-wl ${lock === "on" ? "on" : ""}`} role="status">
        {lock === "on"
          ? "L'écran reste allumé tant que cette page est visible."
          : lock === "lost"
            ? "Verrou relâché (onglet caché) : il sera repris au retour."
            : lock === "refused"
              ? "L'écran ne peut pas être maintenu allumé ici (refus du navigateur ou batterie faible). La rotation continue."
              : desk
                ? "Rotation toutes les 20 secondes. Flèches pour avancer, Espace pour la pause, F pour le plein écran."
                : "Balaie l'affiche ou utilise les flèches pour avancer."}
      </p>
    </section>
  );
}
