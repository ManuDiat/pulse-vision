import { shownSummary } from "@/lib/readlang";
/**
 * Vues du lot 23 (galeries 2, 3 et 4) : modèles, produits, villes, sagas de dossiers, et fonctions de lecture
 * (reprise au paragraphe, requêtes en veille, à lire plus tard, écran mural, édition pliée, angles morts, chemins
 * de lecture). Composants serveur, aucune donnée nouvelle ; ce que tu mets de côté reste sur cet appareil.
 */
import { fillShown, getReadLang } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge } from "@/components/Magnitude";
import { FoldedEdition, LaterPile, SavedSearches, StartedReadings, TrackedText, WallControls } from "@/components/Lot23Client";
import { Picker as EditorPicker, sourceData } from "@/components/ViewsSources";
import { ACTORS, dayLabel, dayOf, t, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { magnitudeOf } from "@/lib/magnitude";
import { byPriority, chunks, fetchPaged, loadFull } from "@/lib/tiers";
import { NewsCard } from "@/components/NewsCard";
import { VIEW_PERIODS, topByAffair, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const D = 24 * H;
const TZ = "Asia/Dubai";
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const fmt = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const periodLabelOf = (base: ViewBase) => (base.periode && Object.hasOwn(VIEW_PERIODS, base.periode) ? VIEW_PERIODS[base.periode as keyof typeof VIEW_PERIODS][0] : "24 h");
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const NewsLine = ({ r, base, note }: { r: ViewRow; base: ViewBase; note?: React.ReactNode }) => (
  <li className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
    <Link href={loupe(base, r.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
      <Dot slug={r.category} />
      {title(r)}
    </Link>
    {note && <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{note}</span>}
  </li>
);
/** Liste de choix d'une news, repliée */
function NewsPicker({ list, current, slug, base, label }: { list: ViewRow[]; current: ViewRow; slug: string; base: ViewBase; label: string }) {
  return (
    <details className="rounded-xl border border-line px-3 py-2">
      <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">{label}</summary>
      <ul className="m-0 flex list-none flex-col p-0 pt-1">
        {list.map((x) => (
          <li key={x.id}>
            <Link
              href={viewHref(base, slug, { news: x.id })}
              aria-current={x.id === current.id ? "true" : undefined}
              className={`flex min-h-10 items-baseline gap-2 py-1 text-sm [overflow-wrap:anywhere] ${x.id === current.id ? "font-semibold text-fg" : "text-muted hover:text-fg"}`}
            >
              <Dot slug={x.category} />
              {title(x)}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
/** Résumés et versions longues des news demandées */
async function textsOf(supabase: ViewProps["supabase"], ids: number[]) {
  // Résumé dans la langue de lecture du menu ; la version longue n'existe qu'en français
  const mode = await getReadLang();
  const out = new Map<number, { summary: string | null; long: string | null }>();
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr, summary_en, long_fr").in("id", part);
    if (error) return null;
    for (const c of (data ?? []) as { id: number; summary_fr: string | null; summary_en: string | null; long_fr: string | null }[]) out.set(c.id, { summary: shownSummary(c, mode), long: c.long_fr?.trim() || null });
  }
  return out;
}
/** Temps de lecture : 200 mots par minute, une minute au moins */
const minutesOf = (s: string | null | undefined) => Math.max(1, Math.round((s ?? "").split(/\s+/).filter(Boolean).length / 200));

// ---------- Modèles, produits, villes ----------

// G4 70. Taille des modèles : les tailles en paramètres citées dans les titres, sur une règle logarithmique
// « 27B », « 1.5T », « 708B-A41B » (suffixe collé au nombre) ou « 30 milliards de paramètres », « 2 billions de
// paramètres » (le billion français vaut mille milliards). Un nombre à milliers séparés (« 1 024B ») n'est pas lu à moitié.
const SIZE_RE = /(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)(?:(B|T)(?:-A\d+(?:[.,]\d+)?B)?(?![\p{L}\p{N}])|\s?(milliards?|billions?)\s+de\s+paramètres)/gu;
type Sized = { r: ViewRow; text: string; value: number };
function sizesOf(r: ViewRow): Sized[] {
  const s = r.title_fr ?? "";
  const out: Sized[] = [];
  for (const m of s.matchAll(SIZE_RE)) {
    // « 1 024B » : la fin d'un nombre à milliers séparés, pas une taille
    if (/^\d{3}$/.test(m[1]) && /(?:^|[^\d.,])\d{1,3}[ \u00a0\u202f]$/.test(s.slice(0, m.index ?? 0))) continue;
    const n = Number(m[1].replace(",", "."));
    const v = m[2] === "B" ? n * 1e9 : m[2] === "T" ? n * 1e12 : /^billion/.test(m[3] ?? "") ? n * 1e12 : n * 1e9;
    if (Number.isFinite(v) && v >= 1e8 && v <= 1e14) out.push({ r, text: m[0].trim(), value: v });
  }
  return out;
}
const sizeLabel = (v: number) => (v >= 1e12 ? `${fmt(v / 1e12)} T` : `${fmt(v / 1e9)} B`);
export function TailleModelesView({ rows, scope, base }: ViewProps) {
  const items = rows.flatMap(sizesOf).sort((a, b) => a.value - b.value);
  if (!items.length) return <Empty>Aucune taille de modèle repérée dans les titres {scope}.</Empty>;
  const lo = Math.floor(Math.log10(items[0].value));
  const hi = Math.max(lo + 1, Math.ceil(Math.log10(items[items.length - 1].value)));
  const W = 640;
  const xOf = (v: number) => 24 + ((Math.log10(v) - lo) / (hi - lo)) * (W - 48);
  const placed: { x: number; y: number }[] = [];
  const dots = items.map((it) => {
    const x = xOf(it.value);
    let y = 0;
    while (placed.some((p) => Math.abs(p.x - x) < 7 && p.y === y)) y++;
    placed.push({ x, y });
    return { it, x, y: Math.min(y, 7) };
  });
  const HGT = 50 + 8 * 9;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les tailles de modèles citées dans les titres {scope} (B = milliards de paramètres, T = milliers de milliards), sur une règle où chaque graduation vaut dix fois la précédente. Pour un modèle « mixture
        of experts » (par exemple 708B-A41B), c&apos;est la taille totale qui compte. Au-delà de 8 points à la même place, les points se superposent : la liste en dessous les donne tous.
      </p>
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Règle des tailles, défilable">
        <svg viewBox={`0 0 ${W} ${HGT}`} className="block h-auto w-full min-w-[480px]" aria-hidden="true">
          <line x1="24" x2={W - 24} y1={HGT - 22} y2={HGT - 22} stroke="var(--color-line-strong)" />
          {Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map((d) => (
            <g key={d}>
              <line x1={xOf(10 ** d)} x2={xOf(10 ** d)} y1={HGT - 26} y2={HGT - 18} stroke="var(--color-line-strong)" />
              <text x={xOf(10 ** d)} y={HGT - 6} textAnchor="middle" fontSize="10" fill="var(--color-subtle)">
                {sizeLabel(10 ** d)}
              </text>
            </g>
          ))}
          {dots.map((d, i) => (
            <circle key={i} cx={d.x} cy={HGT - 30 - d.y * 9} r="3.5" fill={d.it.r.category ? colorOf(d.it.r.category) : "var(--color-accent)"}>
              <title>{`${d.it.text} : ${title(d.it.r)}`}</title>
            </circle>
          ))}
        </svg>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {[...items].reverse().slice(0, 200).map((x, i) => (
          <li key={`${x.r.id}-${i}`} className="flex flex-col gap-0.5 border-b border-line py-1.5 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-3">
            <span className="w-20 shrink-0 text-sm font-semibold tabular-nums text-fg">{sizeLabel(x.value)}</span>
            <Link href={loupe(base, x.r.id)} className="flex min-w-0 items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
              <Dot slug={x.r.category} />
              {title(x.r)}
            </Link>
          </li>
        ))}
      </ul>
      <More shown={200} total={items.length} />
    </div>
  );
}

// G4 74. Ligne de vie d'un produit : les nouveautés d'un produit sur 30 jours, sur une ligne de temps
const PRODUCTS: [string, string, RegExp][] = [
  ["chatgpt", "ChatGPT", word("ChatGPT")],
  ["claude", "Claude", word("Claude")],
  ["gemini", "Gemini", word("Gemini")],
  ["copilot", "Copilot", word("Copilot")],
  ["grok", "Grok", word("Grok")],
  ["llama", "Llama", word("Llama")],
  ["le-chat", "Le Chat (Mistral)", word("Le Chat")],
  ["perplexity", "Perplexity", word("Perplexity")],
  ["cursor", "Cursor", word("Cursor")],
  ["codex", "Codex", word("Codex")],
  ["sora", "Sora", word("Sora")],
  ["siri", "Siri", word("Siri")],
  ["apple-intelligence", "Apple Intelligence", word("Apple Intelligence")],
  ["alexa", "Alexa", word("Alexa")],
  ["deepseek", "DeepSeek", word("DeepSeek")],
  ["qwen", "Qwen", word("Qwen")],
];
const FEATURE = word(
  "lance|lancent|lancement|ajoute|ajoutent|ajout|intègre|intègrent|intégration|déploie|déploient|déploiement|arrive|arrivent|débarque|disponible|nouvelle fonction|nouvelles fonctions|nouveau mode|nouvelle version|mise à jour|permet|propose|dévoile|présente|sort|étend|teste|bêta",
);
type Lite = { id: number; title_fr: string | null; category: string | null; first_at: string; scope: number | null; consequence: number | null; source_count: number; shown?: string | null };
async function monthLite(supabase: ViewProps["supabase"], theme?: string | null) {
  const since = new Date(Date.now() - 30 * D).toISOString();
  const res = await fetchPaged<Lite>((from, to) => {
    let q = supabase
      .from("clusters")
      .select("id, title_fr, category, first_at, scope, consequence, source_count")
      .gte("first_at", since)
      .lte("first_at", new Date().toISOString())
      .gt("source_count", 0)
      .eq("x_only", false)
      .not("scored_at", "is", null)
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)");
    if (theme) q = q.in("category", theme.split(","));
    return q.order("first_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  }, 20000);
  return res;
}
export async function LigneVieProduitView({ supabase, params, base }: ViewProps) {
  const { data, error } = await monthLite(supabase, base.theme);
  if (error) return <Failed />;
  const counts = PRODUCTS.map(([slug, name, re]) => ({ slug, name, list: data.filter((r) => re.test(r.title_fr ?? "") && FEATURE.test(r.title_fr ?? "")) }));
  const withNews = counts.filter((p) => p.list.length).sort((a, b) => b.list.length - a.list.length);
  if (!withNews.length) return <Empty>Aucune nouveauté de produit repérée dans les titres des 30 derniers jours.</Empty>;
  const cur = withNews.find((p) => p.slug === params.a) ?? withNews[0];
  const list = [...cur.list].sort((a, b) => Date.parse(a.first_at) - Date.parse(b.first_at));
  // Titres dans la langue de lecture, lus pour les seules news affichées
  await fillShown(supabase, list);
  const first = Date.now() - 30 * D;
  const W = 640;
  const xOf = (iso: string) => 12 + ((Date.parse(iso) - first) / (30 * D)) * (W - 24);
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Produit" className="flex flex-wrap gap-1.5">
        {withNews.map((p) => (
          <Link key={p.slug} href={viewHref(base, "ligne-vie-produit", { a: p.slug })} aria-current={p === cur ? "true" : undefined} className={chip(p === cur)}>
            {p.name} <span className="text-xs text-subtle">{p.list.length}</span>
          </Link>
        ))}
      </nav>
      <p className="m-0 text-sm text-muted">
        Titres des 30 derniers jours mentionnant {cur.name} et un terme de nouveauté (lance, ajoute, intègre, déploie, disponible…). Repérage dans les titres, sans IA : un titre qui cite deux produits compte
        pour les deux, et une même nouveauté reprise par plusieurs news apparaît plusieurs fois. La période choisie plus haut ne s&apos;applique pas ici.
      </p>
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Ligne de temps, défilable">
        <svg viewBox={`0 0 ${W} 56`} className="block h-auto w-full min-w-[480px]" aria-hidden="true">
          <line x1="12" x2={W - 12} y1="28" y2="28" stroke="var(--color-line-strong)" />
          {[0, 7, 14, 21, 28].map((d) => (
            <text key={d} x={12 + ((d * D) / (30 * D)) * (W - 24)} y="52" fontSize="10" fill="var(--color-subtle)">
              {dayLabel(dayOf(first + d * D))}
            </text>
          ))}
          {list.map((r) => (
            <circle key={r.id} cx={xOf(r.first_at)} cy="28" r={magnitudeOf(r.scope, r.consequence, r.source_count) === "mineure" ? 4 : 6} fill="var(--color-accent)" opacity="0.85">
              <title>{(r.shown ?? r.title_fr) ?? ""}</title>
            </circle>
          ))}
        </svg>
      </div>
      <ol className="m-0 flex list-none flex-col border-l border-line-strong p-0 pl-4">
        {[...list].reverse().map((r) => (
          <li key={r.id} className="relative flex flex-col gap-0.5 py-2">
            <span className="absolute -left-[21px] top-3.5 size-2 rounded-full bg-accent" aria-hidden="true" />
            <span className="text-xs text-subtle">{new Date(r.first_at).toLocaleDateString("fr-FR", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })}</span>
            <Link href={viewHref({ ...base, periode: "7j" }, "loupe", { news: r.id })} className="flex items-baseline gap-2 text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
              <MagnitudeBadge m={magnitudeOf(r.scope, r.consequence, r.source_count)} />
              {(r.shown ?? r.title_fr) ?? `Sans titre (news ${r.id})`}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

// G4 118. Villes de l'IA : les villes citées dans les titres, avec leur nombre de news
const CITIES: [string, string][] = [
  ["San Francisco", "San Francisco"],
  ["Paris", "Paris"],
  ["Londres", "Londres|London"],
  ["New York", "New York"],
  ["Pékin", "Pékin|Beijing"],
  ["Shanghai", "Shanghai"],
  ["Shenzhen", "Shenzhen"],
  ["Hangzhou", "Hangzhou"],
  ["Hong Kong", "Hong Kong"],
  ["Tokyo", "Tokyo"],
  ["Séoul", "Séoul|Seoul"],
  ["Taipei", "Taipei|Taïpei"],
  ["Singapour", "Singapour|Singapore"],
  ["Berlin", "Berlin"],
  ["Munich", "Munich|München"],
  ["Bruxelles", "Bruxelles|Brussels"],
  ["Washington", "Washington"],
  ["Seattle", "Seattle"],
  ["Austin", "Austin"],
  ["Boston", "Boston"],
  ["Los Angeles", "Los Angeles"],
  ["Mountain View", "Mountain View"],
  ["Palo Alto", "Palo Alto"],
  ["Menlo Park", "Menlo Park"],
  ["Cupertino", "Cupertino"],
  ["Redmond", "Redmond"],
  ["Dubaï", "Dubaï|Dubai"],
  ["Abou Dhabi", "Abou Dhabi|Abu Dhabi"],
  ["Riyad", "Riyad|Riyadh"],
  ["Doha", "Doha"],
  ["Tel Aviv", "Tel Aviv|Tel-Aviv"],
  ["Bangalore", "Bangalore|Bengaluru"],
  ["Mumbai", "Mumbai|Bombay"],
  ["New Delhi", "New Delhi|Delhi"],
  ["Toronto", "Toronto"],
  ["Montréal", "Montréal|Montreal"],
  ["Zurich", "Zurich"],
  ["Genève", "Genève|Geneva"],
  ["Amsterdam", "Amsterdam"],
  ["Stockholm", "Stockholm"],
  ["Helsinki", "Helsinki"],
  ["Madrid", "Madrid"],
  ["Barcelone", "Barcelone|Barcelona"],
  ["Milan", "Milan"],
  ["Rome", "Rome"],
  ["Lyon", "Lyon"],
  ["Grenoble", "Grenoble"],
  ["Toulouse", "Toulouse"],
  ["Marseille", "Marseille"],
  ["Lille", "Lille"],
  ["Nantes", "Nantes"],
  ["Bordeaux", "Bordeaux"],
  ["Sophia Antipolis", "Sophia Antipolis"],
  ["Dublin", "Dublin"],
  ["Lisbonne", "Lisbonne|Lisbon"],
  ["Varsovie", "Varsovie|Warsaw"],
  ["Sydney", "Sydney"],
  ["Osaka", "Osaka"],
  ["São Paulo", "São Paulo|Sao Paulo"],
  ["Nairobi", "Nairobi"],
  ["Lagos", "Lagos"],
  ["Le Caire", "Le Caire|Cairo"],
  ["Jakarta", "Jakarta"],
  ["Kuala Lumpur", "Kuala Lumpur"],
  ["Hanoï", "Hanoï|Hanoi"],
  ["Bangkok", "Bangkok"],
  ["Denver", "Denver"],
  ["Phoenix", "Phoenix"],
  ["Las Vegas", "Las Vegas"],
  ["Chicago", "Chicago"],
];
// « Washington » désigne souvent le gouvernement américain, « Paris » un sommet : on compte la ville citée, sans plus
const CITY_RES = CITIES.map(([name, alts]) => [name, new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "u")] as const);
export function VillesView({ rows, scope, base }: ViewProps) {
  const hits = CITY_RES.map(([name, re]) => ({ name, list: rows.filter((r) => re.test(r.title_fr ?? "")).sort(byImportance) }))
    .filter((c) => c.list.length)
    .sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name, "fr"));
  if (!hits.length) return <Empty>Aucun nom de ville du répertoire repéré dans les titres {scope}.</Empty>;
  const max = hits[0].list.length;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les villes nommées dans les titres {scope}, avec leur nombre de news (répertoire de {CITIES.length} villes, en français et en anglais, écrites avec une majuscule initiale ; Delhi et New Delhi comptent ensemble). Une ville peut désigner une institution :
        « Washington » pour le gouvernement américain, « Bruxelles » pour l&apos;Union européenne. Ouvre une ville pour consulter ses titres.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {hits.map((c) => (
          <li key={c.name} className="border-b border-line last:border-b-0">
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm">
                <span className="w-36 shrink-0 font-semibold text-body">{c.name}</span>
                <span className="h-2 flex-1 rounded-full bg-line" aria-hidden="true">
                  <span className="block h-2 rounded-full bg-accent" style={{ width: `${(100 * c.list.length) / max}%` }} />
                </span>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-subtle">{plural(c.list.length, "news")}</span>
              </summary>
              <ul className="m-0 mb-2 flex list-none flex-col p-0 pl-3">
                {c.list.slice(0, 30).map((r) => (
                  <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
                ))}
              </ul>
              {c.list.length > 30 && <p className="m-0 mb-2 pl-3 text-xs text-subtle">30 titres sur {c.list.length}.</p>}
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

// G4 79. Saga d'un dossier : un dossier long découpé en chapitres datés (un chapitre = épisodes à moins de 36 h d'écart)
export async function SagaView({ supabase, rows, dossiers, params, base }: ViewProps) {
  const counts = new Map<number, number>();
  for (const r of rows) if (r.dossier_id != null) counts.set(r.dossier_id, (counts.get(r.dossier_id) ?? 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const asked = params.dossier ? Number(params.dossier) : null;
  const dId = asked != null && counts.has(asked) ? asked : ranked[0];
  if (dId == null) return <Empty>Aucun dossier dans la période.</Empty>;
  const { data, error } = await fetchPaged<Lite>(
    (from, to) =>
      supabase
        .from("clusters")
        .select("id, title_fr, category, first_at, scope, consequence, source_count")
        .eq("dossier_id", dId)
        .gt("source_count", 0)
        .eq("x_only", false)
        .not("scored_at", "is", null)
        .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
        .order("first_at")
        .order("id")
        .range(from, to),
    2000,
  );
  if (error) return <Failed />;
  await fillShown(supabase, data);
  if (!data.length) return <Empty>Ce dossier n&apos;a pas d&apos;épisode visible.</Empty>;
  const chapters: Lite[][] = [];
  for (const e of [...data].sort((x, y) => Date.parse(x.first_at) - Date.parse(y.first_at) || x.id - y.id)) {
    const last = chapters.at(-1);
    if (last && Date.parse(e.first_at) - Date.parse(last.at(-1)!.first_at) < 36 * H) last.push(e);
    else chapters.push([e]);
  }
  const lead = (ch: Lite[]) =>
    [...ch].sort((a, b) => RANK[magnitudeOf(b.scope, b.consequence, b.source_count)] - RANK[magnitudeOf(a.scope, a.consequence, a.source_count)] || b.source_count - a.source_count)[0];
  const date = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
  const span = (ch: Lite[]) => {
    const a = dayOf(Date.parse(ch[0].first_at));
    const b = dayOf(Date.parse(ch.at(-1)!.first_at));
    return a === b ? date(ch[0].first_at) : `du ${date(ch[0].first_at)} au ${date(ch.at(-1)!.first_at)}`;
  };
  const choices = ranked.slice(0, 16);
  if (!choices.includes(dId)) choices.unshift(dId);
  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Dossier" className="flex flex-wrap gap-1.5">
        {choices.map((id) => (
          <Link key={id} href={viewHref(base, "saga", { dossier: id })} aria-current={id === dId ? "true" : undefined} className={chip(id === dId)}>
            <span className="max-w-[16rem] truncate">{dossiers.get(id) ?? `Dossier ${id}`}</span>
          </Link>
        ))}
      </nav>
      <h2 className="m-0 font-serif text-2xl font-bold [overflow-wrap:anywhere]">{dossiers.get(dId) ?? `Dossier ${dId}`}</h2>
      <p className="m-0 text-sm text-muted">
        Épisodes du dossier, toutes périodes et tous thèmes ({plural(data.length, "épisode")}), découpés en {plural(chapters.length, "chapitre")} : un nouveau chapitre commence dès que deux épisodes
        consécutifs sont espacés d&apos;au moins 36 h. Le titre de chaque chapitre est celui de son épisode le plus important. Les dossiers proposés sont ceux de la période choisie.
        {data.length >= 2000 ? " Lecture plafonnée aux 2000 premiers épisodes : les plus récents manquent." : ""}
      </p>
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {chapters.map((ch, i) => {
          const l = lead(ch);
          return (
            <li key={l.id} className="flex flex-col gap-1.5 rounded-xl border border-line bg-card p-4">
              <span className="text-xs font-semibold uppercase tracking-wide text-subtle">
                Chapitre {i + 1} · {span(ch)}
              </span>
              <h3 className="m-0 font-serif text-lg font-bold [overflow-wrap:anywhere]">
                <Link href={viewHref({ ...base, periode: "7j" }, "loupe", { news: l.id })} className="hover:text-accent">
                  {(l.shown ?? l.title_fr) ?? `Sans titre (news ${l.id})`}
                </Link>
              </h3>
              {ch.length > 1 && (
                <details>
                  <summary className="min-h-9 cursor-pointer py-1 text-xs text-subtle hover:text-fg">{ch.length === 2 ? "1 autre épisode" : `${ch.length - 1} autres épisodes`}</summary>
                  <ul className="m-0 flex list-none flex-col p-0">
                    {ch
                      .filter((e) => e.id !== l.id)
                      .map((e) => (
                        <li key={e.id} className="flex flex-col gap-0.5 border-b border-line py-1.5 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                          <Link href={viewHref({ ...base, periode: "7j" }, "loupe", { news: e.id })} className="text-sm text-body [overflow-wrap:anywhere] hover:text-fg">
                            {(e.shown ?? e.title_fr) ?? `Sans titre (news ${e.id})`}
                          </Link>
                          <span className="text-xs text-subtle sm:shrink-0">{date(e.first_at)}</span>
                        </li>
                      ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ---------- Fonctions de lecture ----------

// G3 78. Reprise au paragraphe : le texte se rouvre au dernier paragraphe vu, sur cet appareil
export async function ReprisParagrapheView({ supabase, rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const top = [...rows].sort(byImportance).slice(0, 30);
  const asked = params.news ? Number(params.news) : null;
  const askedRow = asked != null ? rows.find((r) => r.id === asked) : undefined;
  if (askedRow && !top.includes(askedRow)) top.unshift(askedRow);
  const texts = await textsOf(
    supabase,
    top.map((r) => r.id),
  );
  if (!texts) return <Failed />;
  const usable = top.filter((r) => texts.get(r.id)?.long);
  const r = usable.find((x) => x.id === asked) ?? usable[0];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les versions longues en français se rouvrent au dernier paragraphe que tu as vu sur cet appareil ; ses premiers mots s&apos;affichent sous le titre dans la liste des lectures entamées. Rien n&apos;est
        envoyé au site.
      </p>
      <StartedReadings />
      {!r ? (
        <Empty>Aucune des news les plus importantes {scope} n&apos;a encore de version longue.</Empty>
      ) : (
        <>
          {asked != null && r.id !== asked && <p className="m-0 text-xs text-subtle">La news demandée n&apos;a pas de version longue dans cette période : voici la plus importante à la place.</p>}
          <NewsPicker list={usable} current={r} slug="reprise-paragraphe" base={base} label={`Choisir une autre version longue (${usable.length})`} />
          <article className="mx-auto flex w-full max-w-[42rem] flex-col gap-4">
            <h2 className="m-0 font-serif text-2xl font-bold [overflow-wrap:anywhere]">{title(r)}</h2>
            <TrackedText
              id={r.id}
              title={title(r)}
              href={viewHref(base, "reprise-paragraphe", { news: r.id })}
              key={r.id}
              paras={(/\n\s*\n/.test(texts.get(r.id)!.long!) ? texts.get(r.id)!.long!.split(/\n\s*\n/) : texts.get(r.id)!.long!.split(/\n/)).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean)}
            />
          </article>
        </>
      )}
    </div>
  );
}

// G4 154. Requêtes en veille : une recherche enregistrée montre ce qui est arrivé depuis la dernière visite
export function RequetesVeilleView({ rows, scope, base }: ViewProps) {
  const items = rows.map((r) => ({ id: r.id, title: title(r), at: t(r), href: loupe(base, r.id) }));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Enregistre des mots à surveiller : chaque veille montre les news arrivées {scope} depuis sa création ou ton dernier « tout vu » (tous les mots doivent être dans le titre, au singulier ou au pluriel). Une arrivée plus ancienne que la période choisie n&apos;est pas vue. Les veilles restent sur
        cet appareil. Choisis « 7 jours » plus haut pour remonter plus loin.
      </p>
      <SavedSearches items={items} periodLabel={scope} />
    </div>
  );
}

// G4 160. À lire plus tard : un geste met une news de côté, une pile l'attend avec son temps de lecture
export async function ALirePlusTardView({ supabase, rows, scope, base }: ViewProps) {
  // La pile s'affiche même si la période est vide ou si les textes n'ont pas pu être lus
  const top = [...rows].sort(byImportance).slice(0, 30);
  const texts = top.length ? await textsOf(supabase, top.map((r) => r.id)) : new Map<number, { summary: string | null; long: string | null }>();
  const items = top.map((r) => {
    const tx = texts?.get(r.id);
    return { id: r.id, title: title(r), href: viewHref({ ...base, periode: "7j" }, "loupe", { news: r.id }), minutes: minutesOf(tx?.long ?? tx?.summary) };
  });
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Mets de côté les news à lire plus tard : elles forment une pile, avec le temps de lecture de leur version longue (ou du résumé), à 200 mots par minute. La pile reste sur cet appareil, même quand la
        news sort de la période ({periodLabelOf(base)}).
      </p>
      {!texts && <p className="m-0 text-xs text-subtle">Les temps de lecture n&apos;ont pas pu être lus : une minute par défaut.</p>}
      {!top.length && <p className="m-0 text-xs text-subtle">Aucune news {scope} à mettre de côté ; ta pile reste là.</p>}
      <LaterPile items={items} />
    </div>
  );
}

// G2. Édition pliée : 8 news pour 10 minutes de lecture, cochées au fil de la lecture
export async function EditionPlieeView({ supabase, rows, cats, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const top = [...rows].sort(byImportance).slice(0, 30);
  const texts = await textsOf(
    supabase,
    top.map((r) => r.id),
  );
  if (!texts) return <Failed />;
  // Les plus importantes, une par dossier, tant que l'ensemble tient en 10 minutes de résumés (8 au plus)
  const picked: { r: ViewRow; minutes: number; summary: string }[] = [];
  const dossiersSeen = new Set<number>();
  let total = 0;
  for (const r of top) {
    if (picked.length >= 8) break;
    if (r.dossier_id != null && dossiersSeen.has(r.dossier_id)) continue;
    const summary = texts.get(r.id)?.summary ?? "";
    if (!summary) continue;
    const words = summary.split(/\s+/).filter(Boolean).length;
    const minutes = Math.max(1, Math.round(words / 200 + 0.25));
    if (total + minutes > 10) continue;
    total += minutes;
    picked.push({ r, minutes, summary });
    if (r.dossier_id != null) dossiersSeen.add(r.dossier_id);
  }
  const day = dayOf(Date.now());
  // Carte adaptative du site pour chaque news (choix d'Emmanuel le 1/12) ; sans elle, l'ancien affichage
  const { byId } = await loadFull(
    supabase,
    picked.map((p) => p.r.id),
  );
  const cardOf = (id: number) => {
    const c = byId.get(id);
    return c ? <NewsCard c={c} categoryName={cats.find((x) => x.slug === c.category)?.name} /> : undefined;
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Une édition qu&apos;on peut finir : les {picked.length} news les plus importantes {scope} (une par affaire, avec un résumé), dont les résumés se lisent en {total} minutes environ. Coche chaque news lue ;
        les coches valent pour aujourd&apos;hui ({dayLabel(day)}) et restent sur cet appareil.
      </p>
      <FoldedEdition day={day} items={picked.map(({ r, minutes, summary }) => ({ id: r.id, title: title(r), href: loupe(base, r.id), minutes, summary, card: cardOf(r.id) }))} />
    </div>
  );
}

// G4 190. Écran mural : un mode plein écran pour une télé, avec la une, les compteurs et les dernières en bandeau
export function EcranMuralView({ rows, scope }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const une = [...rows].sort(byImportance)[0];
  const latest = [...rows].sort((a, b) => t(b) - t(a)).slice(0, 10);
  const today = Date.parse(`${dayOf(Date.now())}T00:00:00+04:00`);
  const todayCount = rows.filter((r) => t(r) >= today).length;
  const majors = rows.filter((r) => r.m === "majeure").length;
  return (
    <div className="flex flex-col gap-4">
      <section id="mural" aria-label="Écran mural" className="flex min-h-[70vh] flex-col justify-between gap-8 overflow-hidden rounded-2xl border border-line bg-bg p-6 md:p-10">
        <WallControls targetId="mural" />
        <div className="flex flex-wrap items-baseline justify-between gap-4 text-subtle">
          <span className="text-sm uppercase tracking-[0.2em]">Pulse Vision</span>
          <span className="text-sm tabular-nums">{new Date().toLocaleString("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</span>
        </div>
        <div className="flex flex-col gap-4">
          <MagnitudeBadge m={une.m} />
          <h2 className="m-0 font-serif text-3xl font-bold leading-tight text-fg [overflow-wrap:anywhere] md:text-5xl">{title(une)}</h2>
          <p className="m-0 text-base text-muted md:text-xl">{plural(une.editors, "rédaction")} en parlent</p>
        </div>
        <div className="grid grid-cols-3 gap-4 border-t border-line pt-6">
          {(
            [
              ["aujourd'hui", todayCount],
              [scope, rows.length],
              ["majeures", majors],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="flex flex-col">
              <span className="font-serif text-3xl font-bold tabular-nums text-accent-fg md:text-5xl">{n}</span>
              <span className="text-xs text-subtle md:text-sm">{label}</span>
            </div>
          ))}
        </div>
        <div className="overflow-hidden border-t border-line pt-4" aria-label="Dernières news">
          <ul className="m-0 flex w-max list-none p-0 motion-safe:animate-[pv-defile_60s_linear_infinite] motion-reduce:w-full motion-reduce:flex-col motion-reduce:gap-1">
            {[...latest, ...latest].map((r, i) => (
              <li key={`${r.id}-${i}`} aria-hidden={i >= latest.length ? "true" : undefined} className={`whitespace-nowrap pr-10 text-sm text-body md:text-lg ${i >= latest.length ? "motion-reduce:hidden" : ""}`}>
                <span className="mr-2 text-subtle">{new Date(t(r)).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}</span>
                {title(r)}
              </li>
            ))}
          </ul>
        </div>
      </section>
      <style>{`@keyframes pv-defile { from { transform: translateX(0) } to { transform: translateX(-50%) } }`}</style>
    </div>
  );
}

// G2. Angles morts : choisir une source, voir les news importantes qu'elle n'a pas couvertes
export async function AnglesMortsView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await sourceData(supabase, rows);
  if (d.error) return <Failed />;
  const important = rows.filter((r) => r.m !== "mineure" && d.byCluster.has(r.id)).sort(byImportance);
  const editors = d.editors.filter((e) => e.pubs.length >= 3);
  if (!editors.length || !important.length) return <Empty>Pas assez de rédactions ou de news importantes {scope}.</Empty>;
  const cur = editors.find((e) => e.slug === params.a) ?? editors[0];
  const covered = new Set(cur.pubs.map((p) => p.cluster));
  const missed = important.filter((r) => !covered.has(r.id));
  return (
    <div className="flex flex-col gap-6">
      <EditorPicker label="Rédaction" list={editors} current={cur} href={(s) => viewHref(base, "angles-morts", { a: s })} />
      <p className="m-0 text-sm text-muted">
        Les news notables ou majeures {scope} pour lesquelles aucune publication de {cur.name} n&apos;a été repérée : {plural(missed.length, "news")} sur {important.length}. Une publication de {cur.name} a été
        repérée pour {important.length - missed.length} d&apos;entre elles.{d.read < rows.length ? ` Calcul sur les ${d.read} news les plus importantes.` : ""}
      </p>
      {missed.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {missed.slice(0, 40).map((r) => (
            <NewsLine key={r.id} r={r} base={base} note={<span className="inline-flex items-center gap-2">{<MagnitudeBadge m={r.m} />}{plural(r.editors, "rédaction")}</span>} />
          ))}
        </ul>
      ) : (
        <Empty>Une publication de {cur.name} a été repérée pour toutes les news notables ou majeures {scope}.</Empty>
      )}
      <More shown={40} total={missed.length} />
    </div>
  );
}

// G2. Chemins de lecture : sous une news, trois suites possibles avec leur raison
export function CheminsView({ rows, dossiers, scope, params, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const list = [...rows].sort(byImportance).slice(0, 30);
  const asked = params.news ? Number(params.news) : null;
  const r = rows.find((x) => x.id === asked) ?? list[0];
  if (!list.includes(r)) list.unshift(r);
  const actors = ACTORS.filter(([, test]) => test(title(r))).map(([name]) => name);
  const others = rows.filter((x) => x.id !== r.id);
  const sameDossier = r.dossier_id != null ? others.filter((x) => x.dossier_id === r.dossier_id).sort((a, b) => Math.abs(t(a) - t(r)) - Math.abs(t(b) - t(r)))[0] : undefined;
  const otherAffair = (x: ViewRow) => r.dossier_id == null || x.dossier_id !== r.dossier_id;
  const actor = actors.length ? others.filter((x) => x !== sameDossier && otherAffair(x) && ACTORS.some(([name, test]) => actors.includes(name) && test(title(x)))).sort(byImportance)[0] : undefined;
  const actorName = actor ? actors.find((name) => ACTORS.find(([n]) => n === name)![1](title(actor))) : undefined;
  const older = r.category ? others.filter((x) => x !== sameDossier && x !== actor && x.category === r.category && t(x) < t(r) && otherAffair(x)).sort(byImportance)[0] : undefined;
  const paths = [
    sameDossier && { r: sameDossier, why: `Même affaire : « ${dossiers.get(r.dossier_id!) ?? "dossier"} », ${t(sameDossier) > t(r) ? "épisode suivant" : "épisode précédent"}` },
    actor && { r: actor, why: `Même acteur : ${actorName}, dans une autre affaire` },
    older && { r: older, why: "Même thème, plus ancienne : la plus importante parue avant celle-ci" },
  ].filter(Boolean) as { r: ViewRow; why: string }[];
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Sous une news, jusqu&apos;à trois suites de lecture {scope}, chacune avec sa raison : le même dossier, le même acteur dans une autre affaire, et le même thème plus en arrière. Touche une suite pour
        continuer le chemin depuis elle.
      </p>
      <NewsPicker list={list} current={r} slug="chemins" base={base} label="Partir d'une autre news" />
      <article className="flex flex-col gap-2 rounded-xl border border-line-strong bg-card p-4">
        <span className="flex items-center gap-2">
          <MagnitudeBadge m={r.m} />
        </span>
        <h2 className="m-0 font-serif text-xl font-bold [overflow-wrap:anywhere]">
          <Link href={loupe(base, r.id)} className="hover:text-accent">
            {title(r)}
          </Link>
        </h2>
      </article>
      {paths.length ? (
        <ol className="m-0 flex list-none flex-col gap-3 border-l-2 border-accent/40 p-0 pl-4">
          {paths.map((p) => (
            <li key={p.r.id} className="flex flex-col gap-1">
              <span className="text-xs text-subtle">{p.why}</span>
              <Link href={viewHref(base, "chemins", { news: p.r.id })} className="flex items-baseline gap-2 font-serif text-lg text-body [overflow-wrap:anywhere] hover:text-fg">
                <Dot slug={p.r.category} />
                {title(p.r)}
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <Empty>Aucune suite trouvée {scope} pour cette news : pas d&apos;autre épisode, d&apos;acteur connu ou de news plus ancienne du même thème.</Empty>
      )}
    </div>
  );
}
