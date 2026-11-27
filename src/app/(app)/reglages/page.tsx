import { requireAuth } from "@/lib/session";
import { IconAdd, IconDelete, IconWarning } from "@/components/Icons";
import { db } from "@/lib/supabase";
import { TopicSettings } from "./TopicSettings";
import {
  addCategory,
  addSource,
  deleteCategory,
  deleteSource,
  updateCategory,
  updateSource,
} from "./actions";

export const dynamic = "force-dynamic";

const KIND_LABELS: Record<string, string> = {
  rss: "Flux RSS / Atom (URL du flux)",
  arxiv: "arXiv (catégorie, ex. cs.CV)",
  hn: "Hacker News (front_page ou recent)",
  reddit: "Reddit (nom du subreddit)",
  github: "GitHub (sujet, ex. llm)",
  hf_models: "Hugging Face modèles (trending)",
  hf_papers: "Hugging Face Daily Papers (daily)",
  x: "Compte X (nom, ex. karpathy)",
};

const input = "rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-sm outline-none focus:border-amber-500";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-neutral-700 px-2 py-1 text-xs hover:border-neutral-500";
const danger = "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-rose-400 hover:bg-rose-500/10";

export default async function Reglages({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireAuth();
  const { msg } = await searchParams;
  const supabase = db();
  const [{ data: categories }, { data: sources }, { data: dbBytes }] = await Promise.all([
    supabase.from("categories").select("*").order("position"),
    supabase.from("sources").select("*").order("kind").order("name"),
    supabase.rpc("db_size_bytes"),
  ]);
  // Comptes X actifs en échec sur 3 collectes de suite (un échec isolé est presque toujours passager)
  const silentX = (sources ?? []).filter((s) => s.kind === "x" && s.active && s.last_status === "error" && s.consecutive_errors >= 3);
  const dbMb = typeof dbBytes === "number" ? Math.round(dbBytes / 1_000_000) : null;

  const catOptions = () => (
    <>
      <option value="">(aucune)</option>
      {(categories ?? []).map((c) => (
        <option key={c.slug} value={c.slug}>
          {c.name}
        </option>
      ))}
    </>
  );

  return (
    <div className="space-y-10">
      {msg && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          {msg.slice(0, 300)}
        </p>
      )}
      {silentX.length > 0 && (
        <p className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          <IconWarning size={16} className="mt-0.5 shrink-0" />
          <span>
            {silentX.length === 1 ? "1 compte X ne renvoie plus rien" : `${silentX.length} comptes X ne renvoient plus rien`} :{" "}
            {silentX.slice(0, 12).map((s) => `@${s.url} (${s.consecutive_errors} échecs, ${String(s.last_error ?? "").split(" (")[0]})`).join(", ")}
            {silentX.length > 12 ? "…" : ""}. Le détail de chaque erreur est dans la liste des sources ci-dessous.
          </span>
        </p>
      )}
      <TopicSettings />

      {dbMb !== null && (
        <section>
          <h1 className="mb-1 text-xl font-semibold">Espace de la base</h1>
          <p className="mb-2 text-sm text-neutral-500">
            {dbMb} Mo utilisés sur 500 Mo gratuits. Les news et leur texte complet sont gardés 90 jours,
            les « Intéressant » et les dates clés pour toujours.
          </p>
          <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-neutral-800" aria-hidden="true">
            <div className={`h-full ${dbMb > 400 ? "bg-rose-400" : "bg-amber-400"}`} style={{ width: `${Math.min(100, (dbMb / 500) * 100)}%` }} />
          </div>
          {dbMb > 400 && <p className="mt-2 text-sm text-rose-300">La base approche de la limite gratuite : il faudra réduire la durée de conservation du texte.</p>}
        </section>
      )}

      <section>
        <h1 className="mb-1 text-xl font-semibold">Catégories</h1>
        <p className="mb-4 text-sm text-neutral-500">
          La description aide la notation IA à bien classer les news.
        </p>
        <div className="space-y-2">
          {(categories ?? []).map((c) => (
            <form key={c.id} action={updateCategory} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={c.id} />
              <input name="position" defaultValue={c.position} className={`${input} w-14`} title="Ordre" />
              <input name="name" defaultValue={c.name} className={`${input} w-56`} />
              <input name="description" defaultValue={c.description ?? ""} className={`${input} min-w-0 flex-1`} />
              <label className="flex items-center gap-1 text-xs text-neutral-400">
                <input type="checkbox" name="active" defaultChecked={c.active} /> active
              </label>
              <button className={btn}>Enregistrer</button>
              <button formAction={deleteCategory} className={danger}><IconDelete size={14} />Supprimer</button>
            </form>
          ))}
          <form action={addCategory} className="flex flex-wrap items-center gap-2 border-t border-neutral-900 pt-3">
            <input name="position" defaultValue={100} className={`${input} w-14`} />
            <input name="name" placeholder="Nouvelle catégorie" className={`${input} w-56`} required />
            <input name="description" placeholder="Description" className={`${input} min-w-0 flex-1`} />
            <button className={btn}><IconAdd size={14} />Ajouter</button>
          </form>
        </div>
      </section>

      <section>
        <h1 className="mb-1 text-xl font-semibold">Sources ({sources?.length ?? 0})</h1>
        <p className="mb-4 text-sm text-neutral-500">
          Fiabilité de 1 (peu fiable) à 5 (très fiable). « Filtre IA » ne garde que les articles qui parlent
          d&apos;IA, utile pour les médias généralistes. Pour mettre une source en pause, décoche « active » :
          « Supprimer » efface aussi tous ses articles.
        </p>

        <form action={addSource} className="mb-6 grid gap-2 rounded-xl border border-neutral-900 p-3 sm:grid-cols-6">
          <select name="kind" className={`${input} sm:col-span-2`}>
            {Object.entries(KIND_LABELS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
          <input name="name" placeholder="Nom" className={input} required />
          <input name="url" placeholder="URL ou identifiant" className={`${input} sm:col-span-3`} required />
          <select name="reliability" defaultValue={3} className={input}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Fiabilité {n}</option>)}
          </select>
          <select name="default_category" defaultValue="" className={`${input} sm:col-span-2`}>{catOptions()}</select>
          <label className="flex items-center gap-1 text-xs text-neutral-400">
            <input type="checkbox" name="needs_ai_filter" /> Filtre IA
          </label>
          <button className={`${btn} justify-center sm:col-span-2`}><IconAdd size={14} />Ajouter la source</button>
        </form>

        <div className="space-y-1.5">
          {(sources ?? []).map((s) => (
            <form key={s.id} action={updateSource} className={`flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 ${s.active ? "" : "opacity-50"}`}>
              <input type="hidden" name="id" value={s.id} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">
                  {s.name} <span className="text-xs text-neutral-500">· {s.kind}</span>
                </div>
                <div className="truncate text-xs text-neutral-500" title={s.url}>{s.url}</div>
                <div className="text-xs">
                  {s.last_status === "error" && s.last_error ? (
                    <span className="inline-flex items-start gap-1.5 text-rose-400" title={s.last_error}>
                      <IconWarning size={14} className="mt-0.5" />
                      {s.consecutive_errors > 1 ? `${s.consecutive_errors} échecs de suite : ` : ""}
                      {s.last_error.slice(0, 90)}
                    </span>
                  ) : s.last_fetched_at ? (
                    <span className="text-neutral-500">
                      {s.last_status === "not_modified" ? "Inchangé" : `OK · ${s.last_item_count ?? 0} items`} ·{" "}
                      {new Date(s.last_fetched_at).toLocaleString("fr-FR", { timeZone: "Asia/Dubai" })}
                    </span>
                  ) : (
                    <span className="text-neutral-600">jamais collectée</span>
                  )}
                </div>
              </div>
              <select name="reliability" defaultValue={s.reliability} className={input}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <select name="default_category" defaultValue={s.default_category ?? ""} className={`${input} w-40`}>{catOptions()}</select>
              <label className="flex items-center gap-1 text-xs text-neutral-400">
                <input type="checkbox" name="needs_ai_filter" defaultChecked={s.needs_ai_filter} /> Filtre IA
              </label>
              <label className="flex items-center gap-1 text-xs text-neutral-400">
                <input type="checkbox" name="active" defaultChecked={s.active} /> active
              </label>
              <button className={btn}>OK</button>
              <button formAction={deleteSource} className={danger} title="Efface la source et tous ses articles">
                <IconDelete size={14} />
                Supprimer
              </button>
            </form>
          ))}
        </div>
      </section>
    </div>
  );
}
