import Link from "next/link";
import { requireAuth } from "@/lib/session";
import { db } from "@/lib/supabase";
import { explainError } from "@/lib/feed";
import { TopicSettings } from "./TopicSettings";
import { SourcesManager, type Src } from "./SourcesManager";
import { CategoriesManager, type Category } from "./CategoriesManager";
import { HashToTab } from "./HashToTab";
import { TasteEmbed } from "./TasteEmbed";
import { familyOf, VIEWS } from "@/lib/views";
import { controlPending, loadControlCards } from "@/lib/controle";
import { ControlDeck } from "./ControlDeck";
import { ReadLangSwitch } from "@/components/ReadLang";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "sources", label: "Sources" },
  { key: "lecture", label: "Lecture" },
  { key: "categories", label: "Catégories" },
  { key: "sujets", label: "Sujets suivis" },
  { key: "outils", label: "Outils de l'algo" },
  { key: "vues", label: "Usage des vues" },
  { key: "apprentissage", label: "Apprentissage" },
  { key: "controle", label: "Contrôle" },
  { key: "conso", label: "Consommation IA" },
  { key: "base", label: "Base" },
] as const;
type TabKey = (typeof TABS)[number]["key"];


type Params = { msg?: string; onglet?: string; filtre?: string };

export default async function Reglages({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAuth();
  const p = await searchParams;
  const tab: TabKey = TABS.some((t) => t.key === p.onglet) ? (p.onglet as TabKey) : "sources";

  return (
    <div className="flex flex-col gap-6">
      <HashToTab />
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
      {tab === "lecture" && <LectureTab />}
      {tab === "categories" && <CategoriesTab />}
      {tab === "sujets" && <TopicSettings />}
      {tab === "outils" && <ToolsTab />}
      {tab === "vues" && <UsageTab />}
      {tab === "apprentissage" && <LearningTab />}
      {tab === "controle" && <ControlTab />}
      {tab === "conso" && <ConsoTab />}
      {tab === "base" && <BaseTab />}
    </div>
  );
}

/** Langue de lecture par défaut (cookie pv_lang), sortie du menu le 1er décembre à la demande d'Emmanuel */
function LectureTab() {
  return (
    <section className="flex max-w-xl flex-col gap-3">
      <h2 className="m-0 font-serif text-xl font-semibold text-fg">Langue de lecture par défaut</h2>
      <p className="m-0 text-sm text-muted">
        Langue dans laquelle s&apos;affichent les news sur tout le site : cartes, vues, listes et archives. En version d&apos;origine, les news
        françaises restent en français, les anglaises en anglais, et celles d&apos;autres langues sont traduites en anglais. En français, tout est
        traduit en français. La bascule Anglais | Français de chaque carte change seulement cette carte.
      </p>
      <div className="max-w-xs">
        <ReadLangSwitch />
      </div>
    </section>
  );
}

function LoadError({ what, message }: { what: string; message: string }) {
  return (
    <p className="m-0 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
      Impossible de charger {what} : {message}. Recharge la page dans un instant.
    </p>
  );
}

async function SourcesTab({ filtre }: { filtre?: string }) {
  const supabase = db();
  const [cats, srcs] = await Promise.all([
    supabase.from("categories").select("slug, name, active").order("position"),
    supabase
      .from("sources")
      .select("id, name, kind, url, reliability, default_category, needs_ai_filter, official, active, last_status, last_error, last_fetched_at, last_item_count, consecutive_errors")
      .order("name"),
  ]);
  if (cats.error || srcs.error) return <LoadError what="les sources" message={(cats.error ?? srcs.error)!.message} />;
  const list: Src[] = (srcs.data ?? []).map((s) => ({ ...s, cause: s.last_status === "error" ? explainError(s.last_error) : null }) as Src);
  const all = (cats.data ?? []).map((c) => ({ slug: c.slug, name: c.active ? c.name : `${c.name} (masquée)` }));
  const active = (cats.data ?? []).filter((c) => c.active).map((c) => ({ slug: c.slug, name: c.name }));
  const initial = filtre === "erreur" || filtre === "sanscat" || filtre === "pause" ? filtre : undefined;
  return (
    <section>
      <p className="m-0 mb-5 hidden max-w-prose text-sm text-muted sm:block">
        Clique sur une source pour la modifier : chaque changement est enregistré tout de suite. Coche plusieurs sources pour les classer ou les mettre en pause d&apos;un coup.
      </p>
      <SourcesManager sources={list} categories={active} labels={all} initialState={initial} />
    </section>
  );
}

async function CategoriesTab() {
  const supabase = db();
  const [cats, srcs] = await Promise.all([
    supabase.from("categories").select("id, slug, name, description, active").order("position"),
    supabase.from("sources").select("default_category"),
  ]);
  if (cats.error || srcs.error) return <LoadError what="les catégories" message={(cats.error ?? srcs.error)!.message} />;
  const count = new Map<string, number>();
  for (const s of srcs.data ?? []) if (s.default_category) count.set(s.default_category, (count.get(s.default_category) ?? 0) + 1);
  const list: Category[] = (cats.data ?? []).map((c) => ({ ...c, sources: count.get(c.slug) ?? 0 }));
  return (
    <section>
      <p className="m-0 mb-5 max-w-prose text-sm text-muted">
        Les thèmes du menu de gauche, dans le même ordre : les flèches les font monter ou descendre. La description aide l&apos;IA à ranger chaque news dans le bon thème. Tout est enregistré dès que tu quittes un champ.
      </p>
      <CategoriesManager categories={list} />
    </section>
  );
}

/** Ouvertures de chaque vue sur 30 jours, pour retirer celles qui ne servent pas */
/** Outils de réglage de l'algorithme : les vues de la famille « Contrôle de l'algo », rangées ici pour vérifier le tri */
function ToolsTab() {
  const tools = VIEWS.filter((v) => v.ready && familyOf(v.slug) === "controle").sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Outils de réglage de l&apos;algorithme</h2>
        <p className="m-0 max-w-prose text-sm text-muted">
          Ces {tools.length} vues servent à vérifier le tri, la notation et les sources plutôt qu&apos;à lire les news. Elles restent aussi dans la page Vues, famille « Contrôle de l&apos;algo ».
        </p>
      </div>
      {tools.length ? (
        <ul className="m-0 grid max-w-4xl list-none gap-3 p-0 sm:grid-cols-2">
          {tools.map((v) => (
            <li key={v.slug}>
              <Link href={`/vues?v=${v.slug}`} className="flex min-h-11 flex-col gap-1 rounded-xl border border-line bg-card p-4 hover:border-accent/50">
                <span className="font-semibold text-fg">{v.name}</span>
                <span className="text-sm text-muted">{v.question}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted">Aucun outil de réglage pour l&apos;instant.</p>
      )}
    </section>
  );
}

type Run = {
  session: string;
  label: string;
  started_at: string;
  finished_at: string;
  model: string | null;
  turns: number;
  input_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  cost_usd: number;
  cost_complete: boolean;
  steps: Record<string, { items: number; done?: number; in_kb: number; out_kb: number; lots: number }>;
};

const STEP_NAMES: [string, string][] = [
  ["notation", "Notation"],
  ["xlink", "Posts X"],
  ["regroup", "Doublons"],
  ["magnitude", "Ampleur"],
  ["dossiers", "Dossiers"],
  ["analyse", "Analyse des dossiers"],
  ["refit", "Renotation"],
  ["long", "Versions longues"],
];

/** Consommation de la tâche de notation, passage par passage (relevé en fin de passage, npm run usage -- record) */
async function ConsoTab() {
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const cols = "session, label, started_at, finished_at, model, turns, input_tokens, cache_write_tokens, cache_read_tokens, output_tokens, cost_usd, cost_complete, steps";
  // Production et tests à part : les totaux portent sur toute la période, seules les listes sont limitées
  const [prodRes, testRes, abandonedRes] = await Promise.all([
    db().from("scoring_runs").select(cols).eq("label", "notation").gte("started_at", since).order("started_at", { ascending: false }).limit(2000),
    db().from("scoring_runs").select(cols).neq("label", "notation").gte("started_at", since).order("started_at", { ascending: false }).limit(50),
    // News sorties de la file de notation sans note (3 tentatives) ; celles d'une source retirée y sont mises
    // d'office (migration 0025) et ne comptent pas
    db()
      .from("clusters")
      .select("id", { count: "exact", head: true })
      .is("scored_at", null)
      .gte("score_attempts", 3)
      .or("ai_hidden.is.null,ai_hidden.neq.source_retiree"),
  ]);
  const abandoned = abandonedRes.error ? null : (abandonedRes.count ?? 0);
  const error = prodRes.error ?? testRes.error;
  if (error) return <LoadError what="la consommation" message={error.message} />;
  const norm = (rows: unknown) => ((rows ?? []) as Run[]).map((r) => ({ ...r, cost_usd: Number(r.cost_usd) }));
  const prod = norm(prodRes.data);
  const tests = norm(testRes.data);
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  const days = new Map<string, { runs: number; cost: number; scored: number; out: number; min: number }>();
  for (const r of prod) {
    const d = days.get(day(r.started_at)) ?? { runs: 0, cost: 0, scored: 0, out: 0, min: 0 };
    d.runs += 1;
    d.cost += r.cost_usd;
    d.scored += r.steps?.notation?.done ?? r.steps?.notation?.items ?? 0;
    d.out += r.output_tokens;
    d.min += (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 60000;
    days.set(day(r.started_at), d);
  }
  const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
  const k = (n: number) => (n >= 1e6 ? `${nf.format(n / 1e6)} M` : n >= 1000 ? `${nf.format(Math.round(n / 1000))} k` : nf.format(n));
  const usd = (n: number, complete = true) =>
    `${complete ? "" : "≥ "}${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} $`;
  const stepText = (r: Run) => {
    if (!r.steps || Object.keys(r.steps).length === 0) return "étapes non relevées";
    return (
      STEP_NAMES.filter(([key]) => r.steps[key]?.items)
        .map(([key, name]) => `${name} ${r.steps[key].done ?? r.steps[key].items}`)
        .join(" · ") || "rien à traiter"
    );
  };
  const cell = "py-2 pr-3 align-top";
  return (
    <section className="flex flex-col gap-6">
      <div>
        <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Consommation de la notation</h2>
        <p className="m-0 max-w-prose text-sm text-muted">
          Relevé de chaque passage de la tâche de notation : jetons lus et écrits par l&apos;IA, durée, news traitées par étape. Le coût est un équivalent au tarif public de l&apos;API : la tâche tourne sur
          l&apos;abonnement, ce chiffre sert à comparer les passages entre eux. Heures de Dubaï, 7 derniers jours.
        </p>
      </div>
      <p className="m-0 max-w-prose text-sm text-muted">
        News abandonnées par la notation (jamais notées après 3 tentatives) :{" "}
        <span className={`font-semibold tabular-nums ${abandoned ? "text-rose-200" : "text-fg"}`}>{abandoned === null ? "non lu" : nf.format(abandoned)}</span>
        {abandoned ? ". Elles ne sont plus proposées à la tâche de notation." : "."}
      </p>
      {prod.length === 0 && <p className="m-0 text-sm text-muted">Aucun passage relevé pour l&apos;instant. Le premier relevé arrive à la fin du prochain passage.</p>}
      {days.size > 0 && (
        <div className="max-w-3xl overflow-x-auto" tabIndex={0} role="region" aria-label="Consommation par jour">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-subtle">
                <th className={cell}>Jour</th>
                <th className={cell}>Passages</th>
                <th className={cell}>News notées (acceptées)</th>
                <th className={cell}>Jetons écrits par l&apos;IA</th>
                <th className={cell}>Durée totale</th>
                <th className={cell}>Coût équivalent</th>
                <th className={cell}>Par news</th>
              </tr>
            </thead>
            <tbody>
              {[...days.entries()].map(([d, v]) => (
                <tr key={d} className="border-b border-line/60">
                  <td className={cell}>{new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}</td>
                  <td className={cell}>{v.runs}</td>
                  <td className={cell}>{v.scored}</td>
                  <td className={cell}>{k(v.out)}</td>
                  <td className={cell}>{Math.round(v.min)} min</td>
                  <td className={`${cell} font-semibold text-fg`}>{usd(v.cost)}</td>
                  <td className={cell}>{v.scored ? `${nf.format((v.cost / v.scored) * 100)} cents` : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {[
        { title: "Passages", list: prod.slice(0, 48) },
        { title: "Mesures de test", list: tests },
      ]
        .filter((g) => g.list.length)
        .map((g) => (
          <div key={g.title}>
            <h3 className="m-0 mb-2 text-base font-semibold text-fg">{g.title}</h3>
            <div className="max-w-4xl overflow-x-auto" tabIndex={0} role="region" aria-label={g.title}>
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-subtle">
                    <th className={cell}>Début</th>
                    {g.title !== "Passages" && <th className={cell}>Mesure</th>}
                    <th className={cell}>Traité</th>
                    <th className={cell}>Durée</th>
                    <th className={cell}>Échanges</th>
                    <th className={cell}>Jetons lus en cache</th>
                    <th className={cell}>Jetons mis en cache</th>
                    <th className={cell}>Jetons lus hors cache</th>
                    <th className={cell}>Jetons écrits</th>
                    <th className={cell}>Coût</th>
                  </tr>
                </thead>
                <tbody>
                  {g.list.map((r) => (
                    <tr key={r.session} className="border-b border-line/60">
                      <td className={cell}>{fmt(r.started_at)}</td>
                      {g.title !== "Passages" && <td className={cell}>{r.label}</td>}
                      <td className={`${cell} text-muted`}>{stepText(r)}</td>
                      <td className={cell}>{Math.max(1, Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 60000))} min</td>
                      <td className={cell}>{r.turns}</td>
                      <td className={cell}>{k(r.cache_read_tokens)}</td>
                      <td className={cell}>{k(r.cache_write_tokens)}</td>
                      <td className={cell}>{k(r.input_tokens)}</td>
                      <td className={cell}>{k(r.output_tokens)}</td>
                      <td className={`${cell} font-semibold text-fg`}>{r.turns === 0 && !r.cost_complete ? "non relevé" : usd(r.cost_usd, r.cost_complete)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
    </section>
  );
}

async function UsageTab() {
  // Totaux calculés en base (migration 0044) : 30 jours de Dubaï, aujourd'hui compris, comme les compteurs
  const { data, error } = await db().from("view_usage_totals").select("view, opens30, days30, seconds, last_open_at");
  if (error) return <LoadError what="l'usage des vues" message={error.message} />;
  const stats = new Map<string, { opens: number; days: number; seconds: number; last: string | null }>();
  for (const r of (data ?? []) as { view: string; opens30: number | null; days30: number | null; seconds: number | null; last_open_at: string | null }[])
    stats.set(r.view, { opens: r.opens30 ?? 0, days: r.days30 ?? 0, seconds: r.seconds ?? 0, last: r.last_open_at });
  const list = VIEWS.filter((v) => v.ready)
    .map((v) => ({ v, s: stats.get(v.slug) }))
    .sort((a, b) => (b.s?.opens ?? 0) - (a.s?.opens ?? 0));
  const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <section>
      <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Usage des vues, 30 derniers jours</h2>
      <p className="m-0 mb-4 max-w-prose text-sm text-muted">
        Chaque ouverture d&apos;une vue est comptée, avec le temps passé (depuis le début). Celles qui restent à zéro sont candidates au retrait. Tri et filtres par avis dans la page{" "}
        <Link href="/vues?tri=moins" className="text-accent hover:underline">Vues</Link>.
      </p>
      <div className="max-w-2xl overflow-x-auto" tabIndex={0} role="region" aria-label="Usage des vues">
      <table className="w-full min-w-[480px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-left text-subtle">
            <th scope="col" className="py-2 pr-4 font-medium">Vue</th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">Ouvertures</th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">Jours</th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">Temps</th>
            <th scope="col" className="py-2 font-medium">Dernière</th>
          </tr>
        </thead>
        <tbody>
          {list.map(({ v, s }) => (
            <tr key={v.slug} className="border-b border-line/60">
              <th scope="row" className="py-2 pr-4 text-left font-normal">
                <Link href={`/vues?v=${v.slug}`} className="text-fg hover:text-accent">
                  {v.name}
                </Link>
              </th>
              <td className={`py-2 pr-4 text-right tabular-nums ${s ? "text-fg" : "text-subtle"}`}>{s?.opens ?? 0}</td>
              <td className="py-2 pr-4 text-right tabular-nums text-muted">{s?.days ?? 0}</td>
              <td className="py-2 pr-4 text-right tabular-nums text-muted">{s && s.seconds > 0 ? (s.seconds < 60 ? "< 1 min" : `${Math.round(s.seconds / 60)} min`) : "0"}</td>
              <td className="py-2 text-muted">{s?.last ? fmt(s.last) : "jamais"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}

/** Seuil du bonus par thème en mode automatique (taste_bonus_auto, migration 0070) */
const BONUS_GESTURES = 200;

/**
 * Mesure de prédiction semaine par semaine (taste_weekly, migration 0070) : la note « Toi » posée par l'IA, avant
 * ton geste, rangeait-elle les news aimées ou lues devant celles passées ou rejetées ?
 */
function WeeklyCheck({ weeks }: { weeks: { week: string; pos: number; neg: number; pairs: number; toi: number | null }[] }) {
  const th = "py-2 pr-4 font-medium";
  const wk = (d: string) => `Sem. du ${new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
  return (
    <div className="max-w-2xl overflow-x-auto" tabIndex={0} role="region" aria-label="La notation devine-t-elle juste ?">
      <h2 className="m-0 mb-1 text-lg font-semibold text-fg">La notation devine-t-elle juste ?</h2>
      <p className="m-0 mb-3 max-w-prose text-sm text-muted">
        Chaque semaine : les news que tu as aimées, ouvertes ou mises de côté pour les lire, face à celles que tu as passées ou rejetées. Pour
        chaque paire, la note « Toi » donnée par l&apos;IA avant ton geste mettait-elle la bonne devant ? 50 % = hasard, 100 % = parfait.
      </p>
      {weeks.length === 0 ? (
        <p className="m-0 text-sm text-subtle">Pas encore de gestes à comparer : il faut au moins une news aimée et une passée ou rejetée dans la même semaine.</p>
      ) : (
        <table className="w-full min-w-[480px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line text-left text-subtle">
              <th scope="col" className={th}>Semaine</th>
              <th scope="col" className={`${th} text-right`}>Aimées ou lues</th>
              <th scope="col" className={`${th} text-right`}>Passées ou rejetées</th>
              <th scope="col" className="py-2 text-right font-medium">Bien rangées</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.week} className="border-b border-line/60">
                <th scope="row" className="py-2 pr-4 text-left font-normal text-fg">{wk(w.week)}</th>
                <td className="py-2 pr-4 text-right tabular-nums text-muted">{w.pos}</td>
                <td className="py-2 pr-4 text-right tabular-nums text-muted">{w.neg}</td>
                <td className="py-2 text-right font-semibold tabular-nums text-fg">{w.toi === null ? "–" : `${Math.round(w.toi * 100)} %`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="m-0 mt-2 text-xs text-subtle">Un vote compte plus qu&apos;un geste ; une news aux signaux contraires la même semaine est mise de côté.</p>
    </div>
  );
}

/** Ce que la navigation apprend des goûts (migration 0036) : bonus par thème, à l'essai tant qu'il n'est pas activé */
async function LearningTab() {
  const supabase = db();
  const [aff, stats, flag, cats, toAnnotate, gest, weekly] = await Promise.all([
    supabase.rpc("taste_affinity"),
    supabase.rpc("taste_stats"),
    supabase.from("app_config").select("value").eq("key", "taste_bonus").maybeSingle(),
    supabase.from("categories").select("slug, name"),
    controlPending(supabase),
    supabase.rpc("taste_gestures"),
    supabase.rpc("taste_weekly"),
  ]);
  if (aff.error || stats.error) return <LoadError what="l'apprentissage" message={(aff.error ?? stats.error)!.message} />;
  const mode = (flag.data as { value?: string } | null)?.value ?? "off";
  // Mode automatique (migration 0070) : le bonus s'active seul à partir de 200 gestes sur 90 jours
  const gestures = typeof gest.data === "number" ? gest.data : null;
  const active = mode === "on" || (mode === "auto" && gestures !== null && gestures >= BONUS_GESTURES);
  const weeks = (weekly.error ? [] : (weekly.data ?? [])) as { week: string; pos: number; neg: number; pairs: number; toi: number | null }[];
  const name = new Map(((cats.data ?? []) as { slug: string; name: string }[]).map((c) => [c.slug, c.name]));
  const rows = (aff.data ?? []) as { category: string; seen: number; opened: number; expected: number; bonus: number }[];
  const days = (stats.data ?? []) as { day: string; visits: number; seen: number; opened: number; top10_visits: number }[];
  const n = (x: number) => (Math.round(x * 10) / 10).toLocaleString("fr-FR");
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const th = "py-2 pr-4 font-medium";
  return (
    <section className="flex flex-col gap-8">
      <TasteEmbed />
      <WeeklyCheck weeks={weeks} />
      <div>
        <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Tes goûts, d&apos;après ta navigation</h2>
        <p className="m-0 max-w-prose text-sm text-muted">
          Pour chaque thème : les news que tu as vraiment vues, celles que tu as ouvertes (article, version longue, date clé ou « Plus comme ça »),
          et ce que tu aurais ouvert d&apos;habitude aux mêmes places dans la page. Une news vue sans clic ne compte pas contre le thème.
          Le bonus reste petit tant qu&apos;il y a peu de données, et reste entre −5 et +10 points sur « Toi ».
        </p>
        <p className={`m-0 mt-3 inline-flex rounded-lg border px-3 py-1.5 text-sm ${active ? "border-accent/50 text-accent-fg" : "border-line-strong text-muted"}`}>
          {active
            ? "Bonus actif : il change l'ordre du Fil et du Briefing."
            : mode === "auto"
              ? `Bonus automatique : il comptera dans l'ordre dès ${BONUS_GESTURES} gestes sur 90 jours (${gestures ?? "?"} pour l'instant).`
              : "Bonus à l'essai : calculé ici, il ne change pas encore l'ordre."}
        </p>
        {toAnnotate ? (
          <p className="m-0 mt-3 text-sm text-muted">
            Jeu de contrôle :{" "}
            <Link href="/reglages?onglet=controle" className="font-semibold text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">
              {toAnnotate} à annoter
            </Link>
            , trois à cinq minutes pour mesurer la notation et le rattachement des posts X.
          </p>
        ) : null}
      </div>
      <div className="max-w-2xl overflow-x-auto" tabIndex={0} role="region" aria-label="Affinité par thème">
        {rows.length === 0 ? (
          <p className="m-0 text-sm text-subtle">Pas encore de données : elles arrivent au fil de ta lecture.</p>
        ) : (
          <table className="w-full min-w-[480px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-subtle">
                <th scope="col" className={th}>Thème</th>
                <th scope="col" className={`${th} text-right`}>Vues</th>
                <th scope="col" className={`${th} text-right`}>Ouvertes</th>
                <th scope="col" className={`${th} text-right`}>D&apos;habitude</th>
                <th scope="col" className="py-2 text-right font-medium">Bonus</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.category} className="border-b border-line/60">
                  <th scope="row" className="py-2 pr-4 text-left font-normal text-fg">{name.get(r.category) ?? r.category}</th>
                  <td className="py-2 pr-4 text-right tabular-nums text-muted">{n(r.seen)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums text-fg">{n(r.opened)}</td>
                  <td className="py-2 pr-4 text-right tabular-nums text-muted">{n(r.expected)}</td>
                  <td className={`py-2 text-right font-semibold tabular-nums ${r.bonus > 0 ? "text-accent-fg" : r.bonus < 0 ? "text-rose-300" : "text-subtle"}`}>
                    {r.bonus > 0 ? `+${r.bonus}` : r.bonus}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="m-0 mt-2 text-xs text-subtle">Les observations récentes comptent plus (demi-vie de 30 jours), sur 90 jours au plus.</p>
      </div>
      {days.length > 0 && (
        <div className="max-w-2xl overflow-x-auto" tabIndex={0} role="region" aria-label="Suivi par jour">
          <h3 className="m-0 mb-2 text-base font-semibold text-fg">Suivi des 14 derniers jours</h3>
          <table className="w-full min-w-[480px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-subtle">
                <th scope="col" className={th}>Jour</th>
                <th scope="col" className={`${th} text-right`}>Visites</th>
                <th scope="col" className={`${th} text-right`}>News vues</th>
                <th scope="col" className={`${th} text-right`}>Ouvertes</th>
                <th scope="col" className="py-2 text-right font-medium">Visites utiles en tête</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.day} className="border-b border-line/60">
                  <th scope="row" className="py-2 pr-4 text-left font-normal text-fg">{day(d.day)}</th>
                  <td className="py-2 pr-4 text-right tabular-nums text-muted">{d.visits}</td>
                  <td className="py-2 pr-4 text-right tabular-nums text-muted">{d.seen}</td>
                  <td className="py-2 pr-4 text-right tabular-nums text-fg">{d.opened}</td>
                  <td className="py-2 text-right tabular-nums text-fg">{d.visits ? `${Math.round((100 * d.top10_visits) / d.visits)} %` : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="m-0 mt-2 text-xs text-subtle">Visites utiles en tête : la part des visites où tu as ouvert au moins une des 10 premières news. C&apos;est l&apos;indicateur qui doit monter.</p>
        </div>
      )}
    </section>
  );
}

/** Jeu de contrôle (migration 0059) : Emmanuel annote les paires post X / news et les news sans étiquette */
async function ControlTab() {
  let cards;
  try {
    cards = await loadControlCards(db());
  } catch (e) {
    return <LoadError what="le jeu de contrôle" message={e instanceof Error ? e.message : "erreur"} />;
  }
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Contrôle</h2>
        <p className="m-0 max-w-prose text-sm text-muted">
          Une carte à la fois : un post X et la news à laquelle il pourrait se rattacher, ou une news seule. Ta réponse sert à mesurer le tri avant et après chaque réglage, et rien d&apos;autre : elle ne change pas le Fil.
        </p>
      </div>
      <ControlDeck cards={cards} />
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
            {dbMb} Mo utilisés sur 500 Mo gratuits. Les news sont gardées 30 jours, leur texte complet 7 jours, puis tout est rangé dans les archives privées ; les « Plus comme ça » et les dates clés pour toujours.
          </p>
          <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className={`h-full ${dbMb > 400 ? "bg-rose-400" : "bg-accent"}`} style={{ width: `${Math.min(100, (dbMb / 500) * 100)}%` }} />
          </div>
          {dbMb > 400 && <p className="mt-2 text-sm text-rose-300">La base approche de la limite gratuite : au-delà de 500 Mo, plus rien ne peut s&apos;enregistrer.</p>}
        </>
      )}
    </section>
  );
}
