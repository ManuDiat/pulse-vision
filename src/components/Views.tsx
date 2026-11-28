/**
 * Les vues construites (premier lot). Composants serveur : chacune reçoit les news classées de la période
 * et charge en entier celles qu'elle affiche.
 */
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, ago, type Cluster } from "@/components/NewsCard";
import { BubbleLegend, BubbleMap, colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { toBubbles, RANK } from "@/lib/bubbles";
import { byPriority, loadFull } from "@/lib/tiers";
import type { ViewRow } from "@/lib/viewdata";

type Cat = { slug: string; name: string };
export type ViewProps = {
  supabase: SupabaseClient;
  rows: ViewRow[];
  dossiers: Map<number, string>;
  cats: Cat[];
  scope: string;
  params: Record<string, string | undefined>;
};

const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
const loupeHref = (id: number) => `/vues?v=loupe&news=${id}`;
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const frame = "overflow-hidden rounded-xl border border-line bg-[radial-gradient(ellipse_at_50%_45%,#161a21_0%,#0c0e12_70%)]";
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);

/** Titre et lien d'une news chargée en entier */
function NewsLink({ c, className = "" }: { c: Cluster; className?: string }) {
  const d = describe(c);
  return d.href ? (
    <a href={d.href} target="_blank" rel="noopener noreferrer" className={`hover:text-accent ${className}`}>
      {c.title_fr ?? d.title}
    </a>
  ) : (
    <span className={className}>{c.title_fr ?? d.title}</span>
  );
}

// 1. La carte en ronds
export function CarteView({ rows, dossiers, cats, scope }: ViewProps) {
  const bubbles = toBubbles(rows, dossiers, null, 22, loupeHref);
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
export function QuartiersView({ rows, dossiers, cats, scope }: ViewProps) {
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
          <BubbleMap bubbles={toBubbles(zr, dossiers, null, 7, loupeHref)} width={460} height={360} label={`Affaires en ${c.name}`} />
          <Link href={`/fil?cat=${encodeURIComponent(c.slug)}&periode=72h`} className={`w-fit text-sm ${link}`}>
            Le thème dans le fil
          </Link>
        </section>
      ))}
    </div>
  );
}

// 3. La loupe : un dossier (ou une news seule) et ses épisodes dans l'ordre
export async function LoupeView({ supabase, rows, dossiers, params }: ViewProps) {
  const newsId = Number.parseInt(params.news ?? "", 10);
  let dossierId = Number.parseInt(params.dossier ?? "", 10);
  if (!Number.isFinite(dossierId) && Number.isFinite(newsId)) {
    const { data } = await supabase.from("clusters").select("dossier_id").eq("id", newsId).maybeSingle();
    dossierId = (data as { dossier_id: number | null } | null)?.dossier_id ?? Number.NaN;
  }
  // Choix d'un dossier : ceux de la période, les plus lourds d'abord
  const groups = new Map<number, ViewRow[]>();
  for (const r of rows) if (r.dossier_id != null) groups.set(r.dossier_id, [...(groups.get(r.dossier_id) ?? []), r]);
  const picker = [...groups.entries()]
    .map(([id, items]) => ({ id, name: dossiers.get(id) ?? items[0].title_fr ?? "Sans titre", n: items.length, w: Math.max(...items.map((i) => i.weight)) }))
    .sort((a, b) => b.w + b.n * 0.3 - (a.w + a.n * 0.3));

  let title = "";
  let episodes: Cluster[] = [];
  if (Number.isFinite(dossierId)) {
    const [{ data: d }, { data: eps }] = await Promise.all([
      supabase.from("dossiers").select("title_fr").eq("id", dossierId).maybeSingle(),
      supabase.from("clusters").select("id").eq("dossier_id", dossierId).order("first_at", { ascending: true }).limit(60),
    ]);
    title = (d as { title_fr: string } | null)?.title_fr ?? "";
    const ids = ((eps ?? []) as { id: number }[]).map((e) => e.id);
    const { byId } = await loadFull(supabase, ids);
    episodes = ids.map((id) => byId.get(id)).filter((c): c is Cluster => !!c);
  } else if (Number.isFinite(newsId)) {
    const { byId } = await loadFull(supabase, [newsId]);
    episodes = [...byId.values()];
    title = episodes[0]?.title_fr ?? "";
  }
  const mag = new Map(rows.map((r) => [r.id, r.m]));

  return (
    <div className="flex flex-col gap-8">
      {episodes.length > 0 && (
        <section className="flex flex-col gap-4 rounded-xl border border-line bg-card p-5 md:p-7">
          <p className="m-0 text-xs font-semibold uppercase tracking-widest text-accent">
            {Number.isFinite(dossierId) ? `Dossier · ${episodes.length} épisode${episodes.length > 1 ? "s" : ""}` : "News seule, sans dossier pour l'instant"}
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
                {c.summary_fr && <p className="m-0 mt-1 text-[15px]/6 text-body">{c.summary_fr}</p>}
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className="flex flex-col">
        <TierTitle note="les plus lourds d'abord">Dossiers de la période</TierTitle>
        {picker.length === 0 ? (
          <p className="m-0 py-3 text-sm text-muted">Aucun dossier encore : la notation les forme à chaque passage horaire.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {picker.map((d) => (
              <li key={d.id} className="border-b border-line last:border-b-0">
                <Link href={`/vues?v=loupe&dossier=${d.id}`} className="flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg">
                  <span className={d.id === dossierId ? "font-semibold text-accent" : ""}>{d.name}</span>
                  <span className="shrink-0 text-xs text-subtle">{d.n} news</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// 4. Matrice ampleur × pertinence
export function MatriceView({ rows, cats, scope }: ViewProps) {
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
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full font-sans" role="group" aria-label={`Matrice ampleur et pertinence ${scope}`}>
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
              <a key={r.id} href={loupeHref(r.id)}>
                <circle cx={cx} cy={cy} r={4 + Math.min(r.editors, 10) * 0.9} fill={c} fillOpacity={labelled.has(r.id) ? 0.55 : 0.25} stroke={c}>
                  <title>{r.title_fr}</title>
                </circle>
                {labelled.has(r.id) && (
                  <text x={cx + 9} y={cy + 4} fontSize={11.5} fill="#d9dce3" paintOrder="stroke" stroke="#0c0e12" strokeWidth={4} strokeLinejoin="round">
                    {(r.title_fr ?? "").length > 46 ? `${(r.title_fr ?? "").slice(0, 45)}…` : r.title_fr}
                  </text>
                )}
              </a>
            );
          })}
        </svg>
      </div>
      <BubbleLegend categories={cats} />
    </div>
  );
}

// 5. Mur de une : une page de journal
export async function MurView({ supabase, rows, scope }: ViewProps) {
  const top = [...rows].sort(byImportance).slice(0, 13);
  if (!top.length) return <Empty>Aucune news notée {scope}.</Empty>;
  const { byId } = await loadFull(
    supabase,
    top.map((r) => r.id),
  );
  const get = (r: ViewRow) => byId.get(r.id);
  const [lead, ...rest] = top;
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
          {L.summary_fr && <p className="m-0 mt-3 max-w-3xl font-serif text-lg/8 text-body">{L.summary_fr}</p>}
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
              {c.summary_fr && <p className="m-0 text-[15px]/6 text-muted">{c.summary_fr.split(/(?<=[.!?])\s/)[0]}</p>}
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

// 6. Le pupitre : des compteurs qui ouvrent leur liste
export function PupitreView({ rows, dossiers, scope, params }: ViewProps) {
  const periode = params.periode ?? "24h";
  const fil = periode === "7j" || periode === "72h" ? "72h" : "24h";
  const majeures = rows.filter((r) => r.m === "majeure");
  const notables = rows.filter((r) => r.m === "notable");
  const pourToi = rows.filter((r) => (r.relevance ?? 0) >= 68 || r.verdict === 1);
  const suivis = rows.filter((r) => r.followed);
  const dossierIds = new Set(rows.map((r) => r.dossier_id).filter((d) => d != null));
  const xBuzz = rows.filter((r) => (r.x_views ?? 0) >= 50_000);
  const tiles: [string, number, string, string][] = [
    ["Majeures", majeures.length, "les faits qui changent quelque chose", `/?periode=${periode === "72h" ? "7j" : periode}#une`],
    ["Pour toi", pourToi.length, "dans tes goûts ou tes « Intéressant »", `/fil?periode=${fil}&tri=pourmoi`],
    ["Dossiers actifs", dossierIds.size, "affaires suivies sur plusieurs jours", "/vues?v=loupe"],
    ["Notables", notables.length, "à connaître sans urgence", `/fil?periode=${fil}`],
    ["Sujets suivis", suivis.length, "news qui touchent tes sujets", "/reglages?onglet=sujets"],
    ["Très vues sur X", xBuzz.length, "plus de 50 000 vues", "/vues?v=bruit"],
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {tiles.map(([label, n, note, href]) => (
          <Link key={label} href={href} className="flex flex-col gap-1 rounded-xl border border-line bg-card p-4 transition-colors hover:border-accent/50">
            <span className="text-xs font-semibold uppercase tracking-wider text-subtle">{label}</span>
            <span className="font-serif text-4xl font-bold tabular-nums text-fg">{n}</span>
            <span className="text-xs text-muted">{note}</span>
          </Link>
        ))}
      </div>
      <section className="flex flex-col">
        <TierTitle note={scope}>Les majeures</TierTitle>
        {majeures.length === 0 ? (
          <p className="m-0 py-3 text-sm text-muted">Aucune news majeure {scope}.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {majeures.sort(byPriority).map((r) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupeHref(r.id)} className="flex min-h-11 items-baseline justify-between gap-3 py-2 text-body hover:text-fg">
                  <span>{r.title_fr}</span>
                  <span className="shrink-0 text-xs text-subtle">{r.dossier_id != null ? dossiers.get(r.dossier_id) ?? "dossier" : `${r.editors} réd.`}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// 7. Flash 30 secondes : une carte par affaire, à faire défiler
export async function FlashView({ supabase, rows, dossiers, scope }: ViewProps) {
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
  return (
    <div className="flex flex-col gap-3">
      <ol className="-mx-4 m-0 flex list-none snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 md:mx-0 md:px-0">
        {picks.map((r, i) => {
          const c = byId.get(r.id);
          if (!c) return null;
          return (
            <li key={r.id} className="flex w-[85%] shrink-0 snap-start flex-col gap-3 rounded-2xl border border-line bg-card p-5 md:w-[46%]">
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
              <span className="mt-auto text-xs text-subtle">
                {ago(c.published_at ?? c.first_seen_at)} · {c.source_count} source{c.source_count > 1 ? "s" : ""}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="m-0 text-sm text-subtle">Fais défiler : une carte par affaire, la plus importante d&apos;abord.</p>
    </div>
  );
}

// 8. Bruit ou signal : vues sur X face à la reprise par la presse
export function BruitView({ rows, scope }: ViewProps) {
  const pts = rows.filter((r) => (r.x_views ?? 0) > 0).sort((a, b) => (b.x_views ?? 0) - (a.x_views ?? 0)).slice(0, 25);
  if (!pts.length) return <Empty>Aucune news reprise sur X {scope}.</Empty>;
  const maxLog = Math.log10(Math.max(...pts.map((r) => r.x_views ?? 1)));
  const verdict = (r: ViewRow) =>
    r.editors >= 3 ? ["Confirmé par la presse", "text-fresh"] : r.editors >= 1 && (r.x_views ?? 0) < 100_000 ? ["Repris", "text-body"] : ["Buzz sans presse", "text-accent"];
  return (
    <div className="flex flex-col gap-2">
      <div className="hidden grid-cols-[1fr_180px_90px_150px] gap-3 text-xs text-subtle md:grid">
        <span>News</span>
        <span>Vues sur X</span>
        <span>Rédactions</span>
        <span>Lecture</span>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {pts.map((r) => {
          const [label, tone] = verdict(r);
          const w = (Math.log10(r.x_views ?? 1) / maxLog) * 100;
          return (
            <li key={r.id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-b border-line py-2.5 md:grid-cols-[1fr_180px_90px_150px] md:items-center">
              <Link href={loupeHref(r.id)} className="col-span-2 text-[15px] text-body hover:text-fg md:col-span-1">
                {r.title_fr}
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
const PILES = { "10": 3, "20": 6, "60": 15 } as const;
export async function PileView({ supabase, rows, scope, params }: ViewProps) {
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
          <Link key={m} href={`/vues?v=pile&min=${m}${params.periode ? `&periode=${params.periode}` : ""}`} className={chip(m === minutes)}>
            {m} minutes
          </Link>
        ))}
      </nav>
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
                  <span className="text-xs text-subtle">≈ 3 min · pertinence {r.relevance ?? "?"}</span>
                </div>
              </li>
            ) : null;
          })}
        </ol>
      )}
    </div>
  );
}
