import { db } from "@/lib/supabase";
import { fetchPaged } from "@/lib/tiers";
import { ALL_ACTORS, nameKey } from "@/lib/actors";
import { getHiddenActors } from "@/lib/actors-server";
import { followActor, toggleActor } from "./actions";

const DAYS = 7;

/**
 * Acteurs repérés automatiquement (OpenAI, Nvidia, UE…), à part de tes sujets : ce que le site reconnaît seul
 * dans les titres, sans IA. « Suivre » en fait un de tes sujets ; « Masquer » le retire des filtres et des vues.
 */
export async function ActorSettings({ topicNames }: { topicNames: string[] }) {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  // L'API rend 1 000 lignes au plus par appel : lecture par pages
  const [hidden, { data, error }] = await Promise.all([
    getHiddenActors(),
    fetchPaged<{ title_fr: string }>((from, to) => db().from("clusters").select("title_fr").gte("first_at", since).eq("x_only", false).not("title_fr", "is", null).order("id").range(from, to), 20000),
  ]);
  const titles = ((data ?? []) as { title_fr: string }[]).map((c) => c.title_fr);
  const partial = !error && titles.length >= 20000;
  const off = new Set(hidden);
  const mine = new Set(topicNames.map(nameKey));
  const rows = ALL_ACTORS.map((a) => ({ a, n: titles.filter((t) => a.test(t)).length, hidden: off.has(a.slug), followed: mine.has(nameKey(a.name)) })).sort(
    (x, y) => Number(x.hidden) - Number(y.hidden) || Number(x.followed) - Number(y.followed) || y.n - x.n,
  );
  const btn = "inline-flex min-h-9 items-center rounded-lg border px-3 text-sm transition-colors motion-reduce:transition-none";
  return (
    <section id="acteurs" className="mt-10 scroll-mt-24">
      <h2 className="m-0 mb-1 text-xl font-semibold">Acteurs repérés automatiquement</h2>
      <p className="m-0 mb-5 max-w-prose text-sm text-muted">
        Ce ne sont pas tes sujets : le site reconnaît seul ces entreprises et institutions quand un de leurs mots repères est dans le titre d&apos;une
        news (sans IA). Les vues s&apos;en servent pour comparer les grands acteurs, et tu peux les choisir dans les filtres. « Suivre » en fait un de
        tes sujets ; « Masquer » le retire des filtres et de toutes les vues.
      </p>
      <ul className="m-0 flex max-w-3xl list-none flex-col overflow-hidden rounded-xl border border-line p-0">
        {rows.map(({ a, n, hidden: h, followed }) => (
          <li key={a.slug} className={`flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 ${h ? "opacity-60" : ""}`}>
            <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
              <span className="text-sm font-semibold text-fg">
                {a.name}{" "}
                <span className="font-normal text-subtle">
                  · {error ? "décompte indisponible" : `${partial ? "au moins " : ""}${n} news sur ${DAYS} jours`}
                  {followed ? " · déjà un de tes sujets" : ""}
                  {h ? " · masqué" : ""}
                </span>
              </span>
              <span className="truncate text-xs text-subtle" title={a.words.join(", ")}>
                Mots repères : {a.words.join(", ")}
              </span>
            </div>
            {!followed && !h && (
              <form action={followActor}>
                <input type="hidden" name="slug" value={a.slug} />
                <button type="submit" className={`${btn} border-line-strong bg-card text-fg hover:border-accent/60`}>
                  Suivre
                </button>
              </form>
            )}
            {(!followed || h) && (
              <form action={toggleActor}>
                <input type="hidden" name="slug" value={a.slug} />
                <input type="hidden" name="hide" value={h ? "0" : "1"} />
                <button type="submit" className={`${btn} border-line-strong text-muted hover:text-fg`}>
                  {h ? "Réafficher" : "Masquer"}
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
