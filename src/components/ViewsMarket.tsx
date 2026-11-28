/**
 * Vues du lot 10 : temps long, personnes et entreprises, produits et modèles (galerie 4). Composants serveur.
 * Repérage automatique dans les titres (et, pour quelques vues, les résumés des news les plus importantes) :
 * aucune donnée nouvelle, aucune notation en plus. Heures de Dubaï.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { ACTORS, dayLabel, dayOf, t, title, word } from "@/components/ViewsTime";
import { WIDE_ACTORS } from "@/components/ViewsLinks";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const DAY = 24 * 3600_000;
const TZ = "Asia/Dubai";
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const slugOf = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const NewsLine = ({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) => (
  <li className="border-b border-line last:border-b-0">
    <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
      <span className="flex min-w-0 items-baseline gap-2">
        <Dot slug={r.category} />
        {title(r)}
      </span>
      {note && <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{note}</span>}
    </Link>
  </li>
);
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
function Picker<T extends { slug: string; name: string }>({ label, list, current, href, count }: { label: string; list: T[]; current: T; href: (slug: string) => string; count?: (x: T) => number }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1.5">
      {list.map((x) => (
        <Link key={x.slug} href={href(x.slug)} aria-current={x === current ? "true" : undefined} className={chip(x === current)}>
          {x.name}
          {count && <span className="text-xs tabular-nums text-subtle">{count(x)}</span>}
        </Link>
      ))}
    </nav>
  );
}

// Personnes : dirigeants et chercheurs les plus cités, avec leur rôle (à la date du 28/11/2026, à vérifier dans l'article)
const PEOPLE: [string, string, string][] = [
  ["Sam Altman", "PDG d'OpenAI", "Sam Altman|Altman"],
  ["Dario Amodei", "PDG d'Anthropic", "Dario Amodei|Amodei"],
  ["Demis Hassabis", "PDG de Google DeepMind", "Demis Hassabis|Hassabis"],
  ["Sundar Pichai", "PDG de Google", "Sundar Pichai|Pichai"],
  ["Satya Nadella", "PDG de Microsoft", "Satya Nadella|Nadella"],
  ["Mark Zuckerberg", "PDG de Meta", "Mark Zuckerberg|Zuckerberg"],
  ["Elon Musk", "xAI, Tesla, SpaceX", "Elon Musk|Musk"],
  ["Jensen Huang", "PDG de Nvidia", "Jensen Huang"],
  ["Lisa Su", "PDG d'AMD", "Lisa Su"],
  ["Tim Cook", "PDG d'Apple", "Tim Cook"],
  ["Andy Jassy", "PDG d'Amazon", "Andy Jassy|Jassy"],
  ["Arthur Mensch", "PDG de Mistral AI", "Arthur Mensch|Mensch"],
  ["Mustafa Suleyman", "Microsoft AI", "Mustafa Suleyman|Suleyman"],
  ["Yann LeCun", "chercheur, ex-Meta", "Yann LeCun|LeCun"],
  ["Geoffrey Hinton", "chercheur, prix Nobel", "Geoffrey Hinton|Hinton"],
  ["Ilya Sutskever", "Safe Superintelligence", "Ilya Sutskever|Sutskever"],
  ["Masayoshi Son", "PDG de SoftBank", "Masayoshi Son"],
  ["Liang Wenfeng", "fondateur de DeepSeek", "Liang Wenfeng"],
  ["Donald Trump", "président des États-Unis", "Donald Trump|Trump"],
  ["Emmanuel Macron", "président de la République", "Emmanuel Macron|Macron"],
];
const PERSONS = PEOPLE.map(([name, role, alts]) => ({ slug: slugOf(name), name, role, re: word(alts) }));

// Produits et marchés : chaque produit reconnu en mot entier dans les titres
const PRODUCTS: [string, string, string][] = [
  ["ChatGPT", "assistants", "ChatGPT"],
  ["Claude", "assistants", "Claude"],
  ["Gemini", "assistants", "Gemini"],
  ["Copilot", "assistants", "Copilot"],
  ["Grok", "assistants", "Grok"],
  ["Le Chat", "assistants", "Le Chat"],
  ["Perplexity", "assistants", "Perplexity"],
  ["Meta AI", "assistants", "Meta AI"],
  ["Siri", "assistants", "Siri"],
  ["Alexa", "assistants", "Alexa"],
  ["Claude Code", "code", "Claude Code"],
  ["Codex", "code", "Codex"],
  ["Cursor", "code", "Cursor"],
  ["GitHub Copilot", "code", "GitHub Copilot"],
  ["Windsurf", "code", "Windsurf"],
  ["Sora", "images et vidéo", "Sora"],
  ["Veo", "images et vidéo", "Veo"],
  ["Midjourney", "images et vidéo", "Midjourney"],
  ["Runway", "images et vidéo", "Runway"],
  ["Nano Banana", "images et vidéo", "Nano Banana"],
  ["Blackwell", "puces", "Blackwell"],
  ["TPU", "puces", "TPU"],
  ["Instinct", "puces", "Instinct|MI\\d{3}X?"],
  ["Trainium", "puces", "Trainium"],
  ["Optimus", "robots", "Optimus"],
  ["Atlas", "robots", "Atlas"],
  ["Unitree", "robots", "Unitree"],
  ["Figure", "robots", "Figure AI|Figure 0\\d"],
];
const ITEMS = PRODUCTS.map(([name, market, alts]) => ({ slug: slugOf(name), name, market, re: word(alts) }));
const MARKETS = [...new Set(PRODUCTS.map(([, m]) => m))].map((m) => ({ slug: slugOf(m), name: m.charAt(0).toUpperCase() + m.slice(1), key: m }));
/** « Claude Code » ne doit pas compter pour « Claude » ni « GitHub Copilot » pour « Copilot » */
const productHits = (s: string) => {
  const found = ITEMS.filter((p) => p.re.test(s));
  return found.filter((p) => !found.some((q) => q !== p && q.name.includes(p.name) && q.re.test(s)));
};

// Sorties de modèles : un verbe de sortie et un nom de modèle dans le titre
const RELEASE = word("lance|lancent|dévoile|dévoilent|présente|présentent|publie|publient|sort|sortent|déploie|déploient|ouvre|libère|annonce|annoncent|rend disponible|met en ligne");
const MODEL = /(?<![\p{L}\p{N}])(?:GPT-?\d[\w.-]*|o\d(?:-\w+)?|Claude(?: \w+)? \d[\d.]*|Claude (?:Opus|Sonnet|Haiku|Fable)\b[\w. ]*|Gemini \d[\w. -]*|Gemma ?\d*|Llama ?\d[\w.]*|Mistral \w+|Magistral|Devstral|Codestral|Qwen ?\d?[\w.-]*|DeepSeek[- ][\w.-]+|Kimi ?K?\d*[\w.]*|GLM-?\d[\w.]*|Grok ?\d[\w.]*|MiniMax[- ]?M?\d*|Phi-?\d+|Nova \w+|Sora ?\d*|Veo ?\d*)/u;
const MODEL_WORD = word("modèle|modèles|LLM|IA open source|open-weight|poids ouverts");
const isRelease = (r: ViewRow) => {
  const s = r.title_fr ?? "";
  return RELEASE.test(s) && (MODEL.test(s) || MODEL_WORD.test(s));
};
const OPEN = word("open source|open-source|open weight|open-weight|poids ouverts|poids libres|licence Apache|licence MIT|en libre accès|sur Hugging Face");
const labOf = (s: string) => ACTORS.find(([, test]) => test(s))?.[0] ?? null;
const LAB_COLORS = ["#F0BC70", "#7FB3FF", "#C7A0FF", "#6FD3B8", "#FF9F8A", "#E8D27A", "#9AD07A", "#F59BC9", "#8FD0E0", "#D6B48A", "#B5B9C9", "#E0A86B", "#A7C4A0"];
const labColor = (lab: string | null) => (lab ? LAB_COLORS[ACTORS.findIndex(([n]) => n === lab) % LAB_COLORS.length] : "var(--color-line-strong)");

async function summariesOf(supabase: ViewProps["supabase"], ids: number[]) {
  const out = new Map<number, string>();
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr").in("id", part);
    if (error) return { summaries: out, error: true };
    for (const c of (data ?? []) as { id: number; summary_fr: string | null }[]) if (c.summary_fr?.trim()) out.set(c.id, c.summary_fr.trim());
  }
  return { summaries: out, error: false };
}

// 43. Jours de la semaine : le volume moyen de news par jour de la semaine, sur les quatre dernières semaines
const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
export async function JoursSemaineView({ supabase, base }: ViewProps) {
  const now = Date.now();
  const since = now - 28 * DAY;
  const { data, error } = await fetchPaged<{ first_at: string; category: string | null }>((from, to) => {
    let q = supabase.from("clusters").select("first_at, category").gte("first_at", new Date(since).toISOString()).eq("x_only", false).is("ai_hidden", null);
    if (base.theme) q = q.eq("category", base.theme);
    return q.order("id").range(from, to);
  }, 12000);
  if (error) return <Empty>Les quatre dernières semaines n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
  if (!data.length) return <Empty>Aucune news sur les quatre dernières semaines.</Empty>;
  // Jour de la semaine à l'heure de Dubaï (0 = lundi), et nombre de jours de chaque sorte dans la fenêtre
  const wd = (ms: number) => (["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(new Date(ms).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" })) + 7) % 7;
  const counts = Array.from({ length: 7 }, () => 0);
  for (const c of data) counts[wd(Date.parse(c.first_at))]++;
  const firstDay = Math.min(...data.map((c) => Date.parse(c.first_at)));
  const days = Array.from({ length: 7 }, () => 0);
  const seen = new Set<string>();
  for (let ms = Math.max(since, firstDay); ms <= now; ms += 3600_000) {
    const d = dayOf(ms);
    if (seen.has(d)) continue;
    seen.add(d);
    days[wd(ms)]++;
  }
  const avg = counts.map((n, i) => (days[i] ? n / days[i] : 0));
  const max = Math.max(...avg, 1);
  const top = avg.indexOf(Math.max(...avg));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Nombre moyen de news par jour de la semaine sur les quatre dernières semaines{base.theme ? ", pour ce thème" : ""} ({plural(data.length, "news")}, heure de Dubaï, news masquées exclues). Le jour le plus chargé : le {WEEKDAYS[top]}. Cette vue ne dépend pas de la période choisie.
        {firstDay > since + DAY ? " La collecte a commencé il y a moins de quatre semaines : chaque moyenne porte sur les jours disponibles." : ""}
      </p>
      <ul className="m-0 flex list-none items-end gap-2 p-0" style={{ height: 220 }}>
        {avg.map((v, i) => (
          <li key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs tabular-nums text-muted">{v.toLocaleString("fr-FR", { maximumFractionDigits: 0 })}</span>
            <span className={`w-full rounded-t ${i === top ? "bg-accent" : "bg-accent/40"}`} style={{ height: `${(v / max) * 160}px` }} aria-hidden="true" />
            <span className="text-xs text-subtle">
              <span className="sm:hidden">{WEEKDAYS[i].slice(0, 3)}</span>
              <span className="max-sm:hidden">{WEEKDAYS[i]}</span>
            </span>
            <span className="sr-only">
              {WEEKDAYS[i]} : {Math.round(v)} news en moyenne, sur {plural(days[i], "jour")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 46. Couvertures de la semaine : chaque bilan du lundi en couverture de magazine
export async function CouverturesView({ supabase }: ViewProps) {
  const { data, error } = await supabase.from("weekly_briefs").select("week_start, title, summary, highlights").order("week_start", { ascending: false }).limit(12);
  if (error) return <Empty>Les bilans de la semaine n&apos;ont pas pu être lus. Réessaie dans un instant.</Empty>;
  const list = (data ?? []) as { week_start: string; title: string; summary: string; highlights: { cluster_id: number; title: string; why: string }[] | null }[];
  if (!list.length) return <Empty>Aucun bilan de la semaine pour l&apos;instant : le premier paraît le lundi matin.</Empty>;
  const week = (d: string) => `Semaine du ${new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">Chaque bilan du lundi en couverture : le titre de la semaine, son affaire principale et les suivantes. Touche une couverture pour ouvrir le bilan complet.</p>
      <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((b) => {
          const [lead, ...rest] = b.highlights ?? [];
          return (
            <li key={b.week_start}>
              <Link href={`/bilans?semaine=${b.week_start}`} className="flex h-full min-h-72 flex-col gap-3 rounded-lg border border-line bg-gradient-to-b from-accent/15 to-transparent p-5 hover:border-accent/50">
                <span className="text-xs uppercase tracking-widest text-accent">{week(b.week_start)}</span>
                <span className="font-serif text-2xl/8 font-semibold text-fg">{b.title}</span>
                {lead && <span className="border-t border-line pt-3 text-sm font-semibold text-body">{lead.title}</span>}
                {rest.length > 0 && (
                  <span className="flex flex-col gap-1 text-xs text-muted">
                    {rest.slice(0, 3).map((h) => (
                      <span key={h.cluster_id} className="line-clamp-1">
                        {h.title}
                      </span>
                    ))}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 57. Trombinoscope : les personnes citées dans les titres, avec leur rôle et leur nombre de news
export function TrombinoscopeView({ rows, scope, base }: ViewProps) {
  const list = PERSONS.map((p) => ({ ...p, hits: rows.filter((r) => p.re.test(r.title_fr ?? "")).sort(byImportance) }))
    .filter((p) => p.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length || a.name.localeCompare(b.name, "fr"));
  if (!list.length) return <Empty>Aucune des {PERSONS.length} personnalités suivies n&apos;est citée dans les titres {scope}.</Empty>;
  const initials = (n: string) =>
    n
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les personnalités citées dans les titres {scope}, parmi une liste de {PERSONS.length} dirigeants, chercheurs et responsables politiques suivis, avec leur rôle et le nombre de news qui les nomment. Rôles à la date du 28 novembre 2026.
      </p>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((p) => (
          <li key={p.slug} className="flex gap-3 rounded-xl border border-line p-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft font-serif text-lg font-semibold text-accent-fg" aria-hidden="true">
              {initials(p.name)}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <Link href={viewHref(base, "dirigeants", { a: p.slug })} className="font-semibold text-fg hover:text-accent">
                {p.name}
              </Link>
              <span className="text-xs text-subtle">{p.role}</span>
              <span className="text-xs text-muted">{plural(p.hits.length, "news")}</span>
              <Link href={loupe(base, p.hits[0].id)} className="line-clamp-2 text-xs text-muted hover:text-fg">
                {title(p.hits[0])}
              </Link>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 59. Dirigeants dans les affaires : chaque personnalité avec les dossiers où elle apparaît
export function DirigeantsView({ rows, dossiers, scope, params, base }: ViewProps) {
  const present = PERSONS.map((p) => ({ ...p, hits: rows.filter((r) => p.re.test(r.title_fr ?? "")) })).filter((p) => p.hits.length).sort((a, b) => b.hits.length - a.hits.length);
  if (!present.length) return <Empty>Aucune des {PERSONS.length} personnalités suivies n&apos;est citée dans les titres {scope}.</Empty>;
  const cur = present.find((p) => p.slug === params.a) ?? present[0];
  const groups = new Map<number | null, ViewRow[]>();
  for (const r of cur.hits) {
    const g = groups.get(r.dossier_id);
    if (g) g.push(r);
    else groups.set(r.dossier_id, [r]);
  }
  const list = [...groups.entries()].map(([id, rs]) => ({ id, name: id == null ? "Hors dossier" : (dossiers.get(id) ?? "Dossier sans nom"), rs: rs.sort(byImportance) })).sort((a, b) => Number(a.id == null) - Number(b.id == null) || b.rs.length - a.rs.length);
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Personnalité" list={present} current={cur} href={(s) => viewHref(base, "dirigeants", { a: s })} count={(p) => p.hits.length} />
      <p className="m-0 text-sm text-muted">
        {cur.name} ({cur.role}) apparaît dans {plural(cur.hits.length, "titre")} {scope}, répartis en {plural(list.filter((g) => g.id != null).length, "dossier")}
        {list.some((g) => g.id == null) ? " et des news hors dossier" : ""}.
      </p>
      {list.map((g) => (
        <section key={g.id ?? "none"} className="flex flex-col">
          <TierTitle note={plural(g.rs.length, "news")}>
            {g.id != null ? (
              <Link href={viewHref(base, "loupe", { dossier: g.id })} className="hover:text-accent">
                {g.name}
              </Link>
            ) : (
              g.name
            )}
          </TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.rs.slice(0, 6).map((r) => (
              <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
            ))}
          </ul>
          <More shown={6} total={g.rs.length} />
        </section>
      ))}
    </div>
  );
}

// 61. Fiche entreprise : news, produits, levées, personnes et procès d'une entreprise
const MONEY = word("lève|lèvent|levée|levées|financement|valorisation|valorisée|investit|investissement|rachète|rachat|acquiert|acquisition|introduction en Bourse|IPO");
const LAW = word("procès|plainte|poursuit|poursuivi|poursuites|tribunal|juge|justice|amende|condamné|condamnée|enquête|antitrust");
export function FicheEntrepriseView({ rows, scope, params, base }: ViewProps) {
  const present = WIDE_ACTORS.map((a) => ({ ...a, hits: rows.filter((r) => a.test(r.title_fr ?? "")).sort(byImportance) })).filter((a) => a.hits.length && !["union-europeenne", "gouvernement-americain", "chine-labos"].includes(a.slug)).sort((a, b) => b.hits.length - a.hits.length);
  if (!present.length) return <Empty>Aucune entreprise suivie n&apos;est citée dans les titres {scope}.</Empty>;
  const cur = present.find((a) => a.slug === params.a) ?? present[0];
  const s = (r: ViewRow) => r.title_fr ?? "";
  const products = ITEMS.map((p) => ({ ...p, n: cur.hits.filter((r) => productHits(s(r)).includes(p)).length })).filter((p) => p.n);
  const people = PERSONS.map((p) => ({ ...p, n: cur.hits.filter((r) => p.re.test(s(r))).length })).filter((p) => p.n);
  const sections = [
    { name: "Argent : levées, rachats, investissements", list: cur.hits.filter((r) => MONEY.test(s(r))) },
    { name: "Justice : procès, plaintes, enquêtes", list: cur.hits.filter((r) => LAW.test(s(r))) },
    { name: "Sorties de modèles", list: cur.hits.filter(isRelease) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Entreprise" list={present.slice(0, 16)} current={cur} href={(sl) => viewHref(base, "fiche-entreprise", { a: sl })} count={(a) => a.hits.length} />
      <p className="m-0 text-sm text-muted">
        Tout ce que les titres {scope} disent de {cur.name}, rangé automatiquement par mots-clés : {plural(cur.hits.length, "news")} au total.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="flex flex-col gap-2 rounded-xl border border-line p-4">
          <TierTitle note={String(products.length)}>Produits cités</TierTitle>
          <span className="flex flex-wrap gap-1.5 text-sm text-body">{products.length ? products.map((p) => <span key={p.slug} className="rounded-full border border-line-strong px-2.5 py-0.5 text-xs">{p.name} · {p.n}</span>) : <span className="text-muted">aucun produit de la liste</span>}</span>
        </section>
        <section className="flex flex-col gap-2 rounded-xl border border-line p-4">
          <TierTitle note={String(people.length)}>Personnes citées</TierTitle>
          <span className="flex flex-wrap gap-1.5 text-sm text-body">{people.length ? people.map((p) => <span key={p.slug} className="rounded-full border border-line-strong px-2.5 py-0.5 text-xs">{p.name} · {p.n}</span>) : <span className="text-muted">aucune personnalité de la liste</span>}</span>
        </section>
      </div>
      {sections.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 6).map((r) => (
                <NewsLine key={r.id} r={r} base={base} />
              ))}
            </ul>
          ) : (
            <p className="m-0 py-2 text-sm text-muted">Rien {scope}.</p>
          )}
          <More shown={6} total={g.list.length} />
        </section>
      ))}
      <section className="flex flex-col">
        <TierTitle note={String(cur.hits.length)}>Ses news les plus importantes</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {cur.hits.slice(0, 8).map((r) => (
            <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
          ))}
        </ul>
      </section>
    </div>
  );
}

// 73. Calendrier des sorties : une case par jour de la période, les sorties de modèles colorées par labo
export function CalendrierSortiesView({ rows, scope, base }: ViewProps) {
  const releases = rows.filter(isRelease).sort((a, b) => t(a) - t(b));
  if (!releases.length) return <Empty>Aucune sortie de modèle repérée dans les titres {scope}.</Empty>;
  const byDay = new Map<string, ViewRow[]>();
  for (const r of releases) {
    const d = dayOf(t(r));
    const g = byDay.get(d);
    if (g) g.push(r);
    else byDay.set(d, [r]);
  }
  const start = Math.min(...rows.map(t));
  const days: string[] = [];
  const today = dayOf(Date.now());
  for (let ms = start; ; ms += DAY) {
    const d = dayOf(Math.min(ms, Date.now()));
    if (!days.includes(d)) days.push(d);
    if (d === today) break;
  }
  const labs = [...new Set(releases.map((r) => labOf(r.title_fr ?? "")))];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les sorties et annonces de modèles repérées dans les titres {scope} (un verbe de sortie et un nom de modèle), jour par jour, une couleur par labo. {plural(releases.length, "sortie")} {releases.length > 1 ? "repérées" : "repérée"} ; repérage automatique, le labo est le premier nommé dans le titre.
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-subtle">
        {labs.map((l) => (
          <li key={l ?? "autre"} className="inline-flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full" style={{ background: labColor(l) }} aria-hidden="true" />
            {l ?? "Autre"}
          </li>
        ))}
      </ul>
      <ol className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2 lg:grid-cols-4">
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          return (
            <li key={d} className={`flex min-h-24 flex-col gap-1.5 rounded-lg border p-2 ${list.length ? "border-line-strong" : "border-line opacity-60"}`}>
              <span className="text-xs font-semibold text-subtle">{dayLabel(d)}</span>
              {list.length ? (
                list.map((r) => (
                  <Link key={r.id} href={loupe(base, r.id)} className="flex items-baseline gap-1.5 text-xs text-body hover:text-fg">
                    <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: labColor(labOf(r.title_fr ?? "")) }} aria-hidden="true" />
                    <span className="line-clamp-2">{title(r)}</span>
                  </Link>
                ))
              ) : (
                <span className="text-xs text-subtle">rien</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// 74. Fiche produit : fonctions, prix, incidents et autres news d'un produit
const PRICE = word("prix|tarif|tarifs|abonnement|abonnements|gratuit|gratuite|payant|payante|forfait|offre Pro|offre Plus|facturation");
const INCIDENT = word("panne|pannes|bug|bugs|incident|incidents|faille|failles|fuite|fuites|indisponible|hors service|piratage|vulnérabilité");
const FEATURE = word("lance|dévoile|présente|ajoute|nouvelle fonction|nouvelles fonctions|fonctionnalité|fonctionnalités|mise à jour|intègre|déploie|arrive");
export function FicheProduitView({ rows, scope, params, base }: ViewProps) {
  const present = ITEMS.map((p) => ({ ...p, hits: rows.filter((r) => productHits(r.title_fr ?? "").includes(p)).sort(byImportance) })).filter((p) => p.hits.length).sort((a, b) => b.hits.length - a.hits.length);
  if (!present.length) return <Empty>Aucun des {ITEMS.length} produits suivis n&apos;est cité dans les titres {scope}.</Empty>;
  const cur = present.find((p) => p.slug === params.a) ?? present[0];
  const s = (r: ViewRow) => r.title_fr ?? "";
  const used = new Set<number>();
  const take = (f: (r: ViewRow) => boolean) => cur.hits.filter((r) => !used.has(r.id) && f(r) && used.add(r.id));
  const sections = [
    { name: "Incidents", list: take((r) => INCIDENT.test(s(r))) },
    { name: "Prix et offres", list: take((r) => PRICE.test(s(r))) },
    { name: "Fonctions et mises à jour", list: take((r) => FEATURE.test(s(r))) },
    { name: "Autres news", list: take(() => true) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Produit" list={present.slice(0, 16)} current={cur} href={(sl) => viewHref(base, "fiche-produit", { a: sl })} count={(p) => p.hits.length} />
      <p className="m-0 text-sm text-muted">
        Les news {scope} qui citent {cur.name} ({cur.market}), rangées par mots-clés du titre ; chaque news n&apos;apparaît qu&apos;une fois, dans la première rubrique qui lui correspond.
      </p>
      {sections.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 8).map((r) => (
                <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
              ))}
            </ul>
          ) : (
            <p className="m-0 py-2 text-sm text-muted">Rien {scope}.</p>
          )}
          <More shown={8} total={g.list.length} />
        </section>
      ))}
    </div>
  );
}

// 75. Benchmarks cités : les tests de référence cités dans les titres et résumés, avec les modèles qui les accompagnent
const BENCHMARKS: [string, string][] = [
  ["SWE-bench", "SWE-bench(?: Verified| Pro)?"],
  ["MMLU", "MMLU(?:-Pro)?"],
  ["GPQA", "GPQA(?: Diamond)?"],
  ["ARC-AGI", "ARC-AGI(?:-\\d)?"],
  ["Humanity's Last Exam", "Humanity'?s Last Exam|HLE"],
  ["LMArena", "LMArena|Chatbot Arena|LM Arena"],
  ["AIME", "AIME(?: \\d{4})?"],
  ["HumanEval", "HumanEval"],
  ["Terminal-Bench", "Terminal-Bench"],
  ["OSWorld", "OSWorld"],
  ["FrontierMath", "FrontierMath"],
  ["MATH", "MATH-500|benchmark MATH"],
  ["τ-bench", "τ-bench|tau-bench|TAU-bench"],
  ["METR", "METR"],
];
const BENCH = BENCHMARKS.map(([name, alts]) => ({ name, re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "u") }));
export async function BenchmarksView({ supabase, rows, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 300);
  const { summaries, error } = await summariesOf(supabase, top.map((r) => r.id));
  const list = BENCH.map((b) => {
    const hits = top.filter((r) => b.re.test(`${r.title_fr ?? ""}\n${summaries.get(r.id) ?? ""}`));
    const models = new Map<string, number>();
    for (const r of hits) {
      const m = `${r.title_fr ?? ""} ${summaries.get(r.id) ?? ""}`.match(new RegExp(MODEL.source, "gu")) ?? [];
      for (const x of new Set(m.map((v) => v.trim()))) models.set(x, (models.get(x) ?? 0) + 1);
    }
    return { ...b, hits, models: [...models.entries()].sort((a, c) => c[1] - a[1]).slice(0, 5) };
  })
    .filter((b) => b.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length);
  const cover = `${top.length} news les plus importantes${rows.length > top.length ? ` (sur ${rows.length})` : ""}`;
  if (!list.length) return <Empty>Aucun test de référence cité dans les titres et résumés des {cover} {scope}.{error ? " Une partie des résumés n'a pas pu être lue." : ""}</Empty>;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les tests de référence (benchmarks) cités dans les titres et résumés des {cover} {scope}, avec les modèles nommés dans les mêmes news. Un modèle cité à côté d&apos;un test n&apos;est pas forcément en tête de ce test : ouvre la news pour le classement exact.
        {error && " Une partie des résumés n'a pas pu être lue : la liste est incomplète."}
      </p>
      <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
        {list.map((b) => (
          <li key={b.name} className="flex flex-col gap-2 rounded-xl border border-line p-4">
            <span className="flex items-baseline justify-between gap-2">
              <span className="font-mono font-semibold text-accent">{b.name}</span>
              <span className="text-xs text-subtle">{plural(b.hits.length, "news")}</span>
            </span>
            {b.models.length > 0 && <span className="text-xs text-muted">Modèles cités : {b.models.map(([m, n]) => (n > 1 ? `${m} (${n})` : m)).join(", ")}</span>}
            <ul className="m-0 flex list-none flex-col p-0">
              {b.hits.slice(0, 3).map((r) => (
                <li key={r.id}>
                  <Link href={loupe(base, r.id)} className="block py-1 text-sm text-body hover:text-fg">
                    {title(r)}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 76. Ouvert ou fermé : les sorties de modèles, selon qu'elles annoncent des poids ouverts ou non
export function OuvertFermeView({ rows, scope, base }: ViewProps) {
  const releases = rows.filter(isRelease).sort(byImportance);
  if (!releases.length) return <Empty>Aucune sortie de modèle repérée dans les titres {scope}.</Empty>;
  const open = releases.filter((r) => OPEN.test(r.title_fr ?? ""));
  const other = releases.filter((r) => !open.includes(r));
  const share = Math.round((open.length / releases.length) * 100);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les {plural(releases.length, "sortie")} de modèles repérées {scope}, rangées selon que le titre annonce des poids ouverts (open source, open-weight, licence libre, Hugging Face) ou non. {share} % annoncent des poids ouverts. Un titre muet sur la licence ne prouve pas que le modèle est fermé.
      </p>
      <div className="flex h-3 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <span className="h-full bg-accent" style={{ width: `${share}%` }} />
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        {[
          { name: "Poids ouverts annoncés", list: open },
          { name: "Sans mention d'ouverture", list: other },
        ].map((g) => (
          <section key={g.name} className="flex min-w-0 flex-col">
            <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
            {g.list.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {g.list.slice(0, 12).map((r) => (
                  <NewsLine key={r.id} r={r} base={base} note={labOf(r.title_fr ?? "") ?? undefined} />
                ))}
              </ul>
            ) : (
              <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
            )}
            <More shown={12} total={g.list.length} />
          </section>
        ))}
      </div>
    </div>
  );
}

// 81. Course aux modèles : une piste par labo, chaque sortie fait avancer son coureur selon son ampleur
export function CourseModelesView({ rows, scope, base }: ViewProps) {
  const releases = rows.filter(isRelease);
  const lanes = ACTORS.map(([name]) => {
    const list = releases.filter((r) => labOf(r.title_fr ?? "") === name).sort((a, b) => t(a) - t(b));
    return { name, list, score: list.reduce((s, r) => s + 1 + RANK[r.m], 0) };
  })
    .filter((l) => l.list.length)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "fr"));
  if (!lanes.length) return <Empty>Aucune sortie de modèle repérée dans les titres {scope}.</Empty>;
  const max = Math.max(...lanes.map((l) => l.score));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Une piste par labo. Chaque sortie de modèle repérée {scope} fait avancer son coureur : 1 point pour une sortie mineure, 2 pour une notable, 3 pour une majeure. Le premier a le plus avancé, pas forcément le meilleur modèle.
      </p>
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {lanes.map((l, i) => (
          <li key={l.name} className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-body">
                <span className="mr-2 tabular-nums text-subtle">{i + 1}.</span>
                {l.name}
              </span>
              <span className="tabular-nums text-muted">
                {l.score} pts · {plural(l.list.length, "sortie")}
              </span>
            </span>
            <span className="relative h-6 rounded-full border border-dashed border-line" aria-hidden="true">
              <span className="absolute inset-y-1 left-1 rounded-full" style={{ width: `calc(${(l.score / max) * 100}% - 0.5rem)`, background: labColor(l.name), opacity: 0.75 }} />
            </span>
            <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
              {l.list.slice(-3).map((r) => (
                <Link key={r.id} href={loupe(base, r.id)} className="text-muted hover:text-fg">
                  {title(r)}
                </Link>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// 82. Statut des lancements : chaque annonce de produit ou de modèle avec le statut que dit son titre
const STATUS: { key: string; name: string; re: RegExp }[] = [
  { key: "retard", name: "Repoussé, suspendu ou retiré", re: word("repousse|repoussé|repoussée|retarde|retardé|retardée|retire|retiré|retirée|suspend|suspendu|suspendue|abandonne|abandonné|reporte|reporté") },
  { key: "dispo", name: "Disponible", re: word("disponible|disponibles|déploie|déployé|déployée|accessible|accessibles|lancé|lancée|sort|arrive|arrivent|ouvert à tous|pour tous") },
  { key: "apercu", name: "En aperçu ou en test", re: word("preview|aperçu|bêta|beta|accès anticipé|liste d'attente|en test|teste|testent|expérimental|expérimentale|prototype") },
  { key: "annonce", name: "Annoncé, pas encore disponible", re: word("annonce|annoncé|annoncée|prévoit|prévu|prévue|bientôt|à venir|en 2027|l'an prochain|promet|dévoile|présente") },
];
export function StatutLancementsView({ rows, scope, base }: ViewProps) {
  const launches = rows.filter((r) => isRelease(r) || productHits(r.title_fr ?? "").length > 0).filter((r) => r.kind === "annonce" || r.kind === "outil" || isRelease(r));
  if (!launches.length) return <Empty>Aucune annonce de produit ou de modèle repérée {scope}.</Empty>;
  const groups = STATUS.map((st) => ({ ...st, list: [] as ViewRow[] }));
  const unknown: ViewRow[] = [];
  for (const r of launches.sort(byImportance)) {
    const g = groups.find((x) => x.re.test(r.title_fr ?? ""));
    if (g) g.list.push(r);
    else unknown.push(r);
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les annonces de produits et de modèles {scope}, rangées selon ce que dit leur titre : repoussé, disponible, en aperçu ou seulement annoncé. Le statut est celui du titre au moment de la news, pas une mise à jour en continu.
      </p>
      {[...groups, { key: "inconnu", name: "Statut non précisé", list: unknown }].map((g) => (
        <section key={g.key} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 8).map((r) => (
                <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
              ))}
            </ul>
          ) : (
            <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
          )}
          <More shown={8} total={g.list.length} />
        </section>
      ))}
    </div>
  );
}

// 84. Concurrents d'un marché : les produits d'un même marché côte à côte, avec leurs news récentes
export function ConcurrentsView({ rows, scope, params, base }: ViewProps) {
  const withCounts = MARKETS.map((m) => ({ ...m, n: rows.filter((r) => productHits(r.title_fr ?? "").some((p) => p.market === m.key)).length }));
  const cur = withCounts.find((m) => m.slug === params.a) ?? [...withCounts].sort((a, b) => b.n - a.n)[0];
  const cols = ITEMS.filter((p) => p.market === cur.key)
    .map((p) => ({ ...p, hits: rows.filter((r) => productHits(r.title_fr ?? "").includes(p)).sort((a, b) => t(b) - t(a)) }))
    .sort((a, b) => b.hits.length - a.hits.length);
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Marché" list={withCounts} current={cur} href={(s) => viewHref(base, "concurrents", { a: s })} count={(m) => m.n} />
      <p className="m-0 text-sm text-muted">
        Les produits du marché « {cur.name.toLowerCase()} » côte à côte, avec leurs news {scope}, les plus récentes d&apos;abord. Un produit sans news reste affiché pour montrer qui se tait.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cols.map((p) => (
          <section key={p.slug} className={`flex min-w-0 flex-col gap-2 rounded-xl border p-4 ${p.hits.length ? "border-line-strong" : "border-line opacity-70"}`}>
            <span className="flex items-baseline justify-between gap-2">
              <Link href={viewHref(base, "fiche-produit", { a: p.slug })} className="font-semibold text-fg hover:text-accent">
                {p.name}
              </Link>
              <span className="text-xs text-subtle">{plural(p.hits.length, "news")}</span>
            </span>
            {p.hits.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {p.hits.slice(0, 4).map((r) => (
                  <li key={r.id}>
                    <Link href={loupe(base, r.id)} className="block py-1 text-sm text-body hover:text-fg">
                      {title(r)}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-sm text-muted">Rien {scope}.</span>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
