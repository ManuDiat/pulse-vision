import { shownSummary } from "@/lib/readlang";
import { getReadLang } from "@/lib/readlang-server";
/**
 * Vues du lot 17 : formats d'écran (galerie 4). Composants serveur avec de petits composants client, aucune donnée nouvelle.
 * Heures de Dubaï.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { TitleText } from "@/components/ForeignTitle";
import { DetachLink, JumpToTitle, Kanban, SheetNav, Volets } from "@/components/FormatsClient";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { at, dayOf, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { langOfMentions, shownTitle } from "@/lib/foreign";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const TZ = "Asia/Dubai";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const colorFor = (r: ViewRow) => (r.category ? colorOf(r.category) : "#6b7280");
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
/** Seuls les liens http et https sont rendus cliquables */
const safeUrl = (u: string | null) => {
  if (!u) return null;
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
};
const paras = (s: string | null | undefined) => (s ? s.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : []);

// 173. Fenêtre détachable : la news s'ouvre dans une fenêtre à part, la liste reste là
export function FenetreView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const list = [...rows].sort(byImportance);
  const shown = list.slice(0, 60);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les news {scope} par importance. « Ouvrir à part » ouvre la news dans une petite fenêtre séparée, toujours la même : la liste reste ici, utilisable, et chaque nouvelle news remplace la
        précédente dans cette fenêtre. Si les fenêtres sont bloquées, le navigateur choisit la fenêtre ou l&apos;onglet de lecture.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <Link href={loupe(base, r.id)} className="flex min-h-11 min-w-0 items-baseline gap-2 py-1 text-body [overflow-wrap:anywhere] hover:text-fg">
              <Dot slug={r.category} />
              <span>
                {title(r)} <span className="text-xs text-subtle">· {at(r.first_at)}</span>
              </span>
            </Link>
            <span className="flex items-center gap-2 pl-4 sm:pl-0">
              <MagnitudeBadge m={r.m} />
              <DetachLink href={loupe(base, r.id)} label={title(r)} />
            </span>
          </li>
        ))}
      </ul>
      <More shown={shown.length} total={list.length} />
    </div>
  );
}

// 174. Page à volets : article, rédactions et posts X d'une news ; onglets sur écran étroit, trois colonnes sur grand écran
export async function VoletsView({ supabase, rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const top = [...rows].sort(byImportance);
  const asked = params.news ? Number(params.news) : null;
  const found = top.find((r) => r.id === asked);
  const cur = found ?? top[0];
  const [{ data: c, error: e1 }, { data: arts, error: e2 }] = await Promise.all([
    supabase.from("clusters").select("summary_fr, summary_en, long_fr, lang, title_en").eq("id", cur.id).maybeSingle(),
    fetchPaged<{ id: number; title: string | null; url: string | null; published_at: string | null; first_seen_at: string; origin_name: string | null; mentions: { sources: { name: string; kind: string; lang: string | null } | null }[] | null }>((from, to) =>
      supabase.from("articles").select("id, title, url, published_at, first_seen_at, origin_name, mentions(sources(name, kind, lang))").eq("cluster_id", cur.id).order("id").range(from, to),
    ),
  ]);
  if (e1 || e2) return <Failed />;
  // Article étranger : le titre anglais de la news avec son drapeau, jamais le texte d'origine ; masqué sans traduction
  const en = c ? { lang: (c as { lang: string | null }).lang, title_en: (c as { title_en: string | null }).title_en } : null;
  const titled = new Map(arts.map((a) => [a.id, a.title ? shownTitle(a.title, langOfMentions(a.mentions), en) : { text: "Sans titre", lang: null }]));
  const kindOf = (a: (typeof arts)[number]) => ((a.mentions ?? []).some((m) => m.sources?.kind === "x") ? "x" : "autre");
  const press = arts.filter((a) => titled.get(a.id) && kindOf(a) !== "x").sort((a, b) => Date.parse(a.published_at ?? a.first_seen_at) - Date.parse(b.published_at ?? b.first_seen_at) || a.id - b.id);
  const posts = arts.filter((a) => titled.get(a.id) && kindOf(a) === "x").sort((a, b) => Date.parse(a.first_seen_at) - Date.parse(b.first_seen_at) || a.id - b.id);
  const longText = paras(c?.long_fr);
  const summary = c ? shownSummary(c, await getReadLang()) : null;
  const article = (
    <div className="flex flex-col gap-3">
      {summary && <p className="m-0 text-base leading-relaxed text-body">{summary}</p>}
      {longText.map((p, i) => (
        <p key={i} className="m-0 text-sm leading-relaxed text-body">
          {p}
        </p>
      ))}
      {!summary && !longText.length && <p className="m-0 text-sm text-muted">Pas encore de résumé pour cette news.</p>}
      <Link href={loupe(base, cur.id)} className="text-sm text-accent underline decoration-accent/40 underline-offset-4">
        Scores et votes de cette news
      </Link>
    </div>
  );
  const linkLine = (a: (typeof arts)[number], who: string, when: string) => (
    <li key={a.id} className="border-b border-line last:border-b-0">
      {safeUrl(a.url) ? (
        <a href={safeUrl(a.url)!} target="_blank" rel="noopener noreferrer" className="flex min-h-11 flex-col gap-0.5 py-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
          <span className="text-xs text-subtle">
            {who} · {when}
          </span>
          <TitleText t={titled.get(a.id)} />
        </a>
      ) : (
        <span className="flex flex-col gap-0.5 py-2 text-sm text-body [overflow-wrap:anywhere]">
          <span className="text-xs text-subtle">
            {who} · {when}
          </span>
          <TitleText t={titled.get(a.id)} />
        </span>
      )}
    </li>
  );
  const sourceName = (a: (typeof arts)[number], kind?: string) =>
    (kind === "x" ? (a.mentions ?? []).find((m) => m.sources?.kind === "x")?.sources?.name : null) || a.origin_name?.trim() || (a.mentions ?? []).find((m) => m.sources)?.sources?.name || "Source inconnue";
  const pressList = press.length ? (
    <ul className="m-0 flex list-none flex-col p-0">{press.map((a) => linkLine(a, sourceName(a), a.published_at ? `publié ${at(a.published_at)}` : `repéré ${at(a.first_seen_at)}`))}</ul>
  ) : (
    <p className="m-0 text-sm text-muted">Aucun autre article.</p>
  );
  const postList = posts.length ? (
    <ul className="m-0 flex list-none flex-col p-0">{posts.map((a) => linkLine(a, sourceName(a, "x").replace(/^X · /, ""), `repéré ${at(a.first_seen_at)}`))}</ul>
  ) : (
    <p className="m-0 text-sm text-muted">Aucun article avec mention X.</p>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {found ? "La news choisie" : `La première news du classement ${scope}`} en trois volets : la synthèse (résumé et version longue), les articles avec une mention X et les autres articles. Sur
        téléphone, des onglets passent d&apos;un volet à l&apos;autre ; sur grand écran, les trois sont côte à côte.
      </p>
      {asked != null && !found && <p className="m-0 text-sm text-muted">News introuvable dans cette sélection : voici la première du classement.</p>}
      <h2 className="m-0 font-serif text-2xl font-semibold leading-tight text-fg sm:text-3xl">{title(cur)}</h2>
      <Volets
        panels={[
          { key: "article", label: "Synthèse", content: article },
          { key: "presse", label: `Autres articles (${press.length})`, content: pressList },
          { key: "posts", label: `Avec mention X (${posts.length})`, content: postList },
        ]}
      />
      <details className="rounded-xl border border-line px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">Choisir une autre news</summary>
        <ul className="m-0 flex list-none flex-col p-0 pt-1">
          {(top.slice(0, 15).includes(cur) ? top.slice(0, 15) : [cur, ...top.slice(0, 14)]).map((r) => (
            <li key={r.id}>
              <Link href={viewHref(base, "volets", { news: r.id })} aria-current={r.id === cur.id ? "true" : undefined} className={`flex min-h-10 items-baseline gap-2 py-1.5 text-sm ${r.id === cur.id ? "font-semibold text-accent-fg" : "text-body hover:text-fg"}`}>
                <Dot slug={r.category} />
                {title(r)}
              </Link>
            </li>
          ))}
        </ul>
        {top.length > 15 && (
          <p className="m-0 pb-1 text-xs text-subtle">
            {top.slice(0, 15).includes(cur) ? `Les 15 premières du classement sur ${top.length}.` : `La news choisie et les 14 premières du classement, sur ${top.length}.`}
          </p>
        )}
      </details>
    </div>
  );
}

// 178. Index miniature : une bande de tous les titres ; toucher un trait amène la lecture au titre
export function IndexMiniView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const MAX = 400;
  const all = [...rows].sort((a, b) => t(b) - t(a) || b.id - a.id);
  const list = all.slice(0, MAX);
  const days: { d: string; items: ViewRow[] }[] = [];
  for (const r of list) {
    const d = dayOf(t(r));
    const last = days[days.length - 1];
    if (last && last.d === d) last.items.push(r);
    else days.push({ d, items: [r] });
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        {list.length < all.length ? `Les ${list.length} news les plus récentes sur ${all.length}` : `Les ${all.length} news`} {scope}, de la plus récente à la plus ancienne. Sur grand
        écran, la bande à droite montre un trait par titre, de la couleur de son thème et plus épais s&apos;il est majeur : toucher un trait
        amène la lecture à ce titre. Partout, la liste « Aller au titre » et les liens des jours font la même chose.
      </p>
      <nav aria-label="Aller au jour" className="flex flex-wrap gap-2">
        {days.map(({ d, items }) => (
          <a key={d} href={`#jour-${d}`} className="inline-flex min-h-9 items-center rounded-full border border-line-strong px-3 text-sm text-muted first-letter:uppercase hover:text-fg">
            {longDay(d)} <span className="pl-1.5 text-xs tabular-nums text-subtle">{items.length}</span>
          </a>
        ))}
      </nav>
      <JumpToTitle options={list.map((r) => ({ id: r.id, label: title(r), group: longDay(dayOf(t(r))) }))} />
      <div className="flex gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-6 motion-safe:scroll-smooth">
          {days.map(({ d, items }) => (
            <section key={d} id={`jour-${d}`} className="flex scroll-mt-4 flex-col">
              <TierTitle note={plural(items.length, "news")}>
                <span className="first-letter:uppercase">{longDay(d)}</span>
              </TierTitle>
              <ul className="m-0 flex list-none flex-col p-0">
                {items.map((r) => (
                  <li key={r.id} id={`n-${r.id}`} className="scroll-mt-4 border-b border-line target:rounded-lg target:bg-accent-soft last:border-b-0">
                    <Link href={loupe(base, r.id)} className="flex min-h-11 min-w-0 items-baseline gap-2 py-2 text-body [overflow-wrap:anywhere] hover:text-fg">
                      <Dot slug={r.category} />
                      <span>
                        {title(r)}{" "}
                        <span className="text-xs text-subtle">
                          {new Date(t(r)).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div aria-hidden="true" className="sticky top-4 hidden h-[calc(100vh-2rem)] w-8 shrink-0 flex-col overflow-hidden rounded-md border border-line bg-card py-1 md:flex">
          {list.map((r) => (
            <a
              key={r.id}
              href={`#n-${r.id}`}
              tabIndex={-1}
              title={title(r)}
              className="block min-h-px flex-1 px-0.5 hover:opacity-100"
              style={{ opacity: r.m === "mineure" ? 0.45 : 1 }}
            >
              <span className="block h-full rounded-sm" style={{ background: colorFor(r), transform: `scaleY(${r.m === "majeure" ? 1 : 0.55})` }} />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

// 179. Plateau de lecture : les épisodes d'un dossier en feuillets côte à côte, qu'on fait glisser pour les rapprocher
export async function PlateauView({ supabase, rows, dossiers, scope, params, base }: ViewProps) {
  const by = new Map<number, ViewRow[]>();
  for (const r of rows) {
    if (r.dossier_id == null) continue;
    const g = by.get(r.dossier_id);
    if (g) g.push(r);
    else by.set(r.dossier_id, [r]);
  }
  const list = [...by.entries()].filter(([, g]) => g.length > 1).sort((a, b) => b[1].length - a[1].length || a[0] - b[0]);
  if (!list.length) return <Empty>Aucun dossier {scope} n&apos;a plusieurs épisodes.</Empty>;
  const asked = params.dossier ? Number(params.dossier) : null;
  const foundD = list.find(([id]) => id === asked);
  const [curId, eps0] = foundD ?? list[0];
  const MAXE = 12;
  const eps = [...eps0].sort((a, b) => t(a) - t(b) || a.id - b.id);
  const shownE = eps.slice(-MAXE);
  const mode = await getReadLang();
  const texts = new Map<number, { s: string | null; l: string | null }>();
  for (const part of chunks(shownE.map((r) => r.id), 100)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr, summary_en, long_fr").in("id", part);
    if (error) return <Failed />;
    for (const c of data ?? []) texts.set(c.id, { s: shownSummary(c, mode), l: c.long_fr });
  }
  const shownD = list.slice(0, 10).some(([id]) => id === curId) ? list.slice(0, 10) : [list.find(([id]) => id === curId)!, ...list.slice(0, 9)];
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les épisodes d&apos;un dossier {scope} étalés en feuillets, du plus ancien au plus récent. Fais glisser la rangée, ou utilise les boutons « Feuillet précédent » et « Feuillet suivant »,
        pour rapprocher deux feuillets : sur tablette et grand écran, deux ou trois tiennent côte à côte.
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {shownD.map(([id, g]) => (
          <li key={id}>
            <Link href={viewHref(base, "plateau", { dossier: id })} aria-current={id === curId ? "true" : undefined} className={`inline-flex min-h-9 max-w-full items-center rounded-full border px-3 text-sm [overflow-wrap:anywhere] ${id === curId ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"}`}>
              {dossiers.get(id) ?? "Dossier sans nom"} ({g.length})
            </Link>
          </li>
        ))}
      </ul>
      {list.length > 10 && (
        <p className="m-0 text-xs text-subtle">
          {list.slice(0, 10).some(([id]) => id === curId) ? `Les 10 dossiers les plus fournis sur ${list.length}.` : `Le dossier choisi et les 9 plus fournis, sur ${list.length}.`}
        </p>
      )}
      {asked != null && !foundD && <p className="m-0 text-sm text-muted">Dossier absent de cette sélection (ou avec un seul épisode) : voici le plus fourni.</p>}
      <SheetNav target="plateau-row" />
      {eps.length > MAXE && <p className="m-0 text-xs text-subtle">Les {MAXE} épisodes les plus récents sur {eps.length}.</p>}
      <div
        id="plateau-row"
        tabIndex={0}
        role="region"
        aria-label={`Feuillets du dossier ${dossiers.get(curId) ?? "sans nom"}`}
        className="-mx-4 flex items-start snap-x snap-mandatory gap-4 motion-reduce:snap-none overflow-x-auto px-4 pb-3 focus-visible:outline-2 focus-visible:outline-accent sm:mx-0 sm:px-0"
      >
        {shownE.map((r, i) => {
          const tx = texts.get(r.id);
          const body = [tx?.s, ...paras(tx?.l)].filter((x): x is string => !!x);
          return (
            <article key={r.id} className="flex w-[85%] shrink-0 snap-start flex-col gap-3 rounded-2xl border border-line bg-card p-5 sm:w-[46%] lg:w-[31%]">
              <p className="m-0 text-xs text-subtle">
                Feuillet {i + 1 + (eps.length - shownE.length)} sur {eps.length} · {at(r.first_at)}
              </p>
              <h2 className="m-0 font-serif text-xl font-semibold leading-snug text-fg">
                <Link href={loupe(base, r.id)} className="hover:text-accent">
                  {title(r)}
                </Link>
              </h2>
              {body.length ? (
                <div className="flex flex-col gap-2 sm:max-h-[24rem] sm:overflow-y-auto sm:pr-1">
                  {body.map((p, n) => (
                    <p key={n} className="m-0 text-sm leading-relaxed text-body">
                      {p}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="m-0 text-sm text-muted">Pas encore de résumé.</p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

// 187. Kanban de lecture : à lire, lu, à suivre ; on glisse les cartes (ou on utilise leurs boutons)
export function KanbanView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const list = [...rows].sort(byImportance);
  const shown = list.slice(0, 30);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les {shown.length} news les plus importantes {scope}
        {list.length > shown.length ? ` (sur ${list.length})` : ""} en trois colonnes : à lire, lu, à suivre. Glisse une carte d&apos;une colonne à l&apos;autre, ou utilise ses boutons. Le classement
        est mémorisé sur cet appareil et ce navigateur seulement ; il n&apos;apprend rien à l&apos;algorithme.
      </p>
      <Kanban items={shown.map((r) => ({ id: r.id, title: title(r), href: loupe(base, r.id), color: colorFor(r), note: `${at(r.first_at)} · ${r.m}` }))} />
    </div>
  );
}
