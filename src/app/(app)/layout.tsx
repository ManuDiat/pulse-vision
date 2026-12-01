import { Suspense } from "react";
import { countFailingSources, getCategories } from "@/lib/shared-reads";
import { requireAuth } from "@/lib/session";
import { SideNav } from "@/components/SideNav";
import { getTopics } from "@/lib/topics";
import { Tracker } from "@/components/Tracker";
import { VoteGestures } from "@/components/VoteGestures";
import { ReadLangProvider } from "@/components/ReadLang";
import { getReadLang } from "@/lib/readlang-server";
import { CommandPalette, type PaletteItem } from "@/components/CommandPalette";
import { VIEWS } from "@/lib/views";
import { getMenuLive } from "@/lib/menu-live";

const PAGES: [string, string][] = [
  ["Accueil", "/accueil"],
  ["Briefing", "/"],
  ["Fil", "/fil"],
  ["Mes questions", "/questions"],
  ["Toutes les vues", "/vues"],
  ["Archives", "/archives"],
  ["Mes intéressants", "/archives?avis=interessant"],
  ["Dates clés", "/frise"],
  ["Bilans du lundi", "/bilans"],
  ["Statut", "/statut"],
  ["Labo", "/labo"],
  ["Réglages", "/reglages"],
  ["Mes sujets (Réglages)", "/reglages?onglet=sujets"],
  ["Acteurs repérés (Réglages)", "/reglages?onglet=sujets#acteurs"],
];

export default async function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await requireAuth();
  const [{ data: categories }, topics, { count: failing }, readLang, live] = await Promise.all([
    getCategories(),
    getTopics(),
    countFailingSources(),
    getReadLang(),
    getMenuLive(),
  ]);

  const palette: PaletteItem[] = [
    ...PAGES.map(([label, href]) => ({ kind: "Page" as const, label, href })),
    ...topics.map((t) => ({ kind: "Sujet" as const, label: t.name, hint: "Ton sujet suivi", href: `/fil?sujet=${encodeURIComponent(t.slug)}` })),
    ...(categories ?? []).map((c) => ({ kind: "Thème" as const, label: c.name, hint: "Le fil de ce thème", href: `/fil?cat=${encodeURIComponent(c.slug)}` })),
    ...VIEWS.filter((v) => v.ready).map((v) => ({ kind: "Vue" as const, label: v.name, hint: v.question, href: `/vues?v=${v.slug}` })),
  ];

  return (
    <ReadLangProvider value={readLang}>
    <CommandPalette items={palette} />
    <div className="mx-auto flex max-w-7xl flex-col md:flex-row">
      <Suspense>
        <SideNav categories={categories ?? []} topics={topics} failing={failing ?? 0} live={live} />
      </Suspense>
      <main className="min-w-0 flex-1 px-4 pb-28 pt-6 md:px-10 md:pb-16 md:pt-10">{children}</main>
      <Suspense>
        <Tracker />
      </Suspense>
      <VoteGestures />
    </div>
    </ReadLangProvider>
  );
}
