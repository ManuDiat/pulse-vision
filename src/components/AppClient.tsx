"use client";
/**
 * Composants client du lot 19 : palette de commandes (Ctrl+K), signets de dossiers, tri à l'aveugle.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sameWord, termsOf, wordsOf } from "@/lib/words";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const smallBtn = `inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-xs text-muted hover:border-accent/50 hover:text-fg disabled:opacity-40 ${focusRing}`;

/** 151. Palette de commandes : Ctrl+K (ou Cmd+K) place le curseur dans la recherche ; flèches et Entrée pour ouvrir */
export type PaletteItem = { kind: string; label: string; href: string };
const SHOWN = 30;
export function Palette({ items }: { items: PaletteItem[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const words = useMemo(() => items.map((it) => wordsOf(it.label)), [items]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const terms = useMemo(() => termsOf(q), [q]);
  // Une seule passe par requête : les mots exacts d'abord, puis les débuts de mots
  const { hits, total } = useMemo(() => {
    if (!terms.length) return { hits: [] as PaletteItem[], total: 0 };
    const exact: PaletteItem[] = [];
    const prefix: PaletteItem[] = [];
    items.forEach((it, i) => {
      let allExact = true;
      for (const w of terms) {
        if (words[i].some((x) => sameWord(x, w))) continue;
        if (w.length >= 3 && words[i].some((x) => x.startsWith(w))) allExact = false;
        else return;
      }
      (allExact ? exact : prefix).push(it);
    });
    return { hits: [...exact, ...prefix].slice(0, SHOWN), total: exact.length + prefix.length };
  }, [items, words, terms]);
  const cur = hits.length ? Math.min(sel, hits.length - 1) : -1;
  useEffect(() => {
    if (cur >= 0) list.current?.querySelector(`#pal-${cur}`)?.scrollIntoView({ block: "nearest" });
  }, [cur]);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="palette-q" className="text-sm text-body">
        Chercher une news, un dossier, un thème, une vue ou une page (raccourci : Ctrl+K)
      </label>
      <input
        ref={input}
        id="palette-q"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls="palette-list"
        aria-activedescendant={cur >= 0 ? `pal-${cur}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        value={q}
        maxLength={80}
        placeholder="Tape quelques lettres…"
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" && hits.length) {
            e.preventDefault();
            setSel(Math.min(cur + 1, hits.length - 1));
          } else if (e.key === "ArrowUp" && hits.length) {
            e.preventDefault();
            setSel(Math.max(0, cur - 1));
          } else if (e.key === "Enter" && cur >= 0) {
            e.preventDefault();
            router.push(hits[cur].href);
          } else if (e.key === "Escape") setQ("");
        }}
        className="min-h-12 rounded-xl border border-line-strong bg-card px-4 text-base text-body placeholder:text-subtle focus:border-accent focus:outline-2 focus:outline-offset-2 focus:outline-accent"
      />
      <p role="status" className="m-0 text-xs text-subtle">
        {!terms.length ? `${items.length} éléments cherchables.` : total ? `${total} résultat${total > 1 ? "s" : ""}${total > hits.length ? `, ${hits.length} affichés` : ""}. Flèches puis Entrée pour ouvrir.` : "Aucun résultat."}
      </p>
      {/* La liste reste montée (vide et masquée) pour que aria-controls désigne toujours un élément */}
      <ul ref={list} id="palette-list" role="listbox" aria-label="Résultats" hidden={!hits.length} className="m-0 flex max-h-[60vh] list-none flex-col overflow-y-auto rounded-xl border border-line p-1">
        {hits.map((it, i) => (
          <li
            key={`${it.kind}-${it.href}`}
            id={`pal-${i}`}
            role="option"
            aria-selected={i === cur}
            onMouseEnter={() => setSel(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => router.push(it.href)}
            className={`flex min-h-11 cursor-pointer items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere] ${i === cur ? "bg-accent-soft text-fg" : "text-body hover:text-fg"}`}
          >
            <span className="min-w-0">{it.label}</span>
            <span className="shrink-0 text-xs text-subtle">{it.kind}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 167. Signets de dossiers : épingler des dossiers sur cet appareil et voir leurs nouveautés depuis le dernier passage */
export type BookmarkDossier = { id: number; name: string; href: string; episodes: number[] };
const BM_KEY = "pv-signets";
const OTHERS_MAX = 80;
type Pins = Record<string, number>;
type StoreState = "ok" | "corrompu" | "indisponible";
function readPins(): { pins: Pins; state: StoreState } {
  let raw: string | null;
  try {
    raw = localStorage.getItem(BM_KEY);
  } catch {
    return { pins: {}, state: "indisponible" };
  }
  if (!raw) return { pins: {}, state: "ok" };
  try {
    const s = JSON.parse(raw) as unknown;
    if (!s || typeof s !== "object" || Array.isArray(s)) return { pins: {}, state: "corrompu" };
    const clean: Pins = {};
    for (const [k, v] of Object.entries(s)) if (/^\d{1,12}$/.test(k) && typeof v === "number" && Number.isFinite(v)) clean[k] = v;
    return { pins: clean, state: "ok" };
  } catch {
    return { pins: {}, state: "corrompu" };
  }
}
export function Bookmarks({ dossiers }: { dossiers: BookmarkDossier[] }) {
  const [pins, setPins] = useState<Pins>({});
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<StoreState>("ok");
  const [memoryOnly, setMemoryOnly] = useState(false);
  const [msg, setMsg] = useState("");
  const links = useRef(new Map<string, HTMLAnchorElement | null>());
  const pendingFocus = useRef<string | null>(null);
  const load = useCallback(() => {
    const r = readPins();
    setPins(r.pins);
    setState(r.state);
  }, []);
  useEffect(() => {
    load();
    setReady(true);
    // Un autre onglet a changé les signets : on relit
    const on = (e: StorageEvent) => {
      if (e.key === BM_KEY || e.key === null) load();
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [load]);
  useEffect(() => {
    if (pendingFocus.current) {
      links.current.get(pendingFocus.current)?.focus();
      pendingFocus.current = null;
    }
  });
  // Chaque action relit la copie enregistrée et ne change que son dossier, pour ne pas écraser un autre onglet
  const change = (id: number, value: number | null, text: string, focusKey: string) => {
    const next = { ...(memoryOnly || state === "indisponible" ? pins : readPins().pins) };
    if (value == null) delete next[id];
    else next[id] = value;
    setPins(next);
    pendingFocus.current = focusKey;
    try {
      localStorage.setItem(BM_KEY, JSON.stringify(next));
      setMemoryOnly(false);
      setState("ok");
      setMsg(text);
    } catch {
      setMemoryOnly(true);
      setMsg(`${text} Modifications conservées pour cette visite seulement : ce navigateur refuse de les enregistrer.`);
    }
  };
  const now = Date.now();
  const pinned = dossiers.filter((d) => pins[d.id] != null);
  const othersAll = dossiers.filter((d) => pins[d.id] == null);
  const others = othersAll.slice(0, OTHERS_MAX);
  const savedCount = Object.keys(pins).length;
  const absent = savedCount - pinned.length;
  const fresh = (d: BookmarkDossier) => d.episodes.filter((at) => at > (pins[d.id] ?? now)).length;
  const notice =
    state === "indisponible"
      ? "Ce navigateur ne permet pas de lire les signets : ils ne seront gardés que pendant cette visite."
      : state === "corrompu"
        ? "Les signets enregistrés étaient illisibles : la liste repart de zéro."
        : memoryOnly
          ? "Modifications conservées pour cette visite seulement."
          : "";
  return (
    <div className="flex flex-col gap-4">
      {notice && <p className="m-0 rounded-lg border border-line-strong px-3 py-2 text-xs text-muted">{notice}</p>}
      <p role="status" className="m-0 min-h-5 text-xs text-subtle">
        {!ready ? "Chargement des signets…" : msg}
      </p>
      <section className="flex flex-col gap-2" aria-labelledby="bm-pinned">
        <h2 id="bm-pinned" className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
          Mes signets {ready ? `(${pinned.length})` : ""}
        </h2>
        {ready && absent > 0 && (
          <p className="m-0 text-xs text-subtle">
            {absent} autre{absent > 1 ? "s" : ""} dossier{absent > 1 ? "s" : ""} épinglé{absent > 1 ? "s" : ""} sans épisode dans la période.
          </p>
        )}
        {ready && !savedCount && <p className="m-0 text-sm text-muted">Aucun dossier épinglé. Épingle un dossier ci-dessous pour suivre ses nouveautés.</p>}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {pinned.map((d) => {
            const n = fresh(d);
            return (
              <li key={d.id} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
                <Link
                  href={d.href}
                  ref={(el) => {
                    links.current.set(`p${d.id}`, el);
                  }}
                  className={`min-w-0 font-semibold text-fg [overflow-wrap:anywhere] hover:text-accent ${focusRing}`}
                >
                  {d.name}
                </Link>
                <span className="flex flex-wrap items-center gap-2">
                  <span className={`text-xs tabular-nums ${n ? "font-semibold text-accent-fg" : "text-subtle"}`}>{n ? `${n} nouveauté${n > 1 ? "s" : ""}` : "rien de neuf"}</span>
                  <button
                    type="button"
                    className={smallBtn}
                    onClick={() => change(d.id, Date.now(), `« ${d.name} » marqué comme vu.`, `p${d.id}`)}
                    disabled={!n}
                    aria-label={`Marquer « ${d.name} » comme vu`}
                  >
                    Marquer comme vu
                  </button>
                  <button type="button" className={smallBtn} onClick={() => change(d.id, null, `« ${d.name} » retiré des signets.`, `o${d.id}`)} aria-label={`Retirer « ${d.name} » des signets`}>
                    Retirer
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="flex flex-col gap-2" aria-labelledby="bm-others">
        <h2 id="bm-others" className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
          Dossiers de la période
        </h2>
        {!othersAll.length && <p className="m-0 text-sm text-muted">Tous les dossiers de la période sont épinglés.</p>}
        <ul className="m-0 flex list-none flex-col p-0">
          {others.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-b-0">
              <Link
                href={d.href}
                ref={(el) => {
                  links.current.set(`o${d.id}`, el);
                }}
                className={`min-w-0 text-sm text-body [overflow-wrap:anywhere] hover:text-fg ${focusRing}`}
              >
                {d.name} <span className="text-xs text-subtle">({d.episodes.length})</span>
              </Link>
              <button type="button" disabled={!ready} className={smallBtn} onClick={() => change(d.id, Date.now(), `« ${d.name} » épinglé.`, `p${d.id}`)} aria-label={`Épingler « ${d.name} »`}>
                Épingler
              </button>
            </li>
          ))}
        </ul>
        {othersAll.length > others.length && (
          <p className="m-0 text-xs text-subtle">
            {others.length} dossiers proposés sur {othersAll.length} (ceux qui ont le plus d&apos;épisodes).
          </p>
        )}
      </section>
    </div>
  );
}

/** 140. Tri à l'aveugle : ranger quelques titres soi-même, puis révéler leur rang calculé. L'ordre de départ est fourni mélangé. */
export type BlindItem = { id: number; title: string; href: string; rank: number };
export function BlindSort({ items }: { items: BlindItem[] }) {
  const [order, setOrder] = useState(items);
  const [shown, setShown] = useState(false);
  const [msg, setMsg] = useState("");
  const refs = useRef(new Map<string, HTMLButtonElement | null>());
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    const it = order[i];
    setOrder(next);
    setMsg(`« ${it.title} » en position ${j + 1}.`);
    // Le bouton du même sens est désactivé aux extrémités : on passe alors au bouton opposé
    const dir = d < 0 ? (j === 0 ? "down" : "up") : j === next.length - 1 ? "up" : "down";
    requestAnimationFrame(() => refs.current.get(`${it.id}-${dir}`)?.focus());
  };
  const agree = order.filter((it, i) => it.rank === i + 1).length;
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="m-0 min-h-5 text-xs text-subtle">
        {shown ? `${agree} titre${agree > 1 ? "s" : ""} sur ${order.length} à la même place que le calcul.` : msg}
      </p>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {order.map((it, i) => (
          <li key={it.id} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex min-w-0 items-baseline gap-3">
              <span className="font-serif text-xl font-semibold tabular-nums text-fg">{i + 1}</span>
              <span className="text-sm text-body [overflow-wrap:anywhere]">{it.title}</span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {shown ? (
                <>
                  <span className={`text-xs tabular-nums ${it.rank === i + 1 ? "font-semibold text-accent-fg" : "text-muted"}`}>
                    calcul : {it.rank}
                    {it.rank === i + 1 ? " (pareil)" : it.rank < i + 1 ? " (plus haut)" : " (plus bas)"}
                  </span>
                  <Link href={it.href} className={smallBtn}>
                    Voir la news
                  </Link>
                </>
              ) : (
                (["up", "down"] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    ref={(el) => {
                      refs.current.set(`${it.id}-${dir}`, el);
                    }}
                    className={smallBtn}
                    disabled={dir === "up" ? i === 0 : i === order.length - 1}
                    onClick={() => move(i, dir === "up" ? -1 : 1)}
                    aria-label={`${dir === "up" ? "Monter" : "Descendre"} « ${it.title} »`}
                  >
                    {dir === "up" ? "Monter" : "Descendre"}
                  </button>
                ))
              )}
            </span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          className={`min-h-11 rounded-xl border border-accent/50 bg-accent-soft px-4 text-sm font-semibold text-accent-fg hover:bg-accent/20 ${focusRing}`}
        >
          {shown ? "Cacher le calcul et reprendre" : "Révéler le rang calculé"}
        </button>
      </div>
    </div>
  );
}
