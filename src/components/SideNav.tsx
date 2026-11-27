"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

type Category = { slug: string; name: string };

const MAIN = [
  { href: "/", label: "Briefing" },
  { href: "/fil", label: "Fil" },
  { href: "/reglages", label: "Réglages" },
];

/** Menu en colonne sur ordinateur ; sur mobile, une barre avec les seules destinations principales. */
export function SideNav({ categories }: { categories: Category[] }) {
  const path = usePathname();
  const params = useSearchParams();
  const cat = path === "/fil" ? params.get("cat") : null;

  const item = (active: boolean) =>
    `min-h-10 items-center whitespace-nowrap rounded-lg px-3 text-sm transition ${
      active ? "bg-card font-semibold text-fg" : "text-muted hover:bg-card/60 hover:text-fg"
    }`;

  return (
    <nav
      aria-label="Navigation"
      className="sticky top-0 z-10 border-b border-line bg-bg/90 backdrop-blur md:h-screen md:w-60 md:shrink-0 md:border-b-0 md:border-r md:bg-bg"
    >
      <div className="flex items-center gap-1 overflow-x-auto px-3 py-3 md:flex-col md:items-stretch md:gap-1 md:overflow-visible md:px-4 md:py-8">
        <Link href="/" className="mr-3 flex shrink-0 items-center gap-2.5 whitespace-nowrap px-2 font-serif text-xl font-bold md:mb-6 md:mr-0">
          <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
          Pulse Vision
        </Link>
        {MAIN.map((m) => {
          const active = m.href === "/" ? path === "/" : path === m.href && !(m.href === "/fil" && cat);
          return (
            <Link key={m.href} href={m.href} aria-current={active ? "page" : undefined} className={`flex ${item(active)}`}>
              {m.label}
            </Link>
          );
        })}
        {categories.length > 0 && (
          <p className="mt-6 hidden px-3 pb-1 text-xs font-semibold uppercase tracking-widest text-subtle md:block">Thèmes</p>
        )}
        {categories.map((c) => (
          <Link
            key={c.slug}
            href={`/fil?cat=${encodeURIComponent(c.slug)}`}
            aria-current={cat === c.slug ? "page" : undefined}
            className={`hidden md:flex ${item(cat === c.slug)}`}
          >
            {c.name}
          </Link>
        ))}
      </div>
    </nav>
  );
}
