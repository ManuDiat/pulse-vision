import { shownSummary } from "@/lib/readlang";
import { getReadLang } from "@/lib/readlang-server";
/**
 * Vues du lot 15 : montrer et relier (galerie 4). Composants serveur (le kiosque et la copie de carte ont un petit
 * composant client). Aucune donnée nouvelle ; repérages dans les titres français. Heures de Dubaï.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { CopyCard } from "@/components/CopyCard";
import { Kiosk } from "@/components/Kiosk";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { productHits } from "@/components/ViewsMarket";
import { ACTORS, at, t, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks } from "@/lib/tiers";
import { topByAffair, viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const MAG = { majeure: "Majeure", notable: "Notable", mineure: "Mineure" } as const;
const themeName = (cats: ViewProps["cats"], slug: string | null) => cats.find((c) => c.slug === slug)?.name ?? "Non classé";
async function summaries(supabase: ViewProps["supabase"], ids: number[]) {
  // Résumé dans la langue de lecture du menu
  const mode = await getReadLang();
  const out = new Map<number, string>();
  for (const part of chunks(ids, 100)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr, summary_en").in("id", part);
    if (error) return null;
    for (const c of data ?? []) {
      const s = shownSummary(c, mode);
      if (s) out.set(c.id, s);
    }
  }
  return out;
}

// 185. Kiosque automatique : une news toutes les 10 secondes, sans toucher à rien
export async function KiosqueView({ supabase, rows, cats, scope, base }: ViewProps) {
  // Une affaire par écran : les épisodes d'un même dossier se replient sous le plus important
  const all = topByAffair(rows.filter((r) => r.m !== "mineure"), Infinity, byImportance).map((x) => x.r);
  const top = all.slice(0, 12);
  if (!top.length) return <Empty>Aucune news majeure ou notable {scope}.</Empty>;
  const sum = await summaries(supabase, top.map((r) => r.id));
  if (!sum) return <Failed />;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les {top.length} news majeures et notables les plus importantes {scope}
        {all.length > top.length ? ` (sur ${all.length})` : ""}, l&apos;une après l&apos;autre toutes les 10 secondes. La rotation s&apos;arrête dès que tu utilises une commande ou
        passes sur la carte ; le bouton « Reprendre » la relance.
      </p>
      <Kiosk
        items={top.map((r) => ({
          id: r.id,
          title: title(r),
          theme: themeName(cats, r.category),
          color: r.category ? colorOf(r.category) : "#6b7280",
          magnitude: MAG[r.m],
          when: at(r.first_at),
          summary: sum.get(r.id) ?? null,
          href: loupe(base, r.id),
        }))}
      />
    </div>
  );
}

// 186. Carte du jour : la news la plus importante en carte soignée, prête à copier
export async function CarteJourView({ supabase, rows, cats, scope, params, base }: ViewProps) {
  const top = [...rows].sort(byImportance);
  if (!top.length) return <Empty>Aucune news {scope}.</Empty>;
  const asked = params.news ? Number(params.news) : null;
  const found = top.find((r) => r.id === asked);
  const cur = found ?? top[0];
  const sum = await summaries(supabase, [cur.id]);
  if (!sum) return <Failed />;
  const s = sum.get(cur.id) ?? null;
  const color = cur.category ? colorOf(cur.category) : "#6b7280";
  const text = `${title(cur)}${s ? `\n\n${s}` : ""}`;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        {found ? "La news choisie" : `La première news du classement ${scope}`}, mise en carte. « Copier le texte » prend le titre, le résumé s&apos;il existe et le lien vers la news sur ce site, prêts à
        coller dans un message.
      </p>
      {asked != null && !found && <p className="m-0 text-sm text-muted">La news demandée n&apos;est pas dans la période choisie : voici la première du classement.</p>}
      <figure className="m-0 mx-auto w-full max-w-xl">
        <div className="relative flex min-h-[26rem] flex-col justify-between gap-6 rounded-3xl border border-line p-7 sm:min-h-0 sm:aspect-[5/4] sm:p-9" style={{ background: `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${color} 22%, #101216) 0%, #0c0e12 70%)` }}>
          <div className="flex items-center justify-between gap-3 text-xs uppercase tracking-[0.14em] text-muted">
            <span className="inline-flex items-center gap-2">
              <span className="inline-block size-2.5 rounded-full" style={{ background: color }} aria-hidden="true" />
              {themeName(cats, cur.category)}
            </span>
            <MagnitudeBadge m={cur.m} />
          </div>
          <div className="flex flex-col gap-4">
            <h2 className="m-0 font-serif text-3xl font-semibold leading-tight text-fg sm:text-4xl">{title(cur)}</h2>
            {s && <p className="m-0 line-clamp-5 text-base leading-relaxed text-body">{s}</p>}
          </div>
          <div className="flex items-end justify-between gap-3 border-t border-line pt-4 text-xs text-subtle">
            <span>{at(cur.first_at)} · {plural(cur.editors, "rédaction")}</span>
            <span className="font-serif text-sm font-semibold tracking-wide text-accent">Pulse Vision</span>
          </div>
        </div>
      </figure>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <CopyCard key={cur.id} text={text} path={loupe(base, cur.id)} />
      </div>
      <details className="rounded-xl border border-line px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">Mettre une autre news en carte</summary>
        <ul className="m-0 flex list-none flex-col p-0 pt-1">
          {(top.slice(0, 12).includes(cur) ? top.slice(0, 12) : [cur, ...top.slice(0, 11)]).map((r) => (
            <li key={r.id}>
              <Link href={viewHref(base, "carte-jour", { news: r.id })} aria-current={r.id === cur.id ? "true" : undefined} className={`flex min-h-10 items-baseline gap-2 py-1.5 text-sm ${r.id === cur.id ? "font-semibold text-accent-fg" : "text-body hover:text-fg"}`}>
                <Dot slug={r.category} />
                {title(r)}
              </Link>
            </li>
          ))}
        </ul>
        {top.length > 12 && <p className="m-0 pb-1 text-xs text-subtle">Les 12 premières du classement sur {top.length}.</p>}
      </details>
    </div>
  );
}

// 199. Carte mentale d'un dossier : le dossier au centre, ses épisodes, acteurs, produits, chiffres et lieux en branches
const PLACES: [string, RegExp][] = [
  ["États-Unis", word("États-Unis|Etats-Unis|américain|américaine|Washington|Maison-Blanche|Californie|Silicon Valley")],
  ["Chine", word("Chine|chinois|chinoise|Pékin|Shanghai|Shenzhen")],
  ["Europe", word("Europe|européen|européenne|Bruxelles|UE|Union européenne")],
  ["France", word("France|français|française|Paris")],
  ["Royaume-Uni", word("Royaume-Uni|britannique|Londres")],
  ["Allemagne", word("Allemagne|allemand|allemande|Berlin")],
  ["Japon", word("Japon|japonais|japonaise|Tokyo")],
  ["Corée du Sud", word("Corée du Sud|sud-coréen|sud-coréenne|Séoul")],
  ["Corée du Nord", word("Corée du Nord|nord-coréen|nord-coréenne|Pyongyang")],
  ["Inde", word("Inde|indien|indienne")],
  ["Taïwan", word("Taïwan|taïwanais|taïwanaise|Taipei")],
];
const FIGURE =
  /(?<![\p{L}\p{N}])\d+(?:[ \u00a0\u202f,.]\d+)*[ \u00a0\u202f]*(?:(?:milliards?|millions?)(?:[ \u00a0\u202f]+(?:de[ \u00a0\u202f]+dollars|d['’]euros|de[ \u00a0\u202f]+yuans))?|%|M\$|Md\$|M€|Md€|\$|€|dollars|euros|postes|emplois|utilisateurs|GW|MW|To|Go|jetons|tokens)(?![\p{L}])/giu;
export function CarteMentaleView({ rows, dossiers, scope, params, base }: ViewProps) {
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
  const shownD = list.slice(0, 10).some(([id]) => id === curId) ? list.slice(0, 10) : [list.find(([id]) => id === curId)!, ...list.slice(0, 9)];
  const eps = [...eps0].sort((a, b) => t(a) - t(b) || a.id - b.id);
  const titles = eps.map(title);
  const count = (test: (s: string) => boolean) => titles.filter(test).length;
  const byK = (a: { n: string; k: number }, b: { n: string; k: number }) => b.k - a.k || a.n.localeCompare(b.n, "fr");
  const actors = ACTORS.map(([n, test]) => ({ n, k: count(test) })).filter((x) => x.k).sort(byK);
  const prodMap = new Map<string, number>();
  // Un produit compte une fois par épisode
  for (const s of titles) for (const n of new Set(productHits(s).map((p) => p.name))) prodMap.set(n, (prodMap.get(n) ?? 0) + 1);
  const prodAll = [...prodMap.entries()].map(([n, k]) => ({ n, k })).sort(byK);
  const products = prodAll.slice(0, 8);
  const places = PLACES.map(([n, re]) => ({ n, k: count((s) => re.test(s)) })).filter((x) => x.k).sort(byK);
  const figMap = new Map<string, string>();
  for (const s of titles) for (const m of s.matchAll(FIGURE)) {
    const f = m[0].replace(/[\u00a0\u202f]/g, " ").trim();
    if (!figMap.has(f)) figMap.set(f, s);
  }
  const figAll = [...figMap.entries()];
  const figures = figAll.slice(0, 8);
  const Branch = ({ name, children, empty }: { name: string; children: React.ReactNode; empty: boolean }) => (
    <section className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4">
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-subtle">{name}</h3>
      {empty ? <p className="m-0 text-sm text-subtle">Rien de repéré dans les titres.</p> : children}
    </section>
  );
  const Pills = ({ items }: { items: { n: string; k: number }[] }) => (
    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {items.map((x) => (
        <li key={x.n} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-sm text-body">
          {x.n} <span className="text-xs tabular-nums text-subtle">{x.k}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Un dossier {scope} au centre, et en branches ce que ses titres citent : les épisodes dans l&apos;ordre, les acteurs, les produits, les lieux et les chiffres. Le nombre à côté d&apos;un nom compte les
        épisodes qui le citent ; tout est repéré dans les titres, pas dans les articles.
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {shownD.map(([id, g]) => (
          <li key={id}>
            <Link href={viewHref(base, "carte-mentale", { dossier: id })} aria-current={id === curId ? "true" : undefined} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${id === curId ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"}`}>
              {dossiers.get(id) ?? "Dossier sans nom"} ({g.length})
            </Link>
          </li>
        ))}
      </ul>
      {list.length > 10 && <p className="m-0 text-xs text-subtle">10 dossiers proposés sur {list.length}, les plus fournis.</p>}
      {asked != null && !foundD && <p className="m-0 text-sm text-muted">Le dossier demandé n&apos;a pas plusieurs épisodes dans la période choisie : voici le plus fourni.</p>}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-3">
          <div className="mx-auto flex max-w-md flex-col items-center gap-1 rounded-2xl border border-accent/50 bg-accent-soft px-5 py-4 text-center">
            <span className="text-xs uppercase tracking-wide text-accent-fg">Dossier</span>
            <h2 className="m-0 font-serif text-2xl font-semibold text-fg">{dossiers.get(curId) ?? "Dossier sans nom"}</h2>
            <span className="text-xs text-muted">
              {plural(eps.length, "épisode")} · du {at(eps[0].first_at)} au {at(eps[eps.length - 1].first_at)}
            </span>
          </div>
        </div>
        <div className="md:row-span-2">
          <Branch name="Épisodes" empty={false}>
            <ol className="m-0 flex list-none flex-col p-0">
              {eps.slice(0, 10).map((r) => (
                <li key={r.id} className="border-b border-line last:border-b-0">
                  <Link href={loupe(base, r.id)} className="flex min-h-10 flex-col gap-0.5 py-1.5 text-sm text-body hover:text-fg">
                    <span className="text-[11px] text-subtle">{at(r.first_at)}</span>
                    {title(r)}
                  </Link>
                </li>
              ))}
            </ol>
            {eps.length > 10 && <p className="m-0 text-xs text-subtle">10 épisodes affichés sur {eps.length}.</p>}
          </Branch>
        </div>
        <Branch name="Acteurs" empty={!actors.length}>
          <Pills items={actors} />
        </Branch>
        <Branch name="Produits" empty={!products.length}>
          <Pills items={products} />
          {prodAll.length > 8 && <p className="m-0 text-xs text-subtle">8 affichés sur {prodAll.length}.</p>}
        </Branch>
        <Branch name="Lieux" empty={!places.length}>
          <Pills items={places} />
        </Branch>
        <Branch name="Chiffres" empty={!figures.length}>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {figures.map(([f, src]) => (
              <li key={f} title={src} className="inline-flex min-h-8 items-center rounded-full border border-line-strong px-3 text-sm tabular-nums text-body">
                {f}
                <span className="sr-only"> (dans : {src})</span>
              </li>
            ))}
          </ul>
          {figAll.length > 8 && <p className="m-0 text-xs text-subtle">8 affichés sur {figAll.length}.</p>}
        </Branch>
      </div>
    </div>
  );
}

// 200. Carte des intégrations : les produits cités ensemble dans les titres d'annonces d'intégration
const INTEGRATION = word("intègre|intègrent|s'intègre|s’intègre|intégré|intégrée|intégration|intégrations|arrive dans|arrivent dans|débarque dans|disponible dans|connecteur|connecteurs|MCP|plugin|extension|branché|se connecte à|compatible avec|s'invite dans|s’invite dans");
// Négations, retraits et fins d'intégration : écartés
const NEGATED = /\b(?:ne\s+|n['’])(?:\S+\s+){0,3}?(?:pas|plus|jamais)\b|met(?:tent)? fin|retir(?:e|ent)|abandonn(?:e|ent)|supprim(?:e|ent)|quitt(?:e|ent)|coup(?:e|ent) (?:l['’]accès|les ponts)|sans (?:intégration|connecteur)/iu;
// Projets et rumeurs : gardés, mais signalés
const PROJECT = /\b(?:pourrai(?:t|ent)|envisag(?:e|ent)|prévoi(?:t|ent)|devrai(?:t|ent)|bientôt|prochainement|teste(?:nt)?|selon)\b/iu;
export function IntegrationsView({ rows, scope, base }: ViewProps) {
  const hits = rows
    .map((r) => ({ r, ps: [...new Set(productHits(title(r)).map((p) => p.name))] }))
    .filter((x) => INTEGRATION.test(title(x.r)) && !NEGATED.test(title(x.r)) && x.ps.length >= 1)
    .sort((a, b) => byImportance(a.r, b.r));
  if (!hits.length) return <Empty>Aucun titre {scope} ne correspond aux critères de repérage des intégrations.</Empty>;
  const pairs = new Map<string, { a: string; b: string; news: ViewRow[] }>();
  for (const { r, ps } of hits) {
    const u = [...ps].sort((x, y) => x.localeCompare(y, "fr"));
    for (let i = 0; i < u.length; i++)
      for (let j = i + 1; j < u.length; j++) {
        const k = `${u[i]}|${u[j]}`;
        const p = pairs.get(k) ?? { a: u[i], b: u[j], news: [] };
        p.news.push(r);
        pairs.set(k, p);
      }
  }
  const linked = [...pairs.values()].sort((a, b) => b.news.length - a.news.length || a.a.localeCompare(b.a, "fr") || a.b.localeCompare(b.b, "fr"));
  const degree = new Map<string, number>();
  for (const p of linked) {
    degree.set(p.a, (degree.get(p.a) ?? 0) + 1);
    degree.set(p.b, (degree.get(p.b) ?? 0) + 1);
  }
  const hubAll = [...degree.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
  const hubs = hubAll.slice(0, 10);
  const single = hits.filter((x) => x.ps.length === 1);
  const projectNote = (r: ViewRow) => (PROJECT.test(title(r)) ? <span className="text-xs text-subtle"> · projet ou rumeur</span> : null);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les titres {scope} qui parlent d&apos;intégration (« intègre », « arrive dans », « connecteur », MCP…) et citent au moins un produit reconnu : {plural(hits.length, "news")}. Les retraits et
        négations (« met fin », « ne se connecte plus »…) sont écartés. Deux produits cités dans le même titre sont « cités ensemble » : le titre ne dit pas toujours lequel intègre l&apos;autre.
      </p>
      {hubs.length > 0 && (
        <section className="flex flex-col gap-2">
          <TierTitle note={hubAll.length > 10 ? `10 sur ${hubAll.length}` : String(hubAll.length)}>Produits cités avec le plus d&apos;autres</TierTitle>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {hubs.map(([n, k]) => (
              <li key={n} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-sm text-body">
                {n} <span className="text-xs tabular-nums text-subtle">{plural(k, "produit")} distinct{k > 1 ? "s" : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {linked.length > 0 && (
        <section className="flex flex-col">
          <TierTitle note={linked.length > 20 ? `20 sur ${linked.length}` : String(linked.length)}>Produits cités ensemble</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {linked.slice(0, 20).map((p) => (
              <li key={`${p.a}|${p.b}`} className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0">
                <span className="text-sm font-semibold text-fg">
                  {p.a} <span className="font-normal text-subtle" aria-hidden="true">—</span>
                  <span className="sr-only"> cité avec </span> {p.b}
                  <span className="pl-2 text-xs font-normal text-subtle">{plural(p.news.length, "titre")}</span>
                </span>
                {p.news.slice(0, 2).map((r) => (
                  <Link key={r.id} href={loupe(base, r.id)} className="flex min-h-9 items-baseline gap-2 pl-3 text-sm text-body hover:text-fg">
                    <Dot slug={r.category} />
                    <span>
                      {title(r)}
                      {projectNote(r)}
                    </span>
                  </Link>
                ))}
                {p.news.length > 2 && <span className="pl-3 text-xs text-subtle">et {plural(p.news.length - 2, "autre titre")}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {single.length > 0 && (
        <section className="flex flex-col">
          <TierTitle note={single.length > 15 ? `15 sur ${single.length}` : String(single.length)}>Titres avec un seul produit reconnu</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {single.slice(0, 15).map(({ r, ps }) => (
              <li key={r.id} className="border-b border-line last:border-b-0">
                <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <Dot slug={r.category} />
                    <span>
                      {title(r)}
                      {projectNote(r)}
                    </span>
                  </span>
                  <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{ps[0]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
