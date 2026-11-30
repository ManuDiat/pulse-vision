"use client";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { ControlAnswer, ControlCard } from "@/lib/controle";
import { setControlAnswer } from "./controle-actions";
import { IconCheck, IconClose, IconError, IconInteresting, IconNotForMe, IconPrev, IconSocial, IconArticle, IconUndo, IconUnsure } from "@/components/Icons";

const CHOICES: Record<ControlCard["kind"], { answer: ControlAnswer; label: string; icon: ReactNode }[]> = {
  xlink: [
    { answer: "oui", label: "Même événement", icon: <IconCheck size={18} /> },
    { answer: "non", label: "Pas le même", icon: <IconClose size={18} /> },
    { answer: "nsp", label: "Je ne sais pas", icon: <IconUnsure size={18} /> },
  ],
  notation: [
    { answer: "oui", label: "Plus comme ça", icon: <IconInteresting size={18} /> },
    { answer: "non", label: "Moins comme ça", icon: <IconNotForMe size={18} /> },
    { answer: "nsp", label: "Je ne sais pas", icon: <IconUnsure size={18} /> },
  ],
};
const labelOf = (kind: ControlCard["kind"], a: ControlAnswer) => CHOICES[kind].find((c) => c.answer === a)!.label;

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "date inconnue";

type Step = { id: number; prev: ControlAnswer | null; index: number };

/** Réglages > Contrôle : une carte à la fois, un geste répond et passe à la suivante. */
export function ControlDeck({ cards }: { cards: ControlCard[] }) {
  const [answers, setAnswers] = useState(() => new Map(cards.map((c) => [c.id, c.answer])));
  const firstOpen = cards.findIndex((c) => !c.answer);
  const [index, setIndex] = useState(firstOpen < 0 ? cards.length : firstOpen);
  const [history, setHistory] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState("");
  const zone = useRef<HTMLDivElement>(null);

  const card = cards[index] as ControlCard | undefined;
  const pairs = cards.filter((c) => c.kind === "xlink");
  const news = cards.filter((c) => c.kind === "notation");
  const done = (list: ControlCard[]) => list.filter((c) => answers.get(c.id)).length;

  const describe = (i: number) => {
    const c = cards[i];
    if (!c) return "Toutes les cartes sont passées.";
    return `Carte ${i + 1} sur ${cards.length} : ${c.kind === "xlink" ? "post X et news candidate" : "news"}${answers.get(c.id) ? `, déjà répondu « ${labelOf(c.kind, answers.get(c.id)!)} »` : ""}.`;
  };
  const goTo = (i: number, prefix = "") => {
    setIndex(i);
    setLive(`${prefix}${describe(i)}`);
  };

  const save = (id: number, value: ControlAnswer | null, rollback: ControlAnswer | null, at: number) => {
    setControlAnswer(id, value)
      .then((r) => {
        if (r.ok) return;
        throw new Error(r.error ?? "échec");
      })
      .catch((e: unknown) => {
        // Échec : on remet l'ancienne réponse et on revient sur la carte
        setAnswers((m) => new Map(m).set(id, rollback));
        setIndex(at);
        const msg = `Réponse non enregistrée (${e instanceof Error ? e.message : "erreur"}). Réessaie sur cette carte.`;
        setError(msg);
        setLive(msg);
      });
  };

  const answer = (a: ControlAnswer) => {
    if (!card) return;
    const prev = answers.get(card.id) ?? null;
    setError(null);
    setAnswers((m) => new Map(m).set(card.id, a));
    setHistory((h) => [...h, { id: card.id, prev, index }]);
    save(card.id, a, prev, index);
    goTo(index + 1, `« ${labelOf(card.kind, a)} » enregistré. `);
  };

  const back = () => {
    if (index > 0) goTo(index - 1);
  };

  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    const now = answers.get(last.id) ?? null;
    setError(null);
    setHistory((h) => h.slice(0, -1));
    setAnswers((m) => new Map(m).set(last.id, last.prev));
    save(last.id, last.prev, now, last.index);
    goTo(last.index, "Réponse annulée. ");
    zone.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select")) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      back();
      return;
    }
    const n = ["1", "2", "3"].indexOf(e.key);
    if (n >= 0 && card) {
      e.preventDefault();
      answer(CHOICES[card.kind][n].answer);
    }
  };

  if (!cards.length) return <p className="m-0 text-sm text-muted">Aucun exemple à annoter : le jeu de contrôle n&apos;est pas encore en base.</p>;

  const current = card ? (answers.get(card.id) ?? null) : null;
  const btn = "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm";

  return (
    <div
      ref={zone}
      tabIndex={0}
      role="group"
      aria-label="Annotation du jeu de contrôle. Touches 1, 2, 3 pour répondre, flèche gauche pour revenir."
      onKeyDown={onKey}
      className="flex max-w-2xl min-w-0 flex-col gap-4 rounded-xl outline-offset-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="m-0 text-sm tabular-nums text-muted" aria-label={`${done(pairs)} paires sur ${pairs.length} et ${done(news)} news sur ${news.length} annotées`}>
          <span className="font-semibold text-fg">{done(pairs)}/{pairs.length}</span> paires · <span className="font-semibold text-fg">{done(news)}/{news.length}</span> news
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={back} disabled={index === 0} className={`${btn} border-line-strong text-muted hover:text-fg disabled:opacity-40`}>
            <IconPrev size={16} />
            Précédente
          </button>
          <button type="button" onClick={undo} disabled={!history.length} className={`${btn} border-line-strong text-muted hover:text-fg disabled:opacity-40`}>
            <IconUndo size={16} />
            Annuler
          </button>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {live}
      </p>
      {error && (
        <p role="alert" className="m-0 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          <IconError size={16} className="mt-0.5" />
          {error}
        </p>
      )}

      {card ? (
        <article key={card.id} aria-label={`Carte ${index + 1} sur ${cards.length}`} className="flex min-w-0 flex-col gap-3">
          {card.kind === "xlink" && card.post && (
            <section aria-label="Post X" className="min-w-0 rounded-xl border border-line bg-card p-4">
              <p className="m-0 mb-2 flex flex-wrap items-center gap-x-2 text-xs text-subtle">
                <IconSocial size={14} />
                <span className="font-semibold text-muted">{card.post.author ?? "Compte inconnu"}</span>
                <span aria-hidden="true">·</span>
                <span>{when(card.post.at)}</span>
                {card.post.lang && <span>· traduit ({card.post.lang})</span>}
              </p>
              <p className="m-0 whitespace-pre-line text-[15px] leading-relaxed text-fg [overflow-wrap:anywhere]">{card.post.text}</p>
            </section>
          )}
          <section aria-label={card.kind === "xlink" ? "News candidate" : "News"} className="min-w-0 rounded-xl border border-line bg-card p-4">
            <p className="m-0 mb-2 flex flex-wrap items-center gap-x-2 text-xs text-subtle">
              <IconArticle size={14} />
              <span>{card.kind === "xlink" ? "News candidate" : "News"}</span>
              <span aria-hidden="true">·</span>
              <span>{when(card.news.at)}</span>
              {card.news.lang && <span>· traduit ({card.news.lang})</span>}
            </p>
            <h2 className="m-0 font-serif text-lg font-semibold leading-snug text-fg [overflow-wrap:anywhere]">{card.news.title}</h2>
            {card.news.summary && <p className="m-0 mt-2 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">{card.news.summary}</p>}
            {card.kind === "notation" && card.news.sources.length > 0 && (
              <p className="m-0 mt-3 text-xs text-subtle [overflow-wrap:anywhere]">Sources : {card.news.sources.join(", ")}</p>
            )}
          </section>
          <div role="group" aria-label={card.kind === "xlink" ? "Le post parle-t-il du même événement ?" : "Ton avis sur cette news"} className="grid gap-2 sm:grid-cols-3">
            {CHOICES[card.kind].map((c, i) => {
              const on = current === c.answer;
              return (
                <button
                  key={c.answer}
                  type="button"
                  aria-pressed={on}
                  aria-keyshortcuts={String(i + 1)}
                  onClick={() => answer(c.answer)}
                  className={`${btn} justify-center ${on ? "border-accent bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-fg hover:border-fg/40"}`}
                >
                  {c.icon}
                  {c.label}
                  <kbd aria-hidden="true" className="ml-auto hidden rounded border border-line px-1.5 font-sans text-xs text-subtle sm:inline">
                    {i + 1}
                  </kbd>
                </button>
              );
            })}
          </div>
          <p className="m-0 hidden text-xs text-subtle sm:block">Clavier, quand cette zone a le focus : 1, 2 ou 3 pour répondre, flèche gauche pour revenir.</p>
        </article>
      ) : (
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="m-0 font-semibold text-fg">Toutes les cartes sont passées.</p>
          <p className="m-0 mt-1 text-sm text-muted">Tes réponses sont enregistrées. « Précédente » ou la flèche gauche permet de revoir la dernière.</p>
        </div>
      )}
    </div>
  );
}
