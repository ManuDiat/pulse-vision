"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ReadLangSwitch } from "./ReadLang";
import { PaletteButton } from "./CommandPalette";
import { CategoryIcon, IconAdd, IconArchive, IconFollow, IconBrand, IconInteresting, IconMilestone, IconBriefing, IconFeed, IconSettings, IconViews, IconHome, IconQuestion, IconReport, IconStatus, IconLab } from "./Icons";

type Category = { slug: string; name: string };
type Topic = { slug: string; name: string };

const MAIN = [
  { href: "/accueil", label: "Accueil", Icon: IconHome },
  { href: "/", label: "Briefing", Icon: IconBriefing },
  { href: "/fil", label: "Fil", Icon: IconFeed },
  { href: "/questions", label: "Mes questions", Icon: IconQuestion },
  { href: "/vues", label: "Vues", Icon: IconViews },
  { href: "/archives", label: "Archives", Icon: IconArchive },
  { href: "/archives?avis=interessant", label: "Mes intéressants", Icon: IconInteresting },
  { href: "/frise", label: "Dates clés", Icon: IconMilestone },
  { href: "/bilans", label: "Bilans", Icon: IconReport },
  { href: "/statut", label: "Statut", Icon: IconStatus },
  { href: "/labo", label: "Labo", Icon: IconLab },
  { href: "/reglages", label: "Réglages", Icon: IconSettings },
];

/** Menu en colonne sur ordinateur ; sur mobile, une barre avec les seules destinations principales. */
export function SideNav({ categories, topics, failing = 0 }: { categories: Category[]; topics: Topic[]; failing?: number }) {
  const path = usePathname();
  const params = useSearchParams();
  const cat = path === "/fil" ? params.get("cat") : null;
  const sujet = path === "/fil" ? params.get("sujet") : null;

  const item = (active: boolean) =>
    `min-h-10 items-center whitespace-nowrap rounded-lg px-3 text-sm transition ${
      active ? "bg-card font-semibold text-fg" : "text-muted hover:bg-card/60 hover:text-fg"
    }`;

  return (
    <nav
      aria-label="Navigation"
      className="sticky top-0 z-10 border-b border-line bg-bg/90 backdrop-blur md:h-screen md:w-64 md:shrink-0 md:border-b-0 md:border-r md:bg-bg"
    >
      {/* relative (mobile) : la zone défilante devient le repère de ses éléments positionnés (légende sr-only du choix de
          langue), sinon ils se placent par rapport à la barre collante, échappent au rognage et élargissent la page */}
      <div className="relative flex items-center gap-1 overflow-x-auto px-3 py-3 md:static md:h-full md:flex-col md:items-stretch md:gap-1 md:overflow-x-hidden md:overflow-y-auto md:overscroll-contain md:px-4 md:py-8">
        <Link href="/" aria-label="Pulse Vision, briefing" className="mr-3 flex shrink-0 items-center gap-2.5 whitespace-nowrap px-2 font-serif text-xl font-bold md:mb-6 md:mr-0">
          <IconBrand size={22} className="text-accent" />
          <span className="hidden min-[440px]:inline">Pulse Vision</span>
        </Link>
        <PaletteButton className={`flex shrink-0 gap-2.5 md:mb-2 md:border md:border-line ${item(false)}`} />
        {MAIN.map((m) => {
          const liked = path === "/archives" && params.get("avis") === "interessant";
          const active =
            m.href === "/"
              ? path === "/"
              : m.href === "/archives?avis=interessant"
                ? liked
                : m.href === "/archives"
                  ? path === "/archives" && !liked
                  : path === m.href && !(m.href === "/fil" && (cat || sujet));
          // Sources en erreur : pastille discrète sur « Réglages », qui mène au filtre des erreurs
          const alert = m.href === "/reglages" && failing > 0;
          const label = alert ? `${failing} source${failing > 1 ? "s" : ""} en erreur à la dernière collecte` : undefined;
          return (
            <Link
              key={m.href}
              href={alert && !active ? "/reglages?filtre=erreur" : m.href}
              aria-current={active ? "page" : undefined}
              title={label}
              className={`relative flex gap-2.5 ${item(active)}`}
            >
              <m.Icon size={18} className={active ? "text-accent" : ""} />
              {/* Sur mobile, seule la page active garde son nom pour que la barre tienne sur une ligne */}
              <span className={active ? "" : "sr-only md:not-sr-only"}>{m.label}</span>
              {alert && (
                <>
                  <span className="sr-only">, {label}</span>
                  <span
                    aria-hidden
                    className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500/90 px-1 text-[10px] font-semibold leading-none text-white md:static md:ml-auto md:h-5 md:min-w-5 md:self-center md:bg-rose-500/20 md:text-[11px] md:text-rose-200"
                  >
                    {failing}
                  </span>
                </>
              )}
            </Link>
          );
        })}
        {/* Langue de lecture de tout le site (Originale | Français) : en bout de barre sur mobile, sous le menu sur ordinateur */}
        <div className="ml-auto shrink-0 pl-2 md:hidden">
          <ReadLangSwitch compact />
        </div>
        <p className="mt-6 hidden px-3 pb-1 text-xs font-semibold uppercase tracking-widest text-subtle md:block">Langue de lecture</p>
        <div className="hidden px-3 md:block">
          <ReadLangSwitch />
        </div>
        <p className="mt-6 hidden px-3 pb-1 text-xs font-semibold uppercase tracking-widest text-subtle md:block">Suivis</p>
        {topics.map((t) => (
          <Link
            key={t.slug}
            href={`/fil?sujet=${encodeURIComponent(t.slug)}`}
            aria-current={sujet === t.slug ? "page" : undefined}
            className={`hidden gap-2.5 md:flex ${item(sujet === t.slug)}`}
          >
            <IconFollow className={sujet === t.slug ? "text-accent" : "text-subtle"} />
            <span className="truncate">{t.name}</span>
          </Link>
        ))}
        <Link href="/reglages?onglet=sujets" className={`hidden gap-2.5 md:flex ${item(false)} text-subtle`}>
          <IconAdd className="text-subtle" />
          {topics.length ? "Gérer mes sujets" : "Suivre un sujet"}
        </Link>
        {categories.length > 0 && (
          <p className="mt-6 hidden px-3 pb-1 text-xs font-semibold uppercase tracking-widest text-subtle md:block">Thèmes</p>
        )}
        {categories.map((c) => (
          <Link
            key={c.slug}
            href={`/fil?cat=${encodeURIComponent(c.slug)}`}
            aria-current={cat === c.slug ? "page" : undefined}
            className={`hidden gap-2.5 md:flex ${item(cat === c.slug)}`}
          >
            <CategoryIcon slug={c.slug} className={cat === c.slug ? "text-accent" : "text-subtle"} />
            {c.name}
          </Link>
        ))}
      </div>
    </nav>
  );
}
