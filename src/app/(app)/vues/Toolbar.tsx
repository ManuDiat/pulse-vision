"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { IconChevron, IconClock, IconClose, IconInfo, IconMore, IconSettings } from "@/components/Icons";
import { useFocusTrap } from "@/components/useFocusTrap";

/**
 * Barre d'outils d'une vue (version 1 « Ligne claire », choisie par Emmanuel le 30/11) :
 * la question derrière (i), la période en menu, les filtres dans un volet, l'avis dans « ⋯ ».
 */

const iconBtn =
  "inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none";
const pillBtn = (on: boolean) =>
  `inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/60 bg-accent-soft text-accent-fg" : "border-line-strong bg-card text-fg hover:border-subtle"
  }`;
const panel = "absolute z-40 mt-2 rounded-2xl border border-line-strong bg-card p-3 shadow-[0_18px_40px_rgba(0,0,0,.45)] animate-[pv-pop_.16s_ease-out] motion-reduce:animate-none";

/** Ferme au clic en dehors et à Échap */
function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        // Le focus revient sur le bouton qui a ouvert le menu
        ref.current?.querySelector<HTMLElement>("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

function Popover({ label, buttonClass, button, children, align = "right", className = "" }: { label: string; buttonClass: string; button: (open: boolean) => React.ReactNode; children: React.ReactNode; align?: "left" | "right"; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className={buttonClass}>
        {button(open)}
      </button>
      <div id={id} hidden={!open} className={`${panel} ${align === "right" ? "right-0" : "left-0"} ${className}`}>
        {open && children}
      </div>
    </div>
  );
}

/** (i) : la question à laquelle répond la vue */
export function InfoButton({ question }: { question: string }) {
  return (
    <Popover label="À quoi sert cette vue" align="left" buttonClass={`${iconBtn} size-9`} className="w-80 max-w-[calc(100vw-2rem)] text-sm leading-relaxed text-body" button={() => <IconInfo size={18} />}>
      {question}
    </Popover>
  );
}

/** Période en menu ; absente des vues qui ne s'en servent pas */
export function PeriodMenu({ items, current }: { items: { key: string; label: string; href: string; on: boolean }[]; current: string }) {
  return (
    <Popover
      label={`Période : ${current}`}
      className="flex w-44 flex-col gap-0.5 p-1.5"
      buttonClass={pillBtn(false)}
      button={(open) => (
        <>
          <IconClock size={16} />
          {current}
          <IconChevron size={14} className={`text-subtle transition-transform ${open ? "rotate-180" : ""}`} />
        </>
      )}
    >
      {items.map((it) => (
        <Link key={it.key} href={it.href} aria-current={it.on ? "page" : undefined} className={`flex min-h-10 items-center rounded-lg px-3 text-sm ${it.on ? "bg-accent-soft font-semibold text-accent-fg" : "text-body hover:bg-raised hover:text-fg"}`}>
          {it.label}
        </Link>
      ))}
    </Popover>
  );
}

/** « ⋯ » : ton avis sur la vue (et ce qui ne sert pas tous les jours) */
export function MoreMenu({ children }: { children: React.ReactNode }) {
  return (
    <Popover label="Ton avis sur cette vue et plus" buttonClass={iconBtn} className="w-[min(30rem,calc(100vw-2rem))]" button={() => <IconMore size={18} />}>
      {children}
    </Popover>
  );
}

export type FilterOption = { id: string; label: string; color?: string };
export type FilterGroup = { key: "theme" | "suivi" | "acteur"; title: string; hint?: string; options: FilterOption[]; selected: string[] };

/**
 * Bouton « Filtres » et son volet : thèmes, tes sujets, acteurs repérés ; « Tous » ou plusieurs au choix.
 * Rien ne bouge tant qu'on n'a pas appuyé sur « Appliquer ». Les filtres passent dans l'URL (theme=a,b…).
 */
export function FilterPanel({ groups, note }: { groups: FilterGroup[]; note?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const close = () => setOpen(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, close, ref);
  const sheet = useRef<HTMLElement>(null);
  useFocusTrap(open, sheet);
  const count = groups.reduce((n, g) => n + g.selected.length, 0);

  const start = () => {
    setDraft(Object.fromEntries(groups.map((g) => [g.key, g.selected])));
    setOpen(true);
  };
  const toggle = (key: string, id: string) => setDraft((d) => ({ ...d, [key]: d[key]?.includes(id) ? d[key].filter((x) => x !== id) : [...(d[key] ?? []), id] }));
  const apply = () => {
    const q = new URLSearchParams(search.toString());
    let subjectsChanged = false;
    for (const g of groups) {
      const v = (draft[g.key] ?? []).join(",");
      // Comparés comme ensembles : décocher puis recocher un sujet ne compte pas comme un changement
      const now = new Set(draft[g.key] ?? []);
      if (g.key !== "theme" && (now.size !== g.selected.length || g.selected.some((x) => !now.has(x)))) subjectsChanged = true;
      if (v) q.set(g.key, v);
      else q.delete(g.key);
    }
    // Changer de sujet oublie le choix local de la carte d'un sujet (sinon il primerait)
    if (subjectsChanged) q.delete("sujet");
    close();
    router.push(`${pathname}?${q.toString()}`);
  };
  const chip = (on: boolean) =>
    `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
      on ? "border-accent/60 bg-accent-soft text-accent-fg" : "border-line-strong text-body hover:border-subtle"
    }`;

  return (
    <div ref={ref}>
      <button type="button" onClick={start} aria-expanded={open} className={pillBtn(count > 0)}>
        <IconSettings size={16} />
        Filtres{count > 0 && <span className="tabular-nums"> · {count}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50 animate-[pv-fade_.18s_ease-out] motion-reduce:animate-none" aria-hidden="true" onClick={close} />
          <aside
            ref={sheet}
            role="dialog"
            aria-modal="true"
            aria-label="Filtres"
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col gap-5 overflow-y-auto rounded-t-3xl border-t border-line-strong bg-[#15181e] p-5 animate-[pv-up_.22s_cubic-bezier(.2,.8,.2,1)] motion-reduce:animate-none md:inset-y-0 md:left-auto md:right-0 md:w-[380px] md:max-h-none md:rounded-none md:border-l md:border-t-0 md:p-6 md:animate-[pv-side_.22s_cubic-bezier(.2,.8,.2,1)]"
          >
            <div className="flex items-center justify-between">
              <h2 className="m-0 font-serif text-2xl font-bold text-fg">Filtres</h2>
              <button type="button" onClick={close} aria-label="Fermer" className={iconBtn}>
                <IconClose size={18} />
              </button>
            </div>
            {groups.map((g) => {
              const sel = draft[g.key] ?? [];
              return (
                <fieldset key={g.key} className="m-0 flex flex-col gap-2.5 border-0 p-0">
                  <legend className="mb-2.5 p-0 text-sm font-semibold text-fg">
                    {g.title} {g.hint && <span className="text-xs font-normal text-subtle">{g.hint}</span>}
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" aria-pressed={!sel.length} onClick={() => setDraft((d) => ({ ...d, [g.key]: [] }))} className={chip(!sel.length)}>
                      Tous
                    </button>
                    {g.options.map((o) => (
                      <button key={o.id} type="button" aria-pressed={sel.includes(o.id)} onClick={() => toggle(g.key, o.id)} className={chip(sel.includes(o.id))}>
                        {o.color && <span className="inline-block size-2 rounded-full" style={{ background: o.color }} aria-hidden="true" />}
                        {o.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
              );
            })}
            {note && <p className="m-0 text-xs leading-relaxed text-subtle">{note}</p>}
            <div className="mt-auto flex gap-2 pt-2">
              <button type="button" onClick={() => setDraft({})} className="h-11 rounded-xl border border-line-strong px-4 text-sm text-body hover:text-fg">
                Tout effacer
              </button>
              <button type="button" onClick={apply} className="h-11 flex-1 rounded-xl bg-accent text-sm font-semibold text-[#1a1408] hover:brightness-110">
                Appliquer
              </button>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
