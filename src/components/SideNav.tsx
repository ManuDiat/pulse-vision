"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CategoryIcon, IconAdd, IconArchive, IconFollow, IconBrand, IconInteresting, IconMilestone, IconBriefing, IconFeed, IconSettings } from "./Icons";

type Category = { slug: string; name: string };
type Topic = { slug: string; name: string };

const MAIN = [
  { href: "/", label: "Briefing", Icon: IconBriefing },
  { href: "/fil", label: "Fil", Icon: IconFeed },
  { href: "/archives", label: "Archives", Icon: IconArchive },
  { href: "/archives?avis=interessant", label: "Mes intéressants", Icon: IconInteresting },
  { href: "/frise", label: "Dates clés", Icon: IconMilestone },
  { href: "/reglages", label: "Réglages", Icon: IconSettings },
];

/** Menu en colonne sur ordinateur ; sur mobile, une barre avec les seules destinations principales. */
export function SideNav({ categories, topics }: { categories: Category[]; topics: Topic[] }) {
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
      <div className="flex items-center gap-1 overflow-x-auto px-3 py-3 md:flex-col md:items-stretch md:gap-1 md:overflow-visible md:px-4 md:py-8">
        <Link href="/" aria-label="Pulse Vision, briefing" className="mr-3 flex shrink-0 items-center gap-2.5 whitespace-nowrap px-2 font-serif text-xl font-bold md:mb-6 md:mr-0">
          <IconBrand size={22} className="text-accent" />
          <span className="hidden min-[440px]:inline">Pulse Vision</span>
        </Link>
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
          return (
            <Link key={m.href} href={m.href} aria-current={active ? "page" : undefined} className={`flex gap-2.5 ${item(active)}`}>
              <m.Icon size={18} className={active ? "text-accent" : ""} />
              {/* Sur mobile, seule la page active garde son nom pour que la barre tienne sur une ligne */}
              <span className={active ? "" : "sr-only md:not-sr-only"}>{m.label}</span>
            </Link>
          );
        })}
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
