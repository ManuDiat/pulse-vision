"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { ReadLangSwitch } from "./ReadLang";
import { PaletteButton } from "./CommandPalette";
import {
  CategoryIcon,
  IconAdd,
  IconArchive,
  IconFollow,
  IconBrand,
  IconInteresting,
  IconMilestone,
  IconBriefing,
  IconFeed,
  IconSettings,
  IconViews,
  IconHome,
  IconQuestion,
  IconReport,
  IconStatus,
  IconLab,
  IconChevron,
  IconPin,
  IconUnpin,
  IconMore,
  IconClose,
  IconCollapse,
  IconExpand,
  IconTag,
} from "./Icons";
import type { MenuLive } from "@/lib/menu-live";

type Category = { slug: string; name: string };
type Topic = { id: number; slug: string; name: string };
type Entry = { href: string; label: string; short?: string; Icon: ComponentType<{ size?: number; className?: string }> };

const MAIN: Entry[] = [
  { href: "/accueil", label: "Accueil", Icon: IconHome },
  { href: "/", label: "Briefing", Icon: IconBriefing },
  { href: "/fil", label: "Fil", Icon: IconFeed },
  { href: "/questions", label: "Mes questions", short: "Questions", Icon: IconQuestion },
  { href: "/vues", label: "Vues", Icon: IconViews },
  { href: "/archives", label: "Archives", Icon: IconArchive },
  { href: "/archives?avis=interessant", label: "Mes intéressants", short: "Intéressants", Icon: IconInteresting },
  { href: "/frise", label: "Dates clés", Icon: IconMilestone },
  { href: "/bilans", label: "Bilans", Icon: IconReport },
  { href: "/statut", label: "Statut", Icon: IconStatus },
  { href: "/labo", label: "Labo", Icon: IconLab },
  { href: "/reglages", label: "Réglages", Icon: IconSettings },
];

// Préférences du menu, mémorisées sur cet appareil seulement
const PINS_KEY = "pv_menu_pins";
const FOLD_KEY = "pv_menu_open";
const DEFAULT_PINS = ["/", "/fil", "/questions", "/vues"];
type Fold = { suivis: boolean; themes: boolean; reste: boolean };
const DEFAULT_FOLD: Fold = { suivis: true, themes: false, reste: false };
const COMPACT_KEY = "pv_menu_compact";
type Flyout = null | "suivis" | "themes" | "reste";

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...(fallback as object), ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {}
}

/** « il y a 12 min », « il y a 3 h » */
function ago(iso: string, now: number) {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
}

/**
 * Menu vivant : pages épinglées en haut, sujets suivis triés par activité (24 h) avec leurs nouveautés,
 * thèmes et autres pages pliés. Sur ordinateur, colonne qui défile ; sur téléphone, barre du bas et tiroir.
 */
export function SideNav({ categories, topics, failing = 0, live }: { categories: Category[]; topics: Topic[]; failing?: number; live: MenuLive }) {
  const path = usePathname();
  const params = useSearchParams();
  const cat = path === "/fil" ? params.get("cat") : null;
  const sujet = path === "/fil" ? params.get("sujet") : null;
  const liked = path === "/archives" && params.get("avis") === "interessant";

  const [pins, setPins] = useState<string[]>(DEFAULT_PINS);
  const [fold, setFold] = useState<Fold>(DEFAULT_FOLD);
  const [sheet, setSheet] = useState<null | "suivis" | "plus">(null);
  const [now, setNow] = useState<number | null>(null);
  // Ordinateur : menu replié en rail d'icônes ; une famille s'ouvre alors en panneau à côté
  const [compact, setCompact] = useState(false);
  const [flyout, setFlyout] = useState<Flyout>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem(PINS_KEY);
      const arr = v ? (JSON.parse(v) as unknown) : null;
      if (Array.isArray(arr)) setPins(arr.filter((h): h is string => typeof h === "string" && MAIN.some((m) => m.href === h)));
    } catch {}
    setFold(load(FOLD_KEY, DEFAULT_FOLD));
    try {
      setCompact(localStorage.getItem(COMPACT_KEY) === "1");
    } catch {}
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  // Le tiroir mobile se ferme dès qu'on change de page
  useEffect(() => {
    setSheet(null);
    setFlyout(null);
  }, [path, params]);
  useEffect(() => {
    if (!sheet && !flyout) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSheet(null);
      setFlyout(null);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [sheet, flyout]);
  const toggleCompact = () =>
    setCompact((c) => {
      try {
        localStorage.setItem(COMPACT_KEY, c ? "0" : "1");
      } catch {}
      setFlyout(null);
      return !c;
    });
  // Touche [ : replier ou déplier le menu (sauf pendant une saisie)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      toggleCompact();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const togglePin = (href: string) => {
    const next = pins.includes(href) ? pins.filter((h) => h !== href) : [...pins, href];
    setPins(next);
    save(PINS_KEY, next);
  };
  const toggleFold = (k: keyof Fold) => {
    const next = { ...fold, [k]: !fold[k] };
    setFold(next);
    save(FOLD_KEY, next);
  };

  const isActive = (href: string) =>
    href === "/"
      ? path === "/"
      : href === "/archives?avis=interessant"
        ? liked
        : href === "/archives"
          ? path === "/archives" && !liked
          : path === href && !(href === "/fil" && (cat || sujet));

  const pinned = pins.map((h) => MAIN.find((m) => m.href === h)).filter((m): m is Entry => !!m);
  const rest = MAIN.filter((m) => !pins.includes(m.href));
  const restActive = rest.some((m) => isActive(m.href));

  // Sujets du plus actif au moins actif sur 24 h ; à égalité, l'ordre choisi dans les Réglages
  const ranked = useMemo(() => {
    const sum = (t: Topic) => (live.topics[t.id]?.buckets ?? []).reduce((a, b) => a + b, 0);
    return topics.map((t, i) => ({ t, i, n: sum(t), fresh: live.topics[t.id]?.fresh ?? 0 })).sort((a, b) => b.n - a.n || b.fresh - a.fresh || a.i - b.i);
  }, [topics, live.topics]);
  const peak = Math.max(1, ...topics.flatMap((t) => live.topics[t.id]?.buckets ?? []));
  const freshTopics = ranked.reduce((a, r) => a + r.fresh, 0);

  const count = (href: string) => (href === "/fil" ? live.filNew : null);

  const row = (active: boolean) =>
    `flex min-h-9 flex-1 items-center gap-2.5 overflow-hidden whitespace-nowrap rounded-lg px-3 text-sm transition ${
      active ? "bg-card font-semibold text-fg" : "text-muted hover:bg-card/60 hover:text-fg"
    }`;

  const Fresh = ({ n, label }: { n: number | null; label: string }) =>
    n ? (
      <span title={label} className="ml-auto rounded-full bg-fresh-soft px-1.5 py-px text-[11px] font-semibold tabular-nums text-fresh">
        {n > 99 ? "99+" : n}
        <span className="sr-only"> {label}</span>
      </span>
    ) : null;

  const RailDot = ({ n }: { n: number }) => (
    <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-fresh px-1 text-[9px] font-bold text-bg">
      {n > 99 ? "99+" : n}
    </span>
  );

  const Alert = () =>
    failing > 0 ? (
      <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-rose-500/20 px-1 text-[11px] font-semibold text-rose-200">
        {failing}
        <span className="sr-only"> source{failing > 1 ? "s" : ""} en erreur à la dernière collecte</span>
      </span>
    ) : null;

  const page = (m: Entry, isPinned: boolean) => {
    const active = isActive(m.href);
    const alert = m.href === "/reglages" && failing > 0;
    const n = count(m.href);
    return (
      <li key={m.href} className="group/row relative flex items-center">
        <Link href={alert && !active ? "/reglages?filtre=erreur" : m.href} aria-current={active ? "page" : undefined} className={`${row(active)} pr-9`}>
          <m.Icon size={18} className={active ? "text-accent" : ""} />
          <span className="truncate">{m.label}</span>
          {alert ? <Alert /> : <Fresh n={n} label="nouvelles depuis ta dernière visite" />}
        </Link>
        <button
          type="button"
          onClick={() => togglePin(m.href)}
          aria-label={isPinned ? `Retirer ${m.label} des épinglés` : `Épingler ${m.label} en haut du menu`}
          title={isPinned ? "Retirer des épinglés" : "Épingler en haut"}
          className="absolute right-1 grid h-7 w-7 place-items-center rounded-md text-subtle opacity-100 transition hover:bg-raised hover:text-fg focus-visible:opacity-100 md:opacity-0 md:group-hover/row:opacity-100"
        >
          {isPinned ? <IconUnpin size={14} /> : <IconPin size={14} />}
        </button>
      </li>
    );
  };

  const Heading = ({ k, title, extra, badge }: { k: keyof Fold; title: string; extra?: React.ReactNode; badge?: React.ReactNode }) => (
    <button
      type="button"
      onClick={() => toggleFold(k)}
      aria-expanded={fold[k] || (k === "reste" && restActive)}
      className="mt-5 flex w-full items-center gap-2 rounded-md px-3 py-1 text-left text-[11px] font-semibold uppercase tracking-widest text-subtle hover:text-muted"
    >
      <span className="truncate">{title}</span>
      {extra}
      <span className="ml-auto flex items-center gap-2">
        {badge}
        <IconChevron size={14} className={`transition ${fold[k] || (k === "reste" && restActive) ? "" : "-rotate-90"}`} />
      </span>
    </button>
  );

  const pinnedSection = (
    <>
      <p className="mt-5 flex items-center gap-2 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-subtle">
        Épinglés <IconPin size={12} className="ml-auto" />
      </p>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{pinned.map((m) => page(m, true))}</ul>
      {pinned.length === 0 && <p className="px-3 py-1 text-xs text-subtle">Épingle tes pages favorites depuis « Tout le reste ».</p>}
    </>
  );

  const suivisList = (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {ranked.map(({ t, n, fresh }) => {
        const on = sujet === t.slug;
        const b = live.topics[t.id]?.buckets ?? [];
        return (
          <li key={t.slug} className="flex">
            <Link href={`/fil?sujet=${encodeURIComponent(t.slug)}`} aria-current={on ? "page" : undefined} className={row(on)}>
              <IconFollow className={on ? "text-accent" : "text-subtle"} />
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {n > 0 && (
                <span aria-hidden title={`${n} news en 24 h`} className="flex h-3.5 items-end gap-px">
                  {b.map((v, i) => (
                    <span key={i} className="w-[3px] rounded-[1px] bg-accent/85" style={{ height: `${v ? Math.max(2, Math.round((v / peak) * 14)) : 1}px`, opacity: v ? 1 : 0.35 }} />
                  ))}
                </span>
              )}
              <span className="sr-only">{n} news en 24 h</span>
              {fresh > 0 && <Fresh n={fresh} label="nouvelles depuis ta dernière visite" />}
            </Link>
          </li>
        );
      })}
      <li className="flex">
        <Link href="/reglages?onglet=sujets" className={`${row(false)} text-subtle`}>
          <IconAdd className="text-subtle" />
          {topics.length ? "Gérer mes sujets" : "Suivre un sujet"}
        </Link>
      </li>
    </ul>
  );
  const suivisSection = (
    <>
      <Heading k="suivis" title="Mes suivis" extra={<span title="Les plus actifs en haut, sur 24 h" className="shrink-0 text-[10px] font-normal normal-case tracking-normal">· actifs 24 h</span>} />
      {fold.suivis && suivisList}
    </>
  );

  const themesList = (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {categories.map((c) => (
        <li key={c.slug} className="flex">
          <Link href={`/fil?cat=${encodeURIComponent(c.slug)}`} aria-current={cat === c.slug ? "page" : undefined} className={row(cat === c.slug)}>
            <CategoryIcon slug={c.slug} className={cat === c.slug ? "text-accent" : "text-subtle"} />
            <span className="truncate">{c.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
  const themesSection =
    categories.length > 0 ? (
      <>
        <Heading k="themes" title="Thèmes" />
        {fold.themes && themesList}
      </>
    ) : null;

  const resteList = <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{rest.map((m) => page(m, false))}</ul>;
  const resteSection =
    rest.length > 0 ? (
      <>
        <Heading k="reste" title={`Tout le reste · ${rest.length}`} badge={rest.some((m) => m.href === "/reglages") && !(fold.reste || restActive) ? <Alert /> : null} />
        {(fold.reste || restActive) && resteList}
      </>
    ) : null;

  const collectAge = live.lastCollect && now ? now - new Date(live.lastCollect).getTime() : null;
  const dot = collectAge === null ? "bg-subtle" : collectAge < 2 * 3600_000 ? "bg-fresh" : collectAge < 6 * 3600_000 ? "bg-accent" : "bg-rose-400";
  const status = (
    <Link href="/statut" className="flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs text-subtle hover:bg-card/60 hover:text-fg">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      {live.lastCollect && now ? `Collecte ${ago(live.lastCollect, now)}` : "État du site"}
    </Link>
  );

  const pinnedMobile = pinned.slice(0, 3);

  return (
    <>
      {/* Ordinateur : colonne pleine hauteur, seul le milieu défile */}
      <nav aria-label="Navigation" className={`sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-bg ${compact ? "" : "md:flex"}`}>
        <div className="border-b border-line/60 px-4 pb-3 pt-8">
          <Link href="/" aria-label="Pulse Vision, briefing" className="mb-6 flex items-center gap-2.5 px-2 font-serif text-xl font-bold">
            <IconBrand size={22} className="text-accent" />
            Pulse Vision
          </Link>
          <PaletteButton className={`flex w-full gap-2.5 border border-line ${row(false)}`} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
          {pinnedSection}
          {suivisSection}
          {themesSection}
          {resteSection}
        </div>
        <div className="border-t border-line px-4 py-3">
          <p className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-widest text-subtle">News étrangères en</p>
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <ReadLangSwitch compact words />
            </div>
            <button type="button" onClick={toggleCompact} title="Replier le menu (touche [)" aria-label="Replier le menu en icônes" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-subtle hover:bg-card/60 hover:text-fg">
              <IconCollapse size={18} />
            </button>
          </div>
          <div className="mt-1 flex items-center gap-1">
            <div className="flex-1">{status}</div>
            {failing > 0 && (
              <Link href="/reglages?filtre=erreur" title="Sources en erreur à la dernière collecte" className="shrink-0">
                <Alert />
              </Link>
            )}
          </div>
        </div>
      </nav>

      {/* Ordinateur, menu replié : rail d'icônes ; Suivis, Thèmes et le reste s'ouvrent en panneau */}
      {compact && (
        <nav aria-label="Navigation" className="sticky top-0 z-20 hidden h-screen w-16 shrink-0 flex-col items-center border-r border-line bg-[#0d0f13] py-6 md:flex">
          <Link href="/" aria-label="Pulse Vision, briefing" title="Pulse Vision" className="mb-5 grid h-10 w-10 place-items-center">
            <IconBrand size={22} className="text-accent" />
          </Link>
          <PaletteButton className="mb-2 grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-card/60 hover:text-fg [&>span]:hidden [&>kbd]:hidden" />
          <ul className="m-0 flex min-h-0 flex-1 list-none flex-col items-center gap-1 overflow-y-auto p-0">
            {pinned.map((m) => {
              const active = isActive(m.href);
              const n = count(m.href);
              return (
                <li key={m.href}>
                  <Link href={m.href} aria-current={active ? "page" : undefined} title={m.label} className={`relative grid h-10 w-10 place-items-center rounded-lg ${active ? "bg-card text-accent" : "text-muted hover:bg-card/60 hover:text-fg"}`}>
                    <m.Icon size={18} />
                    <span className="sr-only">{m.label}</span>
                    {n ? <RailDot n={n} /> : null}
                  </Link>
                </li>
              );
            })}
            <li aria-hidden className="my-1 w-6 border-t border-line" />
            {(
              [
                ["suivis", "Mes suivis", IconFollow, freshTopics, !!sujet],
                ["themes", "Thèmes", IconTag, 0, !!cat],
                ["reste", `Tout le reste (${rest.length})`, IconMore, 0, restActive],
              ] as const
            ).map(([k, label, Icon, n, on]) =>
              k === "themes" && !categories.length ? null : k === "reste" && !rest.length ? null : (
                <li key={k}>
                  <button
                    type="button"
                    onClick={() => setFlyout(flyout === k ? null : k)}
                    aria-expanded={flyout === k}
                    title={label}
                    className={`relative grid h-10 w-10 place-items-center rounded-lg ${flyout === k ? "bg-accent-soft text-accent" : on ? "bg-card text-accent" : "text-muted hover:bg-card/60 hover:text-fg"}`}
                  >
                    <Icon size={18} />
                    <span className="sr-only">{label}</span>
                    {n ? <RailDot n={n} /> : null}
                    {k === "reste" && failing > 0 && rest.some((m) => m.href === "/reglages") && <span aria-hidden className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />}
                  </button>
                </li>
              ),
            )}
          </ul>
          <Link href="/statut" title={live.lastCollect && now ? `Collecte ${ago(live.lastCollect, now)}` : "État du site"} className="mt-2 grid h-10 w-10 place-items-center rounded-lg hover:bg-card/60">
            <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${dot}`} />
            <span className="sr-only">État du site</span>
          </Link>
          <button type="button" onClick={toggleCompact} title="Déplier le menu (touche [)" aria-label="Déplier le menu" className="grid h-10 w-10 place-items-center rounded-lg text-subtle hover:bg-card/60 hover:text-fg">
            <IconExpand size={18} />
          </button>
          {flyout && (
            <>
              <button type="button" aria-label="Fermer le panneau" onClick={() => setFlyout(null)} className="fixed inset-0 z-10 cursor-default bg-black/30" />
              <div className="absolute left-16 top-0 z-20 flex h-screen w-64 flex-col border-r border-line-strong bg-[#121419] shadow-2xl">
                <div className="flex items-center justify-between px-5 pb-3 pt-7">
                  <span className="font-serif text-lg font-bold text-fg">{flyout === "suivis" ? "Mes suivis" : flyout === "themes" ? "Thèmes" : "Tout le reste"}</span>
                  <button type="button" onClick={() => setFlyout(null)} aria-label="Fermer" className="grid h-8 w-8 place-items-center rounded-md text-subtle hover:text-fg">
                    <IconClose size={16} />
                  </button>
                </div>
                {flyout === "suivis" && <p className="px-5 pb-2 text-xs text-subtle">Les plus actifs en haut, sur 24 h</p>}
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6">{flyout === "suivis" ? suivisList : flyout === "themes" ? themesList : resteList}</div>
              </div>
            </>
          )}
        </nav>
      )}

      {/* Téléphone : barre du haut (marque, état, recherche) ; la langue est dans « Plus » */}
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-bg/90 px-3 py-2.5 backdrop-blur md:hidden">
        <Link href="/" aria-label="Pulse Vision, briefing" className="flex shrink-0 items-center gap-2 px-1 font-serif text-lg font-bold">
          <IconBrand size={22} className="text-accent" />
          <span className="hidden min-[400px]:inline">Pulse Vision</span>
        </Link>
        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <div className="relative ml-auto flex items-center gap-1">
          <PaletteButton className="grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-card/60" />
        </div>
      </header>

      {/* Téléphone : barre du bas */}
      <nav aria-label="Navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[#14171c]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="m-0 flex list-none justify-around p-0 pt-1.5 pb-2">
          {pinnedMobile.map((m) => {
            const active = isActive(m.href);
            const n = count(m.href);
            return (
              <li key={m.href}>
                <Link href={m.href} aria-current={active ? "page" : undefined} className={`relative flex w-16 flex-col items-center gap-0.5 text-[10px] ${active ? "text-accent" : "text-subtle"}`}>
                  <m.Icon size={20} />
                  <span className="max-w-full truncate">{m.short ?? m.label}</span>
                  {n ? <span className="absolute -top-1 right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-fresh px-1 text-[9px] font-bold text-bg">{n > 99 ? "99+" : n}</span> : null}
                </Link>
              </li>
            );
          })}
          <li>
            <button type="button" onClick={() => setSheet(sheet === "suivis" ? null : "suivis")} aria-expanded={sheet === "suivis"} className={`relative flex w-16 flex-col items-center gap-0.5 text-[10px] ${sheet === "suivis" || sujet || cat ? "text-accent" : "text-subtle"}`}>
              <IconFollow size={20} />
              Suivis
              {freshTopics > 0 && <span className="absolute -top-1 right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-fresh px-1 text-[9px] font-bold text-bg">{freshTopics > 99 ? "99+" : freshTopics}</span>}
            </button>
          </li>
          <li>
            <button type="button" onClick={() => setSheet(sheet === "plus" ? null : "plus")} aria-expanded={sheet === "plus"} className={`relative flex w-16 flex-col items-center gap-0.5 text-[10px] ${sheet === "plus" ? "text-accent" : "text-subtle"}`}>
              <IconMore size={20} />
              Plus
              {failing > 0 && <span aria-hidden className="absolute -top-0.5 right-4 h-2 w-2 rounded-full bg-rose-500" />}
            </button>
          </li>
        </ul>
      </nav>

      {/* Téléphone : tiroir */}
      {sheet && (
        <div className="fixed inset-0 z-[25] md:hidden" role="dialog" aria-modal="true" aria-label={sheet === "suivis" ? "Mes suivis et thèmes" : "Toutes les pages"}>
          <button type="button" aria-label="Fermer le menu" onClick={() => setSheet(null)} className="absolute inset-0 bg-black/55" />
          <div className="absolute inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom))] max-h-[75vh] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-line-strong bg-[#171a20] px-3 pb-4 pt-2 shadow-2xl">
            <div className="sticky top-0 -mx-3 mb-1 flex items-center justify-between bg-[#171a20] px-4 pb-1 pt-1">
              <span aria-hidden className="mx-auto h-1 w-10 rounded-full bg-line-strong" />
              <button type="button" onClick={() => setSheet(null)} aria-label="Fermer" className="absolute right-2 top-0 grid h-8 w-8 place-items-center rounded-md text-subtle">
                <IconClose size={16} />
              </button>
            </div>
            {sheet === "suivis" ? (
              <>
                {suivisSection}
                {themesSection}
              </>
            ) : (
              <>
                <div className="px-3 pt-1">
                  <p className="pb-1.5 text-[11px] font-semibold uppercase tracking-widest text-subtle">News étrangères en</p>
                  <ReadLangSwitch compact words />
                </div>
                {pinnedSection}
                {rest.length > 0 && (
                  <>
                    <p className="mt-5 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-subtle">Tout le reste</p>
                    {resteList}
                  </>
                )}
                <div className="mt-4 border-t border-line pt-2">{status}</div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
