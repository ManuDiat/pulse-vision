"use client";
import { AffairIcons } from "@/components/AffairIcons";
/**
 * Composants client du lot 23 : reprise au paragraphe, requêtes en veille, à lire plus tard, édition pliée,
 * écran mural. Tout reste sur cet appareil (stockage du navigateur) ; si le navigateur refuse, l'état ne vaut que
 * pour la visite et la page le dit.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { matchAll, termsOf, wordsOf } from "@/lib/words";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const smallBtn = `inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-xs text-muted hover:border-accent/50 hover:text-fg disabled:opacity-40 ${focusRing}`;
const TZ = "Asia/Dubai";

/** Prévient les autres composants de la même page (l'événement `storage` ne vise que les autres onglets) */
const LOCAL_EVENT = "pv-stockage";
type LoadState = "ok" | "illisible" | "non-enregistre";
/**
 * Valeur gardée dans le stockage du navigateur, partagée entre composants de la page et entre onglets.
 * `state` : « illisible » si la copie enregistrée n'a pas pu être lue, « non-enregistre » si la dernière écriture a échoué.
 */
function useStored<T>(key: string, check: (v: unknown) => T, empty: T) {
  const [value, setValue] = useState<T>(empty);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<LoadState>("ok");
  const latest = useRef<T>(empty);
  const read = useCallback((): T | null => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? check(JSON.parse(raw)) : empty;
    } catch {
      return null;
    }
  }, [key, check, empty]);
  useEffect(() => {
    const load = () => {
      const v = read();
      if (v === null) setState("illisible");
      else {
        latest.current = v;
        setValue(v);
      }
    };
    load();
    setReady(true);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) load();
    };
    const onLocal = (e: Event) => {
      if ((e as CustomEvent<string>).detail === key) load();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(LOCAL_EVENT, onLocal);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(LOCAL_EVENT, onLocal);
    };
  }, [key, read]);
  /** Relit la copie enregistrée juste avant de la changer, pour limiter les pertes entre onglets */
  const update = useCallback(
    (f: (cur: T) => T) => {
      const stored = state === "ok" ? read() : null;
      const next = f(stored ?? latest.current);
      latest.current = next;
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
        setState("ok");
        window.dispatchEvent(new CustomEvent(LOCAL_EVENT, { detail: key }));
      } catch {
        setState("non-enregistre");
      }
    },
    [key, read, state],
  );
  return { value, ready, saved: state === "ok", state, update };
}
const NotSaved = ({ state }: { state: LoadState }) =>
  state === "ok" ? null : (
    <p role="status" className="m-0 text-xs text-subtle">
      {state === "illisible" ? "Impossible de charger les données enregistrées sur cet appareil : la liste repart de zéro pour cette visite." : "Dernière modification non enregistrée : ce navigateur refuse d'enregistrer, elle sera oubliée à la fin de la visite."}
    </p>
  );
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
  const { value, ready, state, update } = useStored(SPOT_KEY, checkSpots, EMPTY_SPOTS);
  if (!ready) return null;
  const list = Object.entries(value).sort((a, b) => b[1].at - a[1].at);
  return (
    <section aria-labelledby="entamees" className="flex flex-col gap-2">
      <h2 id="entamees" className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
        Lectures entamées sur cet appareil ({list.length})
      </h2>
      <NotSaved state={state} />
      {!list.length ? (
        <p className="m-0 text-sm text-muted">Aucune pour l&apos;instant : ouvre un article ci-dessous et fais défiler ; l&apos;endroit où tu t&apos;arrêtes est retenu.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.map(([id, s]) => (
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
/**
 * Texte suivi : après un premier défilement, le paragraphe le plus bas encore visible est retenu, dans les deux sens
 * (remonter déplace le repère). Une ouverture sans défilement ne remplace pas un repère plus avancé.
 */
export function TrackedText({ id, title, href, paras }: { id: number; title: string; href: string; paras: string[] }) {
  const { update } = useStored(SPOT_KEY, checkSpots, EMPTY_SPOTS);
  const refs = useRef<(HTMLParagraphElement | null)[]>([]);
  const updateRef = useRef(update);
  const [tracking, setTracking] = useState(true);
  useEffect(() => {
    updateRef.current = update;
  });
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setTracking(false);
      return;
    }
    const visible = new Set<number>();
    let scrolled = false;
    let lastSaved = -1;
    const save = () => {
      if (!scrolled || !visible.size) return;
      const i = Math.max(...visible);
      if (i === lastSaved) return;
      lastSaved = i;
      const words = paras[i].split(/\s+/).slice(0, 8).join(" ");
      updateRef.current((cur) => {
        const next: Record<string, Spot> = { ...cur, [String(id)]: { p: i, words, at: Date.now(), title, href } };
        // 40 lectures au plus : les plus anciennes sont oubliées
        return Object.fromEntries(
          Object.entries(next)
            .sort((a, b) => b[1].at - a[1].at)
            .slice(0, 40),
        );
      });
    };
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = Number((e.target as HTMLElement).dataset.i);
          if (e.isIntersecting) visible.add(i);
          else visible.delete(i);
        }
        save();
      },
      { rootMargin: "0px 0px -40% 0px" },
    );
    const onScroll = () => {
      scrolled = true;
      save();
    };
    refs.current.forEach((el) => el && obs.observe(el));
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      obs.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [id, title, href, paras]);
  return (
    <div className="flex flex-col gap-4 font-serif text-lg leading-relaxed text-body">
      {!tracking && <p className="m-0 font-sans text-xs text-subtle">Ce navigateur ne permet pas de retenir l&apos;endroit où tu t&apos;arrêtes.</p>}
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
  const { value, ready, state, update } = useStored(WATCH_KEY, checkWatches, EMPTY_WATCHES);
  const [draft, setDraft] = useState("");
  const [msg, setMsg] = useState("");
  const index = useMemo(() => items.map((it) => ({ it, ws: wordsOf(it.title) })), [items]);
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draft.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!termsOf(q).length) return setMsg("Tape au moins un mot de deux lettres.");
    if (value.some((w) => w.q.toLowerCase() === q.toLowerCase())) return setMsg(`« ${q} » est déjà en veille.`);
    const dropped = value.length >= 20 ? value[0].q : null;
    update((cur) => (cur.some((w) => w.q.toLowerCase() === q.toLowerCase()) ? cur : [...cur, { q, seen: Date.now() }].slice(-20)));
    setDraft("");
    setMsg(`« ${q} » est en veille : les prochains résultats apparaîtront ici.${dropped ? ` 20 veilles au plus : « ${dropped} » a été retirée.` : ""}`);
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
      <NotSaved state={state} />
      {ready && !value.length && <p className="m-0 text-sm text-muted">Aucune veille : tape des mots (par exemple « agents navigateur ») ; chaque veille montrera ce qui est arrivé depuis sa création ou depuis ton dernier « tout vu ».</p>}
      {value.map((w) => {
        const terms = termsOf(w.q);
        const hits = index.filter((x) => matchAll(x.ws, terms)).map((x) => x.it);
        const fresh = hits.filter((it) => it.at > w.seen);
        return (
          <section key={w.q} aria-label={`Veille ${w.q}`} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 text-base font-semibold text-fg">« {w.q} »</h2>
              <span className="text-xs text-subtle">
                {fresh.length} nouvelle{fresh.length > 1 ? "s" : ""} depuis la création ou le dernier « tout vu », le {new Date(w.seen).toLocaleString("fr-FR", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit" })} · {hits.length} en tout {periodLabel}
              </span>
            </div>
            {fresh.length > 0 && (
              <ul className="m-0 flex list-none flex-col p-0">
                {fresh.slice(0, 50).map((it) => (
                  <li key={it.id} className="border-b border-line py-1.5 last:border-b-0">
                    <Link href={it.href} className={`text-sm text-body [overflow-wrap:anywhere] hover:text-fg ${focusRing}`}>
                      {it.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              {fresh.length > 50 && <span className="text-xs text-subtle">50 affichées sur {fresh.length}.</span>}
              <button
                type="button"
                className={smallBtn}
                disabled={!fresh.length}
                onClick={() => {
                  update((cur) => cur.map((x) => (x.q === w.q ? { ...x, seen: Date.now() } : x)));
                  setMsg(`« ${w.q} » : tout est marqué comme vu.`);
                }}
              >
                Tout marquer comme vu
              </button>
              <button
                type="button"
                className={smallBtn}
                onClick={() => {
                  update((cur) => cur.filter((x) => x.q !== w.q));
                  setMsg(`Veille « ${w.q} » retirée.`);
                }}
                aria-label={`Retirer la veille ${w.q}`}
              >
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
  const { value, ready, state, update } = useStored(LATER_KEY, checkLater, EMPTY_LATER);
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
        <NotSaved state={state} />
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
                Retirer de la pile
              </button>
            </li>
          ))}
        </ul>
      </section>
      {items.length > 0 && (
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
                aria-label={inPile.has(x.id) ? `Dans la pile : ${x.title}` : `Plus tard : ${x.title}`}
                onClick={() => {
                  const dropped = value.length >= 60 ? value[0].title : null;
                  update((cur) => (cur.some((y) => y.id === x.id) ? cur : [...cur, x].slice(-60)));
                  setMsg(`Mise de côté : ${x.title}${dropped ? `. 60 news au plus : « ${dropped} » a été retirée.` : ""}`);
                }}
              >
                {inPile.has(x.id) ? "Dans la pile" : "Plus tard"}
              </button>
            </li>
          ))}
        </ul>
      </section>
      )}
    </div>
  );
}

// ---------- Édition pliée ----------
/** card : la carte adaptative du site, rendue côté serveur (choix d'Emmanuel le 1/12) */
export type FoldItem = { id: number; title: string; href: string; minutes: number; summary: string; card?: React.ReactNode };
const FOLD_KEY = "pv-edition";
const checkFold = (v: unknown): { day: string; done: number[] } =>
  isObj(v) && typeof v.day === "string" && Array.isArray(v.done) ? { day: v.day, done: v.done.filter((x): x is number => typeof x === "number").slice(0, 200) } : { day: "", done: [] };
const EMPTY_FOLD = { day: "", done: [] as number[] };
export function FoldedEdition({ items, day }: { items: FoldItem[]; day: string }) {
  // Une clé par jour : un onglet resté sur la veille n'efface pas l'édition du jour
  const { value, ready, state, update } = useStored(`${FOLD_KEY}-${day}`, checkFold, EMPTY_FOLD);
  const done = new Set(value.day === day ? value.done : []);
  const count = items.filter((x) => done.has(x.id)).length;
  const toggle = (id: number) =>
    update((cur) => {
      const list = cur.day === day ? cur.done : [];
      return { day, done: list.includes(id) ? list.filter((x) => x !== id) : [...list, id].slice(-200) };
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
          <span className="block h-2 rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${items.length ? (100 * count) / items.length : 0}%` }} />
        </span>
        <span className="text-sm tabular-nums text-muted" role="status" aria-live="polite">
          {ready ? `${count} sur ${items.length} lues${count === items.length && items.length ? " : édition terminée" : ""}` : ""}
        </span>
      </div>
      <NotSaved state={state} />
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {items.map((x, i) => (
          <li key={x.id} className={`flex flex-col gap-1 ${done.has(x.id) ? "opacity-60" : ""}`}>
            <label htmlFor={`ed-${x.id}`} className="flex w-fit cursor-pointer items-center gap-2 pt-3 text-sm text-muted">
              <input id={`ed-${x.id}`} type="checkbox" disabled={!ready} checked={done.has(x.id)} onChange={() => toggle(x.id)} className="size-5 shrink-0 accent-[var(--color-accent)]" />
              <span className="font-serif text-base font-bold tabular-nums text-accent">{i + 1}</span>
              {done.has(x.id) ? "Lue" : `À lire · ${x.minutes} min`}
              <span className="sr-only"> : {x.title}</span>
            </label>
            {x.card ?? (
              <div className="flex min-w-0 flex-col gap-1">
                <span className="font-serif text-lg font-bold leading-snug text-fg [overflow-wrap:anywhere]">{x.title}</span>
                {x.summary && <p className="m-0 text-sm leading-relaxed text-muted">{x.summary}</p>}
                <AffairIcons loupe={x.href} title={x.title} />
              </div>
            )}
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
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const target = () => document.getElementById(targetId);
    setCan(!!document.fullscreenEnabled && !!target()?.requestFullscreen);
    const on = () => setFull(document.fullscreenElement === target());
    on();
    document.addEventListener("fullscreenchange", on);
    const timer = window.setInterval(() => router.refresh(), 5 * 60_000);
    return () => {
      document.removeEventListener("fullscreenchange", on);
      window.clearInterval(timer);
    };
  }, [router, targetId]);
  const toggle = async () => {
    const target = document.getElementById(targetId);
    try {
      if (document.fullscreenElement === target) await document.exitFullscreen();
      else await target?.requestFullscreen();
      setMsg("");
    } catch {
      setMsg("Le navigateur a refusé le plein écran.");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      {can && (
        <button type="button" onClick={toggle} className={smallBtn}>
          {full ? "Quitter le plein écran" : "Plein écran"}
        </button>
      )}
      <span className="text-xs text-subtle">Actualisation automatique toutes les 5 minutes.</span>
      <span role="status" aria-live="polite" className="text-xs text-subtle">
        {msg}
      </span>
    </div>
  );
}
