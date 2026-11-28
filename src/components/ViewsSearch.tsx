/**
 * Vues du lot 16 : contradictions et recherches avancées (galerie 4). Composants serveur, aucune donnée nouvelle.
 * Tout est repéré dans les titres français (et, pour la proximité, dans les résumés et versions longues). Heures de Dubaï.
 */
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { SearchTabs } from "@/components/SearchTabs";
import { ACTORS, at, t, title, word } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { byPriority, chunks } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const fold = (s: string) => s.toLocaleLowerCase("fr").normalize("NFD").replace(/\p{M}/gu, "");
const wordsOf = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Même mot au singulier ou au pluriel ; un préfixe seulement s'il est long (mode ≠ modération) */
const sameWord = (x: string, w: string) => {
  const s = w.replace(/[sx]$/, "");
  return x === w || x === s || x === `${s}s` || x === `${s}x` || (s.length >= 6 && x.startsWith(s));
};
const STOP = new Set("le la les un une des de du d l et en au aux sur pour par avec dans ce cette ces qui que quoi est sont a ont".split(" "));
const termsOf = (q: string) => wordsOf(q).filter((w) => w.length > 1 && !STOP.has(w));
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
/** Formulaire GET : garde la vue, la période, le thème et les champs cachés donnés */
const SearchForm = ({ slug, base, name = "q", value, label, placeholder, hidden = {} }: { slug: string; base: ViewBase; name?: string; value?: string; label: string; placeholder: string; hidden?: Record<string, string | undefined> }) => (
  <form action="/vues" method="get" className="flex flex-col gap-1.5">
    <input type="hidden" name="v" value={slug} />
    {base.periode && <input type="hidden" name="periode" value={base.periode} />}
    {base.theme && <input type="hidden" name="theme" value={base.theme} />}
    {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
    <label className="text-sm text-body" htmlFor={`${name}-${slug}`}>
      {label}
    </label>
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <input
        id={`${name}-${slug}`}
        name={name}
        defaultValue={value}
        maxLength={80}
        placeholder={placeholder}
        className="min-h-11 flex-1 rounded-xl border border-line-strong bg-card px-3 text-body placeholder:text-subtle focus:border-accent focus:outline-2 focus:outline-offset-2 focus:outline-accent"
      />
      <button type="submit" className="min-h-11 rounded-xl border border-accent/50 bg-accent-soft px-4 text-sm font-semibold text-accent-fg hover:bg-accent/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        Chercher
      </button>
    </div>
  </form>
);
const matchAll = (ws: string[], terms: string[]) => terms.every((w) => ws.some((x) => sameWord(x, w)));

// 194. Contradictions : les paires de news qui semblent dire l'inverse, côte à côte
const OPPOSITES: [string, string, RegExp, RegExp][] = [
  ["confirme", "dément", word("confirme|confirment|confirmé|confirmée|officialise|officialisent"), word("dément|démentent|démenti|nie|nient|réfute|réfutent")],
  ["autorise", "interdit", word("autorise|autorisent|approuve|approuvent|valide|valident|feu vert"), word("interdit|interdisent|bloque|bloquent|rejette|rejettent|refuse|refusent|suspend|suspendent")],
  ["hausse", "baisse", word("hausse|bond|grimpe|grimpent|progresse|progressent|augmente|augmentent|record"), word("baisse|chute|chutent|recule|reculent|plonge|plongent|diminue|diminuent")],
  ["lance", "retire", word("lance|lancent|sort|sortent|dévoile|dévoilent|déploie|déploient"), word("retire|retirent|abandonne|abandonnent|arrête|arrêtent|repousse|repoussent|reporte|reportent")],
  ["accord", "conflit", word("accord|alliance|partenariat|s'allie|s’allie|s'associe|s’associe"), word("rupture|rompt|rompent|procès|poursuit|poursuivent|attaque en justice|plainte")],
  ["recrute", "licencie", word("recrute|recrutent|embauche|embauchent"), word("licencie|licencient|licenciements|supprime des postes|suppressions de postes")],
  ["dépasse", "en retard", word("dépasse|dépassent|bat|battent|surpasse|surpassent|devance|devancent"), word("en retard|déçoit|déçoivent|à la traîne|derrière|décevant|décevante")],
];
export function ContradictionsView({ rows, dossiers, scope, base }: ViewProps) {
  const sides = rows
    .map((r) => {
    const s = title(r);
      return { r, s, actors: ACTORS.filter(([, test]) => test(s)).map(([n]) => n), hit: OPPOSITES.map(([, , a, b]) => [a.test(s), b.test(s)] as const) };
    })
    .filter((x) => x.hit.some(([a, b]) => a !== b));
  type Pair = { x: ViewRow; y: ViewRow; k: number; why: string; same: boolean; shared: string[] };
  const out: Pair[] = [];
  for (let i = 0; i < sides.length; i++)
    for (let j = i + 1; j < sides.length; j++) {
      const A = sides[i];
      const B = sides[j];
      const same = A.r.dossier_id != null && A.r.dossier_id === B.r.dossier_id;
      const shared = A.actors.filter((n) => B.actors.includes(n));
      if (!same && !shared.length) continue;
      for (let k = 0; k < OPPOSITES.length; k++) {
        const [a1, b1] = A.hit[k];
        const [a2, b2] = B.hit[k];
        // Une news d'un côté seulement, l'autre de l'autre côté seulement
        const ab = a1 && !b1 && b2 && !a2;
        const ba = b1 && !a1 && a2 && !b2;
        if (!ab && !ba) continue;
        const [x, y] = t(A.r) <= t(B.r) ? [A.r, B.r] : [B.r, A.r];
        out.push({ x, y, k, why: `${OPPOSITES[k][0]} / ${OPPOSITES[k][1]}`, same, shared });
        break;
      }
    }
  if (!out.length) return <Empty>Aucune paire de news {scope} ne semble se contredire (mots opposés dans un même dossier ou chez un même acteur).</Empty>;
  out.sort((p, q) => Number(q.same) - Number(p.same) || Math.abs(t(p.y) - t(p.x)) - Math.abs(t(q.y) - t(q.x)) || p.x.id - q.x.id || p.y.id - q.y.id);
  const shown = out.slice(0, 20);
  const Side = ({ r }: { r: ViewRow }) => (
    <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 rounded-xl border border-line bg-card p-3 text-body hover:border-accent/50 hover:text-fg">
      <span className="text-[11px] text-subtle">
        {at(r.first_at)} · <MagnitudeBadge m={r.m} />
      </span>
      <span className="flex items-baseline gap-2">
        <Dot slug={r.category} />
        {title(r)}
      </span>
    </Link>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les paires de news {scope} qui pourraient se contredire : même dossier ou même acteur, et des mots opposés dans les titres (confirme et dément, autorise et interdit, hausse et baisse…). C&apos;est
        un repérage par mots, à vérifier : deux titres opposés peuvent aussi raconter une suite logique. La plus ancienne est à gauche.
      </p>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {shown.map((p) => (
          <li key={`${p.x.id}-${p.y.id}`} className="flex flex-col gap-2">
            <p className="m-0 text-xs text-subtle">
              <span className="font-semibold text-accent-fg">{p.why}</span> · {p.same ? `dossier « ${dossiers.get(p.x.dossier_id!) ?? "sans nom"} »` : `même acteur : ${p.shared.join(", ")}`}
            </p>
            <div className="grid gap-2 md:grid-cols-2">
              <Side r={p.x} />
              <Side r={p.y} />
            </div>
          </li>
        ))}
      </ul>
      <More shown={shown.length} total={out.length} />
    </div>
  );
}

// 153. Recherche de proximité : deux mots, les passages où ils sont le plus proches
export async function ProximiteView({ supabase, rows, scope, params, base }: ViewProps) {
  const q = params.q ?? "";
  const terms = termsOf(q).slice(0, 2);
  const form = <SearchForm slug="proximite" base={base} value={q} label="Deux mots à rapprocher" placeholder="Par exemple : Nvidia Chine" />;
  const intro = (
    <p className="m-0 text-sm text-muted">
      Donne deux mots : la vue cherche dans les résumés et les versions longues des news {scope} les passages où ils sont le plus proches, mot à mot. Plus l&apos;écart est petit, plus le lien est
      direct.
    </p>
  );
  if (terms.length < 2)
    return (
      <div className="flex flex-col gap-4">
        {intro}
        {form}
        {q && <p className="m-0 text-sm text-muted">Il faut deux mots (hors petits mots comme « le » ou « de »).</p>}
      </div>
    );
  const CAND = 400;
  const cand = [...rows].sort(byImportance).slice(0, CAND);
  const texts = new Map<number, string[]>();
  for (const part of chunks(cand.map((r) => r.id), 100)) {
    const { data, error } = await supabase.from("clusters").select("id, summary_fr, long_fr").in("id", part);
    if (error) return <Failed />;
    for (const c of data ?? []) {
      const paras = [c.summary_fr, ...(c.long_fr ? String(c.long_fr).split(/\n\s*\n/) : [])].filter((x): x is string => !!x && !!x.trim());
      texts.set(c.id, paras);
    }
  }
  type Hit = { r: ViewRow; para: string; gap: number };
  const hits: Hit[] = [];
  for (const r of cand) {
    let best: Hit | null = null;
    for (const para of [title(r), ...(texts.get(r.id) ?? [])]) {
      const ws = wordsOf(para);
      const pa = ws.flatMap((x, i) => (sameWord(x, terms[0]) ? [i] : []));
      const pb = ws.flatMap((x, i) => (sameWord(x, terms[1]) ? [i] : []));
      if (!pa.length || !pb.length) continue;
      let gap = Infinity;
      for (const i of pa) for (const j of pb) gap = Math.min(gap, Math.abs(i - j) - 1);
      if (!best || gap < best.gap) best = { r, para, gap: Math.max(0, gap) };
    }
    if (best) hits.push(best);
  }
  hits.sort((a, b) => a.gap - b.gap || byImportance(a.r, b.r));
  const shown = hits.slice(0, 25);
  const mark = (para: string) => {
    const parts = para.split(/([\p{L}\p{N}]+)/u);
    return parts.map((p, i) => (terms.some((w) => sameWord(fold(p), w)) ? <mark key={i} className="rounded bg-accent-soft px-0.5 text-accent-fg">{p}</mark> : p));
  };
  return (
    <div className="flex flex-col gap-5">
      {intro}
      {form}
      {rows.length > CAND && <p className="m-0 text-xs text-subtle">Recherche faite dans les {CAND} news les plus importantes sur {rows.length}.</p>}
      <section className="flex flex-col">
        <TierTitle note={String(hits.length)}>
          « {terms[0]} » près de « {terms[1]} »
        </TierTitle>
        {shown.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {shown.map(({ r, para, gap }) => (
              <li key={r.id} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
                <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 text-sm font-semibold text-fg hover:text-accent">
                  <Dot slug={r.category} />
                  {title(r)}
                </Link>
                <p className="m-0 line-clamp-4 pl-4 text-sm leading-relaxed text-body">{mark(para)}</p>
                <p className="m-0 pl-4 text-xs text-subtle">{gap === 0 ? "côte à côte" : `${plural(gap, "mot")} d'écart`}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-2 text-sm text-muted">Aucun passage ne contient les deux mots : essaie un synonyme ou élargis la période.</p>
        )}
        <More shown={shown.length} total={hits.length} />
      </section>
    </div>
  );
}

// 155. Requête par soustraction : quand rien ne sort, retirer un mot montre ce qui revient
export function SoustractionView({ rows, scope, params, base }: ViewProps) {
  const q = params.q ?? "";
  const terms = [...new Set(termsOf(q))].slice(0, 6);
  const form = <SearchForm slug="soustraction" base={base} value={q} label="Rechercher dans les titres de la période" placeholder="Plusieurs mots, par exemple : OpenAI puce Broadcom" />;
  const intro = (
    <p className="m-0 text-sm text-muted">
      Cherche plusieurs mots dans les titres des news {scope}. Si la recherche complète ne donne rien (ou peu), chaque mot retiré montre combien de news reviennent, pour voir lequel bloque.
    </p>
  );
  if (!terms.length)
    return (
      <div className="flex flex-col gap-4">
        {intro}
        {form}
      </div>
    );
  const ws = new Map(rows.map((r) => [r.id, wordsOf(title(r))]));
  const find = (ts: string[]) => rows.filter((r) => matchAll(ws.get(r.id) ?? [], ts)).sort(byImportance);
  const all = find(terms);
  const without = terms.length > 1 ? terms.map((w) => ({ w, list: find(terms.filter((x) => x !== w)) })).sort((a, b) => b.list.length - a.list.length || a.w.localeCompare(b.w, "fr")) : [];
  const alone = terms.map((w) => ({ w, n: find([w]).length }));
  return (
    <div className="flex flex-col gap-5">
      {intro}
      {form}
      {termsOf(q).length > 6 && <p className="m-0 text-xs text-subtle">Seuls les 6 premiers mots sont pris en compte.</p>}
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Nombre de news par mot seul">
        {alone.map(({ w, n }) => (
          <li key={w} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-sm text-body">
            {w} <span className="text-xs tabular-nums text-subtle">{n} seul</span>
          </li>
        ))}
      </ul>
      <section className="flex flex-col">
        <TierTitle note={String(all.length)}>Tous les mots</TierTitle>
        {all.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {all.slice(0, 15).map((r) => (
              <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
            ))}
          </ul>
        ) : (
          <p className="m-0 py-2 text-sm text-muted">Aucune news ne contient tous ces mots.</p>
        )}
        <More shown={Math.min(15, all.length)} total={all.length} />
      </section>
      {without.length > 0 && (
        <section className="flex flex-col gap-3">
          <TierTitle note="un mot retiré à la fois">Et sans un des mots ?</TierTitle>
          {without.map(({ w, list }) => (
            <details key={w} className="rounded-xl border border-line px-3 py-2" open={!all.length && list.length > 0 && w === without[0].w}>
              <summary className="min-h-9 cursor-pointer py-1 text-sm text-body">
                Sans « {w} » : <span className="tabular-nums">{plural(list.length, "news")}</span>
                {list.length > all.length ? ` (+${list.length - all.length})` : ""}
                {" · "}
                <Link href={viewHref(base, "soustraction", { q: terms.filter((x) => x !== w).join(" ") })} className="text-accent underline decoration-accent/40 underline-offset-4">
                  garder cette recherche
                </Link>
              </summary>
              {list.length > 0 && (
                <ul className="m-0 flex list-none flex-col p-0">
                  {list.slice(0, 8).map((r) => (
                    <NewsLine key={r.id} r={r} base={base} />
                  ))}
                </ul>
              )}
              <More shown={Math.min(8, list.length)} total={list.length} />
            </details>
          ))}
        </section>
      )}
    </div>
  );
}

// 159. Chercher dans ceux-ci : une première recherche devient le terrain d'une seconde
export function DansCeuxCiView({ rows, scope, params, base }: ViewProps) {
  const q = params.q ?? "";
  const t1 = termsOf(q);
  const t2 = params.mot ? termsOf(params.mot) : [];
  const ws = new Map(rows.map((r) => [r.id, wordsOf(title(r))]));
  const first = t1.length ? rows.filter((r) => matchAll(ws.get(r.id) ?? [], t1)).sort(byImportance) : [];
  const second = t2.length ? first.filter((r) => matchAll(ws.get(r.id) ?? [], t2)) : first;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Une première recherche dans les titres des news {scope}, puis un mot pour chercher seulement dans ses résultats. Le fil d&apos;Ariane permet de revenir à chaque étape.
      </p>
      <SearchForm slug="dans-ceux-ci" base={base} value={q} label="1. Première recherche dans les titres de la période" placeholder="Par exemple : Nvidia" />
      {t1.length > 0 && (
        <>
          <nav aria-label="Étapes de la recherche" className="flex flex-wrap items-center gap-2 text-sm">
            <Link href={viewHref(base, "dans-ceux-ci", {})} className="text-accent underline decoration-accent/40 underline-offset-4">
              Toutes les news ({rows.length})
            </Link>
            <span className="text-subtle" aria-hidden="true">
              ›
            </span>
            {t2.length ? (
              <Link href={viewHref(base, "dans-ceux-ci", { q })} className="text-accent underline decoration-accent/40 underline-offset-4">
                « {q} » ({first.length})
              </Link>
            ) : (
              <span aria-current="page" className="font-semibold text-fg">
                « {q} » ({first.length})
              </span>
            )}
            {t2.length > 0 && (
              <>
                <span className="text-subtle" aria-hidden="true">
                  ›
                </span>
                <span aria-current="page" className="font-semibold text-fg">
                  « {params.mot} » ({second.length})
                </span>
              </>
            )}
          </nav>
          {first.length > 0 && (
            <SearchForm slug="dans-ceux-ci" base={base} name="mot" value={params.mot} hidden={{ q }} label={`2. Chercher un mot dans ces ${plural(first.length, "résultat")}`} placeholder="Un seul mot, par exemple : chine" />
          )}
          <section className="flex flex-col">
            <TierTitle note={String(second.length)}>Résultats</TierTitle>
            {second.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {second.slice(0, 40).map((r) => (
                  <NewsLine key={r.id} r={r} base={base} note={<MagnitudeBadge m={r.m} />} />
                ))}
              </ul>
            ) : (
              <p className="m-0 py-2 text-sm text-muted">{first.length ? "Aucun de ces résultats ne contient ce mot." : "Aucune news ne contient ces mots."}</p>
            )}
            <More shown={Math.min(40, second.length)} total={second.length} />
          </section>
        </>
      )}
    </div>
  );
}

// 160 et 158. Onglets de recherche, avec retour à la ligne de la news ouverte
export function OngletsView({ rows, scope, base }: ViewProps) {
  if (!rows.length) return <Empty>Aucune news {scope}.</Empty>;
  const items = [...rows].sort((a, b) => t(b) - t(a) || b.id - a.id).map((r) => ({ id: r.id, title: title(r), href: loupe(base, r.id), color: r.category ? colorOf(r.category) : "#6b7280", when: at(r.first_at) }));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Jusqu&apos;à quatre recherches ouvertes en même temps dans les titres des news {scope}, de la plus récente à la plus ancienne. Chaque onglet garde ses mots et sa position ; en revenant
        d&apos;une news, la liste se replace sur elle. Tout est gardé le temps de l&apos;onglet du navigateur.
      </p>
      <SearchTabs items={items} />
    </div>
  );
}
