"use client";
/**
 * Onglets de recherche (160) avec retour au résultat (158) : jusqu'à 4 recherches ouvertes sur les titres de la période,
 * chacune garde ses mots et sa position dans la liste. En revenant d'une news, la ligne ouverte est retrouvée et signalée.
 * Mémoire dans sessionStorage (onglet du navigateur), sans effet si elle est indisponible.
 */
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

export type SearchItem = { id: number; title: string; href: string; color: string; when: string };
type Tab = { q: string; top: number };
const KEY = "pv-search-tabs";
const MAX_TABS = 4;
const SHOWN = 200;

const fold = (s: string) => s.toLocaleLowerCase("fr").normalize("NFD").replace(/\p{M}/gu, "");
const wordsOf = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const sameWord = (x: string, w: string) => {
  const s = w.replace(/[sx]$/, "");
  return x === w || x === s || x === `${s}s` || x === `${s}x` || (s.length >= 6 && x.startsWith(s));
};

export function SearchTabs({ items }: { items: SearchItem[] }) {
  const [tabs, setTabs] = useState<Tab[]>([{ q: "", top: 0 }]);
  const [active, setActive] = useState(0);
  const [back, setBack] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [ready, setReady] = useState(false);
  const words = useMemo(() => new Map(items.map((it) => [it.id, wordsOf(it.title)])), [items]);

  // Restaure les onglets et la news ouverte en dernier
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw) as { tabs: Tab[]; active: number; last: number | null };
        if (Array.isArray(s.tabs) && s.tabs.length) {
          setTabs(s.tabs.slice(0, MAX_TABS).map((t) => ({ q: String(t.q ?? "").slice(0, 80), top: Number(t.top) || 0 })));
          setActive(Math.min(Math.max(0, s.active | 0), s.tabs.length - 1));
          setBack(typeof s.last === "number" ? s.last : null);
        }
      }
    } catch {}
    setReady(true);
  }, []);
  const save = (next: { tabs?: Tab[]; active?: number; last?: number | null }) => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ tabs: next.tabs ?? tabs, active: next.active ?? active, last: next.last ?? back }));
    } catch {}
  };
  useEffect(() => {
    if (ready) save({});
  });

  const cur = tabs[active] ?? tabs[0];
  const terms = wordsOf(cur.q).filter((w) => w.length > 1);
  const hits = terms.length ? items.filter((it) => terms.every((w) => (words.get(it.id) ?? []).some((x) => sameWord(x, w)))) : [];

  // Remet la liste à la position de l'onglet, ou sur la news dont on revient
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const row = back != null ? el.querySelector<HTMLElement>(`[data-id="${back}"]`) : null;
    if (row) el.scrollTop = row.offsetTop - el.offsetTop - 40;
    else el.scrollTop = cur.top;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, back, hits.length]);

  const keepScroll = () => {
    const el = listRef.current;
    if (!el) return tabs;
    return tabs.map((t, i) => (i === active ? { ...t, top: el.scrollTop } : t));
  };
  const switchTo = (i: number) => {
    setTabs(keepScroll());
    setBack(null);
    setActive(i);
  };
  const tabBtn = (on: boolean) =>
    `inline-flex min-h-11 items-center gap-2 rounded-t-xl border border-b-0 px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      on ? "border-line-strong bg-card font-semibold text-fg" : "border-transparent text-muted hover:text-fg"
    }`;
  return (
    <div className="flex flex-col">
      <div role="tablist" aria-label="Recherches ouvertes" className="flex flex-wrap items-end gap-1 border-b border-line-strong">
        {tabs.map((t, i) => (
          <button key={i} type="button" role="tab" id={`tab-${i}`} aria-selected={i === active} aria-controls="search-panel" onClick={() => switchTo(i)} className={tabBtn(i === active)}>
            {t.q.trim() ? t.q.trim().slice(0, 24) : `Recherche ${i + 1}`}
          </button>
        ))}
        {tabs.length < MAX_TABS && (
          <button
            type="button"
            onClick={() => {
              const next = [...keepScroll(), { q: "", top: 0 }];
              setTabs(next);
              setBack(null);
              setActive(next.length - 1);
            }}
            className="inline-flex min-h-11 items-center px-3 text-sm text-accent hover:text-fg"
          >
            Nouvel onglet
          </button>
        )}
      </div>
      <div id="search-panel" role="tabpanel" aria-labelledby={`tab-${active}`} className="flex flex-col gap-3 rounded-b-xl border border-t-0 border-line-strong bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="search-tab-q" className="text-sm text-body">
            Rechercher dans les titres de la période
          </label>
          <div className="flex gap-2">
            <input
              id="search-tab-q"
              value={cur.q}
              maxLength={80}
              placeholder="Mots du titre"
              onChange={(e) => {
                setBack(null);
                setTabs(tabs.map((t, i) => (i === active ? { q: e.target.value, top: 0 } : t)));
              }}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-bg px-3 text-body placeholder:text-subtle focus:border-accent focus:outline-2 focus:outline-offset-2 focus:outline-accent"
            />
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const next = tabs.filter((_, i) => i !== active);
                  setTabs(next);
                  setBack(null);
                  setActive(Math.max(0, active - 1));
                }}
                className="min-h-11 rounded-xl border border-line-strong px-3 text-sm text-muted hover:text-fg"
              >
                Fermer l&apos;onglet
              </button>
            )}
          </div>
        </div>
        <p role="status" className="m-0 text-xs text-subtle">
          {!terms.length
            ? "Tape un ou plusieurs mots : chaque onglet garde sa recherche et sa position."
            : `${hits.length} news${hits.length > SHOWN ? `, ${SHOWN} affichées` : ""}${back != null && hits.some((h) => h.id === back) ? " · retour à la news ouverte" : ""}`}
        </p>
        {hits.length > 0 && (
          <ul ref={listRef} className="m-0 flex max-h-[60vh] list-none flex-col overflow-y-auto p-0">
            {hits.slice(0, SHOWN).map((it) => (
              <li key={it.id} data-id={it.id} className={`border-b border-line last:border-b-0 ${it.id === back ? "rounded-lg bg-accent-soft" : ""}`}>
                <Link
                  href={it.href}
                  onClick={() => {
                    const el = listRef.current;
                    const next = tabs.map((t, i) => (i === active ? { ...t, top: el?.scrollTop ?? 0 } : t));
                    save({ tabs: next, last: it.id });
                    setTabs(next);
                    setBack(it.id);
                  }}
                  className="flex min-h-11 flex-col gap-0.5 px-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
                >
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: it.color }} aria-hidden="true" />
                    {it.title}
                    {it.id === back && <span className="sr-only"> (news dont tu reviens)</span>}
                  </span>
                  <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{it.when}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
