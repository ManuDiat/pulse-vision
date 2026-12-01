/**
 * Les vues construites (premier lot). Composants serveur : chacune reçoit les news classées de la période
 * et charge en entier celles qu'elle affiche.
 */
import { LangText } from "./ReadLang";
import { shownNewsTitle } from "@/lib/readlang";
import type { ReadLang } from "@/lib/readlang";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, ago, type Cluster } from "@/components/NewsCard";
import { BubbleLegend, BubbleMap, colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { toBubbles, RANK } from "@/lib/bubbles";
import { byPriority, loadFull } from "@/lib/tiers";
import { topByAffair, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";
import { ScrollHere } from "@/components/ScrollHere";

type Cat = { slug: string; name: string };
export type ViewProps = {
  supabase: SupabaseClient;
  rows: ViewRow[];
  dossiers: Map<number, string>;
  cats: Cat[];
  scope: string;
  /** Paramètres d'URL déjà validés par la page */
  params: { news?: string; dossier?: string; min?: string; tiroir?: string; jour?: string; sujet?: string; f?: string; ordre?: string; tri?: string; a?: string; b?: string; mot?: string; mix?: string; poids?: string; q?: string; date?: string };
  /** Période et thème courants, à garder dans les liens */
  base: ViewBase;
  /** Langue de lecture du menu : choisir les titres affichés avec shownNewsTitle (r.shown pour les lignes déjà chargées) */
  readLang: ReadLang;
};

const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
/** Lien vers la loupe d'une news, sur la même période et le même thème */
const loupeOf = (base: ViewBase) => (id: number) => viewHref(base, "loupe", { news: id });
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const frame = "overflow-hidden rounded-xl border border-line bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]";
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);

/** Titre et lien d'une news chargée en entier ; un clic simple ouvre sa carte complète (CardPeek) */
function NewsLink({ c, className = "" }: { c: Cluster; className?: string }) {
  const d = describe(c);
  // Source étrangère pas encore traduite : rien plutôt que le texte d'origine
  if (d.awaitingTranslation) return null;
  return d.href ? (
    <a href={d.href} data-peek={c.id} target="_blank" rel="noopener noreferrer" className={`hover:text-accent ${className}`}>
      <LangText vo={d.title} fr={c.title_fr} />
    </a>
  ) : (
    <span className={className}>
      <LangText vo={d.title} fr={c.title_fr} />
    </span>
  );
}

// 1. La carte en ronds
export function CarteView({ rows, dossiers, cats, scope, base }: ViewProps) {
  const bubbles = toBubbles(rows, dossiers, null, 22, loupeOf(base));
  if (!bubbles.length) return <Empty>Aucune news notée {scope}.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      <div className={frame}>
        <div className="hidden sm:block">
          <BubbleMap bubbles={bubbles} width={900} height={560} label={`Carte des affaires ${scope}`} />
        </div>
        <div className="sm:hidden">
          <BubbleMap bubbles={bubbles.slice(0, 8)} width={400} height={560} label={`Carte des affaires ${scope}`} />
        </div>
      </div>
      <BubbleLegend categories={cats} />
      <p className="m-0 text-sm text-subtle">Toucher un rond ouvre la loupe sur son affaire.</p>
    </div>
  );
}

// 2. Quartiers : une petite carte par thème
export function QuartiersView({ rows, dossiers, cats, scope, base }: ViewProps) {
  const zones = cats.map((c) => ({ c, rows: rows.filter((r) => r.category === c.slug) })).filter((z) => z.rows.length);
  if (!zones.length) return <Empty>Aucune news notée {scope}.</Empty>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {zones.map(({ c, rows: zr }) => (
        <section key={c.slug} className="flex flex-col gap-2 rounded-xl border p-3" style={{ borderColor: `${colorOf(c.slug)}55` }}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="m-0 text-sm font-semibold" style={{ color: colorOf(c.slug) }}>
              {c.name}
            </h2>
            <span className="text-xs text-subtle">
              {zr.length} news · {zr.filter((r) => r.m === "majeure").length} majeure{zr.filter((r) => r.m === "majeure").length > 1 ? "s" : ""}
            </span>
          </div>
          <BubbleMap bubbles={toBubbles(zr, dossiers, null, 7, loupeOf(base))} width={460} height={360} label={`Affaires en ${c.name}`} />
          <Link href={`/fil?${new URLSearchParams({ cat: c.slug, periode: base.periode ?? "24h" })}`} className={`w-fit text-sm ${link}`}>
            Le thème dans le fil
          </Link>
        </section>
      ))}
    </div>
  );
}

// 3. La loupe : un dossier (ou une news seule) et ses épisodes de la période, dans l'ordre
export async function LoupeView({ supabase, rows, dossiers, params, base, scope, readLang }: ViewProps) {
  // On ne montre que des news de la période déjà chargée : un identifiant hors période ne déclenche aucune lecture
  const byId = new Map(rows.map((r) => [r.id, r]));
  const groups = new Map<number, ViewRow[]>();
  for (const r of rows) {
    if (r.dossier_id == null) continue;
    const g = groups.get(r.dossier_id);
    if (g) g.push(r);
    else groups.set(r.dossier_id, [r]);
  }
  const nameOf = (id: number, items: ViewRow[]) => dossiers.get(id) ?? items.find((i) => i.shown ?? i.title_fr)?.shown ?? items.find((i) => i.title_fr)?.title_fr ?? "Sans titre";
  const picker = [...groups.entries()]
    .map(([id, items]) => {
      let w = 0;
      for (const i of items) w = Math.max(w, i.weight);
      return { id, name: nameOf(id, items), n: items.length, w };
    })
    .sort((a, b) => b.w + b.n * 0.3 - (a.w + a.n * 0.3));

  const news = params.news ? byId.get(Number(params.news)) : undefined;
  const dossierId = params.dossier ? Number(params.dossier) : news?.dossier_id ?? null;
  const members = dossierId != null ? groups.get(dossierId) : undefined;
  const chosen = members ?? (news ? [news] : []);
  const asked = !!(params.news || params.dossier);
  const ordered = [...chosen].sort((a, b) => Date.parse(a.first_at) - Date.parse(b.first_at)).slice(0, 60);
  // Une news demandée hors période (lien depuis une saga, une pile ou une ligne de vie) : lue seule, si elle est visible
  let outside: number | null = null;
  if (!ordered.length && params.news && !params.dossier) {
    const { data } = await supabase
      .from("clusters")
      .select("id")
      .eq("id", Number(params.news))
      .gt("source_count", 0)
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
      .maybeSingle();
    if (data) outside = (data as { id: number }).id;
  }
  const { byId: full } = await loadFull(supabase, outside != null ? [outside] : ordered.map((r) => r.id));
  if (outside != null) {
    const c = full.get(outside);
    if (c) ordered.push({ id: c.id } as ViewRow);
  }
  // Jamais de texte d'origine étranger : une news qui attend sa traduction ne s'affiche pas
  const episodes = ordered.map((r) => full.get(r.id)).filter((c): c is Cluster => !!c && !describe(c).awaitingTranslation);
  const title = members && dossierId != null ? nameOf(dossierId, members) : (episodes[0] ? shownNewsTitle(episodes[0], readLang) : "") ?? "";
  const mag = new Map(rows.map((r) => [r.id, r.m]));

  // Dossier choisi dans la liste : il se déplie à sa place, sans remonter en haut de la page
  const inline = !!params.dossier && dossierId != null && picker.some((d) => d.id === dossierId);
  const detail =
    episodes.length > 0 ? (
        <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5 md:p-7">
          <p className="m-0 text-xs font-semibold uppercase tracking-widest text-accent">
            {members ? `Dossier · ${episodes.length} épisode${episodes.length > 1 ? "s" : ""} ${scope}` : "News seule, sans dossier pour l'instant"}
          </p>
          <h2 className="m-0 font-serif text-2xl/8 font-bold md:text-3xl/9">{title}</h2>
          <ol className="m-0 flex list-none flex-col gap-0 border-l border-line-strong p-0 pl-5">
            {episodes.map((c) => (
              <li key={c.id} className="relative py-3">
                <span className="absolute -left-[25px] top-[18px] size-2.5 rounded-full" style={{ background: colorOf(c.category) }} aria-hidden="true" />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
                  <span>{ago(c.published_at ?? c.first_seen_at)}</span>
                  {mag.get(c.id) && <MagnitudeBadge m={mag.get(c.id)!} />}
                  <span>
                    {c.source_count} source{c.source_count > 1 ? "s" : ""}
                  </span>
                </div>
                <NewsLink c={c} className="mt-1 block font-serif text-lg/7 font-semibold text-fg" />
                {(c.summary_fr || describe(c).excerpt) && <p className="m-0 mt-1 text-[15px]/6 text-body"><LangText vo={describe(c).excerpt} fr={c.summary_fr} /></p>}
              </li>
            ))}
          </ol>
        </section>
    ) : null;

  return (
    <div className="flex flex-col gap-8">
      {asked && episodes.length === 0 && <Empty>Cette affaire n&apos;a pas de news {scope}. Choisis une période plus longue ou un dossier ci-dessous.</Empty>}
      {!inline && detail}
      <section className="flex flex-col">
        <TierTitle note="les plus lourds d'abord">Dossiers de la période</TierTitle>
        {picker.length === 0 ? (
          <p className="m-0 py-3 text-sm text-muted">Aucun dossier {scope} : la notation les forme à chaque passage horaire.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {picker.map((d) => (
              <li key={d.id} id={`dossier-${d.id}`} className="scroll-mt-24 border-b border-line last:border-b-0">
                {inline && d.id === dossierId && <ScrollHere key={d.id} />}
                <Link
                  href={viewHref(base, "loupe", inline && d.id === dossierId ? {} : { dossier: d.id })}
                  scroll={false}
                  aria-current={d.id === dossierId ? "page" : undefined}
                  aria-expanded={inline ? d.id === dossierId : undefined}
                  className="flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg"
                >
                  <span className={d.id === dossierId ? "font-semibold text-accent" : ""}>{d.name}</span>
                  <span className="shrink-0 text-xs text-subtle">{d.n} news</span>
                </Link>
                {inline && d.id === dossierId && (
                  <div className="pb-4">{detail}</div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// 4. Matrice ampleur × pertinence
const QUADRANTS = [
  ["absolument", "À lire absolument", (w: number, rel: number) => w >= 3.25 && rel >= 60],
  ["pour-toi", "Pour toi", (w: number, rel: number) => w < 3.25 && rel >= 60],
  ["le-monde", "Le monde en parle", (w: number, rel: number) => w >= 3.25 && rel < 60],
  ["bruit", "Bruit de fond", (w: number, rel: number) => w < 3.25 && rel < 60],
] as const;

export function MatriceView({ rows, cats, scope, base }: ViewProps) {
  const loupeHref = loupeOf(base);
  const pts = rows.filter((r) => r.relevance != null);
  if (!pts.length) return <Empty>Aucune news notée {scope}.</Empty>;
  const W = 980;
  const H = 600;
  const pad = 48;
  const x = (w: number) => pad + (Math.min(w, 6.5) / 6.5) * (W - 2 * pad);
  const y = (rel: number) => H - pad - (rel / 100) * (H - 2 * pad);
  const label = [...pts].sort((a, b) => b.weight + (b.relevance ?? 0) / 25 - (a.weight + (a.relevance ?? 0) / 25)).slice(0, 10);
  const labelled = new Set(label.map((r) => r.id));
  return (
    <div className="flex flex-col gap-3">
      <div className={frame}>
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full font-sans" aria-hidden="true">
          <line x1={x(3.25)} y1={pad} x2={x(3.25)} y2={H - pad} stroke="#343c49" strokeDasharray="4 4" />
          <line x1={pad} y1={y(60)} x2={W - pad} y2={y(60)} stroke="#343c49" strokeDasharray="4 4" />
          {[
            ["À lire absolument", W - pad - 6, pad + 16, "end"],
            ["Pour toi", pad + 6, pad + 16, "start"],
            ["Le monde en parle", W - pad - 6, H - pad - 8, "end"],
            ["Bruit de fond", pad + 6, H - pad - 8, "start"],
          ].map(([t, tx, ty, a]) => (
            <text key={t as string} x={tx as number} y={ty as number} textAnchor={a as "start" | "end"} fontSize={13} fontWeight={600} fill="#8e97a8">
              {t}
            </text>
          ))}
          <text x={W / 2} y={H - 12} textAnchor="middle" fontSize={12} fill="#b0b7c5">
            Ampleur pour le monde de l&apos;IA →
          </text>
          <text x={16} y={H / 2} textAnchor="middle" fontSize={12} fill="#b0b7c5" transform={`rotate(-90 16 ${H / 2})`}>
            Pertinence pour toi →
          </text>
          {pts.map((r) => {
            const c = colorOf(r.category);
            const cx = x(r.weight) + ((r.id % 7) - 3) * 2;
            const cy = y(r.relevance ?? 0);
            return (
              <a key={r.id} href={loupeHref(r.id)} tabIndex={-1}>
                <circle cx={cx} cy={cy} r={4 + Math.min(r.editors, 10) * 0.9} fill={c} fillOpacity={labelled.has(r.id) ? 0.55 : 0.25} stroke={c}>
                  <title>{(r.shown ?? r.title_fr)}</title>
                </circle>
                {labelled.has(r.id) && (
                  <text x={cx > W * 0.62 ? cx - 9 : cx + 9} y={cy + 4} textAnchor={cx > W * 0.62 ? "end" : "start"} fontSize={11.5} fill="#d9dce3" paintOrder="stroke" stroke="#0c0e12" strokeWidth={4} strokeLinejoin="round">
                    {(r.title_fr ?? "").length > 46 ? `${(r.title_fr ?? "").slice(0, 45)}…` : r.title_fr}
                  </text>
                )}
              </a>
            );
          })}
        </svg>
      </div>
      <BubbleLegend categories={cats} />
      {/* Les points ne sont pas atteignables au clavier (des centaines d'arrêts) : la même lecture en listes, par quart */}
      <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
        {QUADRANTS.map(([key, name, test]) => {
          const inQ = pts.filter((r) => test(r.weight, r.relevance ?? 0)).sort(byPriority);
          return (
            <section key={key} aria-labelledby={`q-${key}`} className="flex flex-col">
              <TierTitle note={`${inQ.length} news`}>
                <span id={`q-${key}`}>{name}</span>
              </TierTitle>
              <ul className="m-0 flex list-none flex-col p-0">
                {inQ.slice(0, 6).map((r) => (
                  <li key={r.id} className="border-b border-line last:border-b-0">
                    <Link href={loupeHref(r.id)} className="flex min-h-11 items-baseline justify-between gap-3 py-2 text-sm text-body hover:text-fg">
                      <span>{(r.shown ?? r.title_fr) ?? "Sans titre"}</span>
                      <span className="shrink-0 text-xs tabular-nums text-subtle">pert. {r.relevance}</span>
                    </Link>
                  </li>
                ))}
                {inQ.length === 0 && <li className="py-2 text-sm text-subtle">Rien ici {scope}.</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// 5. Mur de une : une page de journal
export async function MurView({ supabase, rows, scope }: ViewProps) {
  // Une affaire = un article à la une, pas vingt épisodes du même dossier
  const top = topByAffair(rows, 13, byImportance).map((x) => x.r);
  if (!top.length) return <Empty>Aucune news notée {scope}.</Empty>;
  const { byId } = await loadFull(
    supabase,
    top.map((r) => r.id),
  );
  const get = (r: ViewRow) => byId.get(r.id);
  // Jamais de texte d'origine étranger : une news qui attend sa traduction ne s'affiche pas
  const loaded = top.filter((r) => byId.has(r.id) && !describe(byId.get(r.id)!).awaitingTranslation);
  if (!loaded.length) return <Empty>Impossible de charger les news {scope}. Recharge la page dans un instant.</Empty>;
  const [lead, ...rest] = loaded;
  const L = get(lead);
  const columns = rest.slice(0, 6);
  const briefs = rest.slice(6);
  const today = new Date().toLocaleDateString("fr-FR", { timeZone: "Asia/Dubai", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <article className="rounded-xl border border-line bg-[#14171c] p-5 md:p-8">
      <header className="mb-5 border-b-2 border-fg/70 pb-3 text-center">
        <p className="m-0 font-serif text-3xl font-black tracking-tight md:text-5xl">Pulse Vision</p>
        <p className="m-0 mt-1 text-xs uppercase tracking-[0.2em] text-subtle">{today} · édition {scope}</p>
      </header>
      {L && (
        <section className="mb-6 border-b border-line pb-6">
          <MagnitudeBadge m={lead.m} />
          <h2 className="m-0 mt-2 font-serif text-3xl/9 font-black md:text-5xl/[56px]">
            <NewsLink c={L} />
          </h2>
          {(L.summary_fr || describe(L).excerpt) && <p className="m-0 mt-3 max-w-3xl font-serif text-lg/8 text-body"><LangText vo={describe(L).excerpt} fr={L.summary_fr} /></p>}
        </section>
      )}
      <div className="grid gap-6 md:grid-cols-3 md:divide-x md:divide-line">
        {columns.map((r, i) => {
          const c = get(r);
          if (!c) return null;
          return (
            <section key={r.id} className={`flex flex-col gap-2 ${i % 3 ? "md:pl-6" : ""}`}>
              <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: colorOf(r.category) }}>
                {r.m === "majeure" ? "Majeure" : r.m === "notable" ? "Notable" : "Brève"}
              </span>
              <h3 className="m-0 font-serif text-xl/7 font-bold">
                <NewsLink c={c} />
              </h3>
              {(c.summary_fr || describe(c).excerpt) && <p className="m-0 text-[15px]/6 text-muted"><LangText vo={describe(c).excerpt?.split(/(?<=[.!?])\s/)[0]} fr={c.summary_fr?.split(/(?<=[.!?])\s/)[0]} /></p>}
            </section>
          );
        })}
      </div>
      {briefs.length > 0 && (
        <section className="mt-6 border-t border-line pt-4">
          <p className="m-0 mb-2 text-xs font-semibold uppercase tracking-widest text-subtle">En bref</p>
          <ul className="m-0 grid list-none gap-x-6 gap-y-2 p-0 md:grid-cols-2">
            {briefs.map((r) => {
              const c = get(r);
              return c ? (
                <li key={r.id} className="text-[15px] text-body">
                  <NewsLink c={c} />
                </li>
              ) : null;
            })}
          </ul>
        </section>
      )}
    </article>
  );
}

// 6. Le pupitre : des compteurs ; chacun ouvre, juste en dessous, la liste exacte qu'il compte
export function PupitreView({ rows, dossiers, scope, params, base }: ViewProps) {
  const loupeHref = loupeOf(base);
  const firstOfDossier = (list: ViewRow[]) => {
    const seen = new Set<number>();
    return list.filter((r) => r.dossier_id == null || (!seen.has(r.dossier_id) && !!seen.add(r.dossier_id)));
  };
  const drawers = [
    { key: "majeures", label: "Majeures", note: "les faits qui changent quelque chose", list: rows.filter((r) => r.m === "majeure") },
    { key: "pour-toi", label: "Pour toi", note: "dans tes goûts ou tes « Plus comme ça »", list: rows.filter((r) => (r.relevance ?? 0) >= 58 || r.verdict === 1) },
    { key: "dossiers", label: "Dossiers actifs", note: "une news par affaire, la plus importante", list: firstOfDossier([...rows].sort(byImportance).filter((r) => r.dossier_id != null)) },
    { key: "notables", label: "Notables", note: "à connaître sans urgence", list: rows.filter((r) => r.m === "notable") },
    { key: "suivis", label: "Sujets suivis", note: "news qui touchent tes sujets", list: rows.filter((r) => r.followed) },
    { key: "x", label: "Très vues sur X", note: "plus de 50 000 vues", list: rows.filter((r) => (r.x_views ?? 0) >= 50_000) },
  ];
  const open = drawers.find((d) => d.key === params.tiroir) ?? drawers[0];
  const list = [...open.list].sort(byPriority);
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Tiroirs" className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {drawers.map((d) => (
          <Link
            key={d.key}
            href={viewHref(base, "pupitre", { tiroir: d.key === "majeures" ? undefined : d.key })}
            aria-current={d === open ? "true" : undefined}
            className={`flex flex-col gap-1 rounded-xl border bg-card p-4 transition-colors hover:border-accent/50 ${d === open ? "border-accent/60" : "border-line"}`}
          >
            <span className="text-xs font-semibold uppercase tracking-wider text-subtle">{d.label}</span>
            <span className="font-serif text-4xl font-bold tabular-nums text-fg">{d.list.length}</span>
            <span className="text-xs text-muted">{d.note}</span>
          </Link>
        ))}
      </nav>
      <section className="flex flex-col">
        <TierTitle note={scope}>{open.label}</TierTitle>
        {list.length === 0 ? (
          <p className="m-0 py-3 text-sm text-muted">Rien dans ce tiroir {scope}.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {list.slice(0, 40).map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupeHref(r.id)} className="flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg">
                  <span>{(r.shown ?? r.title_fr) ?? "Sans titre"}</span>
                  <span className="shrink-0 text-xs text-subtle">{r.dossier_id != null ? dossiers.get(r.dossier_id) ?? "dossier" : `${r.editors} réd.`}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {list.length > 40 && <p className="m-0 pt-2 text-sm text-subtle">Les 40 plus prioritaires sur {list.length}.</p>}
      </section>
    </div>
  );
}

// 7. Flash 30 secondes : une carte par affaire, à faire défiler
export async function FlashView({ supabase, rows, dossiers, scope, base }: ViewProps) {
  const loupeHref = loupeOf(base);
  // Une seule news par dossier : la plus importante
  const seen = new Set<number>();
  const picks: ViewRow[] = [];
  for (const r of [...rows].sort((a, b) => byImportance(a, b) || b.forMe - a.forMe)) {
    if (r.dossier_id != null) {
      if (seen.has(r.dossier_id)) continue;
      seen.add(r.dossier_id);
    }
    picks.push(r);
    if (picks.length >= 10) break;
  }
  if (!picks.length) return <Empty>Aucune news notée {scope}.</Empty>;
  const { byId } = await loadFull(
    supabase,
    picks.map((r) => r.id),
  );
  if (!picks.some((r) => byId.has(r.id))) return <Empty>Impossible de charger les news {scope}. Recharge la page dans un instant.</Empty>;
  return (
    <div className="flex flex-col gap-3">
      <ol className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {picks.map((r, i) => {
          const c = byId.get(r.id);
          if (!c) return null;
          return (
            <li key={r.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-5">
              <div className="flex items-center justify-between gap-2 text-xs text-subtle">
                <span className="font-serif text-xl font-bold text-accent tabular-nums">{i + 1}</span>
                <MagnitudeBadge m={r.m} />
              </div>
              {r.dossier_id != null && dossiers.get(r.dossier_id) && (
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: colorOf(r.category) }}>
                  {dossiers.get(r.dossier_id)}
                </span>
              )}
              <h2 className="m-0 font-serif text-xl/7 font-bold">
                <NewsLink c={c} />
              </h2>
              {c.why_fr && <p className="m-0 text-[15px]/6 text-body">{c.why_fr}</p>}
              <span className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-subtle">
                <span>
                  {ago(c.published_at ?? c.first_seen_at)} · {c.source_count} source{c.source_count > 1 ? "s" : ""}
                </span>
                <Link href={loupeHref(r.id)} className={link}>
                  L&apos;affaire en entier
                </Link>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="m-0 text-sm text-subtle">Fais défiler (ou passe d&apos;un lien à l&apos;autre au clavier) : une carte par affaire, la plus importante d&apos;abord.</p>
    </div>
  );
}

// 8. Bruit ou signal : vues sur X face à la reprise par la presse
export function BruitView({ rows, scope, base }: ViewProps) {
  const loupeHref = loupeOf(base);
  const pts = rows.filter((r) => (r.x_views ?? 0) > 0).sort((a, b) => (b.x_views ?? 0) - (a.x_views ?? 0)).slice(0, 25);
  if (!pts.length) return <Empty>Aucune news reprise sur X {scope}.</Empty>;
  const maxLog = Math.log1p(Math.max(...pts.map((r) => r.x_views ?? 0)));
  // On parle de reprise par des rédactions, pas de vérification des faits
  const verdict = (r: ViewRow) =>
    r.editors >= 3 ? ["Largement repris", "text-fresh"] : r.editors >= 1 ? ["Peu repris", "text-body"] : ["Buzz sans presse", "text-accent"];
  return (
    <div className="flex flex-col gap-2">
      <div className="hidden grid-cols-[1fr_180px_90px_150px] gap-3 text-xs text-subtle md:grid">
        <span>News</span>
        <span>Vues sur X</span>
        <span>Rédactions</span>
        <span>Reprise</span>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {pts.map((r) => {
          const [label, tone] = verdict(r);
          const w = maxLog > 0 ? (Math.log1p(r.x_views ?? 0) / maxLog) * 100 : 0;
          return (
            <li key={r.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-b border-line py-2.5 md:grid-cols-[1fr_180px_90px_150px] md:items-center">
              <Link href={loupeHref(r.id)} className="col-span-2 text-[15px] text-body hover:text-fg md:col-span-1">
                {(r.shown ?? r.title_fr)}
              </Link>
              <span className="flex items-center gap-2 text-xs tabular-nums text-muted">
                <span className="h-1.5 w-24 rounded-full bg-line md:w-28">
                  <span className="block h-full rounded-full bg-accent/70" style={{ width: `${w}%` }} />
                </span>
                {new Intl.NumberFormat("fr-FR", { notation: "compact" }).format(r.x_views ?? 0)}
              </span>
              <span className="text-xs tabular-nums text-muted">{r.editors} réd.</span>
              <span className={`text-xs font-semibold ${tone}`}>{label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 9. Pile de lecture : quoi lire en 10, 20 ou 60 minutes
/** Temps de lecture estimé par news (résumé et un coup d'œil à l'article) */
const READ_MIN = 3;
const PILES = { "10": 3, "20": 6, "60": 20 } as const;
export async function PileView({ supabase, rows, scope, params, base }: ViewProps) {
  const minutes = (params.min && Object.hasOwn(PILES, params.min) ? params.min : "20") as keyof typeof PILES;
  const seen = new Set<number>();
  const picks: ViewRow[] = [];
  // Pertinence d'abord, une news par dossier, et toujours les majeures qui te concernent un peu
  for (const r of [...rows].sort((a, b) => b.forMe + RANK[b.m] * 8 - (a.forMe + RANK[a.m] * 8))) {
    if (r.dossier_id != null) {
      if (seen.has(r.dossier_id)) continue;
      seen.add(r.dossier_id);
    }
    picks.push(r);
    if (picks.length >= PILES[minutes]) break;
  }
  const { byId } = await loadFull(
    supabase,
    picks.map((r) => r.id),
  );
  const chip = (on: boolean) =>
    `inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"}`;
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Temps de lecture" className="flex flex-wrap gap-1.5">
        {Object.keys(PILES).map((m) => (
          <Link key={m} href={viewHref(base, "pile", { min: m === "20" ? undefined : m })} aria-current={m === minutes ? "page" : undefined} className={chip(m === minutes)}>
            {m} minutes
          </Link>
        ))}
      </nav>
      {picks.length > 0 && (
        <p className="m-0 text-sm text-muted">
          {picks.length} lecture{picks.length > 1 ? "s" : ""}, environ {picks.length * READ_MIN} minutes.
        </p>
      )}
      {picks.length === 0 ? (
        <Empty>Aucune news notée {scope}.</Empty>
      ) : (
        <ol className="m-0 flex list-none flex-col p-0">
          {picks.map((r, i) => {
            const c = byId.get(r.id);
            return c ? (
              <li key={r.id} className="flex gap-4 border-b border-line py-4 last:border-b-0">
                <span className="w-6 shrink-0 pt-0.5 font-serif text-lg font-bold tabular-nums text-accent">{i + 1}</span>
                <div className="flex min-w-0 flex-col gap-1">
                  <NewsLink c={c} className="font-serif text-lg/7 font-semibold text-fg" />
                  {c.why_fr && <p className="m-0 text-[15px]/6 text-muted">{c.why_fr}</p>}
                  <span className="text-xs text-subtle">
                    ≈ {READ_MIN} min · pertinence {r.relevance ?? "?"}
                  </span>
                </div>
              </li>
            ) : null;
          })}
        </ol>
      )}
    </div>
  );
}
