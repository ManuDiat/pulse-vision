"use client";
/**
 * Petits composants client des vues « formats d'écran » (lot 17) : fenêtre détachée, volets, saut vers un titre,
 * navigation entre feuillets et kanban de lecture.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const smallBtn = `inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-xs text-muted hover:border-accent/50 hover:text-fg disabled:opacity-40 ${focusRing}`;

/** 173. Ouvre la news dans une fenêtre de lecture nommée (toujours la même) ; les clics avec touche gardent leur comportement */
export function DetachLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="pv-lecture"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        const w = window.open(href, "pv-lecture", "popup,width=720,height=860");
        if (w) {
          e.preventDefault();
          w.focus();
        }
      }}
      aria-label={`Ouvrir à part : ${label}`}
      className={`${smallBtn} shrink-0`}
    >
      Ouvrir à part
    </a>
  );
}

function useWide(query = "(min-width: 1024px)") {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    setWide(mq.matches);
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return wide;
}

/** 174. Volets : onglets sur écran étroit, sections nommées côte à côte sur grand écran */
export function Volets({ panels }: { panels: { key: string; label: string; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(0);
  const wide = useWide();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent) => {
    const n = panels.length;
    const to = e.key === "ArrowRight" ? (active + 1) % n : e.key === "ArrowLeft" ? (active - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setActive(to);
    refs.current[to]?.focus();
  };
  if (wide)
    return (
      <div className="grid gap-4 lg:grid-cols-3">
        {panels.map((p) => (
          <section key={p.key} aria-labelledby={`volet-h-${p.key}`} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line p-4">
            <h2 id={`volet-h-${p.key}`} className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
              {p.label}
            </h2>
            {p.content}
          </section>
        ))}
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Volets de la news" className="flex gap-1 border-b border-line-strong" onKeyDown={onKey}>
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
            className={`min-h-11 min-w-0 flex-1 rounded-t-xl border border-b-0 px-2 text-sm ${focusRing} ${i === active ? "border-line-strong bg-card font-semibold text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {panels.map((p, i) => (
        <section
          key={p.key}
          id={`volet-${p.key}`}
          role="tabpanel"
          tabIndex={0}
          aria-labelledby={`volet-tab-${p.key}`}
          hidden={i !== active}
          className={`min-w-0 flex-col gap-2 rounded-xl border border-line p-4 ${i === active ? "flex" : ""} ${focusRing}`}
        >
          {p.content}
        </section>
      ))}
    </div>
  );
}

/** 178. Aller directement à un titre de la liste : choix natif, puis focus sur le lien du titre */
export function JumpToTitle({ options }: { options: { id: number; label: string; group: string }[] }) {
  const groups = [...new Set(options.map((o) => o.group))];
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="jump-title" className="text-sm text-body">
        Aller au titre
      </label>
      <select
        id="jump-title"
        defaultValue=""
        onChange={(e) => {
          const el = document.getElementById(`n-${e.target.value}`);
          if (!el) return;
          const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
          el.querySelector<HTMLAnchorElement>("a")?.focus({ preventScroll: true });
          history.replaceState(null, "", `#n-${e.target.value}`);
        }}
        className={`min-h-11 w-full max-w-full rounded-xl border border-line-strong bg-card px-3 text-sm text-body ${focusRing}`}
      >
        <option value="" disabled>
          Choisir un titre…
        </option>
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {options
              .filter((o) => o.group === g)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** 179. Boutons pour passer au feuillet voisin dans une rangée qui défile */
export function SheetNav({ target }: { target: string }) {
  const go = (d: number) => {
    const row = document.getElementById(target);
    if (!row) return;
    const first = row.firstElementChild as HTMLElement | null;
    const step = first ? first.offsetWidth + 16 : row.clientWidth;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollBy({ left: d * step, behavior: reduce ? "auto" : "smooth" });
  };
  return (
    <div className="flex gap-2">
      <button type="button" onClick={() => go(-1)} className={smallBtn} aria-controls={target}>
        Feuillet précédent
      </button>
      <button type="button" onClick={() => go(1)} className={smallBtn} aria-controls={target}>
        Feuillet suivant
      </button>
    </div>
  );
}

/** 187. Kanban de lecture : trois colonnes, mémorisées sur cet appareil (une clé par news, synchronisée entre onglets) */
export type KanbanItem = { id: number; title: string; href: string; color: string; note: string };
type Col = "lire" | "lu" | "suivre";
const COLS: { key: Col; name: string }[] = [
  { key: "lire", name: "À lire" },
  { key: "lu", name: "Lu" },
  { key: "suivre", name: "À suivre" },
];
const OLD_KEY = "pv-kanban";
const keyOf = (id: number) => `pv-kanban:${id}`;
const isCol = (v: unknown): v is Col => v === "lire" || v === "lu" || v === "suivre";
export function Kanban({ items }: { items: KanbanItem[] }) {
  const [state, setState] = useState<Record<number, Col>>({});
  const [status, setStatus] = useState<"loading" | "ok" | "nostore">("loading");
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<Col | null>(null);
  const [msg, setMsg] = useState("");
  const focusNext = useRef<number | null>(null);
  useEffect(() => {
    const read = () => {
      const next: Record<number, Col> = {};
      for (const it of items) {
        const v = localStorage.getItem(keyOf(it.id));
        if (isCol(v) && v !== "lire") next[it.id] = v;
      }
      return next;
    };
    try {
      // Reprise de l'ancienne clé unique
      const old = localStorage.getItem(OLD_KEY);
      if (old) {
        for (const [k, v] of Object.entries(JSON.parse(old) as Record<string, unknown>)) if (isCol(v) && v !== "lire" && !localStorage.getItem(`pv-kanban:${k}`)) localStorage.setItem(`pv-kanban:${k}`, v);
        localStorage.removeItem(OLD_KEY);
      }
      setState(read());
      setStatus("ok");
    } catch {
      setStatus("nostore");
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key && !e.key.startsWith("pv-kanban:")) return;
      try {
        setState(read());
      } catch {}
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [items]);
  useEffect(() => {
    if (focusNext.current == null) return;
    document.querySelector<HTMLAnchorElement>(`[data-kb="${focusNext.current}"] a`)?.focus();
    focusNext.current = null;
  });
  const move = (id: number, col: Col, keepFocus: boolean) => {
    const next = { ...state };
    if (col === "lire") delete next[id];
    else next[id] = col;
    setState(next);
    if (keepFocus) focusNext.current = id;
    const it = items.find((x) => x.id === id);
    const done = `« ${it?.title ?? "News"} » déplacée dans ${COLS.find((c) => c.key === col)!.name}.`;
    try {
      if (col === "lire") localStorage.removeItem(keyOf(id));
      else localStorage.setItem(keyOf(id), col);
      setMsg(done);
    } catch {
      setMsg(`${done} Attention : le classement n'a pas pu être mémorisé sur cet appareil.`);
    }
  };
  const colOf = (id: number): Col => state[id] ?? "lire";
  const locked = status === "loading";
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="m-0 min-h-5 text-xs text-subtle">
        {locked ? "Chargement du classement…" : status === "nostore" && !msg ? "Ce navigateur ne permet pas de mémoriser le classement : il sera perdu en quittant la page." : msg}
      </p>
      <div className="grid gap-3 md:grid-cols-3" aria-busy={locked}>
        {COLS.map((c) => {
          const list = locked ? [] : items.filter((x) => colOf(x.id) === c.key);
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
                if (drag != null) move(drag, c.key, false);
                setDrag(null);
                setOver(null);
              }}
              className={`flex min-h-40 min-w-0 flex-col gap-2 rounded-xl border p-3 ${over === c.key ? "border-accent bg-accent-soft/40" : "border-line bg-card"}`}
            >
              <h2 id={`kb-${c.key}`} className="m-0 flex items-baseline justify-between text-sm font-semibold text-fg">
                {c.name} <span className="text-xs font-normal tabular-nums text-subtle">{locked ? "…" : list.length}</span>
              </h2>
              {!locked && list.length === 0 && <p className="m-0 text-xs text-subtle">Vide. Glisse une carte ici ou utilise ses boutons.</p>}
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {list.map((it) => (
                  <li
                    key={it.id}
                    data-kb={it.id}
                    draggable
                    onDragStart={(e) => {
                      setDrag(it.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => {
                      setDrag(null);
                      setOver(null);
                    }}
                    className={`flex min-w-0 cursor-grab flex-col gap-2 rounded-lg border border-line-strong bg-bg p-3 ${drag === it.id ? "opacity-50" : ""}`}
                  >
                    <Link href={it.href} className={`flex items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg ${focusRing}`}>
                      <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: it.color }} aria-hidden="true" />
                      {it.title}
                    </Link>
                    <span className="text-[11px] text-subtle">{it.note}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {COLS.filter((o) => o.key !== c.key).map((o) => (
                        <button key={o.key} type="button" onClick={() => move(it.id, o.key, true)} aria-label={`Déplacer « ${it.title} » dans ${o.name}`} className={smallBtn}>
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
