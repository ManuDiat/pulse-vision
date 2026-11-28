"use client";
/**
 * Petits composants client des vues « formats d'écran » (lot 17) : lien de fenêtre détachée, volets à onglets, kanban de lecture.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** 173. Ouvre la news dans une fenêtre à part (toujours la même), la liste reste utilisable */
export function DetachLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="pv-lecture"
      onClick={(e) => {
        const w = window.open(href, "pv-lecture", "popup,width=720,height=860");
        if (w) {
          e.preventDefault();
          w.focus();
        }
      }}
      aria-label={`Ouvrir à part : ${label}`}
      className={`inline-flex min-h-9 shrink-0 items-center rounded-full border border-line-strong px-3 text-xs text-muted hover:border-accent/50 hover:text-fg ${focusRing}`}
    >
      Ouvrir à part
    </a>
  );
}

/** 174. Volets : onglets sur écran étroit, colonnes côte à côte sur grand écran */
export function Volets({ panels }: { panels: { key: string; label: string; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent) => {
    const n = panels.length;
    const to = e.key === "ArrowRight" ? (active + 1) % n : e.key === "ArrowLeft" ? (active - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setActive(to);
    refs.current[to]?.focus();
  };
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Volets de la news" className="flex gap-1 border-b border-line-strong lg:hidden" onKeyDown={onKey}>
        {panels.map((p, i) => (
          <button
            key={p.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`volet-tab-${p.key}`}
            aria-selected={i === active}
            aria-controls={`volet-${p.key}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`min-h-11 flex-1 rounded-t-xl border border-b-0 px-2 text-sm ${focusRing} ${i === active ? "border-line-strong bg-card font-semibold text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {panels.map((p, i) => (
          <section
            key={p.key}
            id={`volet-${p.key}`}
            role="tabpanel"
            aria-labelledby={`volet-tab-${p.key}`}
            className={`${i === active ? "flex" : "hidden"} min-w-0 flex-col gap-2 rounded-xl border border-line p-4 lg:flex`}
          >
            <h2 className="m-0 hidden text-xs font-semibold uppercase tracking-wide text-subtle lg:block">{p.label}</h2>
            {p.content}
          </section>
        ))}
      </div>
    </div>
  );
}

/** 187. Kanban de lecture : trois colonnes, mémorisées sur cet appareil */
export type KanbanItem = { id: number; title: string; href: string; color: string; note: string };
type Col = "lire" | "lu" | "suivre";
const COLS: { key: Col; name: string }[] = [
  { key: "lire", name: "À lire" },
  { key: "lu", name: "Lu" },
  { key: "suivre", name: "À suivre" },
];
const KEY = "pv-kanban";
export function Kanban({ items }: { items: KanbanItem[] }) {
  const [state, setState] = useState<Record<string, Col>>({});
  const [ready, setReady] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<Col | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      const s = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      const clean: Record<string, Col> = {};
      for (const [k, v] of Object.entries(s)) if (v === "lu" || v === "suivre" || v === "lire") clean[k] = v;
      setState(clean);
    } catch {}
    setReady(true);
  }, []);
  const move = (id: number, col: Col) => {
    const next: Record<string, Col> = { ...state, [id]: col };
    if (col === "lire") delete next[id];
    setState(next);
    const it = items.find((x) => x.id === id);
    setMsg(`« ${it?.title ?? "News"} » déplacée dans ${COLS.find((c) => c.key === col)!.name}.`);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      setMsg("Le classement n'a pas pu être mémorisé sur cet appareil.");
    }
  };
  const colOf = (id: number): Col => state[id] ?? "lire";
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="m-0 min-h-5 text-xs text-subtle">
        {msg}
      </p>
      <div className={`grid gap-3 md:grid-cols-3 ${ready ? "" : "opacity-60"}`}>
        {COLS.map((c) => {
          const list = items.filter((x) => colOf(x.id) === c.key);
          return (
            <section
              key={c.key}
              aria-labelledby={`kb-${c.key}`}
              onDragOver={(e) => {
                if (drag == null) return;
                e.preventDefault();
                setOver(c.key);
              }}
              onDragLeave={() => setOver((o) => (o === c.key ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                if (drag != null) move(drag, c.key);
                setDrag(null);
                setOver(null);
              }}
              className={`flex min-h-40 flex-col gap-2 rounded-xl border p-3 ${over === c.key ? "border-accent bg-accent-soft/40" : "border-line bg-card"}`}
            >
              <h2 id={`kb-${c.key}`} className="m-0 flex items-baseline justify-between text-sm font-semibold text-fg">
                {c.name} <span className="text-xs font-normal tabular-nums text-subtle">{list.length}</span>
              </h2>
              {list.length === 0 && <p className="m-0 text-xs text-subtle">Vide. Glisse une carte ici ou utilise ses boutons.</p>}
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {list.map((it) => (
                  <li
                    key={it.id}
                    draggable
                    onDragStart={(e) => {
                      setDrag(it.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOver(null);
                    }}
                    className={`flex cursor-grab flex-col gap-2 rounded-lg border border-line-strong bg-bg p-3 ${drag === it.id ? "opacity-50" : ""}`}
                  >
                    <Link href={it.href} className={`flex items-baseline gap-2 text-sm text-body hover:text-fg ${focusRing}`}>
                      <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: it.color }} aria-hidden="true" />
                      {it.title}
                    </Link>
                    <span className="text-[11px] text-subtle">{it.note}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {COLS.filter((o) => o.key !== c.key).map((o) => (
                        <button
                          key={o.key}
                          type="button"
                          onClick={() => move(it.id, o.key)}
                          aria-label={`Déplacer « ${it.title} » dans ${o.name}`}
                          className={`min-h-9 rounded-full border border-line-strong px-3 text-xs text-muted hover:border-accent/50 hover:text-fg ${focusRing}`}
                        >
                          Vers {o.name}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
