"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { IconNext, IconSearch } from "./Icons";
import { useFocusTrap } from "./useFocusTrap";

/**
 * Recherche rapide (Ctrl K ou ⌘ K, ou le bouton « Rechercher » du menu) : pages, vues, sujets, thèmes,
 * et en dernier recours une recherche dans les archives. Tout se fait au clavier (flèches, Entrée, Échap).
 */
export type PaletteItem = { kind: "Page" | "Vue" | "Sujet" | "Thème"; label: string; hint?: string; href: string };

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Tous les mots tapés doivent se trouver ; le nom compte plus que la description */
function score(it: PaletteItem, words: string[]) {
  const name = fold(it.label);
  const hint = fold(it.hint ?? "");
  let s = 0;
  for (const w of words) {
    if (name.startsWith(w)) s += 4;
    else if (name.includes(w)) s += 3;
    else if (hint.includes(w)) s += 1;
    else return 0;
  }
  return s + (it.kind === "Page" ? 0.5 : it.kind === "Sujet" ? 0.3 : 0);
}

export const OPEN_PALETTE = "pv-open-palette";

export function CommandPalette({ items }: { items: PaletteItem[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(open, box, input);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE, onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  const results = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    if (!words.length) return items.filter((i) => i.kind === "Page" || i.kind === "Sujet").slice(0, 12);
    const found = items
      .map((it) => ({ it, s: score(it, words) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 12)
      .map((x) => x.it);
    return [...found, { kind: "Page" as const, label: `Chercher « ${q.trim()} » dans les archives`, href: `/archives?q=${encodeURIComponent(q.trim())}` }];
  }, [q, items]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  if (!open) return null;

  const go = (it: PaletteItem) => {
    setOpen(false);
    router.push(it.href);
  };
  const onKey = (e: React.KeyboardEvent) => {
    // Saisie en cours de composition (accents, IME) : Entrée valide la lettre, pas le résultat
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter" && results[sel]) {
      e.preventDefault();
      go(results[sel]);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" onKeyDown={onKey}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] animate-[pv-fade_.16s_ease-out] motion-reduce:animate-none" aria-hidden="true" onClick={() => setOpen(false)} />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Recherche rapide"
        className="relative flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line-strong bg-card shadow-[0_24px_60px_rgba(0,0,0,.55)] animate-[pv-pop_.16s_ease-out] motion-reduce:animate-none"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <IconSearch size={18} className="shrink-0 text-subtle" />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls="pv-palette-list"
            aria-activedescendant={results[sel] ? `pv-pal-${sel}` : undefined}
            placeholder="Une vue, un sujet, un thème, une page…"
            className="h-14 w-full bg-transparent text-base text-fg placeholder:text-subtle focus:outline-none"
          />
          <kbd className="shrink-0 rounded-md border border-line-strong px-1.5 py-0.5 text-[11px] text-subtle">Échap</kbd>
        </div>
        <ul ref={list} id="pv-palette-list" role="listbox" className="m-0 max-h-[55dvh] list-none overflow-y-auto p-1.5">
          {results.map((it, i) => (
            <li
              key={`${it.kind}-${it.href}`}
              id={`pv-pal-${i}`}
              data-i={i}
              role="option"
              aria-selected={i === sel}
              onMouseMove={() => setSel(i)}
              onClick={() => go(it)}
              className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ${i === sel ? "bg-raised" : ""}`}
            >
              <span className="w-12 shrink-0 text-[11px] uppercase tracking-wide text-subtle">{it.kind}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={`truncate text-sm ${i === sel ? "text-fg" : "text-body"}`}>{it.label}</span>
                {it.hint && <span className="truncate text-xs text-subtle">{it.hint}</span>}
              </span>
              {i === sel && <IconNext size={15} className="shrink-0 text-accent" />}
            </li>
          ))}
        </ul>
        <p className="m-0 border-t border-line px-4 py-2 text-[11px] text-subtle">Flèches pour choisir, Entrée pour ouvrir. Ctrl K pour rouvrir n&apos;importe où.</p>
      </div>
    </div>
  );
}

/** Bouton du menu qui ouvre la recherche */
export function PaletteButton({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE))}
      aria-label="Rechercher (Ctrl K)"
      className={className}
    >
      <IconSearch size={18} />
      <span className="sr-only md:not-sr-only">Rechercher</span>
      <kbd className="ml-auto hidden rounded-md border border-line-strong px-1.5 py-0.5 text-[11px] font-normal text-subtle md:inline">Ctrl K</kbd>
    </button>
  );
}
