"use client";
/**
 * Onglets de recherche (160) avec retour au résultat (158) : jusqu'à 4 recherches ouvertes sur les titres de la période,
 * chacune garde ses mots et sa position dans la liste. En revenant d'une news, la ligne ouverte est retrouvée, signalée
 * et reçoit le focus, une seule fois. Mémoire dans sessionStorage (par période et thème), sans effet si elle est indisponible.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sameWord, termsOf, wordsOf } from "@/lib/words";

export type SearchItem = { id: number; title: string; href: string; color: string; when: string };
type Tab = { key: number; q: string; top: number };
type Saved = { tabs: Tab[]; active: number; back: { tab: number; id: number } | null };
const MAX_TABS = 4;
const SHOWN = 200;

function readSaved(storageKey: string): Saved | null {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Saved>;
    const tabs = (Array.isArray(s.tabs) ? s.tabs : [])
      .slice(0, MAX_TABS)
      .map((t, i) => ({ key: Number(t?.key) || i + 1, q: String(t?.q ?? "").slice(0, 80), top: Math.max(0, Number(t?.top) || 0) }));
    if (!tabs.length) return null;
    const active = Math.min(Math.max(0, Number(s.active) | 0), tabs.length - 1);
    const back = s.back && typeof s.back.id === "number" && typeof s.back.tab === "number" ? s.back : null;
    return { tabs, active, back };
  } catch {
    return null;
  }
}

export function SearchTabs({ items, storageKey }: { items: SearchItem[]; storageKey: string }) {
  const [tabs, setTabs] = useState<Tab[]>([{ key: 1, q: "", top: 0 }]);
  const [active, setActive] = useState(0);
  const [back, setBack] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const tops = useRef(new Map<number, number>());
  const pendingBack = useRef<{ tab: number; id: number } | null>(null);
  const words = useMemo(() => new Map(items.map((it) => [it.id, wordsOf(it.title)])), [items]);

  // Restaure les onglets ; le retour à une news n'est consommé qu'une fois
  useEffect(() => {
    const s = readSaved(storageKey);
    if (s) {
      setTabs(s.tabs);
      setActive(s.active);
      for (const t of s.tabs) tops.current.set(t.key, t.top);
      pendingBack.current = s.back && s.tabs[s.active]?.key === s.back.tab ? s.back : null;
    }
    setReady(true);
  }, [storageKey]);

  const persist = useCallback(
    (backTo: Saved["back"] = null) => {
      try {
        const saved: Saved = { tabs: tabs.map((t) => ({ ...t, top: tops.current.get(t.key) ?? 0 })), active, back: backTo };
        sessionStorage.setItem(storageKey, JSON.stringify(saved));
      } catch {}
    },
    [tabs, active, storageKey],
  );
  useEffect(() => {
    if (!ready) return;
    persist();
    const onHide = () => persist();
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [ready, persist]);

  const cur = tabs[active] ?? tabs[0];
  const terms = useMemo(() => termsOf(cur.q), [cur.q]);
  const hits = useMemo(() => (terms.length ? items.filter((it) => terms.every((w) => (words.get(it.id) ?? []).some((x) => sameWord(x, w)))) : []), [items, words, terms]);

  // Position : sur la news dont on revient (si elle est affichée), sinon celle mémorisée pour cet onglet et cette recherche
  useEffect(() => {
    if (!ready) return;
    const el = listRef.current;
    if (!el) return;
    const pb = pendingBack.current;
    if (pb && pb.tab === cur.key) {
      pendingBack.current = null;
      const row = el.querySelector<HTMLElement>(`[data-id="${pb.id}"]`);
      if (row) {
        el.scrollTop = row.offsetTop - el.offsetTop - 40;
        row.querySelector<HTMLAnchorElement>("a")?.focus({ preventScroll: true });
        setBack(pb.id);
        return;
      }
    }
    el.scrollTop = tops.current.get(cur.key) ?? 0;
  }, [ready, cur.key, cur.q]);

  const focusTab = (i: number) => requestAnimationFrame(() => tabRefs.current[i]?.focus());
  const switchTo = (i: number, focus = false) => {
    setBack(null);
    setActive(i);
    if (focus) focusTab(i);
  };
  const addTab = () => {
    const key = Math.max(0, ...tabs.map((t) => t.key)) + 1;
    setTabs([...tabs, { key, q: "", top: 0 }]);
    setBack(null);
    setActive(tabs.length);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const closeTab = () => {
    tops.current.delete(cur.key);
    const next = tabs.filter((_, i) => i !== active);
    const na = Math.max(0, active - 1);
    setTabs(next);
    setBack(null);
    setActive(na);
    focusTab(na);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const n = tabs.length;
    const to = e.key === "ArrowRight" ? (active + 1) % n : e.key === "ArrowLeft" ? (active - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    switchTo(to, true);
  };
  const label = (t: Tab, i: number) => `${i + 1} · ${t.q.trim() || "nouvelle recherche"}`;
  const tabBtn = (on: boolean) =>
    `inline-flex min-h-11 max-w-[11rem] items-center rounded-t-xl border border-b-0 px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      on ? "border-line-strong bg-card font-semibold text-fg" : "border-transparent text-muted hover:text-fg"
    }`;
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-end justify-between gap-1 border-b border-line-strong">
        <div role="tablist" aria-label="Recherches ouvertes" className="flex min-w-0 flex-wrap items-end gap-1" onKeyDown={onKey}>
          {tabs.map((t, i) => (
            <button
              key={t.key}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.key}`}
              tabIndex={i === active ? 0 : -1}
              aria-selected={i === active}
              aria-controls="search-panel"
              aria-label={`Recherche ${label(t, i)}`}
              onClick={() => switchTo(i)}
              className={tabBtn(i === active)}
            >
              <span className="truncate">{label(t, i)}</span>
            </button>
          ))}
        </div>
        {tabs.length < MAX_TABS && (
          <button type="button" onClick={addTab} className="inline-flex min-h-11 items-center px-3 text-sm text-accent hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
            Nouvel onglet
          </button>
        )}
      </div>
      <div id="search-panel" role="tabpanel" aria-labelledby={`tab-${cur.key}`} className="flex flex-col gap-3 rounded-b-xl border border-t-0 border-line-strong bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="search-tab-q" className="text-sm text-body">
            Rechercher dans les titres de la période
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              ref={inputRef}
              id="search-tab-q"
              value={cur.q}
              maxLength={80}
              placeholder="Mots du titre"
              onChange={(e) => {
                setBack(null);
                tops.current.set(cur.key, 0);
                setTabs(tabs.map((t, i) => (i === active ? { ...t, q: e.target.value, top: 0 } : t)));
              }}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-bg px-3 text-body placeholder:text-subtle focus:border-accent focus:outline-2 focus:outline-offset-2 focus:outline-accent"
            />
            {tabs.length > 1 && (
              <button type="button" onClick={closeTab} className="min-h-11 rounded-xl border border-line-strong px-3 text-sm text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
                Fermer cet onglet
              </button>
            )}
          </div>
        </div>
        <p role="status" className="m-0 text-xs text-subtle">
          {!terms.length
            ? "Tape un ou plusieurs mots : chaque onglet garde sa recherche et sa position."
            : `${hits.length} news${hits.length > SHOWN ? `, ${SHOWN} affichées` : ""}${back != null ? " · retour à la news ouverte" : ""}`}
        </p>
        {hits.length > 0 && (
          <ul
            ref={listRef}
            onScroll={(e) => tops.current.set(cur.key, e.currentTarget.scrollTop)}
            className="m-0 flex max-h-[60vh] list-none flex-col overflow-y-auto p-0"
          >
            {hits.slice(0, SHOWN).map((it) => (
              <li key={it.id} data-id={it.id} className={`border-b border-line last:border-b-0 ${it.id === back ? "rounded-lg bg-accent-soft" : ""}`}>
                <Link
                  href={it.href}
                  onClick={() => persist({ tab: cur.key, id: it.id })}
                  className="flex min-h-11 flex-col gap-0.5 px-1 py-2 text-body [overflow-wrap:anywhere] hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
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
