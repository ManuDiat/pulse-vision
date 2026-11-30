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
import { acteursOf, suivisOf, viewHref, type ViewBase, type ViewRow, themesOf } from "@/lib/viewdata";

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
/** Pastilles pour les 16 premiers (l'élément actif toujours compris) et liste complète dépliable */
function Picker<T extends { slug: string; name: string }>({ label, list, current, href, count }: { label: string; list: T[]; current: T; href: (slug: string) => string; count?: (x: T) => number }) {
  const shown = list.slice(0, 16);
  if (!shown.includes(current)) shown.unshift(current);
  return (
    <nav aria-label={label} className="flex flex-col gap-1.5">
      <span className="flex flex-wrap gap-1.5">
        {shown.map((x) => (
          <Link key={x.slug} href={href(x.slug)} aria-current={x === current ? "true" : undefined} className={chip(x === current)}>
            {x.name}
            {count && <span className="text-xs tabular-nums text-subtle">{count(x)}</span>}
          </Link>
        ))}
      </span>
      {list.length > 16 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 text-xs text-subtle hover:text-fg">Toute la liste ({list.length})</summary>
          <span className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
            {list.map((x) => (
              <Link key={x.slug} href={href(x.slug)} aria-current={x === current ? "true" : undefined} className={`py-1 ${x === current ? "font-semibold text-accent-fg" : "text-muted hover:text-fg"}`}>
                {x.name}
              </Link>
            ))}
          </span>
        </details>
      )}
    </nav>
  );
}

// Personnes : dirigeants et chercheurs les plus cités, avec leur rôle (à la date du 28/11/2026, à vérifier dans l'article)
const PEOPLE: [string, string, string][] = [
  ["Sam Altman", "PDG d'OpenAI", "Sam Altman|Altman"],
  ["Dario Amodei", "PDG d'Anthropic", "Dario Amodei|(?<!Daniela )Amodei"],
  ["Demis Hassabis", "PDG de Google DeepMind", "Demis Hassabis|Hassabis"],
  ["Sundar Pichai", "PDG de Google", "Sundar Pichai|Pichai"],
  ["Satya Nadella", "PDG de Microsoft", "Satya Nadella|Nadella"],
  ["Mark Zuckerberg", "PDG de Meta", "Mark Zuckerberg|Zuckerberg"],
  ["Elon Musk", "xAI, Tesla, SpaceX", "Elon Musk|Musk"],
  ["Jensen Huang", "PDG de Nvidia", "Jensen Huang|(?<=Nvidia.{0,40})Huang|Huang(?=.{0,40}Nvidia)"],
  ["Lisa Su", "PDG d'AMD", "Lisa Su"],
  ["Tim Cook", "PDG d'Apple", "Tim Cook"],
  ["Andy Jassy", "PDG d'Amazon", "Andy Jassy|Jassy"],
  ["Arthur Mensch", "PDG de Mistral AI", "Arthur Mensch"],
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
  ["Claude", "assistants", "Claude(?! Shannon| Lelouch| François| Chabrol| Monet| Debussy)"],
  ["Gemini", "assistants", "Gemini"],
  ["Copilot", "assistants", "Copilot"],
  ["Grok", "assistants", "Grok"],
  ["Le Chat", "assistants", "Le Chat de Mistral|Mistral Le Chat|Le Chat Pro|application Le Chat"],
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
const ITEMS = PRODUCTS.map(([name, market, alts]) => ({ slug: slugOf(name), name, market, re: word(alts), all: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "giu") }));
const MARKETS = [...new Set(PRODUCTS.map(([, m]) => m))].map((m) => ({ slug: slugOf(m), name: m.charAt(0).toUpperCase() + m.slice(1), key: m }));
/**
 * Produits cités dans un titre. Une mention contenue dans une mention plus longue ne compte pas (« Claude Code »
 * ne compte pas pour « Claude ») ; une autre mention autonome du nom court compte toujours. Mémorisé par titre.
 */
const HITS = new Map<string, typeof ITEMS>();
export const productHits = (s: string) => {
  const cached = HITS.get(s);
  if (cached) return cached;
  const spans = ITEMS.flatMap((p) => [...s.matchAll(p.all)].map((m) => ({ p, a: m.index ?? 0, b: (m.index ?? 0) + m[0].length })));
  const kept = spans.filter((x) => !spans.some((y) => y !== x && y.a <= x.a && y.b >= x.b && y.b - y.a > x.b - x.a));
  const out = [...new Set(kept.map((x) => x.p))];
  if (HITS.size > 20000) HITS.clear();
  HITS.set(s, out);
  return out;
};

// Sorties de modèles : un verbe de sortie et un nom de modèle dans le titre
const RELEASE = word("lance|lancent|lancement de|dévoile|dévoilent|présente|présentent|publie|publient|sort|sortent|sortie de|déploie|déploient|libère|annonce|annoncent|rend disponible|met en ligne|désormais disponible|est disponible|arrive|débarque");
// Noms de modèles bornés (pas de mots libres après le numéro), insensibles à la casse
const MODEL_SRC = String.raw`(?<![\p{L}\p{N}])(?:GPT-?\d(?:\.\d+)?(?:-?(?:mini|nano|pro|turbo|o))?|o\d(?:-(?:mini|pro))?|Claude (?:Opus|Sonnet|Haiku|Fable)(?: \d(?:\.\d)?)?|Claude \d(?:\.\d)?|Gemini \d(?:\.\d)?(?: (?:Pro|Flash|Ultra|Nano))?|Gemma ?\d*|Llama ?\d(?:\.\d)?|Mistral (?:Large|Medium|Small)(?: \d(?:\.\d)?)?|Magistral|Devstral|Codestral|Qwen ?\d(?:\.\d)?(?:-\w+)?|DeepSeek[- ](?:V|R)\d(?:\.\d)?|Kimi K\d(?:\.\d)?|GLM-?\d(?:\.\d)?|Grok ?\d(?:\.\d)?|MiniMax[- ]M\d(?:\.\d)?|Phi-?\d+|Sora ?\d?|Veo ?\d?)(?![\p{L}\p{N}])`;
const MODEL = new RegExp(MODEL_SRC, "iu");
const MODEL_ALL = new RegExp(MODEL_SRC, "giu");
const MODEL_WORD = word("modèle d'IA|modèle d’IA|modèle de langage|modèles de langage|grand modèle|LLM|modèle open source|modèle open-weight|modèle de raisonnement");
const NOT_RELEASE = word("panne|pannes|modèle économique|modèle d'affaires|modèle d’affaires|business model");
const isRelease = (r: ViewRow) => {
  const s = r.title_fr ?? "";
  return RELEASE.test(s) && (MODEL.test(s) || MODEL_WORD.test(s)) && !NOT_RELEASE.test(s);
};
const OPEN = word("open source|open-source|open weight|open-weight|poids ouverts|poids libres|publie les poids|publient les poids|licence Apache|licence MIT|en source ouverte");
// Labo : celui dont le nom apparaît le plus tôt dans le titre
const B0 = "(?<![\\p{L}\\p{N}])(?:";
const B1 = ")(?![\\p{L}\\p{N}])";
const LAB_RES: [string, RegExp][] = [
  ["OpenAI", "OpenAI|ChatGPT|Codex|Sora|Altman|GPT-\\d|o\\d(?:-mini|-pro)?", "iu"],
  ["Anthropic", "Anthropic|Claude|Amodei", "iu"],
  ["Google", "Google|Gemini|Gemma|Veo|DeepMind|Alphabet", "iu"],
  ["Meta", "Meta|Llama|Zuckerberg", "u"],
  ["Microsoft", "Microsoft|Copilot|Azure|Phi-?\\d+", "iu"],
  ["Nvidia", "Nvidia|Nemotron", "iu"],
  ["Apple", "Apple", "u"],
  ["xAI", "xAI|Grok", "u"],
  ["Mistral", "Mistral|Magistral|Devstral|Codestral", "iu"],
  ["Amazon", "Amazon|AWS|Nova", "u"],
  ["DeepSeek", "DeepSeek", "iu"],
  ["Chine (labos)", "Qwen|Alibaba|Moonshot|Kimi|Zhipu|GLM|Baidu|Tencent|ByteDance|MiniMax", "iu"],
].map(([name, alts, flags]) => [name, new RegExp(B0 + alts + B1, flags)] as [string, RegExp]);
const labOf = (s: string) => {
  let best: { name: string; at: number } | null = null;
  for (const [name, re] of LAB_RES) {
    const m = re.exec(s);
    if (m && (!best || m.index < best.at)) best = { name, at: m.index };
  }
  return best?.name ?? null;
};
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
  const { data: all, error } = await fetchPaged<{ id: number; first_at: string; category: string | null; title_fr: string | null }>((from, to) => {
    let q = supabase.from("clusters").select("id, first_at, category, title_fr").gte("first_at", new Date(since).toISOString()).eq("x_only", false).is("ai_hidden", null);
    if (base.theme) q = q.in("category", themesOf(base));
    return q.order("id").range(from, to);
  }, 12000);
  if (error) return <Empty>Les quatre dernières semaines n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
  // Sujets suivis et acteurs choisis dans Filtres : les news d'au moins un d'entre eux (même règle que les autres vues)
  let data = all;
  const suivis = suivisOf(base);
  const acteurs = acteursOf(base).map((s) => WIDE_ACTORS.find((a) => a.slug === s)).filter((a) => !!a);
  if (suivis.length || acteurs.length) {
    const inTopic = new Set<number>();
    if (suivis.length) {
      const { data: tps } = await supabase.from("topics").select("id").in("slug", suivis);
      const ids = ((tps ?? []) as { id: number }[]).map((x) => x.id);
      for (const part of chunks(all.map((c) => c.id))) {
        if (!ids.length) break;
        const { data: links, error: linkError } = await supabase.from("cluster_topics").select("cluster_id").in("topic_id", ids).in("cluster_id", part);
        if (linkError) return <Empty>Les news de tes sujets n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
        for (const l of (links ?? []) as { cluster_id: number }[]) inTopic.add(l.cluster_id);
      }
    }
    data = all.filter((c) => inTopic.has(c.id) || acteurs.some((a) => a.test(c.title_fr ?? "")));
  }
  if (!data.length) return <Empty>Aucune news sur les quatre dernières semaines.</Empty>;
  // Début de la collecte : la plus ancienne news, tous thèmes confondus
  const { data: oldest } = await supabase.from("clusters").select("first_at").order("first_at", { ascending: true }).limit(1);
  const origin = Date.parse(((oldest ?? []) as { first_at: string }[])[0]?.first_at ?? new Date(since).toISOString());
  const startDay = dayOf(Math.max(since, origin) + DAY);
  // Jour de la semaine à l'heure de Dubaï (0 = lundi), et nombre de jours de chaque sorte dans la fenêtre
  const wd = (ms: number) => (["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(new Date(ms).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" })) + 7) % 7;
  const days = Array.from({ length: 7 }, () => 0);
  const covered = new Set<string>();
  // Journées complètes seulement : du lendemain du début de la collecte (ou de la fenêtre) jusqu'à hier, heure de Dubaï
  for (let ms = since + DAY; dayOf(ms) !== dayOf(now); ms += DAY) {
    const d = dayOf(ms);
    if (d < startDay || covered.has(d)) continue;
    covered.add(d);
    days[wd(Date.parse(`${d}T12:00:00+04:00`))]++;
  }
  const counts = Array.from({ length: 7 }, () => 0);
  for (const c of data) {
    const ms = Date.parse(c.first_at);
    if (covered.has(dayOf(ms))) counts[wd(ms)]++;
  }
  const avg = counts.map((n, i) => (days[i] ? n / days[i] : 0));
  const max = Math.max(...avg, 1);
  const best = Math.max(...avg);
  const tops = avg.flatMap((v, i) => (v === best && best > 0 ? [i] : []));
  const top = tops[0] ?? -1;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Nombre moyen de news par jour de la semaine sur les quatre dernières semaines{base.theme ? ", pour ce thème" : ""} (journées complètes, heure de Dubaï, news masquées exclues, sur {plural(covered.size, "jour")}).{" "}
        {top < 0 ? "" : tops.length > 1 ? `Jours les plus chargés, à égalité : ${tops.map((i) => WEEKDAYS[i]).join(", ")}.` : `Le jour le plus chargé : le ${WEEKDAYS[top]}.`} Cette vue ne dépend pas de la période choisie.
        {covered.size < 28 ? " La collecte a commencé il y a moins de quatre semaines : chaque moyenne porte sur les jours disponibles." : ""}
      </p>
      <ul className="m-0 flex list-none items-end gap-2 p-0" style={{ height: 220 }}>
        {avg.map((v, i) => (
          <li key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs tabular-nums text-muted" aria-hidden="true">
              {v.toLocaleString("fr-FR", { maximumFractionDigits: 0 })}
            </span>
            <span className={`w-full rounded-t ${i === top ? "bg-accent" : "bg-accent/40"}`} style={{ height: `${(v / max) * 160}px` }} aria-hidden="true" />
            <span className="text-xs text-subtle" aria-hidden="true">
              <span className="sm:hidden">{WEEKDAYS[i].slice(0, 3)}</span>
              <span className="max-sm:hidden">{WEEKDAYS[i]}</span>
            </span>
            <span className="sr-only">
              {WEEKDAYS[i]} : {Math.round(v)} news en moyenne, sur {plural(days[i], "jour")} ({counts[i]} au total)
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
                      <span key={h.cluster_id} className="sm:line-clamp-1">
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
              <Link href={loupe(base, p.hits[0].id)} className="text-xs text-muted hover:text-fg sm:line-clamp-2">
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
const MONEY_RE = word("lève|lèvent|levée|levées|financement|valorisation|valorisée|investit|investissement|injecte|rachète|rachat|acquiert|acquisition|introduction en Bourse|IPO");
const LAW_RE = word("procès|plainte|poursuit en justice|poursuivi|poursuivie|poursuites|tribunal|juge|justice|amende|condamné|condamnée|enquête|antitrust|fait appel");
const MONEY = { test: (s: string) => MONEY_RE.test(s.replace(/lèvent? le voile/giu, "")) };
const LAW = { test: (s: string) => LAW_RE.test(s.replace(/poursuit (?:son|sa|ses|le|la|les) /giu, "")) };
export function FicheEntrepriseView({ rows, scope, params, base }: ViewProps) {
  const present = WIDE_ACTORS.map((a) => ({ ...a, hits: rows.filter((r) => a.test(r.title_fr ?? "")).sort(byImportance) })).filter((a) => a.hits.length && !["union-europeenne", "gouvernement-americain", "chine-labos"].includes(a.slug)).sort((a, b) => b.hits.length - a.hits.length);
  if (!present.length) return <Empty>Aucune entreprise suivie n&apos;est citée dans les titres {scope}.</Empty>;
  const cur = present.find((a) => a.slug === params.a) ?? present[0];
  const s = (r: ViewRow) => r.title_fr ?? "";
  const pc = new Map<string, number>();
  for (const r of cur.hits) for (const p of productHits(s(r))) pc.set(p.slug, (pc.get(p.slug) ?? 0) + 1);
  const products = ITEMS.map((p) => ({ ...p, n: pc.get(p.slug) ?? 0 })).filter((p) => p.n);
  const people = PERSONS.map((p) => ({ ...p, n: cur.hits.filter((r) => p.re.test(s(r))).length })).filter((p) => p.n);
  const sections = [
    { name: "Titres qui parlent d'argent : levées, rachats, investissements", list: cur.hits.filter((r) => MONEY.test(s(r))) },
    { name: "Titres qui parlent de justice : procès, plaintes, enquêtes", list: cur.hits.filter((r) => LAW.test(s(r))) },
    { name: "Sorties de modèles", list: cur.hits.filter(isRelease) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <Picker label="Entreprise" list={present} current={cur} href={(sl) => viewHref(base, "fiche-entreprise", { a: sl })} count={(a) => a.hits.length} />
      <p className="m-0 text-sm text-muted">
        Les titres {scope} qui citent {cur.name}, rangés automatiquement par mots-clés : {plural(cur.hits.length, "news")} au total. Une news peut figurer dans plusieurs rubriques, et l&apos;opération citée peut concerner une autre entreprise du titre.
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
  const hours = base.periode === "1h" ? 1 : base.periode === "4h" ? 4 : base.periode === "6h" ? 6 : base.periode === "12h" ? 12 : base.periode === "72h" ? 72 : base.periode === "7j" ? 168 : 24;
  const releases = rows.filter(isRelease).sort((a, b) => t(a) - t(b));
  if (!releases.length) return <Empty>Aucune sortie de modèle repérée dans les titres {scope}.</Empty>;
  const byDay = new Map<string, ViewRow[]>();
  for (const r of releases) {
    const d = dayOf(t(r));
    const g = byDay.get(d);
    if (g) g.push(r);
    else byDay.set(d, [r]);
  }
  const days: string[] = [];
  const start = Date.now() - hours * 3600_000;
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
        Les sorties et annonces de modèles repérées dans les titres {scope} (un verbe de sortie et un nom de modèle), jour par jour, une couleur par labo. {plural(releases.length, "sortie")} {releases.length > 1 ? "repérées" : "repérée"} ; repérage automatique ; le labo est celui nommé le plus tôt dans le titre, la date est celle de la news.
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
                    <span className="sm:line-clamp-3">
                      {title(r)} <span className="text-subtle">· {labOf(r.title_fr ?? "") ?? "labo non reconnu"}</span>
                    </span>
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
const PRICE = word("prix de|prix du|baisse de prix|hausse de prix|tarif|tarifs|abonnement|abonnements|gratuit|gratuite|payant|payante|forfait|offre Pro|offre Plus|facturation");
const INCIDENT = word("panne|pannes|bug|bugs|incident|incidents|faille|failles|fuite de données|fuites de données|indisponible|hors service|piratage|piraté|vulnérabilité");
const FEATURE = word("lance|dévoile|présente|ajoute|nouvelle fonction|nouvelles fonctions|fonctionnalité|fonctionnalités|mise à jour|intègre|déploie|arrive");
export function FicheProduitView({ rows, scope, params, base }: ViewProps) {
  const byProduct = new Map<string, ViewRow[]>();
  for (const r of rows) for (const p of productHits(r.title_fr ?? "")) byProduct.set(p.slug, [...(byProduct.get(p.slug) ?? []), r]);
  const all = ITEMS.map((p) => ({ ...p, hits: (byProduct.get(p.slug) ?? []).sort(byImportance) }));
  const present = all.filter((p) => p.hits.length || p.slug === params.a).sort((a, b) => b.hits.length - a.hits.length);
  if (!present.length) return <Empty>Aucun des {ITEMS.length} produits suivis n&apos;est cité dans les titres {scope}.</Empty>;
  const cur = present.find((p) => p.slug === params.a) ?? present[0];
  if (!cur.hits.length)
    return (
      <div className="flex flex-col gap-6">
        <Picker label="Produit" list={present} current={cur} href={(sl) => viewHref(base, "fiche-produit", { a: sl })} count={(p) => p.hits.length} />
        <Empty>Aucun titre {scope} ne cite {cur.name}.</Empty>
      </div>
    );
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
      <Picker label="Produit" list={present} current={cur} href={(sl) => viewHref(base, "fiche-produit", { a: sl })} count={(p) => p.hits.length} />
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
  ["Humanity's Last Exam", "Humanity['’]?s Last Exam"],
  ["LMArena", "LMArena|Chatbot Arena|LM Arena"],
  ["AIME", "AIME(?: \\d{4})?"],
  ["HumanEval", "HumanEval"],
  ["Terminal-Bench", "Terminal-Bench"],
  ["OSWorld", "OSWorld"],
  ["FrontierMath", "FrontierMath"],
  ["MATH", "MATH-500|benchmark MATH"],
  ["τ-bench", "τ-bench|tau-bench"],
];
const BENCH = BENCHMARKS.map(([name, alts]) => ({ name, re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "iu") }));
export async function BenchmarksView({ supabase, rows, scope, base }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 300);
  const { summaries, error } = await summariesOf(supabase, top.map((r) => r.id));
  const list = BENCH.map((b) => {
    const hits = top.filter((r) => b.re.test(`${r.title_fr ?? ""}\n${summaries.get(r.id) ?? ""}`));
    const models = new Map<string, number>();
    for (const r of hits) {
      const m = `${r.title_fr ?? ""} ${summaries.get(r.id) ?? ""}`.match(MODEL_ALL) ?? [];
      // Une même graphie à la casse près compte pour un seul modèle
      for (const x of new Set(m.map((v) => v.trim().replace(/\s+/g, " ")))) {
        const key = [...models.keys()].find((k) => k.toLowerCase() === x.toLowerCase()) ?? x;
        models.set(key, (models.get(key) ?? 0) + 1);
      }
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
        Les tests de référence (benchmarks) cités dans les titres et résumés des {cover} {scope} ({summaries.size} résumés lus), avec les modèles nommés dans les mêmes news. Un modèle cité à côté d&apos;un test n&apos;est pas forcément en tête de ce test : ouvre la news pour le classement exact.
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
  const openIds = new Set(open.map((r) => r.id));
  const other = releases.filter((r) => !openIds.has(r.id));
  const share = Math.round((open.length / releases.length) * 100);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les {plural(releases.length, "sortie")} de modèles repérées {scope}, rangées selon que le titre contient un indice d&apos;ouverture (open source, open-weight, poids publiés, licence libre) ou non : {share} % en contiennent un. Un titre muet sur la licence ne prouve pas que le modèle est fermé, et un indice ne prouve pas que les poids sont publiés.
      </p>
      <div className="flex h-3 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <span className="h-full bg-accent" style={{ width: `${share}%` }} />
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        {[
          { name: "Avec un indice d'ouverture", list: open },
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
  // Une sortie couverte par plusieurs news d'un même dossier ne compte qu'une fois (la news la plus importante)
  const lab = new Map(releases.map((r) => [r.id, labOf(r.title_fr ?? "")]));
  const unique = new Map<string, ViewRow>();
  for (const r of [...releases].sort(byImportance)) {
    const key = r.dossier_id != null ? `d${r.dossier_id}` : `n${r.id}`;
    if (!unique.has(key)) unique.set(key, r);
  }
  const counted = [...unique.values()];
  const lanes = ACTORS.map(([name]) => {
    const list = counted.filter((r) => lab.get(r.id) === name).sort((a, b) => t(a) - t(b));
    return { name, list, score: list.reduce((s, r) => s + 1 + RANK[r.m], 0) };
  })
    .filter((l) => l.list.length)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "fr"));
  const orphans = counted.filter((r) => !lab.get(r.id)).length;
  if (!lanes.length) return <Empty>Aucune sortie de modèle attribuée à un labo suivi {scope}{orphans ? ` (${plural(orphans, "sortie")} sans labo reconnu)` : ""}.</Empty>;
  const rankOf = (score: number) => 1 + lanes.filter((l) => l.score > score).length;
  const max = Math.max(...lanes.map((l) => l.score));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Une piste par labo. Chaque sortie de modèle repérée {scope} fait avancer son coureur : 1 point pour une sortie mineure, 2 pour une notable, 3 pour une majeure ; plusieurs news d&apos;un même dossier comptent pour une seule sortie. Le premier a le plus avancé, pas forcément le meilleur modèle.{orphans ? ` ${plural(orphans, "sortie")} sans labo reconnu ne sont pas comptées.` : ""}
      </p>
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {lanes.map((l) => (
          <li key={l.name} className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-body">
                <span className="mr-2 tabular-nums text-subtle">{rankOf(l.score)}.</span>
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
const NOT_YET = word("pas disponible|pas encore disponible|ne sera pas disponible|pas avant|ne sortira pas");
const STATUS: { key: string; name: string; re: RegExp }[] = [
  { key: "retard", name: "Repoussé, suspendu ou retiré", re: word("repousse|repoussé|repoussée|retarde|retardé|retardée|retire|retiré|retirée|suspend|suspendu|suspendue|abandonne|abandonné|reporte|reporté") },
  { key: "apercu", name: "En aperçu ou en test", re: word("preview|aperçu|bêta|beta|accès anticipé|liste d'attente|liste d’attente|en test|teste|testent|expérimental|expérimentale|prototype") },
  { key: "dispo", name: "Disponible", re: word("disponible|disponibles|déploie|déployé|déployée|accessible|accessibles|lancé|lancée|sort|arrive|arrivent|ouvert à tous|pour tous") },
  { key: "annonce", name: "Annoncé, pas encore disponible", re: word("annonce|annoncé|annoncée|prévoit|prévu|prévue|bientôt|à venir|en 2027|l'an prochain|promet|dévoile|présente") },
];
export function StatutLancementsView({ rows, scope, base }: ViewProps) {
  const launches = rows.filter((r) => isRelease(r) || productHits(r.title_fr ?? "").length > 0).filter((r) => r.kind === "annonce" || r.kind === "outil" || isRelease(r));
  if (!launches.length) return <Empty>Aucune annonce de produit ou de modèle repérée {scope}.</Empty>;
  const groups = STATUS.map((st) => ({ ...st, list: [] as ViewRow[] }));
  const unknown: ViewRow[] = [];
  for (const r of launches.sort(byImportance)) {
    const s = r.title_fr ?? "";
    // Une négation (« pas avant décembre ») l'emporte sur « disponible »
    const g = NOT_YET.test(s) ? groups.find((x) => x.key === "annonce") : groups.find((x) => x.re.test(s));
    if (g) g.list.push(r);
    else unknown.push(r);
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les annonces de produits et de modèles {scope}, rangées selon le premier indice que donne leur titre : repoussé ou retiré, en aperçu, disponible ou seulement annoncé. Le statut est celui du titre au moment de la news, pas une mise à jour en continu ; « retiré » peut concerner une seule fonction.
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
        Les produits du marché « {cur.name.toLowerCase()} » côte à côte, avec leurs news {scope}, les plus récentes d&apos;abord. Un produit qu&apos;aucun titre ne cite reste affiché. Une news qui cite deux concurrents apparaît dans les deux colonnes.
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
              <span className="text-sm text-muted">Aucun titre {scope} ne le cite.</span>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
