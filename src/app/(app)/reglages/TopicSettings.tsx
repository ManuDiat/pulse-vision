import Link from "next/link";
import { db } from "@/lib/supabase";
import { IconAdd, IconDelete, IconFollow } from "@/components/Icons";
import { addTopic, deleteTopic, updateTopic } from "./actions";

type TopicRow = {
  id: number;
  slug: string;
  name: string;
  terms: string[];
  ambiguous: string[];
  context: string[];
  excludes: string[];
  position: number;
};

const field = "w-full rounded-lg border border-line-strong bg-bg px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent";
const label = "flex flex-col gap-1.5 text-sm text-muted";
const hint = "text-xs text-subtle";
const PREVIEW_HOURS = 72;

/** Les quatre champs d'un sujet, partagés entre création et modification. */
function Fields({ t }: { t?: TopicRow }) {
  const join = (a?: string[]) => (a ?? []).join(", ");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={label}>
        Nom du sujet
        <input name="name" defaultValue={t?.name} placeholder="ex. Claude Code" className={field} required maxLength={60} />
      </label>
      <label className={label}>
        Variantes sûres
        <input name="terms" defaultValue={join(t?.terms)} placeholder="ex. Claude Code, claude-code" className={field} />
        <span className={hint}>Une seule suffit pour rattacher une news. Séparées par des virgules.</span>
      </label>
      <label className={label}>
        Variantes à confirmer
        <input name="ambiguous" defaultValue={join(t?.ambiguous)} placeholder="ex. Claude" className={field} />
        <span className={hint}>Mots qui ont d&apos;autres sens : comptés seulement avec un mot de contexte.</span>
      </label>
      <label className={label}>
        Mots de contexte
        <input name="context" defaultValue={join(t?.context)} placeholder="ex. Anthropic, Sonnet, Opus, modèle" className={field} />
        <span className={hint}>Au moins un doit apparaître avec une variante à confirmer.</span>
      </label>
      <label className={`${label} sm:col-span-2`}>
        Exclusions
        <input name="excludes" defaultValue={join(t?.excludes)} placeholder="ex. horoscope, Monet" className={field} />
        <span className={hint}>Si l&apos;un de ces mots apparaît, la news n&apos;est pas rattachée à ce sujet.</span>
      </label>
    </div>
  );
}

/**
 * Sujets suivis : Emmanuel crée ses sujets, sans liste imposée. Chaque sujet est indépendant
 * (« Anthropic » et « Claude Code » peuvent coexister et partager des news).
 * L'aperçu montre ce que chaque sujet attrape, pour juger et ajuster les variantes.
 */
export async function TopicSettings() {
  const supabase = db();
  const since = new Date(Date.now() - PREVIEW_HOURS * 3600_000).toISOString();
  const [{ data: topics, error }, { data: matches }] = await Promise.all([
    supabase.from("topics").select("id, slug, name, terms, ambiguous, context, excludes, position").order("position").order("name"),
    supabase
      .from("cluster_topics")
      .select("topic_id, matched, clusters!inner(id, title, first_at)")
      .gte("clusters.first_at", since)
      .limit(2000),
  ]);

  type Match = { topic_id: number; matched: string | null; clusters: { id: number; title: string; first_at: string } };
  const byTopic = new Map<number, Match[]>();
  for (const m of (matches ?? []) as unknown as Match[]) {
    const list = byTopic.get(m.topic_id) ?? [];
    list.push(m);
    byTopic.set(m.topic_id, list);
  }

  return (
    <section id="sujets" className="scroll-mt-24">
      <h1 className="m-0 mb-1 inline-flex items-center gap-2 text-xl font-semibold">
        <IconFollow size={20} className="text-accent" />
        Sujets suivis
      </h1>
      <p className="m-0 mb-5 max-w-prose text-sm text-muted">
        Un sujet suivi rassemble toutes les news qui le concernent, quel que soit leur thème et leur pertinence,
        pour ne rien rater. Chaque sujet est indépendant : tu peux suivre « Anthropic » et « Claude Code » à la fois,
        une même news peut alors apparaître dans les deux.
      </p>
      {error && <p className="text-sm text-rose-300">Sujets indisponibles : la base n&apos;est pas encore à jour.</p>}

      <div className="flex flex-col gap-4">
        {((topics ?? []) as TopicRow[]).map((t) => {
          const found = (byTopic.get(t.id) ?? []).sort((a, b) => b.clusters.first_at.localeCompare(a.clusters.first_at));
          return (
            <details key={t.id} className="group rounded-xl border border-line bg-card">
              <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
                <span className="inline-flex items-center gap-2 font-semibold text-fg">
                  <IconFollow className="text-accent" />
                  {t.name}
                </span>
                <span className="text-sm text-muted">
                  {found.length} news sur {PREVIEW_HOURS} h
                  <span className="ml-3 text-accent group-open:hidden">Modifier</span>
                </span>
              </summary>
              <div className="flex flex-col gap-5 border-t border-line px-4 py-4">
                <div>
                  <p className="m-0 mb-2 text-xs font-semibold uppercase tracking-widest text-subtle">Ce que le sujet attrape</p>
                  {found.length === 0 ? (
                    <p className="m-0 text-sm text-muted">Aucune news sur {PREVIEW_HOURS} h. Ajoute des variantes si le sujet devrait en trouver.</p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
                      {found.slice(0, 5).map((m) => (
                        <li key={m.clusters.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="min-w-0 text-fg">{m.clusters.title}</span>
                          {m.matched && <span className="text-xs text-subtle">via « {m.matched} »</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link href={`/fil?sujet=${encodeURIComponent(t.slug)}`} className="mt-2 inline-flex min-h-9 items-center text-sm text-accent underline decoration-accent/40 underline-offset-4">
                    Ouvrir la page du sujet
                  </Link>
                </div>
                <form action={updateTopic} className="flex flex-col gap-4">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="position" value={t.position} />
                  <Fields t={t} />
                  <div className="flex flex-wrap gap-2">
                    <button className="inline-flex min-h-9 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-bg hover:bg-accent-fg">
                      Enregistrer
                    </button>
                    <button formAction={deleteTopic} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-rose-300 hover:bg-rose-500/10">
                      <IconDelete size={16} />
                      Retirer ce sujet
                    </button>
                  </div>
                </form>
              </div>
            </details>
          );
        })}

        <form action={addTopic} className="flex flex-col gap-4 rounded-xl border border-dashed border-line-strong p-4">
          <p className="m-0 inline-flex items-center gap-2 font-semibold text-fg">
            <IconAdd className="text-accent" />
            Suivre un nouveau sujet
          </p>
          <Fields />
          <div>
            <button className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-bg hover:bg-accent-fg">
              <IconAdd size={16} />
              Ajouter le sujet
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
