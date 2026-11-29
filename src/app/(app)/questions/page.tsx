import { db } from "@/lib/supabase";
import { LIST_CAP, MAX_ACTIVE, loadQuestions } from "@/lib/questions";
import { QuestionCard } from "@/components/Questions";
import { IconError } from "@/components/Icons";
import { addQuestion, archiveQuestion, deleteQuestion, restoreQuestion } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Mes questions (idée 14, maquette validée le 29/11) : Emmanuel écrit une question à suivre ; à chaque collecte,
 * les news proches par le sens sont présélectionnées gratuitement, puis l'IA de notation garde celles qui la font
 * avancer et écrit ce qu'elles apportent. Les réponses arrivent donc au rythme des tris (toutes les heures).
 */
export default async function QuestionsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const p = await searchParams;
  const supabase = db();
  const [active, archived] = await Promise.all([loadQuestions(supabase), loadQuestions(supabase, { archived: true, withHits: false })]);
  const error = active.error ?? archived.error;
  const full = active.questions.length >= MAX_ACTIVE;
  const button = "inline-flex min-h-9 items-center rounded-lg border border-line-strong px-3 text-sm text-body hover:border-accent hover:text-fg";

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 md:px-8">
      <header className="flex flex-col gap-2">
        <h1 className="m-0 font-serif text-4xl/10 font-bold">Mes questions</h1>
        <p className="m-0 text-base text-muted">
          Pose une question à suivre. À chaque collecte, les news proches par le sens sont repérées, puis l&apos;IA garde celles qui la font vraiment avancer et écrit ce qu&apos;elles
          apportent. Les réponses arrivent au fil des tris, environ toutes les heures.
        </p>
      </header>

      {p.msg && <p className="m-0 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{p.msg.slice(0, 300)}</p>}
      {error && (
        <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
          <IconError size={18} className="text-rose-300" />
          Les questions n&apos;ont pas pu être chargées. Réessaie dans un instant.
        </div>
      )}

      <form action={addQuestion} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="q-text" className="sr-only">
          Question à suivre
        </label>
        <input
          id="q-text"
          name="text"
          required
          minLength={8}
          maxLength={200}
          disabled={full}
          placeholder="Par exemple « Qui rachète qui dans la robotique ? »"
          className="min-h-11 flex-1 rounded-lg border border-line-strong bg-transparent px-4 text-base text-fg placeholder:text-subtle focus:border-accent focus:outline-none"
        />
        <button type="submit" disabled={full} className="min-h-11 rounded-lg border-2 border-accent bg-accent-soft px-5 font-semibold text-fg hover:bg-accent/20 disabled:opacity-50">
          Suivre
        </button>
      </form>
      {full && <p className="m-0 text-sm text-muted">{MAX_ACTIVE} questions suivies au plus : range une question pour en ajouter une.</p>}

      {active.questions.length > 0 ? (
        <section aria-label="Questions suivies" className="flex flex-col gap-3">
          {active.questions.map((q) => (
            <QuestionCard key={q.id} q={q}>
              <form action={archiveQuestion} className="flex justify-end">
                <input type="hidden" name="id" value={q.id} />
                <button type="submit" className={button}>
                  Ranger
                </button>
              </form>
            </QuestionCard>
          ))}
        </section>
      ) : (
        !error && <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">Aucune question suivie pour l&apos;instant.</p>
      )}

      {archived.questions.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm text-accent [&::-webkit-details-marker]:hidden">
            {archived.questions.length} question{archived.questions.length > 1 ? "s" : ""} rangée{archived.questions.length > 1 ? "s" : ""}
          </summary>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {archived.questions.map((q) => (
              <li key={q.id} className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3 sm:flex-row sm:items-center">
                <span className="flex-1 text-sm text-body">{q.text}</span>
                <span className="flex gap-2">
                  <form action={restoreQuestion}>
                    <input type="hidden" name="id" value={q.id} />
                    <button type="submit" className={button}>
                      Suivre à nouveau
                    </button>
                  </form>
                  <form action={deleteQuestion}>
                    <input type="hidden" name="id" value={q.id} />
                    <button type="submit" className={button}>
                      Effacer
                    </button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
          {archived.questions.length >= LIST_CAP && <p className="m-0 pt-2 text-xs text-subtle">Les {LIST_CAP} plus récentes sont montrées.</p>}
        </details>
      )}
    </div>
  );
}
