/**
 * Vues du lot 14 : naviguer, chercher et lire autrement (galerie 4). Composants serveur, aucune donnée nouvelle.
 * La recherche porte sur les titres français des news de la période ; heures et jours de Dubaï.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { ACTORS, at, dayLabel, dayOf, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const DAY = 24 * 3600_000;
const TZ = "Asia/Dubai";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">
    {children}
  </p>
);
const Failed = () => (
  <Empty>
    Les données n&apos;ont pas pu être lues. Réessaie dans un instant.
  </Empty>
);
const loupe = (base: ViewBase, id: number) =>
  viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) =>
  RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) =>
  `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => (
  <span
    className="inline-block size-2 shrink-0 rounded-full"
    style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }}
    aria-hidden="true"
  />
);
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on
      ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg"
      : "border-line-strong text-muted hover:text-fg"
  }`;
const More = ({ shown, total }: { shown: number; total: number }) =>
  total > shown ? (
    <p className="m-0 pt-1 text-xs text-subtle">
      {shown} affichées sur {total}.
    </p>
  ) : null;
const NewsLine = ({
  r,
  base,
  note,
}: {
  r: ViewRow;
  base: ViewBase;
  note?: React.ReactNode;
}) => (
  <li className="border-b border-line last:border-b-0">
    <Link
      href={loupe(base, r.id)}
      className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
    >
      <span className="flex min-w-0 items-baseline gap-2">
        <Dot slug={r.category} />
        {title(r)}
      </span>
      {note && (
        <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">
          {note}
        </span>
      )}
    </Link>
  </li>
);
/** Texte sans accents ni casse, pour comparer des mots */
const fold = (s: string) =>
  s.toLocaleLowerCase("fr").normalize("NFD").replace(/\p{M}/gu, "");
const wordsOf = (s: string) =>
  fold(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
/** Formulaire de recherche en GET : garde la vue, la période et le thème */
const SearchForm = ({
  slug,
  base,
  q,
  label,
  placeholder,
}: {
  slug: string;
  base: ViewBase;
  q?: string;
  label: string;
  placeholder: string;
}) => (
  <form
    action="/vues"
    method="get"
    className="flex flex-col gap-2 sm:flex-row sm:items-center"
  >
    <input type="hidden" name="v" value={slug} />
    {base.periode && (
      <input type="hidden" name="periode" value={base.periode} />
    )}
    {base.theme && <input type="hidden" name="theme" value={base.theme} />}
    <label className="sr-only" htmlFor={`q-${slug}`}>
      {label}
    </label>
    <input
      id={`q-${slug}`}
      name="q"
      defaultValue={q}
      maxLength={80}
      placeholder={placeholder}
      className="min-h-11 flex-1 rounded-xl border border-line-strong bg-card px-3 text-body placeholder:text-subtle focus:border-accent focus:outline-none"
    />
    <button
      type="submit"
      className="min-h-11 rounded-xl border border-accent/50 bg-accent-soft px-4 text-sm font-semibold text-accent-fg hover:bg-accent/20"
    >
      Chercher
    </button>
  </form>
);

// 165. Fil continu par jour : toutes les news de la période, de la plus récente à la plus ancienne, coupées par jour
export function FilContinuView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const list = [...rows]
    .sort((a, b) => t(b) - t(a) || b.id - a.id)
    .slice(0, 300);
  const days: { d: string; items: ViewRow[] }[] = [];
  for (const r of list) {
    const d = dayOf(t(r));
    const last = days[days.length - 1];
    if (last && last.d === d) last.items.push(r);
    else days.push({ d, items: [r] });
  }
  const today = dayOf(Date.now());
  const yesterday = dayOf(Date.now() - DAY);
  const long = (d: string) =>
    d === today
      ? "Aujourd'hui"
      : d === yesterday
        ? "Hier"
        : new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", {
            weekday: "long",
            day: "numeric",
            month: "long",
          });
  return (
    <div className="flex flex-col gap-8">
      <p className="m-0 text-sm text-muted">
        Toutes les news {scope} dans l&apos;ordre de leur apparition, de la plus
        récente à la plus ancienne, sans tri par importance, avec un séparateur
        par jour (heure de Dubaï).
      </p>
      {days.map(({ d, items }) => (
        <section key={d} className="flex flex-col gap-2">
          <h2 className="sticky top-0 z-10 m-0 flex items-baseline justify-between gap-3 border-b border-line-strong bg-bg py-2 font-serif text-2xl font-semibold first-letter:uppercase text-fg">
            {long(d)}
            <span className="font-sans text-xs font-normal text-subtle">
              {plural(items.length, "news")}
            </span>
          </h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {items.map((r) => (
              <NewsLine
                key={r.id}
                r={r}
                base={base}
                note={
                  <>
                    {new Date(t(r)).toLocaleTimeString("fr-FR", {
                      timeZone: TZ,
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    · <MagnitudeBadge m={r.m} />
                  </>
                }
              />
            ))}
          </ul>
        </section>
      ))}
      <More shown={list.length} total={rows.length} />
    </div>
  );
}

// 169. Recherche par date : un calendrier des huit dernières semaines ; chaque jour ouvre ses news
export async function ParDateView({ supabase, params, base }: ViewProps) {
  const now = Date.now();
  const since = new Date(now - 56 * DAY).toISOString();
  const { data, error } = await fetchPaged<{
    id: number;
    first_at: string;
    title_fr: string | null;
    category: string | null;
    relevance: number | null;
    popularity: number;
  }>(
    (from, to) =>
      supabase
        .from("clusters")
        .select("id, first_at, title_fr, category, relevance, popularity")
        .gte("first_at", since)
        .eq("x_only", false)
        .gt("source_count", 0)
        .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
        .order("id")
        .range(from, to),
    30000,
  );
  if (error) return <Failed />;
  if (!data.length)
    return <Empty>Aucune news sur les huit dernières semaines.</Empty>;
  const byDay = new Map<string, typeof data>();
  for (const c of data) {
    const d = dayOf(Date.parse(c.first_at));
    const l = byDay.get(d);
    if (l) l.push(c);
    else byDay.set(d, [c]);
  }
  const today = dayOf(now);
  // Grille du lundi de la plus ancienne semaine jusqu'à aujourd'hui
  const first = [...byDay.keys()].sort()[0];
  const wd = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const start = Date.parse(`${first}T12:00:00Z`) - wd * DAY;
  const cells: string[] = [];
  for (let ms = start; dayOf(ms) <= today; ms += DAY) cells.push(dayOf(ms));
  const max = Math.max(...[...byDay.values()].map((l) => l.length));
  // Par défaut, le dernier jour qui a des news
  const picked =
    params.date && byDay.has(params.date)
      ? params.date
      : [...byDay.keys()].sort().pop()!;
  const items = [...(byDay.get(picked) ?? [])].sort(
    (a, b) =>
      (b.relevance ?? -1) - (a.relevance ?? -1) ||
      b.popularity - a.popularity ||
      b.id - a.id,
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les huit dernières semaines, un carré par jour (heure de Dubaï) : plus
        il est clair, plus le jour a de news. Un jour ouvre ses news, rangées
        par pertinence pour toi. Cette vue ne dépend pas de la période choisie.
      </p>
      <div
        className="grid grid-cols-7 gap-1 sm:gap-1.5"
        role="list"
        aria-label="Calendrier des news par jour"
      >
        {["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."].map((w) => (
          <span
            key={w}
            className="pb-1 text-center text-[11px] text-subtle"
            aria-hidden="true"
          >
            {w}
          </span>
        ))}
        {cells.map((d) => {
          const n = byDay.get(d)?.length ?? 0;
          const label = `${new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} : ${plural(n, "news")}`;
          return (
            <span key={d} role="listitem">
              {n ? (
                <Link
                  href={viewHref(base, "par-date", { date: d })}
                  aria-label={label}
                  aria-current={d === picked ? "date" : undefined}
                  className={`flex min-h-11 flex-col items-center justify-center rounded-lg border text-xs tabular-nums ${d === picked ? "border-accent text-fg" : "border-transparent text-body hover:border-line-strong"}`}
                  style={{
                    background: `rgb(240 188 112 / ${0.06 + (n / max) * 0.5})`,
                  }}
                >
                  <span className="text-[10px] text-muted">
                    {Number(d.slice(8))}
                  </span>
                  {n}
                </Link>
              ) : (
                <span
                  className="flex min-h-11 flex-col items-center justify-center rounded-lg bg-line/20 text-[10px] text-subtle"
                  aria-label={label}
                >
                  {Number(d.slice(8))}
                </span>
              )}
            </span>
          );
        })}
      </div>
      <section className="flex flex-col">
        <TierTitle note={plural(items.length, "news")}>
          {new Date(`${picked}T12:00:00Z`).toLocaleDateString("fr-FR", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </TierTitle>
        {items.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {items.slice(0, 20).map((c) => (
              <li key={c.id} className="border-b border-line last:border-b-0">
                <Link
                  href={loupe(base, c.id)}
                  className="flex min-h-11 items-baseline gap-2 py-2 text-body hover:text-fg"
                >
                  <Dot slug={c.category} />
                  {c.title_fr ?? "Sans titre"}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-2 text-sm text-muted">Aucune news ce jour-là.</p>
        )}
        <More shown={20} total={items.length} />
      </section>
    </div>
  );
}

// 161. Recherche à facettes : des cases avec leur compte à gauche, les résultats à droite
const KINDS: Record<string, string> = {
  annonce: "Annonce",
  outil: "Outil",
  etude: "Étude",
  opinion: "Opinion",
  analyse: "Analyse",
  tutoriel: "Tutoriel",
  rumeur: "Rumeur",
};
const MAGS: Record<string, string> = {
  majeure: "Majeure",
  notable: "Notable",
  mineure: "Mineure",
};
export function FacettesView({ rows, cats, scope, params, base }: ViewProps) {
  const q = params.q ?? "";
  const terms = wordsOf(q).filter((w) => w.length > 1);
  const sel = new Set((params.f ?? "").split(",").filter(Boolean));
  const has = (r: ViewRow, facet: string) => {
    const [k, v] = facet.split(/-(.+)/);
    return k === "c"
      ? r.category === v
      : k === "m"
        ? r.m === v
        : k === "k"
          ? r.kind === v
          : k === "x"
            ? (r.x_count ?? 0) > 0
            : k === "a"
              ? r.verdict === 1
              : false;
  };
  const textOk = (r: ViewRow) =>
    !terms.length ||
    terms.every((w) => wordsOf(title(r)).some((x) => x.startsWith(w)));
  const groups: {
    name: string;
    key: string;
    items: { id: string; label: string }[];
  }[] = [
    {
      name: "Thème",
      key: "c",
      items: cats.map((c) => ({ id: `c-${c.slug}`, label: c.name })),
    },
    {
      name: "Ampleur",
      key: "m",
      items: Object.entries(MAGS).map(([k, v]) => ({ id: `m-${k}`, label: v })),
    },
    {
      name: "Nature",
      key: "k",
      items: Object.entries(KINDS).map(([k, v]) => ({
        id: `k-${k}`,
        label: v,
      })),
    },
    {
      name: "Autres",
      key: "o",
      items: [
        { id: "x-oui", label: "Avec des posts X" },
        { id: "a-oui", label: "Marquées Intéressant" },
      ],
    },
  ];
  // Dans un groupe, les cases se cumulent (ou) ; d'un groupe à l'autre, elles se combinent (et)
  const groupOf = (facet: string) =>
    facet.startsWith("x-") || facet.startsWith("a-")
      ? facet
      : facet.split("-")[0];
  const passes = (r: ViewRow, except?: string) => {
    const byGroup = new Map<string, string[]>();
    for (const f of sel)
      if (groupOf(f) !== except)
        byGroup.set(groupOf(f), [...(byGroup.get(groupOf(f)) ?? []), f]);
    return [...byGroup.values()].every((fs) => fs.some((f) => has(r, f)));
  };
  const base0 = rows.filter(textOk);
  const results = base0.filter((r) => passes(r)).sort(byImportance);
  const toggle = (id: string) => {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return viewHref(base, "facettes", {
      f: [...next].join(",") || undefined,
      q: q || undefined,
    });
  };
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Cherche dans les titres des news {scope}, puis affine avec les cases :
        dans un même groupe, les cases s&apos;additionnent ; entre deux groupes,
        elles se combinent. Le nombre à côté de chaque case dit combien de
        résultats elle donnerait avec le reste de ta sélection.
      </p>
      <SearchForm
        slug="facettes"
        base={base}
        q={q}
        label="Mots à chercher dans les titres"
        placeholder="Mots du titre (facultatif)"
      />
      <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
        <nav aria-label="Facettes" className="flex flex-col gap-4">
          {groups.map((g) => {
            const shown = g.items
              .map((it) => ({
                ...it,
                n: base0.filter(
                  (r) => passes(r, groupOf(it.id)) && has(r, it.id),
                ).length,
                on: sel.has(it.id),
              }))
              .filter((it) => it.n || it.on);
            if (!shown.length) return null;
            return (
              <section key={g.key} className="flex flex-col gap-1">
                <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
                  {g.name}
                </h2>
                <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 md:flex-col md:gap-0.5">
                  {shown.map(({ n, on, ...it }) => {
                    return (
                      <li key={it.id}>
                        <Link
                          href={toggle(it.id)}
                          role="checkbox"
                          aria-checked={on}
                          className={`${chip(on)} md:w-full md:justify-between md:rounded-lg`}
                        >
                          <span>{it.label}</span>
                          <span className="text-xs tabular-nums text-subtle">
                            {n}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          {sel.size > 0 && (
            <Link
              href={viewHref(base, "facettes", { q: q || undefined })}
              className="text-sm text-accent underline decoration-accent/40 underline-offset-4"
            >
              Tout décocher
            </Link>
          )}
        </nav>
        <section className="flex min-w-0 flex-col">
          <TierTitle note={String(results.length)}>Résultats</TierTitle>
          {results.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {results.slice(0, 40).map((r) => (
                <NewsLine
                  key={r.id}
                  r={r}
                  base={base}
                  note={<MagnitudeBadge m={r.m} />}
                />
              ))}
            </ul>
          ) : (
            <p className="m-0 py-2 text-sm text-muted">
              Aucune news ne correspond : retire un mot ou une case.
            </p>
          )}
          <More shown={40} total={results.length} />
        </section>
      </div>
    </div>
  );
}

// 162. Recherche en phrases : une question en français, lue en acteur, jour et mots
const WEEKDAYS = [
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
  "dimanche",
];
const STOP = new Set(
  "ce que qu qui quoi quel quelle quels quelles a annonce annonces annoncee annoncees sorti sortie lance lancee publie dit fait est sont ont le la les un une des de du d l et en au aux sur pour par avec dans cette semaine news actu actualite moi montre trouve donne cherche".split(
    " ",
  ),
);
export function PhrasesView({ rows, scope, params, base }: ViewProps) {
  const q = params.q ?? "";
  const examples = [
    "ce qu'Anthropic a annoncé mardi",
    "les puces Nvidia hier",
    "OpenAI et Apple",
  ];
  if (!q)
    return (
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm text-muted">
          Pose une question en français sur les news {scope} : la phrase est
          découpée en acteurs (OpenAI, Anthropic…), en jour (mardi, hier,
          aujourd&apos;hui) et en mots à retrouver dans les titres.
        </p>
        <SearchForm
          slug="phrases"
          base={base}
          label="Ta question"
          placeholder="Par exemple : ce qu'Anthropic a annoncé mardi"
        />
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {examples.map((e) => (
            <li key={e}>
              <Link
                href={viewHref(base, "phrases", { q: e })}
                className={chip(false)}
              >
                {e}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  const words = wordsOf(q);
  const actors = ACTORS.filter(
    ([name]) =>
      words.some((w) => fold(name).split(/\s+/).includes(w)) ||
      ACTORS.find(([n]) => n === name)![1](q),
  );
  const now = Date.now();
  let day: string | null = null;
  let dayName = "";
  if (words.includes("aujourd") || words.includes("aujourdhui"))
    [day, dayName] = [dayOf(now), "aujourd'hui"];
  else if (words.includes("hier")) [day, dayName] = [dayOf(now - DAY), "hier"];
  else {
    const w = WEEKDAYS.find((x) => words.includes(x));
    if (w) {
      // Le dernier jour de ce nom, aujourd'hui compris
      for (let i = 0; i < 7; i++) {
        const d = dayOf(now - i * DAY);
        if (WEEKDAYS[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7] === w) {
          day = d;
          break;
        }
      }
      dayName = w;
    }
  }
  const actorWords = new Set(actors.flatMap(([n]) => wordsOf(n)));
  const rest = words.filter(
    (w) =>
      w.length > 2 &&
      !STOP.has(w) &&
      !WEEKDAYS.includes(w) &&
      w !== "hier" &&
      w !== "aujourd" &&
      !actorWords.has(w) &&
      !/^\d+$/.test(w),
  );
  const hits = rows
    .filter((r) => actors.every(([, test]) => test(title(r))))
    .filter((r) => !day || dayOf(t(r)) === day)
    .filter((r) =>
      rest.every((w) =>
        wordsOf(title(r)).some((x) =>
          x.startsWith(w.slice(0, Math.max(4, w.length - 2))),
        ),
      ),
    )
    .sort(byImportance);
  return (
    <div className="flex flex-col gap-5">
      <SearchForm
        slug="phrases"
        base={base}
        q={q}
        label="Ta question"
        placeholder="Par exemple : ce qu'Anthropic a annoncé mardi"
      />
      <div className="flex flex-col gap-2">
        <p className="m-0 text-xs text-subtle">Compris comme :</p>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          <li className={chip(true)}>Période : {scope}</li>
          {actors.map(([n]) => (
            <li key={n} className={chip(true)}>
              Acteur : {n}
            </li>
          ))}
          {day && (
            <li className={chip(true)}>
              Jour : {dayName} ({dayLabel(day)})
            </li>
          )}
          {rest.map((w) => (
            <li key={w} className={chip(true)}>
              Mot : {w}
            </li>
          ))}
          {!actors.length && !day && !rest.length && (
            <li className="text-sm text-muted">
              rien de reconnu : essaie avec un acteur, un jour ou un mot du
              titre.
            </li>
          )}
        </ul>
        {day && !rows.some((r) => dayOf(t(r)) === day) && (
          <p className="m-0 text-xs text-subtle">
            Aucune news de ce jour dans la période choisie : élargis-la.
          </p>
        )}
      </div>
      <section className="flex flex-col">
        <TierTitle note={String(hits.length)}>Réponses</TierTitle>
        {hits.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {hits.slice(0, 30).map((r) => (
              <NewsLine
                key={r.id}
                r={r}
                base={base}
                note={
                  <>
                    {at(r.first_at)} · <MagnitudeBadge m={r.m} />
                  </>
                }
              />
            ))}
          </ul>
        ) : (
          <p className="m-0 py-2 text-sm text-muted">
            Aucune news ne répond à tout à la fois : retire un mot ou élargis la
            période.
          </p>
        )}
        <More shown={30} total={hits.length} />
      </section>
    </div>
  );
}

// 180. Lecture longue : la version longue d'une news en grande typographie, avec le temps restant
const WPM = 230;
export async function LectureLongueView({
  supabase,
  rows,
  scope,
  params,
  base,
}: ViewProps) {
  const asked = params.news ? Number(params.news) : null;
  const candidates = [...rows].sort(byImportance).slice(0, 200);
  const longs = new Map<number, string>();
  for (const part of chunks(
    candidates.map((r) => r.id),
    100,
  )) {
    const { data, error } = await supabase
      .from("clusters")
      .select("id, long_fr")
      .in("id", part)
      .not("long_fr", "is", null);
    if (error) return <Failed />;
    for (const c of data ?? []) if (c.long_fr) longs.set(c.id, c.long_fr);
  }
  const withLong = candidates.filter((r) => longs.has(r.id));
  if (!withLong.length)
    return (
      <Empty>Aucune news {scope} n&apos;a encore de version longue.</Empty>
    );
  const cur = withLong.find((r) => r.id === asked) ?? withLong[0];
  const paras = longs
    .get(cur.id)!
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const counts = paras.map((p) => p.split(/\s+/).length);
  const total = counts.reduce((s, n) => s + n, 0);
  const minutes = (n: number) => Math.max(1, Math.round(n / WPM));
  let left = total;
  return (
    <div className="flex flex-col gap-6">
      <details className="rounded-xl border border-line px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">
          Lire une autre version longue ({withLong.length} {scope})
        </summary>
        <ul className="m-0 flex list-none flex-col p-0 pt-1">
          {withLong.slice(0, 15).map((r) => (
            <li key={r.id}>
              <Link
                href={viewHref(base, "lecture-longue", { news: r.id })}
                aria-current={r.id === cur.id ? "true" : undefined}
                className={`flex min-h-10 items-baseline gap-2 py-1.5 text-sm ${r.id === cur.id ? "font-semibold text-accent-fg" : "text-body hover:text-fg"}`}
              >
                <Dot slug={r.category} />
                {title(r)}
              </Link>
            </li>
          ))}
        </ul>
      </details>
      <article className="mx-auto flex w-full max-w-[38rem] flex-col gap-6">
        <header className="flex flex-col gap-2">
          <p className="m-0 text-xs uppercase tracking-wide text-subtle">
            {minutes(total)} min de lecture · {total} mots
          </p>
          <h2 className="m-0 font-serif text-3xl font-semibold leading-tight text-fg sm:text-4xl">
            {title(cur)}
          </h2>
        </header>
        {paras.map((p, i) => {
          left -= counts[i];
          return (
            <div key={i} className="flex flex-col gap-1">
              <p className="m-0 font-serif text-xl leading-relaxed text-body">
                {p}
              </p>
              {i < paras.length - 1 && (
                <p className="m-0 text-right text-[11px] text-subtle">
                  encore {minutes(left)} min
                </p>
              )}
            </div>
          );
        })}
        <Link
          href={loupe(base, cur.id)}
          className="text-sm text-accent underline decoration-accent/40 underline-offset-4"
        >
          Voir les sources et les scores de cette news
        </Link>
      </article>
    </div>
  );
}

// 190. La période en chiffres : une infographie
export function EnChiffresView({
  rows,
  dossiers,
  cats,
  scope,
  base,
}: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const maj = rows.filter((r) => r.m === "majeure").length;
  const dos = new Set(rows.map((r) => r.dossier_id).filter((x) => x != null))
    .size;
  const mostCovered = [...rows].sort(
    (a, b) => b.editors - a.editors || byImportance(a, b),
  )[0];
  const mostViewed = [...rows]
    .filter((r) => (r.x_views ?? 0) > 0)
    .sort((a, b) => (b.x_views ?? 0) - (a.x_views ?? 0))[0];
  const byCat = cats
    .map((c) => ({ c, n: rows.filter((r) => r.category === c.slug).length }))
    .sort((a, b) => b.n - a.n);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const r of rows)
    hours[
      Number(
        new Date(t(r)).toLocaleString("en-GB", {
          timeZone: TZ,
          hour: "2-digit",
          hourCycle: "h23",
        }),
      )
    ]++;
  const peak = hours.indexOf(Math.max(...hours));
  const bigDossier = (() => {
    const m = new Map<number, number>();
    for (const r of rows)
      if (r.dossier_id != null)
        m.set(r.dossier_id, (m.get(r.dossier_id) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  })();
  const Tile = ({
    label,
    value,
    note,
  }: {
    label: string;
    value: React.ReactNode;
    note?: React.ReactNode;
  }) => (
    <div className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4">
      <dt className="text-xs text-subtle">{label}</dt>
      <dd className="m-0 font-serif text-3xl font-semibold tabular-nums text-fg">
        {value}
      </dd>
      {note && <dd className="m-0 text-xs text-muted">{note}</dd>}
    </div>
  );
  const fmtV = (n: number) =>
    n >= 1e6
      ? `${(Math.round(n / 1e5) / 10).toLocaleString("fr-FR")} M`
      : n >= 1e3
        ? `${Math.round(n / 1e3).toLocaleString("fr-FR")} k`
        : String(n);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        La période ({scope}) résumée en quelques chiffres, calculés sur les news
        classées (sans news masquées ni posts X seuls). Choisis 7 jours pour la
        semaine.
      </p>
      <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="News" value={rows.length.toLocaleString("fr-FR")} />
        <Tile
          label="Majeures"
          value={maj}
          note={`${Math.round((maj / rows.length) * 100)} % des news`}
        />
        <Tile
          label="Dossiers actifs"
          value={dos}
          note={
            bigDossier
              ? `le plus fourni : ${dossiers.get(bigDossier[0]) ?? "sans nom"} (${bigDossier[1]})`
              : undefined
          }
        />
        <Tile
          label="Heure la plus chargée"
          value={`${peak} h`}
          note={`${hours[peak]} news entre ${peak} h et ${(peak + 1) % 24} h, heure de Dubaï`}
        />
      </dl>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="flex flex-col gap-1 rounded-xl border border-line p-4">
          <h2 className="m-0 text-xs text-subtle">La plus reprise</h2>
          <Link
            href={loupe(base, mostCovered.id)}
            className="font-serif text-lg font-semibold text-fg hover:text-accent"
          >
            {title(mostCovered)}
          </Link>
          <p className="m-0 text-xs text-muted">
            {plural(mostCovered.editors, "rédaction")}
          </p>
        </section>
        <section className="flex flex-col gap-1 rounded-xl border border-line p-4">
          <h2 className="m-0 text-xs text-subtle">Record de vues sur X</h2>
          {mostViewed ? (
            <>
              <Link
                href={loupe(base, mostViewed.id)}
                className="font-serif text-lg font-semibold text-fg hover:text-accent"
              >
                {title(mostViewed)}
              </Link>
              <p className="m-0 text-xs text-muted">
                {fmtV(mostViewed.x_views ?? 0)} vues au dernier relevé
              </p>
            </>
          ) : (
            <p className="m-0 text-sm text-muted">
              Aucune news avec des vues X.
            </p>
          )}
        </section>
      </div>
      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">
          Par thème
        </h2>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {byCat
            .filter((x) => x.n)
            .map(({ c, n }) => (
              <li
                key={c.slug}
                className="grid grid-cols-[9rem_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[14rem_1fr_auto]"
              >
                <span className="truncate text-body">{c.name}</span>
                <span
                  className="h-2.5 rounded-full"
                  style={{
                    width: `${(n / byCat[0].n) * 100}%`,
                    background: colorOf(c.slug),
                  }}
                  aria-hidden="true"
                />
                <span className="tabular-nums text-muted">{n}</span>
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}
