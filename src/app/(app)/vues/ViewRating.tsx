"use client";
import { useState, useTransition } from "react";
import { IconCheck, IconDelete, IconError, IconNotForMe } from "@/components/Icons";
import { rateView } from "./actions";
import { RATING_LABEL, type RatingEntry, type ViewRating as Rating } from "@/lib/viewratings";

/**
 * Avis d'Emmanuel sur une vue : « Utile », « Bof » ou « À retirer », plus une note libre facultative.
 * Chaque avis s'ajoute à l'historique ; le plus récent fait foi.
 */
const ICON = { utile: IconCheck, bof: IconNotForMe, retirer: IconDelete } as const;
const TONE: Record<Rating, string> = {
  utile: "border-emerald-400/50 bg-emerald-400/10 text-emerald-200",
  bof: "border-accent/50 bg-accent-soft text-accent-fg",
  retirer: "border-rose-400/50 bg-rose-400/10 text-rose-200",
};
const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** `bare` : sans cadre, quand l'avis est rangé dans le menu « ⋯ » de la vue */
export function ViewRating({ slug, initial, loadError, bare = false }: { slug: string; initial: RatingEntry[]; loadError?: boolean; bare?: boolean }) {
  const [history, setHistory] = useState(initial);
  const current = history[0] ?? null;
  const [note, setNote] = useState(current?.note ?? "");
  const [noteOpen, setNoteOpen] = useState(!!current?.note);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = (rating: Rating) => {
    const text = note.replace(/\s+/g, " ").trim();
    // Même avis, même note : rien de neuf à garder dans l'historique
    if (current && current.rating === rating && (current.note ?? "") === text) return;
    start(async () => {
      setError(null);
      try {
        const res = await rateView(slug, rating, text);
        if (res.ok) setHistory((h) => [res.entry, ...h].slice(0, 20));
        else setError(res.error);
      } catch {
        setError("Avis non enregistré, réessaie");
      }
    });
  };

  const btn = (r: Rating) =>
    `inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-sm transition-colors motion-reduce:transition-none disabled:opacity-50 ${
      current?.rating === r ? `${TONE[r]} font-semibold` : "border-line-strong text-muted hover:text-fg"
    }`;
  const noteChanged = note.replace(/\s+/g, " ").trim() !== (current?.note ?? "");

  return (
    <section aria-label="Ton avis sur cette vue" className={`flex flex-col gap-2 ${bare ? "p-1" : "rounded-xl border border-line bg-card px-4 py-3"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-muted">Cette vue :</span>
        {(Object.keys(RATING_LABEL) as Rating[]).map((r) => {
          const Icon = ICON[r];
          return (
            <button key={r} type="button" onClick={() => save(r)} disabled={pending} aria-pressed={current?.rating === r} className={btn(r)}>
              <Icon size={15} />
              {RATING_LABEL[r]}
            </button>
          );
        })}
        {!noteOpen && (
          <button type="button" onClick={() => setNoteOpen(true)} className="text-sm text-subtle underline decoration-line-strong underline-offset-4 hover:text-fg">
            Ajouter une note
          </button>
        )}
      </div>
      {noteOpen && (
        <div className="flex flex-col gap-2">
          <label htmlFor={`note-${slug}`} className="text-sm text-muted">
            Note libre (facultatif)
          </label>
          <textarea
            id={`note-${slug}`}
            value={note}
            maxLength={1000}
            rows={2}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ce qui te plaît, ce qui manque, ce qu'il faudrait changer…"
            className="w-full resize-y rounded-lg border border-line-strong bg-transparent px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none"
          />
          {noteChanged && (
            <p className="m-0 text-xs text-subtle">
              {current ? (
                <>
                  La note s&apos;enregistre avec ton avis.{" "}
                  <button type="button" onClick={() => save(current.rating)} disabled={pending} className="text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                    Enregistrer avec « {RATING_LABEL[current.rating]} »
                  </button>
                </>
              ) : (
                "Choisis Utile, Bof ou À retirer pour l'enregistrer."
              )}
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 flex items-center gap-1.5 text-sm text-rose-200">
          <IconError size={14} /> {error}
        </p>
      )}
      {loadError && !history.length && <p className="m-0 text-xs text-subtle">Avis précédents indisponibles pour l&apos;instant.</p>}
      {current && (
        <details className="text-xs text-subtle">
          <summary className="cursor-pointer select-none hover:text-fg">
            Avis du {fmt(current.at)}
            {history.length > 1 ? ` · historique (${history.length})` : ""}
          </summary>
          <ol className="m-0 mt-2 flex list-none flex-col gap-1.5 p-0">
            {history.map((h, i) => (
              <li key={`${h.at}-${i}`} className={i === 0 ? "text-muted" : ""}>
                <span className="tabular-nums">{fmt(h.at)}</span> · <strong className="font-semibold">{RATING_LABEL[h.rating]}</strong>
                {h.note ? ` · ${h.note}` : ""}
                {i === 0 ? " (fait foi)" : ""}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
