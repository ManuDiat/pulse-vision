import Link from "next/link";
import { db } from "@/lib/supabase";
import { IconAdd, IconDelete, IconFollow } from "@/components/Icons";
import { LangFlag } from "@/components/Flags";
import { ActorSettings } from "./ActorSettings";
import { addTopic, deleteTopic, purgeTopic, restoreTopic, updateTopic } from "./actions";

type TopicRow = {
  id: number;
  slug: string;
  name: string;
  terms: string[];
  ambiguous: string[];
  context: string[];
  excludes: string[];
  position: number;
  ai_key_dates?: boolean;
  archived_at?: string | null;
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
      <label className="flex items-start gap-2.5 text-sm text-muted sm:col-span-2">
        <input type="checkbox" name="ai_key_dates" defaultChecked={t?.ai_key_dates ?? true} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
        <span>
          Dates clés proposées par l&apos;IA
          <span className={`${hint} block`}>
            Chaque lundi, l&apos;IA ajoute à la frise de ce sujet jusqu&apos;à 3 moments marquants de la semaine. Tu peux les modifier ou les retirer.
          </span>
        </span>
      </label>
    </div>
  );
}

/**
 * Sujets suivis : Emmanuel crée ses sujets, sans liste imposée. Chaque sujet est indépendant
 * (« Anthropic » et « Claude Code » peuvent coexister et partager des news).
 * L'aperçu montre ce que chaque sujet attrape, pour juger et ajuster les variantes.
 */
/** Titre encore en écriture non latine : news étrangère pas encore traduite, on ne l'affiche pas. */
const NON_LATIN = /[\u0400-\u04FF\u0590-\u05FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;

export async function TopicSettings() {
  const supabase = db();
  const since = new Date(Date.now() - PREVIEW_HOURS * 3600_000).toISOString();
  const [{ data: topics, error }, { data: matches }] = await Promise.all([
    supabase.from("topics").select("*").order("position").order("name"),
    supabase
      .from("cluster_topics")
      .select("topic_id, matched, clusters!inner(id, title, title_en, lang, first_at)")
      .gte("clusters.first_at", since)
      .limit(2000),
  ]);

  const all = (topics ?? []) as TopicRow[];
  const active = all.filter((t) => !t.archived_at);
  const archived = all.filter((t) => t.archived_at);
  type Match = { topic_id: number; matched: string | null; clusters: { id: number; title: string; title_en: string | null; lang: string | null; first_at: string } };
  const byTopic = new Map<number, Match[]>();
  for (const m of (matches ?? []) as unknown as Match[]) {
    const list = byTopic.get(m.topic_id) ?? [];
    list.push(m);
    byTopic.set(m.topic_id, list);
  }

  return (
    <section id="sujets" className="scroll-mt-24">
      <h2 className="m-0 mb-1 inline-flex items-center gap-2 text-xl font-semibold">
        <IconFollow size={20} className="text-accent" />
        Sujets suivis
      </h2>
      <p className="m-0 mb-5 max-w-prose text-sm text-muted">
        Un sujet suivi rassemble toutes les news qui le concernent, quel que soit leur thème et leur pertinence,
        pour ne rien rater. Chaque sujet est indépendant : tu peux suivre « Anthropic » et « Claude Code » à la fois,
        une même news peut alors apparaître dans les deux.
      </p>
      {error && <p className="text-sm text-rose-300">Sujets indisponibles : la base n&apos;est pas encore à jour.</p>}

      <div className="flex flex-col gap-4">
        {active.map((t) => {
          const found = (byTopic.get(t.id) ?? []).sort((a, b) => b.clusters.first_at.localeCompare(a.clusters.first_at));
          // News étrangères : le titre anglais traduit, jamais le texte d'origine (choix d'Emmanuel)
          const shown = found.filter((m) => (m.clusters.lang ? !!m.clusters.title_en : !NON_LATIN.test(m.clusters.title)));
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
                      {shown.slice(0, 5).map((m) => (
                        <li key={m.clusters.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="inline-flex min-w-0 items-baseline gap-2 text-fg">
                            {m.clusters.lang && <LangFlag lang={m.clusters.lang} className="self-center" />}
                            <span lang={m.clusters.lang ? "en" : undefined}>{m.clusters.lang ? m.clusters.title_en : m.clusters.title}</span>
                          </span>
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
                  <p className={hint}>
                    Un sujet qui a des dates clés est archivé plutôt que supprimé : sa frise reste consultable.
                  </p>
                </form>
              </div>
            </details>
          );
        })}

        {archived.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3">
            <p className="m-0 text-xs font-semibold uppercase tracking-widest text-subtle">Sujets archivés</p>
            {archived.map((t) => (
              <form key={t.id} action={restoreTopic} className="flex flex-wrap items-center justify-between gap-2">
                <input type="hidden" name="id" value={t.id} />
                <Link href={`/frise?sujet=${encodeURIComponent(t.slug)}`} className="text-sm text-fg underline decoration-line-strong underline-offset-4 hover:decoration-accent">
                  {t.name}
                </Link>
                <span className="flex flex-wrap gap-2">
                  <button className="inline-flex min-h-9 items-center rounded-lg border border-line-strong px-3 text-sm text-fg hover:border-accent">
                    Restaurer
                  </button>
                  <button formAction={purgeTopic} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-rose-300 hover:bg-rose-500/10">
                    <IconDelete size={16} />
                    Supprimer avec ses dates clés
                  </button>
                </span>
              </form>
            ))}
          </div>
        )}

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
      <ActorSettings topicNames={active.map((t) => t.name)} />
    </section>
  );
}
