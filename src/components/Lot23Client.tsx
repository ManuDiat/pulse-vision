"use client";
/**
 * Composants client du lot 23 : reprise au paragraphe, requêtes en veille, à lire plus tard, édition pliée,
 * écran mural. Tout reste sur cet appareil (stockage du navigateur) ; si le navigateur refuse, l'état ne vaut que
 * pour la visite et la page le dit.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { matchAll, termsOf, wordsOf } from "@/lib/words";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const smallBtn = `inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-xs text-muted hover:border-accent/50 hover:text-fg disabled:opacity-40 ${focusRing}`;
const TZ = "Asia/Dubai";

/** Valeur gardée dans le stockage du navigateur ; `saved` faux si le navigateur refuse d'enregistrer */
function useStored<T>(key: string, check: (v: unknown) => T, empty: T) {
  const [value, setValue] = useState<T>(empty);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(true);
  const read = useCallback(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? check(JSON.parse(raw)) : empty;
    } catch {
      return null;
    }
  }, [key, check, empty]);
  useEffect(() => {
    const v = read();
    if (v === null) setSaved(false);
    else setValue(v);
    setReady(true);
    const on = (e: StorageEvent) => {
      if (e.key !== key && e.key !== null) return;
      const next = read();
      if (next !== null) setValue(next);
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [key, read]);
  /** Relit la copie enregistrée avant de la changer, pour ne pas écraser un autre onglet */
  const update = useCallback(
    (f: (cur: T) => T) => {
      const base = (saved && read()) || value;
      const next = f(base);
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
        setSaved(true);
      } catch {
        setSaved(false);
      }
    },
    [key, read, saved, value],
  );
  return { value, ready, saved, update };
}
const NotSaved = ({ saved }: { saved: boolean }) => (saved ? null : <p className="m-0 text-xs text-subtle">Ce navigateur refuse d&apos;enregistrer : tout sera oublié à la fin de la visite.</p>);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// ---------- Reprise au paragraphe ----------
type Spot = { p: number; words: string; at: number; title: string; href: string };
const SPOT_KEY = "pv-reprise";
const checkSpots = (v: unknown): Record<string, Spot> => {
  const out: Record<string, Spot> = {};
  if (!isObj(v)) return out;
  for (const [k, s] of Object.entries(v))
    if (/^\d{1,12}$/.test(k) && isObj(s) && typeof s.p === "number" && typeof s.at === "number" && typeof s.words === "string" && typeof s.title === "string" && typeof s.href === "string" && s.href.startsWith("/vues?"))
      out[k] = { p: s.p, at: s.at, words: s.words.slice(0, 120), title: s.title.slice(0, 300), href: s.href };
  return out;
};
const EMPTY_SPOTS: Record<string, Spot> = {};
/** Les lectures entamées, reprises au dernier paragraphe vu */
export function StartedReadings() {
  const { value, ready, saved, update } = useStored(SPOT_KEY, checkSpots, EMPTY_SPOTS);
  if (!ready) return null;
  const list = Object.entries(value).sort((a, b) => b[1].at - a[1].at);
  return (
    <section aria-labelledby="entamees" className="flex flex-col gap-2">
      <h2 id="entamees" className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
        Lectures entamées sur cet appareil ({list.length})
      </h2>
      <NotSaved saved={saved} />
      {!list.length ? (
        <p className="m-0 text-sm text-muted">Aucune pour l&apos;instant : ouvre un article ci-dessous et fais défiler ; l&apos;endroit où tu t&apos;arrêtes est retenu.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.slice(0, 12).map(([id, s]) => (
            <li key={id} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <Link href={`${s.href}#p-${s.p + 1}`} className={`flex min-w-0 flex-col gap-0.5 text-sm text-body hover:text-fg ${focusRing}`}>
                <span className="[overflow-wrap:anywhere]">{s.title}</span>
                <span className="text-xs text-subtle">
                  Paragraphe {s.p + 1} : « {s.words}… »
                </span>
              </Link>
              <button type="button" className={smallBtn} onClick={() => update((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id)))} aria-label={`Oublier la lecture : ${s.title}`}>
                Oublier
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
/** Texte suivi : le dernier paragraphe entré dans l'écran est retenu */
export function TrackedText({ id, title, href, paras }: { id: number; title: string; href: string; paras: string[] }) {
  const { update } = useStored(SPOT_KEY, checkSpots, EMPTY_SPOTS);
  const refs = useRef<(HTMLParagraphElement | null)[]>([]);
  const last = useRef(-1);
  const updateRef = useRef(update);
  useEffect(() => {
    updateRef.current = update;
  });
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = Number((e.target as HTMLElement).dataset.i);
          if (i <= last.current) continue;
          last.current = i;
          const words = paras[i].split(/\s+/).slice(0, 8).join(" ");
          updateRef.current((cur) => {
            const next: Record<string, Spot> = { ...cur, [String(id)]: { p: i, words, at: Date.now(), title, href } };
            // 40 lectures au plus : les plus anciennes sont oubliées
            const keep = Object.entries(next)
              .sort((a, b) => b[1].at - a[1].at)
              .slice(0, 40);
            return Object.fromEntries(keep);
          });
        }
      },
      { rootMargin: "0px 0px -40% 0px" },
    );
    refs.current.forEach((el) => el && obs.observe(el));
    return () => obs.disconnect();
  }, [id, title, href, paras]);
  return (
    <div className="flex flex-col gap-4 font-serif text-lg leading-relaxed text-body">
      {paras.map((p, i) => (
        <p
          key={i}
          id={`p-${i + 1}`}
          data-i={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className="m-0 scroll-mt-20"
        >
          {p}
        </p>
      ))}
    </div>
  );
}

// ---------- Requêtes en veille ----------
export type WatchItem = { id: number; title: string; at: number; href: string };
type Watch = { q: string; seen: number };
const WATCH_KEY = "pv-veilles";
const checkWatches = (v: unknown): Watch[] =>
  Array.isArray(v) ? v.filter((w): w is Watch => isObj(w) && typeof w.q === "string" && typeof w.seen === "number" && w.q.length <= 80).slice(0, 20) : [];
const EMPTY_WATCHES: Watch[] = [];
export function SavedSearches({ items, periodLabel }: { items: WatchItem[]; periodLabel: string }) {
  const { value, ready, saved, update } = useStored(WATCH_KEY, checkWatches, EMPTY_WATCHES);
  const [draft, setDraft] = useState("");
  const [msg, setMsg] = useState("");
  const index = useRef(items.map((it) => ({ it, ws: wordsOf(it.title) })));
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draft.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!termsOf(q).length) return setMsg("Tape au moins un mot de deux lettres.");
    if (value.some((w) => w.q.toLowerCase() === q.toLowerCase())) return setMsg(`« ${q} » est déjà en veille.`);
    update((cur) => [...cur, { q, seen: Date.now() }].slice(-20));
    setDraft("");
    setMsg(`« ${q} » est en veille : les prochains résultats apparaîtront ici.`);
  };
  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={add} className="flex flex-wrap items-center gap-2" role="search">
        <label htmlFor="veille-q" className="text-sm text-muted">
          Nouvelle veille
        </label>
        <input id="veille-q" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} className="min-h-10 w-56 rounded-lg border border-line-strong bg-card px-3 text-fg" />
        <button type="submit" className={smallBtn}>
          Mettre en veille
        </button>
      </form>
      <p role="status" aria-live="polite" className="m-0 min-h-4 text-xs text-subtle">
        {msg}
      </p>
      <NotSaved saved={saved} />
      {ready && !value.length && <p className="m-0 text-sm text-muted">Aucune veille : tape des mots (par exemple « agents navigateur ») et chaque visite montrera ce qui est arrivé depuis la précédente.</p>}
      {value.map((w) => {
        const terms = termsOf(w.q);
        const hits = index.current.filter((x) => matchAll(x.ws, terms)).map((x) => x.it);
        const fresh = hits.filter((it) => it.at > w.seen);
        return (
          <section key={w.q} aria-label={`Veille ${w.q}`} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 text-base font-semibold text-fg">« {w.q} »</h2>
              <span className="text-xs text-subtle">
                {fresh.length} nouvelle{fresh.length > 1 ? "s" : ""} depuis {new Date(w.seen).toLocaleString("fr-FR", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit" })} · {hits.length} en tout {periodLabel}
              </span>
            </div>
            {fresh.length > 0 && (
              <ul className="m-0 flex list-none flex-col p-0">
                {fresh.slice(0, 10).map((it) => (
                  <li key={it.id} className="border-b border-line py-1.5 last:border-b-0">
                    <Link href={it.href} className={`text-sm text-body [overflow-wrap:anywhere] hover:text-fg ${focusRing}`}>
                      {it.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={smallBtn} disabled={!fresh.length} onClick={() => update((cur) => cur.map((x) => (x.q === w.q ? { ...x, seen: Date.now() } : x)))}>
                Tout marquer comme vu
              </button>
              <button type="button" className={smallBtn} onClick={() => update((cur) => cur.filter((x) => x.q !== w.q))} aria-label={`Retirer la veille ${w.q}`}>
                Retirer
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------- À lire plus tard ----------
export type LaterItem = { id: number; title: string; href: string; minutes: number };
const LATER_KEY = "pv-plus-tard";
const checkLater = (v: unknown): LaterItem[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is LaterItem => isObj(x) && typeof x.id === "number" && typeof x.title === "string" && typeof x.href === "string" && x.href.startsWith("/vues?") && typeof x.minutes === "number")
        .slice(0, 60)
    : [];
const EMPTY_LATER: LaterItem[] = [];
export function LaterPile({ items }: { items: LaterItem[] }) {
  const { value, ready, saved, update } = useStored(LATER_KEY, checkLater, EMPTY_LATER);
  const [msg, setMsg] = useState("");
  const inPile = new Set(value.map((x) => x.id));
  const total = value.reduce((s, x) => s + x.minutes, 0);
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="pile" className="flex flex-col gap-2 rounded-xl border border-accent/30 bg-card p-4">
        <h2 id="pile" className="m-0 flex flex-wrap items-baseline justify-between gap-2 font-serif text-lg font-bold">
          Ta pile
          <span className="font-sans text-xs font-normal text-subtle">{ready ? `${value.length} news · environ ${total} min` : ""}</span>
        </h2>
        <NotSaved saved={saved} />
        <p role="status" aria-live="polite" className="m-0 min-h-4 text-xs text-subtle">
          {msg}
        </p>
        {ready && !value.length && <p className="m-0 text-sm text-muted">Vide. Mets des news de côté dans la liste ci-dessous.</p>}
        <ul className="m-0 flex list-none flex-col p-0">
          {value.map((x) => (
            <li key={x.id} className="flex items-start justify-between gap-3 border-b border-line py-2 last:border-b-0">
              <Link href={x.href} className={`min-w-0 text-sm text-body [overflow-wrap:anywhere] hover:text-fg ${focusRing}`}>
                {x.title} <span className="text-xs text-subtle">· {x.minutes} min</span>
              </Link>
              <button
                type="button"
                className={smallBtn}
                onClick={() => {
                  update((cur) => cur.filter((y) => y.id !== x.id));
                  setMsg(`Retirée de la pile : ${x.title}`);
                }}
                aria-label={`Retirer de la pile : ${x.title}`}
              >
                Lu
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="a-mettre" className="flex flex-col gap-2">
        <h2 id="a-mettre" className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
          Les plus importantes de la période
        </h2>
        <ul className="m-0 flex list-none flex-col p-0">
          {items.map((x) => (
            <li key={x.id} className="flex items-start justify-between gap-3 border-b border-line py-2 last:border-b-0">
              <Link href={x.href} className={`min-w-0 text-sm text-body [overflow-wrap:anywhere] hover:text-fg ${focusRing}`}>
                {x.title} <span className="text-xs text-subtle">· {x.minutes} min</span>
              </Link>
              <button
                type="button"
                className={smallBtn}
                disabled={!ready || inPile.has(x.id)}
                aria-label={inPile.has(x.id) ? `Déjà dans la pile : ${x.title}` : `Mettre de côté : ${x.title}`}
                onClick={() => {
                  update((cur) => (cur.some((y) => y.id === x.id) ? cur : [...cur, x].slice(-60)));
                  setMsg(`Mise de côté : ${x.title}`);
                }}
              >
                {inPile.has(x.id) ? "Dans la pile" : "Plus tard"}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ---------- Édition pliée ----------
export type FoldItem = { id: number; title: string; href: string; minutes: number; summary: string };
const FOLD_KEY = "pv-edition";
const checkFold = (v: unknown): { day: string; done: number[] } =>
  isObj(v) && typeof v.day === "string" && Array.isArray(v.done) ? { day: v.day, done: v.done.filter((x): x is number => typeof x === "number").slice(0, 50) } : { day: "", done: [] };
const EMPTY_FOLD = { day: "", done: [] as number[] };
export function FoldedEdition({ items, day }: { items: FoldItem[]; day: string }) {
  const { value, saved, update } = useStored(FOLD_KEY, checkFold, EMPTY_FOLD);
  const done = new Set(value.day === day ? value.done : []);
  const count = items.filter((x) => done.has(x.id)).length;
  const toggle = (id: number) =>
    update((cur) => {
      const list = cur.day === day ? cur.done : [];
      return { day, done: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] };
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
          <span className="block h-2 rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${items.length ? (100 * count) / items.length : 0}%` }} />
        </span>
        <span className="text-sm tabular-nums text-muted" role="status" aria-live="polite">
          {count} sur {items.length} lues{count === items.length && items.length ? " : édition terminée" : ""}
        </span>
      </div>
      <NotSaved saved={saved} />
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {items.map((x, i) => (
          <li key={x.id} className={`flex gap-3 rounded-xl border p-3 ${done.has(x.id) ? "border-line opacity-60" : "border-line-strong bg-card"}`}>
            <input id={`ed-${x.id}`} type="checkbox" checked={done.has(x.id)} onChange={() => toggle(x.id)} className="mt-1.5 size-5 shrink-0 accent-[var(--color-accent)]" />
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`ed-${x.id}`} className="cursor-pointer font-serif text-lg font-bold leading-snug text-fg [overflow-wrap:anywhere]">
                <span className="mr-2 font-sans text-xs font-normal text-subtle">{i + 1}.</span>
                {x.title}
              </label>
              {x.summary && <p className="m-0 text-sm leading-relaxed text-muted">{x.summary}</p>}
              <span className="text-xs text-subtle">
                {x.minutes} min ·{" "}
                <Link href={x.href} className={`text-accent-fg underline decoration-accent/40 underline-offset-4 ${focusRing}`}>
                  Ouvrir l&apos;affaire
                </Link>
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------- Écran mural ----------
export function WallControls({ targetId }: { targetId: string }) {
  const router = useRouter();
  const [full, setFull] = useState(false);
  const [can, setCan] = useState(false);
  useEffect(() => {
    setCan(typeof document !== "undefined" && !!document.documentElement.requestFullscreen);
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    // Rafraîchi toutes les 5 minutes pour rester à jour sur une télé
    const timer = window.setInterval(() => router.refresh(), 5 * 60_000);
    return () => {
      document.removeEventListener("fullscreenchange", on);
      window.clearInterval(timer);
    };
  }, [router]);
  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.getElementById(targetId)?.requestFullscreen();
    } catch {
      /* refusé par le navigateur : rien à faire */
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      {can && (
        <button type="button" onClick={toggle} className={smallBtn}>
          {full ? "Quitter le plein écran" : "Plein écran"}
        </button>
      )}
      <span className="text-xs text-subtle">Se met à jour toutes les 5 minutes.</span>
    </div>
  );
}
