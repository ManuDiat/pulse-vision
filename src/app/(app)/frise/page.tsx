import Link from "next/link";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, describe, type Cluster } from "@/components/NewsCard";
import { IconAdd, IconDelete, IconEdit, IconEmpty, IconError, IconExternal, IconFollow, IconMilestone } from "@/components/Icons";
import { getAllTopics } from "@/lib/topics";
import { formatDay, getMilestones, type Milestone } from "@/lib/milestones";
import { removeMilestone, saveMilestone } from "./actions";

export const dynamic = "force-dynamic";

type Params = { sujet?: string; ajout?: string; nouvelle?: string; msg?: string };
type TopicOpt = { id: number; slug: string; name: string; archived: boolean };

const field = "w-full rounded-lg border border-line-strong bg-bg px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent";
const label = "flex flex-col gap-1.5 text-sm text-muted";
const primary = "inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-bg hover:bg-accent-fg";
const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";

/** Date du jour (ou d'un instant) à l'heure de Dubaï, au format AAAA-MM-JJ. */
const dubaiDay = (t: number | string = Date.now()) =>
  new Date(new Date(t).getTime() + 4 * 3600_000).toISOString().slice(0, 10);

const firstSentence = (s: string | null | undefined) => {
  if (!s) return "";
  const m = s.match(/^.{20,}?[.!?](\s|$)/);
  return (m ? m[0] : s).trim().slice(0, 300);
};

/** Formulaire d'une date clé : ajout (libre ou depuis une news) ou modification. */
function MilestoneForm({
  m,
  topics,
  retour,
  prefill,
  submit,
}: {
  m?: Partial<Milestone>;
  topics: TopicOpt[];
  retour: string;
  prefill?: { cluster: number };
  submit: string;
}) {
  return (
    <form action={saveMilestone} className="flex flex-col gap-4">
      {m?.id && <input type="hidden" name="id" value={m.id} />}
      {prefill && <input type="hidden" name="cluster" value={prefill.cluster} />}
      <input type="hidden" name="retour" value={retour} />
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <label className={label}>
          Date
          <input type="date" name="event_date" defaultValue={m?.event_date ?? dubaiDay()} className={field} required />
        </label>
        <label className={label}>
          Sujet
          <select name="topic_id" defaultValue={m?.topic_id ?? ""} className={field}>
            <option value="">Général (aucun sujet)</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.archived ? " (archivé)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={label}>
        Titre
        <input name="title" defaultValue={m?.title ?? ""} placeholder="ex. Sortie de GPT-6.2" className={field} required maxLength={300} />
      </label>
      <label className={label}>
        Note <span className="text-xs text-subtle">facultatif : pourquoi ce moment compte</span>
        <textarea name="note" defaultValue={m?.note ?? ""} rows={2} maxLength={1000} className={field} />
      </label>
      <label className={label}>
        Lien <span className="text-xs text-subtle">facultatif</span>
        <input name="url" type="url" defaultValue={m?.url ?? ""} placeholder="https://" className={field} />
      </label>
      <div>
        <button className={primary}>{submit}</button>
      </div>
    </form>
  );
}

function Entry({ m, topic, topics, retour }: { m: Milestone; topic?: TopicOpt; topics: TopicOpt[]; retour: string }) {
  const day = formatDay(m.event_date, { day: "numeric", month: "short" });
  return (
    <li className="relative flex gap-4 pb-8 pl-6 last:pb-0">
      {/* Ligne et point de la frise */}
      <span aria-hidden="true" className="absolute left-[5px] top-3 h-full w-px bg-line-strong" />
      <span aria-hidden="true" className={`absolute left-0 top-1.5 size-[11px] rounded-full border-2 ${m.origin === "ia" && !m.edited_at ? "border-accent bg-bg" : "border-accent bg-accent"}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="m-0 text-sm font-semibold text-accent">
          <time dateTime={m.event_date}>{day}</time>
        </p>
        <h3 className="m-0 font-serif text-lg/7 font-semibold text-fg">
          {m.url ? (
            <a href={m.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:decoration-accent">
              {m.title}
              <IconExternal size={14} className="ml-1.5 inline align-baseline text-subtle" />
            </a>
          ) : (
            m.title
          )}
        </h3>
        {m.note && <p className="m-0 text-sm/6 text-body">{m.note}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-subtle">
          {topic ? (
            <Link href={`/frise?sujet=${encodeURIComponent(topic.slug)}`} className="inline-flex items-center gap-1 hover:text-fg">
              <IconFollow size={14} />
              {topic.name}
            </Link>
          ) : (
            <span>Général</span>
          )}
          {m.origin === "ia" && <span>{m.edited_at ? "proposée par l'IA, modifiée" : "proposée par l'IA"}</span>}
        </div>
        <details className="group mt-1">
          <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 text-sm text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
            <IconEdit size={14} />
            <span className="group-open:hidden">Modifier</span>
            <span className="hidden group-open:inline">Fermer</span>
          </summary>
          <div className="mt-3 flex flex-col gap-3 rounded-xl border border-line bg-card p-4">
            <MilestoneForm m={m} topics={topics} retour={retour} submit="Enregistrer" />
            <form action={removeMilestone} className="border-t border-line pt-3">
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="retour" value={retour} />
              <button className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-rose-300 hover:bg-rose-500/10">
                <IconDelete size={16} />
                Retirer de la frise
              </button>
            </form>
          </div>
        </details>
      </div>
    </li>
  );
}

/**
 * Frise des dates clés : les moments marquants de chaque sujet, gardés pour toujours.
 * Emmanuel ajoute ses dates (depuis une news ou librement) ; l'IA en propose chaque lundi.
 */
export default async function Frise({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAuth();
  const p = await searchParams;
  const topics = await getAllTopics();
  const topic = p.sujet && p.sujet !== "general" ? topics.find((t) => t.slug === p.sujet) ?? null : null;
  const filter = p.sujet === "general" ? "general" : topic ? topic.id : undefined;
  const clusterId = p.ajout && /^\d+$/.test(p.ajout) ? Number(p.ajout) : null;

  const [{ rows, error }, source] = await Promise.all([
    getMilestones(filter),
    clusterId
      ? db().from("clusters").select(CLUSTER_SELECT).eq("id", clusterId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const c = (source.data ?? null) as unknown as Cluster | null;
  const byId = new Map(topics.map((t) => [t.id, t]));

  // Pré-remplissage depuis une news : sa date d'apparition, son titre FR, son lien, une phrase de résumé
  const prefill: Partial<Milestone> | undefined = c
    ? {
        event_date: dubaiDay(c.published_at ?? c.first_seen_at),
        title: (c.title_fr ?? c.title).slice(0, 300),
        url: describe(c).href,
        note: firstSentence(c.summary_fr),
        topic_id: topic?.id ?? c.cluster_topics?.map((x) => x.topic_id).find((id) => byId.has(id)) ?? null,
      }
    : topic
      ? { topic_id: topic.id }
      : undefined;
  const retour = p.sujet ? `/frise?sujet=${encodeURIComponent(p.sujet)}` : "/frise";
  const openForm = !!c || p.nouvelle === "1";

  // Regroupement par année puis par mois
  const groups: { key: string; label: string; items: Milestone[] }[] = [];
  for (const m of rows) {
    const key = m.event_date.slice(0, 7);
    let g = groups.at(-1);
    if (!g || g.key !== key) {
      g = { key, label: formatDay(`${key}-01`, { month: "long", year: "numeric" }), items: [] };
      groups.push(g);
    }
    g.items.push(m);
  }

  const chip = (active: boolean) =>
    `flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm transition ${
      active ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line text-muted hover:border-line-strong hover:text-fg"
    }`;
  const title = topic ? topic.name : p.sujet === "general" ? "Général" : "Dates clés";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      {p.msg && (
        <p role="status" className="m-0 rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent-fg">
          {p.msg.slice(0, 300)}
        </p>
      )}

      <header className="flex flex-col gap-3">
        <p className="m-0 inline-flex items-center gap-1.5 text-sm font-semibold uppercase tracking-widest text-accent">
          <IconMilestone size={16} />
          {topic || p.sujet === "general" ? "Frise des dates clés" : "Frise"}
        </p>
        <h1 className="m-0 font-serif text-4xl font-bold">{title}</h1>
        <p className="m-0 max-w-prose text-base text-muted">
          Les moments qui comptent, gardés pour toujours, même quand les news sont effacées après 90 jours.
          {topic?.archived ? " Ce sujet est archivé : il ne reçoit plus de news, sa frise reste." : ""}
        </p>
        {topic && !topic.archived && (
          <Link href={`/archives?sujet=${encodeURIComponent(topic.slug)}`} className={`w-fit text-sm ${link}`}>
            Voir toutes les news du sujet
          </Link>
        )}
      </header>

      <nav aria-label="Sujets" className="flex flex-wrap gap-2">
        <Link href="/frise" className={chip(!p.sujet)} aria-current={!p.sujet ? "page" : undefined}>
          Toutes
        </Link>
        {topics
          .filter((t) => !t.archived || t.id === topic?.id)
          .map((t) => (
            <Link key={t.id} href={`/frise?sujet=${encodeURIComponent(t.slug)}`} className={chip(topic?.id === t.id)} aria-current={topic?.id === t.id ? "page" : undefined}>
              {t.name}
            </Link>
          ))}
        <Link href="/frise?sujet=general" className={chip(p.sujet === "general")} aria-current={p.sujet === "general" ? "page" : undefined}>
          Général
        </Link>
      </nav>

      <details id="ajout" open={openForm} className="group scroll-mt-24 rounded-xl border border-dashed border-line-strong">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold text-fg [&::-webkit-details-marker]:hidden">
          <IconAdd className="text-accent" />
          {c ? "Ajouter cette news à la frise" : "Ajouter une date"}
        </summary>
        <div className="border-t border-line px-4 py-4">
          {clusterId && !c && <p className="m-0 mb-3 text-sm text-muted">Cette news n&apos;existe plus : remplis la date à la main.</p>}
          <MilestoneForm m={prefill} topics={topics} retour={retour} prefill={c ? { cluster: c.id } : undefined} submit="Ajouter à la frise" />
        </div>
      </details>

      {error && (
        <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
          <IconError size={18} className="text-rose-300" />
          La frise n&apos;a pas pu être chargée.
        </div>
      )}
      {!error && rows.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">
          <IconEmpty size={24} className="text-subtle" />
          <p className="m-0 max-w-prose">
            Aucune date clé pour l&apos;instant. Ajoute-en une ci-dessus, ou depuis une news avec le bouton « Date clé ». Chaque lundi, l&apos;IA en proposera aussi pour tes sujets suivis.
          </p>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`m-${g.key}`} className="flex flex-col gap-4">
          <h2 id={`m-${g.key}`} className="m-0 border-b border-line pb-2 text-sm font-semibold uppercase tracking-wider text-muted first-letter:uppercase">
            {g.label}
          </h2>
          <ol className="m-0 list-none p-0">
            {g.items.map((m) => (
              <Entry key={m.id} m={m} topic={m.topic_id ? byId.get(m.topic_id) : undefined} topics={topics} retour={retour} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
