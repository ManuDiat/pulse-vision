"use client";
/**
 * Composants client du lot 19 : palette de commandes (Ctrl+K), signets de dossiers, tri à l'aveugle.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { sameWord, termsOf, wordsOf } from "@/lib/words";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const smallBtn = `inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-xs text-muted hover:border-accent/50 hover:text-fg disabled:opacity-40 ${focusRing}`;

/** 151. Palette de commandes : Ctrl+K (ou Cmd+K) place le curseur dans la recherche ; flèches et Entrée pour ouvrir */
export type PaletteItem = { kind: string; label: string; href: string };
export function Palette({ items }: { items: PaletteItem[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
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
  const terms = termsOf(q);
  const hits = terms.length ? items.filter((_, i) => terms.every((w) => words[i].some((x) => sameWord(x, w) || (w.length >= 3 && x.startsWith(w))))).slice(0, 30) : [];
  const total = terms.length ? items.filter((_, i) => terms.every((w) => words[i].some((x) => sameWord(x, w) || (w.length >= 3 && x.startsWith(w))))).length : 0;
  const cur = Math.min(sel, Math.max(0, hits.length - 1));
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="palette-q" className="text-sm text-body">
        Chercher une news, un dossier, une source ou une page (raccourci : Ctrl+K)
      </label>
      <input
        ref={input}
        id="palette-q"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls="palette-list"
        aria-activedescendant={hits.length ? `pal-${cur}` : undefined}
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
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSel((s) => Math.min(s + 1, hits.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSel((s) => Math.max(0, s - 1));
          } else if (e.key === "Enter" && hits[cur]) {
            e.preventDefault();
            router.push(hits[cur].href);
          } else if (e.key === "Escape") setQ("");
        }}
        className="min-h-12 rounded-xl border border-line-strong bg-card px-4 text-base text-body placeholder:text-subtle focus:border-accent focus:outline-2 focus:outline-offset-2 focus:outline-accent"
      />
      <p role="status" className="m-0 text-xs text-subtle">
        {!terms.length ? `${items.length} éléments cherchables.` : total ? `${total} résultat${total > 1 ? "s" : ""}${total > hits.length ? `, ${hits.length} affichés` : ""}. Flèches puis Entrée pour ouvrir.` : "Aucun résultat."}
      </p>
      {hits.length > 0 && (
        <ul id="palette-list" role="listbox" aria-label="Résultats" className="m-0 flex list-none flex-col rounded-xl border border-line p-1">
          {hits.map((it, i) => (
            <li key={`${it.kind}-${it.href}`} id={`pal-${i}`} role="option" aria-selected={i === cur}>
              <Link
                href={it.href}
                tabIndex={-1}
                onMouseEnter={() => setSel(i)}
                className={`flex min-h-11 items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere] ${i === cur ? "bg-accent-soft text-fg" : "text-body hover:text-fg"}`}
              >
                <span className="min-w-0">{it.label}</span>
                <span className="shrink-0 text-xs text-subtle">{it.kind}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 167. Signets de dossiers : épingler des dossiers sur cet appareil et voir leurs nouveautés depuis la dernière visite */
export type BookmarkDossier = { id: number; name: string; href: string; episodes: { id: number; at: number }[] };
const BM_KEY = "pv-signets";
export function Bookmarks({ dossiers }: { dossiers: BookmarkDossier[] }) {
  const [pins, setPins] = useState<Record<string, number>>({});
  const [ready, setReady] = useState(false);
  const [stored, setStored] = useState(true);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    try {
      const raw = localStorage.getItem(BM_KEY);
      const s = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(s)) if (/^\d+$/.test(k) && typeof v === "number") clean[k] = v;
      setPins(clean);
    } catch {
      setStored(false);
    }
    setReady(true);
  }, []);
  const save = (next: Record<string, number>, text: string) => {
    setPins(next);
    try {
      localStorage.setItem(BM_KEY, JSON.stringify(next));
      setMsg(text);
    } catch {
      setStored(false);
      setMsg(`${text} Attention : ce navigateur ne mémorise pas les signets.`);
    }
  };
  const now = Date.now();
  const pinned = dossiers.filter((d) => pins[d.id] != null);
  const others = dossiers.filter((d) => pins[d.id] == null);
  const fresh = (d: BookmarkDossier) => d.episodes.filter((e) => e.at > (pins[d.id] ?? now)).length;
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="m-0 min-h-5 text-xs text-subtle">
        {!ready ? "Chargement des signets…" : !stored && !msg ? "Ce navigateur ne permet pas de mémoriser les signets." : msg}
      </p>
      <section className="flex flex-col gap-2" aria-labelledby="bm-pinned">
        <h2 id="bm-pinned" className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
          Mes signets {ready ? `(${pinned.length})` : ""}
        </h2>
        {ready && !pinned.length && <p className="m-0 text-sm text-muted">Aucun dossier épinglé. Épingle un dossier ci-dessous pour suivre ses nouveautés.</p>}
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {pinned.map((d) => {
            const n = fresh(d);
            return (
              <li key={d.id} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
                <Link href={d.href} className="min-w-0 font-semibold text-fg [overflow-wrap:anywhere] hover:text-accent">
                  {d.name}
                </Link>
                <span className="flex flex-wrap items-center gap-2">
                  <span className={`text-xs tabular-nums ${n ? "font-semibold text-accent-fg" : "text-subtle"}`}>{n ? `${n} nouveauté${n > 1 ? "s" : ""}` : "rien de neuf"}</span>
                  <button type="button" className={smallBtn} onClick={() => save({ ...pins, [d.id]: Date.now() }, `« ${d.name} » marqué comme vu.`)} disabled={!n}>
                    Marquer comme vu
                  </button>
                  <button
                    type="button"
                    className={smallBtn}
                    onClick={() => {
                      const next = { ...pins };
                      delete next[d.id];
                      save(next, `« ${d.name} » retiré des signets.`);
                    }}
                    aria-label={`Retirer « ${d.name} » des signets`}
                  >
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
        <ul className="m-0 flex list-none flex-col p-0">
          {others.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-b-0">
              <Link href={d.href} className="min-w-0 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                {d.name} <span className="text-xs text-subtle">({d.episodes.length})</span>
              </Link>
              <button type="button" disabled={!ready} className={smallBtn} onClick={() => save({ ...pins, [d.id]: Date.now() }, `« ${d.name} » épinglé.`)} aria-label={`Épingler « ${d.name} »`}>
                Épingler
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** 140. Tri à l'aveugle : ranger quelques titres soi-même, puis révéler leur rang calculé */
export type BlindItem = { id: number; title: string; href: string; rank: number };
export function BlindSort({ items }: { items: BlindItem[] }) {
  // Ordre de départ fixe (par identifiant), sans lien avec le rang calculé
  const [order, setOrder] = useState(() => [...items].sort((a, b) => a.id - b.id));
  const [shown, setShown] = useState(false);
  const [msg, setMsg] = useState("");
  const refs = useRef(new Map<number, HTMLButtonElement | null>());
  const move = (i: number, d: number, dir: "up" | "down") => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    setMsg(`« ${order[i].title} » en position ${j + 1}.`);
    requestAnimationFrame(() => refs.current.get(order[i].id * 2 + (dir === "up" ? 0 : 1))?.focus());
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
                <>
                  <button
                    type="button"
                    ref={(el) => {
                      refs.current.set(it.id * 2, el);
                    }}
                    className={smallBtn}
                    disabled={i === 0}
                    onClick={() => move(i, -1, "up")}
                    aria-label={`Monter « ${it.title} »`}
                  >
                    Monter
                  </button>
                  <button
                    type="button"
                    ref={(el) => {
                      refs.current.set(it.id * 2 + 1, el);
                    }}
                    className={smallBtn}
                    disabled={i === order.length - 1}
                    onClick={() => move(i, 1, "down")}
                    aria-label={`Descendre « ${it.title} »`}
                  >
                    Descendre
                  </button>
                </>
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
