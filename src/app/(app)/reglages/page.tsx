import Link from "next/link";
import { requireAuth } from "@/lib/session";
import { IconAdd, IconDelete } from "@/components/Icons";
import { db } from "@/lib/supabase";
import { explainError } from "@/lib/feed";
import { TopicSettings } from "./TopicSettings";
import { SourcesManager, type Src } from "./SourcesManager";
import { addCategory, deleteCategory, updateCategory } from "./actions";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "sources", label: "Sources" },
  { key: "categories", label: "Catégories" },
  { key: "sujets", label: "Sujets suivis" },
  { key: "base", label: "Base" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const field = "rounded-lg border border-line-strong bg-bg px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent";
const btn = "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-sm text-fg hover:border-control";
const danger = "inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-rose-300 hover:bg-rose-500/10";

type Params = { msg?: string; onglet?: string; filtre?: string };

export default async function Reglages({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAuth();
  const p = await searchParams;
  const tab: TabKey = TABS.some((t) => t.key === p.onglet) ? (p.onglet as TabKey) : "sources";

  return (
    <div className="flex flex-col gap-6">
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
      {tab === "base" && <BaseTab />}
    </div>
  );
}

async function SourcesTab({ filtre }: { filtre?: string }) {
  const supabase = db();
  const [{ data: categories }, { data: sources }] = await Promise.all([
    supabase.from("categories").select("slug, name").eq("active", true).order("position"),
    supabase
      .from("sources")
      .select("id, name, kind, url, reliability, default_category, needs_ai_filter, active, last_status, last_error, last_fetched_at, last_item_count, consecutive_errors")
      .order("name"),
  ]);
  const list: Src[] = (sources ?? []).map((s) => ({ ...s, cause: s.last_status === "error" ? explainError(s.last_error) : null }) as Src);
  const initial = filtre === "erreur" || filtre === "sanscat" || filtre === "pause" ? filtre : undefined;
  return (
    <section>
      <p className="m-0 mb-5 hidden max-w-prose text-sm text-muted sm:block">
        Clique sur une source pour la modifier : chaque changement est enregistré tout de suite. Coche plusieurs sources pour les classer ou les mettre en pause d&apos;un coup.
      </p>
      <SourcesManager sources={list} categories={categories ?? []} initialState={initial} />
    </section>
  );
}

async function CategoriesTab() {
  const { data: categories } = await db().from("categories").select("*").order("position");
  return (
    <section>
      <p className="m-0 mb-5 max-w-prose text-sm text-muted">
        Les thèmes du menu. La description aide la notation IA à bien classer les news. Le numéro fixe l&apos;ordre d&apos;affichage.
      </p>
      <div className="flex flex-col gap-3">
        {(categories ?? []).map((c) => (
          <form key={c.id} action={updateCategory} className="grid gap-2 rounded-xl border border-line bg-card p-3 sm:grid-cols-[4rem_minmax(0,14rem)_minmax(0,1fr)]">
            <input type="hidden" name="id" value={c.id} />
            <label className="flex flex-col gap-1 text-xs text-subtle">
              Ordre
              <input name="position" defaultValue={c.position} className={field} inputMode="numeric" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-subtle">
              Nom
              <input name="name" defaultValue={c.name} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-subtle">
              Description pour l&apos;IA
              <input name="description" defaultValue={c.description ?? ""} className={field} />
            </label>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" name="active" defaultChecked={c.active} className="size-4 accent-[var(--color-accent)]" /> Affichée
              </label>
              <button className={btn}>Enregistrer</button>
              <button formAction={deleteCategory} className={`${danger} ml-auto`}>
                <IconDelete size={16} />
                Supprimer
              </button>
            </div>
          </form>
        ))}
        <form action={addCategory} className="grid gap-2 rounded-xl border border-dashed border-line-strong p-3 sm:grid-cols-[4rem_minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-xs text-subtle">
            Ordre
            <input name="position" defaultValue={100} className={field} inputMode="numeric" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-subtle">
            Nom
            <input name="name" placeholder="Nouvelle catégorie" className={field} required />
          </label>
          <label className="flex flex-col gap-1 text-xs text-subtle">
            Description pour l&apos;IA
            <input name="description" placeholder="Ce que cette catégorie regroupe" className={field} />
          </label>
          <button className={btn}>
            <IconAdd size={16} />
            Ajouter
          </button>
        </form>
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
