"use client";
/**
 * Quadrant : tri rapide des news du labo (choix d'Emmanuel le 1/12/2026, série « futur » 4).
 * Une carte à la fois, quatre directions : → Lire (pile de lecture), ← Passer, ↑ Plus tard (revient au prochain tri),
 * ↓ Moins comme ça (le même avis que le bouton de la carte). Glisser, cliquer une direction ou utiliser les flèches.
 * Les choix restent dans ce navigateur (localStorage), sauf « Moins comme ça » qui part comme un avis normal, et
 * « Lire », envoyé au suivi des goûts comme une carte ouverte (expand, mode quadrant=lire ; accord d'Emmanuel le 1/12).
 * La pile « À lire » est aussi affichée en haut du Fil du labo (PileALire).
 */
import "./quadrant.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Clock, ThumbsDown, Undo2, X } from "lucide-react";
import type { LaboNews } from "@/lib/labo";
import { restore, useVote, vote } from "@/lib/vote-store";
import { SW, Flag, ago, themeOf, type Ctx } from "./parts";
import { lifeOf } from "./signaux";
import { logEvent } from "@/components/Tracker";

export type Dir = "lire" | "passer" | "tard" | "moins";
/** t : titre retenu pour « Lire », affiché dans la pile du Fil du site sans recharger la news */
export type Choice = { d: Dir; at: number; t?: string };
const STORE = "pv_labo_tri";
/** Un choix « Passer » ou « Moins comme ça » est oublié après 4 jours (la news a quitté le labo depuis longtemps) */
const KEEP_MS = 4 * 24 * 3600_000;

export function readChoices(): Record<string, Choice> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Record<string, Choice>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => v && typeof v.at === "number" && now - v.at < KEEP_MS));
  } catch {
    return {};
  }
}
export function writeChoices(c: Record<string, Choice>) {
  try {
    localStorage.setItem(STORE, JSON.stringify(c));
  } catch {
    /* stockage indisponible : le tri marche pour cette visite */
  }
  // Hors du rendu en cours (writeChoices est aussi appelé dans un setState)
  setTimeout(() => window.dispatchEvent(new Event(STORE_EVENT)), 0);
}
export const STORE_EVENT = "pv-labo-tri";

/** Pile « À lire » du tri rapide, en haut du Fil du labo : un clic ouvre la news et la retire de la pile */
export function PileALire({ c }: { c: Ctx }) {
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  useEffect(() => {
    const sync = () => setChoices(readChoices());
    sync();
    window.addEventListener(STORE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(STORE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const byId = useMemo(() => new Map(c.d.news.map((n) => [n.id, n])), [c.d.news]);
  const pile = Object.entries(choices)
    .filter(([id, v]) => v.d === "lire" && byId.has(Number(id)))
    .sort((a, b) => b[1].at - a[1].at)
    .map(([id]) => byId.get(Number(id))!);
  if (!pile.length) return null;
  const done = (id: number) => writeChoices({ ...readChoices(), [id]: { d: "passer", at: Date.now() } });
  return (
    <section className="lb-qd-pile lb-pile" aria-label="À lire">
      <h4>
        <BookOpen size={14} strokeWidth={SW} aria-hidden="true" />À lire, depuis le tri rapide ({pile.length})
      </h4>
      <ul>
        {pile.slice(0, 6).map((n) => (
          <li key={n.id}>
            <button
              type="button"
              className="open"
              onClick={() => {
                done(n.id);
                c.open(n.id);
              }}
            >
              {n.title}
            </button>
            <button type="button" className="rm" onClick={() => done(n.id)} aria-label={`Retirer « ${n.title} » de la pile`}>
              <X size={13} strokeWidth={SW} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {pile.length > 6 && <small>+ {pile.length - 6} autres dans le tri rapide</small>}
    </section>
  );
}

const DIRS: { d: Dir; label: string; key: string; Icon: typeof ArrowUp; pos: "e" | "w" | "n" | "s" }[] = [
  { d: "lire", label: "Lire", key: "ArrowRight", Icon: BookOpen, pos: "e" },
  { d: "passer", label: "Passer", key: "ArrowLeft", Icon: X, pos: "w" },
  { d: "tard", label: "Plus tard", key: "ArrowUp", Icon: Clock, pos: "n" },
  { d: "moins", label: "Moins comme ça", key: "ArrowDown", Icon: ThumbsDown, pos: "s" },
];
const ARROW: Record<Dir, typeof ArrowUp> = { lire: ArrowRight, passer: ArrowLeft, tard: ArrowUp, moins: ArrowDown };
const SHIFT: Record<Dir, string> = { lire: "translate(60%, 0) rotate(8deg)", passer: "translate(-60%, 0) rotate(-8deg)", tard: "translate(0, -55%)", moins: "translate(0, 55%)" };

/** Garde l'avis d'une news connu pendant le tri (pour « Moins comme ça » et son annulation) */
function VoteKeeper({ n }: { n: LaboNews }) {
  useVote(n.id, n.verdict);
  return null;
}

/** remaining : total à trier quand toutes les news ne sont pas encore chargées (page Tri du site) */
export function Quadrant({ c, onClose, remaining, keepOrder = false }: { c: Ctx; onClose: () => void; remaining?: number; keepOrder?: boolean }) {
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [ready, setReady] = useState(false);
  const [history, setHistory] = useState<{ id: number; prev: Choice | undefined; verdict: number | null }[]>([]);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [leaving, setLeaving] = useState<Dir | null>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setChoices(readChoices());
    setReady(true);
    box.current?.focus();
  }, []);

  // File : news encore en vie, pas encore triées (« Plus tard » revient en fin de file), la plus récente d'abord
  const queue = useMemo(() => {
    // keepOrder : l'ordre donné (page Tri du site : par importance), sinon la plus récente d'abord
    const live = c.d.news.filter((n) => !lifeOf(n, c.d.now).expired);
    if (!keepOrder) live.sort((a, b) => b.firstAt - a.firstAt);
    const fresh = live.filter((n) => !choices[n.id]);
    const later = live.filter((n) => choices[n.id]?.d === "tard" && !history.some((h) => h.id === n.id));
    return [...fresh, ...later];
  }, [c.d.news, c.d.now, choices, history, keepOrder]);
  const byId = useMemo(() => new Map(c.d.news.map((n) => [n.id, n])), [c.d.news]);
  const pile = useMemo(
    () =>
      Object.entries(choices)
        .filter(([id, v]) => v.d === "lire" && byId.has(Number(id)))
        .sort((a, b) => b[1].at - a[1].at)
        .map(([id]) => byId.get(Number(id))!),
    [choices, byId],
  );
  const cur = ready ? (queue[0] ?? null) : null;
  // News passées en « Moins comme ça » pendant ce tri : leur avis reste suivi (annulation possible)
  const voted = useMemo(
    () =>
      history
        .filter((h) => choices[h.id]?.d === "moins")
        .map((h) => byId.get(h.id))
        .filter((n): n is LaboNews => !!n),
    [history, choices, byId],
  );

  const send = useCallback(
    (d: Dir) => {
      if (!cur || leaving) return;
      setLeaving(d);
      const n = cur;
      window.setTimeout(() => {
        setChoices((prev) => {
          const next = { ...prev, [n.id]: d === "lire" ? { d, at: Date.now(), t: n.title } : { d, at: Date.now() } };
          writeChoices(next);
          return next;
        });
        setHistory((h) => [...h, { id: n.id, prev: choices[n.id], verdict: n.verdict }]);
        if (d === "moins") vote(n.id, -1, { title: n.title });
        // « Lire » : un petit signal positif pour les goûts, comme une carte ouverte
        if (d === "lire") logEvent(n.id, "expand", "labo/tri", "quadrant=lire");
        // « Passer » : un léger « moins » pour la note de goût (migration 0070)
        if (d === "passer") logEvent(n.id, "skip", "labo/tri", "quadrant=passer");
        setLeaving(null);
        setDrag(null);
      }, 180);
    },
    [cur, leaving, choices],
  );

  const undo = useCallback(() => {
    const last = history[history.length - 1];
    if (!last || leaving) return;
    if (choices[last.id]?.d === "moins") restore(last.id, { verdict: last.verdict === 1 || last.verdict === -1 ? last.verdict : null, reason: null });
    setChoices((prev) => {
      const next = { ...prev };
      if (last.prev) next[last.id] = last.prev;
      else delete next[last.id];
      writeChoices(next);
      return next;
    });
    setHistory((h) => h.slice(0, -1));
  }, [history, choices, leaving]);

  const openNews = (id: number) => {
    onClose();
    c.open(id);
  };
  const dropFromPile = (id: number) =>
    setChoices((prev) => {
      const next = { ...prev, [id]: { d: "passer" as Dir, at: Date.now() } };
      writeChoices(next);
      return next;
    });

  // Page figée derrière le tri : ni la molette ni le geste ne la font défiler (retour d'Emmanuel le 1/12)
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Clavier : flèches, Retour arrière ou Ctrl+Z pour annuler, Échap pour fermer (avant les raccourcis du labo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = DIRS.find((x) => x.key === e.key);
      if (e.key === "Escape") onClose();
      else if (dir) send(dir.d);
      else if (e.key === "Backspace" || (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey))) undo();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [send, undo, onClose]);

  // Glisser : la direction dominante décide, au-delà de 90 px
  const hot: Dir | null = leaving ?? (drag ? dirOf(drag.x, drag.y, 40) : null);
  const onDown = (e: React.PointerEvent) => {
    if (!cur) return;
    start.current = { x: e.clientX, y: e.clientY, id: cur.id };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (start.current) setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y });
  };
  const onUp = () => {
    const d = drag ? dirOf(drag.x, drag.y, 90) : null;
    start.current = null;
    if (d) send(d);
    else setDrag(null);
  };

  const t = cur ? themeOf(c.d, cur.theme) : null;

  return (
    <div className="lb-qd-wrap" role="dialog" aria-modal="true" aria-label="Tri rapide">
      <div className="lb-scrim" onClick={onClose} aria-hidden="true" />
      <div className="lb-qd lb-glass" ref={box} tabIndex={-1}>
        <div className="lb-qd-top">
          <b>Tri rapide</b>
          <span>{cur ? `${Math.max(queue.length, remaining ?? 0)} à trier` : "Tout est trié"}</span>
          <button type="button" className="lb-btn sm ghost" onClick={undo} disabled={!history.length} title="Annuler le dernier choix (Retour arrière)">
            <Undo2 size={15} strokeWidth={SW} aria-hidden="true" />
            Annuler
          </button>
          <button type="button" className="lb-btn sm ghost" onClick={onClose} aria-label="Fermer le tri">
            <X size={16} strokeWidth={SW} aria-hidden="true" />
          </button>
        </div>

        {cur ? (
          <div className="lb-qd-zone">
            {DIRS.map(({ d, label, Icon, pos }) => {
              const A = ARROW[d];
              return (
                <button key={d} type="button" className={`lb-qd-lab ${pos}${hot === d ? " hot" : ""} ${d}`} onClick={() => send(d)}>
                  <Icon size={14} strokeWidth={SW} aria-hidden="true" />
                  {label}
                  <A size={12} strokeWidth={SW} aria-hidden="true" className="k" />
                </button>
              );
            })}
            <article
              key={cur.id}
              className={`lb-qd-card${drag ? " drag" : ""}`}
              style={{ transform: leaving ? SHIFT[leaving] : drag ? `translate(${drag.x}px, ${drag.y}px) rotate(${drag.x / 30}deg)` : undefined, opacity: leaving ? 0 : 1 }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              <small className="lb-qd-meta">
                <span className="lb-dot" style={{ background: t!.color }} aria-hidden="true" />
                {t!.name}
                <span className="lb-src">
                  <Flag n={cur} />
                  {cur.source ?? "Source"}
                  {cur.sources > 1 ? ` +${cur.sources - 1}` : ""}
                </span>
                <span>{ago(cur.firstAt, c.d.now)}</span>
              </small>
              <h3>{cur.title}</h3>
              {cur.summary && <p>{cur.summary}</p>}
            </article>
          </div>
        ) : (
          <div className="lb-qd-end">
            <p>{ready ? "Plus rien à trier pour l'instant. Les nouvelles news arriveront ici au prochain tri." : "Chargement…"}</p>
          </div>
        )}

        {pile.length > 0 && (
          <div className="lb-qd-pile">
            <h4>
              <BookOpen size={14} strokeWidth={SW} aria-hidden="true" />À lire ({pile.length})
            </h4>
            <ul>
              {pile.slice(0, 8).map((n) => (
                <li key={n.id}>
                  <button type="button" className="open" onClick={() => openNews(n.id)}>
                    {n.title}
                  </button>
                  <button type="button" className="rm" onClick={() => dropFromPile(n.id)} aria-label={`Retirer « ${n.title} » de la pile`}>
                    <X size={13} strokeWidth={SW} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {pile.length > 8 && <small>+ {pile.length - 8} autres</small>}
          </div>
        )}
        <p className="lb-qd-help">Glisse la carte, clique une direction ou utilise les flèches du clavier.</p>
      </div>
      {cur && <VoteKeeper key={cur.id} n={cur} />}
      {voted.map((n) => (
        <VoteKeeper key={`v${n.id}`} n={n} />
      ))}
    </div>
  );
}

function dirOf(x: number, y: number, min: number): Dir | null {
  if (Math.max(Math.abs(x), Math.abs(y)) < min) return null;
  if (Math.abs(x) >= Math.abs(y)) return x > 0 ? "lire" : "passer";
  return y < 0 ? "tard" : "moins";
}
