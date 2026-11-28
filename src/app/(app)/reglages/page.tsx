import Link from "next/link";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { explainError } from "@/lib/feed";
import { TopicSettings } from "./TopicSettings";
import { SourcesManager, type Src } from "./SourcesManager";
import { CategoriesManager, type Category } from "./CategoriesManager";
import { HashToTab } from "./HashToTab";
import { VIEWS } from "@/lib/views";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "sources", label: "Sources" },
  { key: "categories", label: "Catégories" },
  { key: "sujets", label: "Sujets suivis" },
  { key: "vues", label: "Usage des vues" },
  { key: "base", label: "Base" },
] as const;
type TabKey = (typeof TABS)[number]["key"];


type Params = { msg?: string; onglet?: string; filtre?: string };

export default async function Reglages({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAuth();
  const p = await searchParams;
  const tab: TabKey = TABS.some((t) => t.key === p.onglet) ? (p.onglet as TabKey) : "sources";

  return (
    <div className="flex flex-col gap-6">
      <HashToTab />
      <header>
        <h1 className="m-0 font-serif text-3xl font-semibold text-fg">Réglages</h1>
        <nav className="mt-4 flex gap-1 overflow-x-auto border-b border-line" aria-label="Rubriques des réglages">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={t.key === "sources" ? "/reglages" : `/reglages?onglet=${t.key}`}
              aria-current={tab === t.key ? "page" : undefined}
              className={`-mb-px inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm ${
                tab === t.key ? "border-accent font-semibold text-fg" : "border-transparent text-muted hover:text-fg"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </header>

      {p.msg && (
        <p className="m-0 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{p.msg.slice(0, 300)}</p>
      )}

      {tab === "sources" && <SourcesTab filtre={p.filtre} />}
      {tab === "categories" && <CategoriesTab />}
      {tab === "sujets" && <TopicSettings />}
      {tab === "vues" && <UsageTab />}
      {tab === "base" && <BaseTab />}
    </div>
  );
}

function LoadError({ what, message }: { what: string; message: string }) {
  return (
    <p className="m-0 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
      Impossible de charger {what} : {message}. Recharge la page dans un instant.
    </p>
  );
}

async function SourcesTab({ filtre }: { filtre?: string }) {
  const supabase = db();
  const [cats, srcs] = await Promise.all([
    supabase.from("categories").select("slug, name, active").order("position"),
    supabase
      .from("sources")
      .select("id, name, kind, url, reliability, default_category, needs_ai_filter, active, last_status, last_error, last_fetched_at, last_item_count, consecutive_errors")
      .order("name"),
  ]);
  if (cats.error || srcs.error) return <LoadError what="les sources" message={(cats.error ?? srcs.error)!.message} />;
  const list: Src[] = (srcs.data ?? []).map((s) => ({ ...s, cause: s.last_status === "error" ? explainError(s.last_error) : null }) as Src);
  const all = (cats.data ?? []).map((c) => ({ slug: c.slug, name: c.active ? c.name : `${c.name} (masquée)` }));
  const active = (cats.data ?? []).filter((c) => c.active).map((c) => ({ slug: c.slug, name: c.name }));
  const initial = filtre === "erreur" || filtre === "sanscat" || filtre === "pause" ? filtre : undefined;
  return (
    <section>
      <p className="m-0 mb-5 hidden max-w-prose text-sm text-muted sm:block">
        Clique sur une source pour la modifier : chaque changement est enregistré tout de suite. Coche plusieurs sources pour les classer ou les mettre en pause d&apos;un coup.
      </p>
      <SourcesManager sources={list} categories={active} labels={all} initialState={initial} />
    </section>
  );
}

async function CategoriesTab() {
  const supabase = db();
  const [cats, srcs] = await Promise.all([
    supabase.from("categories").select("id, slug, name, description, active").order("position"),
    supabase.from("sources").select("default_category"),
  ]);
  if (cats.error || srcs.error) return <LoadError what="les catégories" message={(cats.error ?? srcs.error)!.message} />;
  const count = new Map<string, number>();
  for (const s of srcs.data ?? []) if (s.default_category) count.set(s.default_category, (count.get(s.default_category) ?? 0) + 1);
  const list: Category[] = (cats.data ?? []).map((c) => ({ ...c, sources: count.get(c.slug) ?? 0 }));
  return (
    <section>
      <p className="m-0 mb-5 max-w-prose text-sm text-muted">
        Les thèmes du menu de gauche, dans le même ordre : les flèches les font monter ou descendre. La description aide l&apos;IA à ranger chaque news dans le bon thème. Tout est enregistré dès que tu quittes un champ.
      </p>
      <CategoriesManager categories={list} />
    </section>
  );
}

/** Ouvertures de chaque vue sur 30 jours, pour retirer celles qui ne servent pas */
async function UsageTab() {
  // 30 jours, aujourd'hui compris, en dates de Dubaï comme les compteurs
  const todayDubai = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  const since = new Date(Date.parse(`${todayDubai}T00:00:00Z`) - 29 * 86400_000).toISOString().slice(0, 10);
  const { data, error } = await db().from("view_usage").select("view, day, opens, last_at").gte("day", since);
  if (error) return <LoadError what="l'usage des vues" message={error.message} />;
  const stats = new Map<string, { opens: number; days: number; last: string }>();
  for (const r of (data ?? []) as { view: string; opens: number; last_at: string }[]) {
    const s = stats.get(r.view) ?? { opens: 0, days: 0, last: r.last_at };
    s.opens += r.opens;
    s.days += 1;
    if (r.last_at > s.last) s.last = r.last_at;
    stats.set(r.view, s);
  }
  const list = VIEWS.filter((v) => v.ready)
    .map((v) => ({ v, s: stats.get(v.slug) }))
    .sort((a, b) => (b.s?.opens ?? 0) - (a.s?.opens ?? 0));
  const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <section>
      <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Usage des vues, 30 derniers jours</h2>
      <p className="m-0 mb-4 max-w-prose text-sm text-muted">Chaque ouverture d&apos;une vue est comptée. Celles qui restent à zéro sont candidates au retrait.</p>
      <div className="max-w-2xl overflow-x-auto" tabIndex={0} role="region" aria-label="Usage des vues">
      <table className="w-full min-w-[420px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left text-subtle">
            <th scope="col" className="py-2 pr-4 font-medium">Vue</th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">Ouvertures</th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">Jours</th>
            <th scope="col" className="py-2 font-medium">Dernière</th>
          </tr>
        </thead>
        <tbody>
          {list.map(({ v, s }) => (
            <tr key={v.slug} className="border-b border-line/60">
              <th scope="row" className="py-2 pr-4 text-left font-normal">
                <Link href={`/vues?v=${v.slug}`} className="text-fg hover:text-accent">
                  {v.name}
                </Link>
              </th>
              <td className={`py-2 pr-4 text-right tabular-nums ${s ? "text-fg" : "text-subtle"}`}>{s?.opens ?? 0}</td>
              <td className="py-2 pr-4 text-right tabular-nums text-muted">{s?.days ?? 0}</td>
              <td className="py-2 text-muted">{s ? fmt(s.last) : "jamais"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}

async function BaseTab() {
  const { data: dbBytes } = await db().rpc("db_size_bytes");
  const dbMb = typeof dbBytes === "number" ? Math.round(dbBytes / 1_000_000) : null;
  return (
    <section>
      <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Espace de la base</h2>
      {dbMb === null ? (
        <p className="m-0 text-sm text-muted">Taille indisponible pour l&apos;instant.</p>
      ) : (
        <>
          <p className="m-0 mb-3 max-w-prose text-sm text-muted">
            {dbMb} Mo utilisés sur 500 Mo gratuits. Les news et leur texte complet sont gardés 90 jours, les « Intéressant » et les dates clés pour toujours.
          </p>
          <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className={`h-full ${dbMb > 400 ? "bg-rose-400" : "bg-accent"}`} style={{ width: `${Math.min(100, (dbMb / 500) * 100)}%` }} />
          </div>
          {dbMb > 400 && <p className="mt-2 text-sm text-rose-300">La base approche de la limite gratuite : il faudra réduire la durée de conservation du texte.</p>}
        </>
      )}
    </section>
  );
}
