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
import { matchAll, sameWord, termsOf, wordsOf } from "@/lib/words";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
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

// 194. Contradictions : les paires de titres à mots opposés, côte à côte
const OPPOSITES: [string, string, RegExp, RegExp][] = [
  ["confirme", "dément", word("confirme|confirment|confirmé|confirmée|officialise|officialisent"), word("dément|démentent|démenti|nie|nient|réfute|réfutent")],
  ["autorise", "interdit", word("autorise|autorisent|approuve|approuvent|valide|valident|feu vert"), word("interdit|interdisent|bloque|bloquent|rejette|rejettent|refuse|refusent|suspend|suspendent")],
  ["hausse", "baisse", word("hausse|bond|grimpe|grimpent|augmente|augmentent"), word("baisse|chute|chutent|recule|reculent|plonge|plongent|diminue|diminuent")],
  ["lance", "retire", word("lance|lancent|dévoile|dévoilent|déploie|déploient"), word("retire|retirent|abandonne|abandonnent|arrête|arrêtent|repousse|repoussent|reporte|reportent")],
  ["accord", "conflit", word("accord|alliance|partenariat|s'allie|s’allie|s'associe|s’associe"), word("rupture|rompt|rompent|procès|poursuit en justice|poursuivent en justice|attaque en justice|porte plainte|portent plainte")],
  ["recrute", "licencie", word("recrute|recrutent|embauche|embauchent"), word("licencie|licencient|licenciements|supprime des postes|suppressions de postes")],
  ["dépasse", "en retard", word("dépasse|dépassent|surpasse|surpassent|devance|devancent"), word("en retard|déçoit|déçoivent|à la traîne|décevant|décevante")],
];
/** Une négation retourne le sens : ces titres sont écartés */
const NEG = /(?<![\p{L}])(?:ne\s+|n['’])(?:\S+\s+){0,3}?(?:pas|plus|jamais)(?![\p{L}])/iu;
const found = (re: RegExp, s: string) => re.exec(s)?.[0] ?? "";
export function ContradictionsView({ rows, dossiers, scope, base }: ViewProps) {
  // Pour chaque famille, les titres d'un côté seulement ; un titre qui porte les deux côtés est écarté pour cette famille
  const sides = rows
    .map((r) => {
      const s = title(r);
      return { r, s, actors: ACTORS.filter(([, test]) => test(s)).map(([n]) => n), hit: OPPOSITES.map(([, , a, b]) => (a.test(s) === b.test(s) ? 0 : a.test(s) ? 1 : 2)) };
    })
    .filter((x) => !NEG.test(x.s) && x.hit.some((h) => h));
  // Index par groupe (dossier ou acteur), famille et côté : on ne croise que les côtés opposés d'un même groupe
  const idx = new Map<string, { a: typeof sides; b: typeof sides }>();
  for (const x of sides) {
    const groups = [...(x.r.dossier_id != null ? [`d${x.r.dossier_id}`] : []), ...x.actors.map((n) => `a${n}`)];
    x.hit.forEach((h, k) => {
      if (!h) return;
      for (const g of groups) {
        const key = `${g}|${k}`;
        const e = idx.get(key) ?? { a: [], b: [] };
        (h === 1 ? e.a : e.b).push(x);
        idx.set(key, e);
      }
    });
  }
  type Pair = { x: (typeof sides)[number]; y: (typeof sides)[number]; ks: Set<number>; same: boolean; shared: Set<string> };
  const pairs = new Map<string, Pair>();
  const LIMIT = 20000;
  let capped = false;
  for (const [key, { a, b }] of idx) {
    const [g, k] = key.split("|");
    for (const A of a)
      for (const B of b) {
        if (A.r.id === B.r.id) continue;
        const [x, y] = t(A.r) < t(B.r) || (t(A.r) === t(B.r) && A.r.id < B.r.id) ? [A, B] : [B, A];
        const id = `${x.r.id}-${y.r.id}`;
        let p = pairs.get(id);
        if (!p) {
          if (pairs.size >= LIMIT) {
            capped = true;
            continue;
          }
          p = { x, y, ks: new Set(), same: false, shared: new Set() };
          pairs.set(id, p);
        }
        p.ks.add(Number(k));
        if (g.startsWith("d")) p.same = true;
        else p.shared.add(g.slice(1));
      }
  }
  if (!pairs.size) return <Empty>Aucune paire de titres à mots opposés {scope} dans un même dossier ou chez un même acteur.</Empty>;
  const out = [...pairs.values()].sort(
    (p, q) => Number(q.same) - Number(p.same) || q.ks.size - p.ks.size || Math.abs(t(p.y.r) - t(p.x.r)) - Math.abs(t(q.y.r) - t(q.x.r)) || p.x.r.id - q.x.r.id || p.y.r.id - q.y.r.id,
  );
  const shown = out.slice(0, 20);
  const Side = ({ x, ks }: { x: (typeof sides)[number]; ks: number[] }) => (
    <Link href={loupe(base, x.r.id)} className="flex min-h-11 flex-col gap-1 rounded-xl border border-line bg-card p-3 text-body hover:border-accent/50 hover:text-fg">
      <span className="text-[11px] text-subtle">
        {at(x.r.first_at)} · <MagnitudeBadge m={x.r.m} />
      </span>
      <span className="flex items-baseline gap-2">
        <Dot slug={x.r.category} />
        {x.s}
      </span>
      <span className="text-xs text-subtle">
        mot repéré : {ks.map((k) => `« ${found(x.hit[k] === 1 ? OPPOSITES[k][2] : OPPOSITES[k][3], x.s)} »`).join(", ")}
      </span>
    </Link>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les paires de titres à mots opposés {scope} (confirme et dément, autorise et interdit, hausse et baisse…), dans un même dossier ou chez un même acteur. C&apos;est un repérage par mots, à
        vérifier : deux titres opposés peuvent parler de deux produits différents ou raconter une suite logique. Les titres avec une négation (« ne… pas ») ou portant les deux mots opposés sont écartés.
        Chaque paire est dans l&apos;ordre chronologique.
      </p>
      {capped && <p className="m-0 text-xs text-subtle">Comparaison arrêtée à {LIMIT.toLocaleString("fr-FR")} paires : réduis la période ou choisis un thème.</p>}
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {shown.map((p) => {
          const ks = [...p.ks].sort((a, b) => a - b);
          return (
            <li key={`${p.x.r.id}-${p.y.r.id}`} className="flex flex-col gap-2">
              <p className="m-0 text-xs text-subtle">
                <span className="font-semibold text-accent-fg">{ks.map((k) => `${OPPOSITES[k][0]} / ${OPPOSITES[k][1]}`).join(" ; ")}</span> ·{" "}
                {p.same ? `dossier « ${dossiers.get(p.x.r.dossier_id!) ?? "sans nom"} »` : `même acteur : ${[...p.shared].sort().join(", ")}`}
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                <Side x={p.x} ks={ks} />
                <Side x={p.y} ks={ks} />
              </div>
            </li>
          );
        })}
      </ul>
      <More shown={shown.length} total={out.length} />
    </div>
  );
}

// 153. Recherche de proximité : deux mots, les passages où ils sont le plus proches
/** Découpe un texte en jetons, en gardant la position de chaque mot */
const tokens = (para: string) => {
  const parts = para.split(/([\p{L}\p{N}\p{M}]+)/u);
  let n = 0;
  return parts.map((p, i) => ({ p, word: i % 2 === 1, pos: i % 2 === 1 ? n++ : -1 }));
};
export async function ProximiteView({ supabase, rows, scope, params, base }: ViewProps) {
  const q = params.q ?? "";
  const all = [...new Set(termsOf(q))];
  const terms = all.slice(0, 2);
  const form = <SearchForm slug="proximite" base={base} value={q} label="Deux mots à rapprocher" placeholder="Par exemple : Nvidia Chine" />;
  const intro = (
    <p className="m-0 text-sm text-muted">
      Donne deux mots : la vue cherche dans les résumés et les versions longues des news {scope} les passages où ils sont le plus proches, et compte les mots qui les séparent.
    </p>
  );
  if (all.length !== 2)
    return (
      <div className="flex flex-col gap-4">
        {intro}
        {form}
        {q && <p className="m-0 text-sm text-muted">Il faut exactement deux mots différents (hors petits mots comme « le » ou « de »).</p>}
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
  type Hit = { r: ViewRow; para: string; gap: number; i: number; j: number };
  const hits: Hit[] = [];
  for (const r of cand) {
    let best: Hit | null = null;
    for (const para of texts.get(r.id) ?? []) {
      // Un seul parcours : dernière position de chaque mot ; deux positions distinctes ; premier passage gagnant à égalité
      let la = -1;
      let lb = -1;
      wordsOf(para).forEach((x, i) => {
        const isA = sameWord(x, terms[0]);
        const isB = sameWord(x, terms[1]);
        if (isA && lb >= 0 && (!best || i - lb - 1 < best.gap)) best = { r, para, gap: i - lb - 1, i: lb, j: i };
        if (isB && la >= 0 && (!best || i - la - 1 < best.gap)) best = { r, para, gap: i - la - 1, i: la, j: i };
        if (isA) la = i;
        if (isB) lb = i;
      });
    }
    if (best) hits.push(best);
  }
  hits.sort((a, b) => a.gap - b.gap || byImportance(a.r, b.r));
  const shown = hits.slice(0, 25);
  // Extrait centré sur les deux positions gagnantes, seules surlignées
  const snippet = ({ para, i, j }: Hit) => {
    const tk = tokens(para);
    const from = Math.max(0, i - 10);
    const to = j + 10;
    const nWords = tk.filter((y) => y.word).length;
    const first = tk.findIndex((x) => x.word && x.pos === from);
    const last = tk.findIndex((x) => x.word && x.pos === Math.min(to, nWords - 1));
    const slice = tk.slice(first, last + 1);
    return (
      <>
        {from > 0 && "… "}
        {slice.map((x, n) => (x.word && (x.pos === i || x.pos === j) ? <mark key={n} className="rounded bg-accent-soft px-0.5 text-accent-fg">{x.p}</mark> : x.p))}
        {to < nWords - 1 && " …"}
      </>
    );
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
            {shown.map((h) => (
              <li key={h.r.id} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
                <Link href={loupe(base, h.r.id)} className="flex items-baseline gap-2 text-sm font-semibold text-fg hover:text-accent">
                  <Dot slug={h.r.category} />
                  {title(h.r)}
                </Link>
                <p className="m-0 pl-4 text-sm leading-relaxed text-body">{snippet(h)}</p>
                <p className="m-0 pl-4 text-xs text-subtle">{h.gap === 0 ? "côte à côte" : `${plural(h.gap, "mot")} entre les deux`}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-2 text-sm text-muted">Aucun passage ne contient les deux mots parmi les news examinées : essaie un synonyme ou élargis la période.</p>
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
  // Un seul parcours : pour chaque titre, les mots qui lui manquent
  const missing = rows.map((r) => {
    const ws = wordsOf(title(r));
    return { r, miss: terms.filter((w) => !ws.some((x) => sameWord(x, w))) };
  });
  const all = missing.filter((x) => !x.miss.length).map((x) => x.r).sort(byImportance);
  // Sans un mot : les news qui ne manquaient que celui-là (nouvelles), en plus de celles qui avaient tout
  const without =
    terms.length > 1
      ? terms
          .map((w) => ({ w, gained: missing.filter((x) => x.miss.length === 1 && x.miss[0] === w).map((x) => x.r).sort(byImportance) }))
          .sort((a, b) => b.gained.length - a.gained.length || a.w.localeCompare(b.w, "fr"))
      : [];
  const alone = terms.map((w) => ({ w, n: missing.filter((x) => !x.miss.includes(w)).length }));
  return (
    <div className="flex flex-col gap-5">
      {intro}
      {form}
      {new Set(termsOf(q)).size > 6 && <p className="m-0 text-xs text-subtle">Seuls les 6 premiers mots sont pris en compte.</p>}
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
          {without.map(({ w, gained }) => (
            <details key={w} className="rounded-xl border border-line px-3 py-2" open={!all.length && gained.length > 0 && w === without[0].w}>
              <summary className="min-h-9 cursor-pointer py-1 text-sm text-body">
                Sans « {w} » : {gained.length ? `${plural(gained.length, "nouvelle")} news` : "aucune nouvelle news"}
                <span className="text-subtle"> ({all.length + gained.length} au total)</span>
              </summary>
              {gained.length > 0 && (
                <ul className="m-0 flex list-none flex-col p-0">
                  {gained.slice(0, 8).map((r) => (
                    <NewsLine key={r.id} r={r} base={base} />
                  ))}
                </ul>
              )}
              <More shown={Math.min(8, gained.length)} total={gained.length} />
              <Link href={viewHref(base, "soustraction", { q: terms.filter((x) => x !== w).join(" ") })} className="mt-1 inline-flex min-h-9 items-center text-sm text-accent underline decoration-accent/40 underline-offset-4">
                Relancer la recherche sans « {w} »
              </Link>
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
  const ignored = !!params.mot && !t2.length;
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
          <nav aria-label="Étapes de la recherche" className="flex flex-wrap items-center gap-2 text-sm [overflow-wrap:anywhere]">
            <Link href={viewHref(base, "dans-ceux-ci", {})} className="text-accent underline decoration-accent/40 underline-offset-4">
              Recommencer la recherche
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
          {ignored && <p className="m-0 text-sm text-muted">« {params.mot} » est un mot trop courant : il est ignoré.</p>}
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
      <SearchTabs items={items} storageKey={`pv-search-tabs:${base.periode ?? ""}:${base.theme ?? ""}`} />
    </div>
  );
}
