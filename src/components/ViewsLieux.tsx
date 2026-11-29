/**
 * Vues du groupe C, paquet 1a (2026-11-29), suite : les lieux relevés par l'IA à chaque tri (clusters.ai_extra.places).
 * Jusqu'à 3 { name, kind: pays|ville|region, how: siege|concerne|marche } par actualité. Outils communs dans ViewsActeurs.tsx,
 * où les données sont normalisées au chargement (tableau absent ou mal formé → [], entrée invalide écartée).
 * Composants serveur ; tout texte venu de l'IA est affiché comme texte, jamais comme HTML.
 */
import Link from "next/link";
import { countryName } from "@/components/ViewsDonnees";
import { title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { fetchPaged } from "@/lib/tiers";
import { viewHref, type ViewBase, type ViewRow } from "@/lib/viewdata";
import {
  Cover,
  Dot,
  Empty,
  Failed,
  More,
  NewsLine,
  Note,
  Pills,
  bump,
  byImportance,
  card,
  fr,
  keyOf,
  load,
  loupe,
  plural,
  s,
  uniqueSlugs,
  words,
  type ExtraData,
  type Place,
  type PlaceHow,
  type PlaceKind,
} from "@/components/ViewsActeurs";

const HOW: Record<string, string> = { siege: "siège", concerne: "concerné", marche: "marché visé" };
const KIND: Record<string, string> = { pays: "Pays", region: "Régions", ville: "Villes" };
const ONE: Record<string, string> = { pays: "pays", region: "région", ville: "ville" };
const howLabel = (hs: PlaceHow[]) => hs.map((h) => (h ? HOW[h] : "sans précision")).join(", ");
/** Rôles qui décrivent un effet sur le lieu (le siège est à part, un rôle absent n'en est pas un) */
const isEffect = (x: Place) => x.how === "concerne" || x.how === "marche";

/** Un lieu et les actualités qui le citent ; hows : rôles distincts dans chaque actualité, comptée une fois */
type PEnt = { key: string; slug: string; name: string; kind: PlaceKind; how: Map<string, number>; byNews: Map<number, { r: ViewRow; hows: PlaceHow[] }> };
function placesOf(d: ExtraData, keep: (x: Place, r: ViewRow) => boolean = () => true): PEnt[] {
  const by = new Map<string, PEnt & { names: Map<string, number>; kinds: Map<string, number> }>();
  for (const r of d.rows)
    for (const x of d.byId.get(r.id)?.places ?? []) {
      if (!keep(x, r)) continue;
      const e = by.get(x.key) ?? { key: x.key, slug: "", name: x.name, kind: null, how: new Map(), byNews: new Map(), names: new Map(), kinds: new Map() };
      bump(e.names, x.name);
      if (x.kind) bump(e.kinds, x.kind);
      const m = e.byNews.get(r.id) ?? { r, hows: [] };
      if (!m.hows.includes(x.how)) {
        m.hows.push(x.how);
        bump(e.how, x.how ?? "");
      }
      e.byNews.set(r.id, m);
      by.set(x.key, e);
    }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return uniqueSlugs(
    [...by.values()]
      .map(({ names, kinds, ...e }) => ({ ...e, name: top(names) ?? e.name, kind: (top(kinds) as PlaceKind) ?? null }))
      .sort((a, b) => b.byNews.size - a.byNews.size || a.name.localeCompare(b.name, "fr") || a.key.localeCompare(b.key)),
  );
}
const howText = (e: PEnt) =>
  [...e.how.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([h, n]) => `${h ? HOW[h] : "sans précision"} ${n}`)
    .join(" · ");

/** Détail d'un lieu : ses actualités, avec la façon dont il est touché */
function PlaceDetail({ e, d, scope, base, back, hint }: { e: PEnt; d: ExtraData; scope: string; base: ViewBase; back: string; hint?: string }) {
  const ms = [...e.byNews.values()].sort((a, b) => byImportance(a.r, b.r));
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm">
        <Link href={viewHref(base, back)} className="text-muted hover:text-fg">
          Tous les lieux
        </Link>
      </p>
      <h2 className="m-0 font-serif text-2xl font-bold">{e.name}</h2>
      <p className="m-0 text-sm text-muted">{fr(`${plural(e.byNews.size, "actualité")} ${scope} : ${howText(e)}.${hint ? ` ${hint}` : ""}`)}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {ms.map((m) => (
          <NewsLine key={m.r.id} r={m.r} base={base} note={howLabel(m.hows)} />
        ))}
      </ul>
      <Cover d={d} scope={scope} field="places" />
    </div>
  );
}

// ───────────── 11. Terrains d'effet : pour chaque annonce, où elle change quelque chose ─────────────

export async function TerrainsView(p: ViewProps) {
  const { d, early } = await load(p, "places");
  if (early) return early;
  const { scope, params, base } = p;
  const touched = placesOf(d, isEffect);
  const focus = touched.find((e) => e.slug === params.a);
  // Le détail garde le même filtre que le compteur : sans les mentions de siège
  if (focus) return <PlaceDetail e={focus} d={d} scope={scope} base={base} back="terrains" hint="Mentions de siège exclues." />;
  const news = d.rows
    .map((r) => {
      const ps = d.byId.get(r.id)?.places ?? [];
      return { r, effect: ps.filter(isEffect), seat: ps.filter((x) => x.how === "siege") };
    })
    .filter((x) => x.effect.length > 0);
  return (
    <div className="flex flex-col gap-5">
      {news.length ? (
        <>
          <p className="m-0 text-sm text-muted">{fr(`${plural(news.length, "actualité")} ${scope} avec un lieu concerné ou un marché visé, hors siège de l'acteur.`)}</p>
          <Pills label="Terrains les plus touchés" items={touched} current={null} max={16} href={(e) => viewHref(base, "terrains", { a: e.slug })} />
        </>
      ) : (
        <Empty>{fr(`Aucune actualité ${scope} ne désigne encore un pays, une région ou une ville où elle a un effet.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {news.slice(0, 50).map(({ r, effect, seat }) => (
          <li key={r.id} className={card}>
            <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 font-semibold text-fg hover:text-accent-fg">
              <Dot slug={r.category} />
              {title(r)}
            </Link>
            <p className="m-0 mt-2 flex flex-wrap gap-1.5 text-xs">
              {effect.map((x, i) => (
                <span key={`${x.key}-${i}`} className="rounded-full border border-accent/40 px-2 py-0.5 text-accent-fg">
                  {x.name} <span className="text-subtle">· {howLabel([x.how])}</span>
                </span>
              ))}
              {seat.map((x, i) => (
                <span key={`${x.key}-s${i}`} className="rounded-full border border-line-strong px-2 py-0.5 text-muted">
                  {fr(`siège : ${x.name}`)}
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
      <More n={50} total={news.length} />
      <Note>{fr("« Concerné » : le lieu subit l'effet (loi, panne, emploi) ; « marché visé » : l'acteur y vend ou s'y lance. Le siège est montré à part ; un lieu sans rôle précisé n'est pas compté.")}</Note>
      <Cover d={d} scope={scope} field="places" />
    </div>
  );
}

// ───────────── 12. Ici vu d'ailleurs : ce qui touche un lieu, et où l'IA situe le siège ─────────────

export async function IciAilleursView(p: ViewProps) {
  const { d, early } = await load(p, "places");
  if (early) return early;
  const { scope, params, base } = p;
  const targets = placesOf(d, (x) => isEffect(x) && (x.kind === "pays" || x.kind === "region"));
  if (!targets.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Aucun pays ni région concerné ${scope} dans les actualités déjà triées.`)}</Empty>
        <Cover d={d} scope={scope} field="places" />
      </div>
    );
  const here = targets.find((e) => e.slug === params.a) ?? targets.find((e) => e.key === "france") ?? targets[0];
  const level = here.kind ? ONE[here.kind] : "lieu";
  type Item = { r: ViewRow; hows: PlaceHow[]; seats: string[] };
  const away: Item[] = [];
  const home: Item[] = [];
  const other: Item[] = [];
  const unknown: Item[] = [];
  for (const { r, hows } of here.byNews.values()) {
    const seats = (d.byId.get(r.id)?.places ?? []).filter((x) => x.how === "siege");
    // On ne compare que des territoires de même niveau (pays avec pays, région avec région)
    const comparable = seats.filter((x) => x.kind === here.kind);
    const it = { r, hows, seats: seats.map((x) => x.name) };
    if (comparable.some((x) => x.key === here.key)) home.push(it);
    else if (comparable.length) away.push(it);
    else if (seats.length) other.push(it);
    else unknown.push(it);
  }
  const Part = ({ head, items, hint }: { head: string; items: Item[]; hint: string }) =>
    items.length ? (
      <section className="flex flex-col gap-1">
        <h3 className="m-0 font-sans text-sm font-semibold text-fg">
          {head} <span className="font-normal text-subtle">{items.length}</span>
        </h3>
        <p className="m-0 text-xs text-subtle">{fr(hint)}</p>
        <ul className="m-0 flex list-none flex-col p-0">
          {items.sort((a, b) => byImportance(a.r, b.r)).map((x) => (
            <NewsLine key={x.r.id} r={x.r} base={base} note={x.seats.length ? fr(`siège : ${x.seats.join(", ")} · ${howLabel(x.hows)}`) : howLabel(x.hows)} />
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <div className="flex flex-col gap-5">
      <Pills label="Lieu" items={targets} current={here} max={16} href={(e) => viewHref(base, "ici-ailleurs", { a: e.slug })} />
      <p className="m-0 text-sm text-muted">
        {fr(`${here.name} : ${plural(here.byNews.size, "actualité")} ${scope}, dont ${plural(away.length, "actualité")} avec un siège relevé dans un autre ${level}.`)}
      </p>
      <Part head={`Siège relevé dans un autre ${level}`} items={away} hint={`L'IA note le siège de l'acteur dans un autre ${level}.`} />
      <Part head="Siège relevé sur place" items={home} hint={`L'IA note le siège de l'acteur dans ce même ${level}.`} />
      <Part head="Siège relevé, non comparable" items={other} hint={`Le siège noté est une ville ou un lieu d'un autre niveau : on ne peut pas dire s'il est dans ce ${level}.`} />
      <Part head="Siège non relevé" items={unknown} hint="L'actualité ne dit pas où l'acteur a son siège." />
      <Cover d={d} scope={scope} field="places" />
    </div>
  );
}

// ───────────── 13. Territoires concernés : pays, régions et villes de la période ─────────────

export async function TerritoiresView(p: ViewProps) {
  const { d, early } = await load(p, "places");
  if (early) return early;
  const { scope, params, base } = p;
  const all = placesOf(d);
  const focus = all.find((e) => e.slug === params.a);
  if (focus) return <PlaceDetail e={focus} d={d} scope={scope} base={base} back="territoires" />;
  if (!all.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Aucun lieu relevé ${scope} dans les actualités déjà triées.`)}</Empty>
        <Cover d={d} scope={scope} field="places" />
      </div>
    );
  const max = all[0].byNews.size;
  const withPlace = d.rows.filter((r) => (d.byId.get(r.id)?.places.length ?? 0) > 0).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">{fr(`${plural(all.length, "lieu")} ${s(all.length, "cité", "cités")} dans ${plural(withPlace, "actualité")} ${scope}. Choisis-en un pour ses actualités.`)}</p>
      {(["pays", "region", "ville", null] as PlaceKind[]).map((k) => {
        const items = all.filter((e) => e.kind === k);
        if (!items.length) return null;
        return (
          <section key={k ?? "-"} className="flex flex-col gap-3">
            <h3 className="m-0 font-sans text-sm font-semibold text-fg">
              {k ? KIND[k] : "Autres lieux"} <span className="font-normal text-subtle">{items.length}</span>
            </h3>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {items.slice(0, 30).map((e) => (
                <li key={e.key}>
                  <Link href={viewHref(base, "territoires", { a: e.slug })} className="flex flex-col gap-1 hover:text-fg">
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-semibold text-fg">{e.name}</span>
                      <span className="text-xs tabular-nums text-muted">{plural(e.byNews.size, "actualité")}</span>
                    </span>
                    <span className="h-2 rounded-full bg-line" aria-hidden="true">
                      <span className="block h-2 rounded-full bg-accent" style={{ width: `${(100 * e.byNews.size) / max}%` }} />
                    </span>
                    <span className="text-xs text-subtle">{howText(e)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <More n={30} total={items.length} />
          </section>
        );
      })}
      <Cover d={d} scope={scope} field="places" />
    </div>
  );
}

// ───────────── 14. Atlas du calcul : où se construit la puissance de calcul ─────────────

const COMPUTE = words(
  "data center*|data-center*|datacenter*|centre de données|centres de données|centre de calcul|centres de calcul|puissance de calcul|capacité de calcul|capacités de calcul|supercalculat*|gpu*|puce|puces|semi-conducteur*|semiconducteur*|tpu*|nvidia|tsmc|fonderie*|gigawatt*|mégawatt*|\\d+ ?[gm]w|énergie|électricité|nucléaire|serveur|serveurs|hpc|exaflop*|stargate|colossus|refroidissement|hynix|hbm|wafer*|lithograph*|asml",
  "i",
);
export async function AtlasCalculView(p: ViewProps) {
  const { d, early } = await load(p, "places");
  if (early) return early;
  const { scope, base } = p;
  const isCompute = (r: ViewRow) => COMPUTE.test(r.title_fr ?? "");
  const news = d.rows.filter(isCompute);
  const places = placesOf(d, (_, r) => isCompute(r));
  const placeless = news.filter((r) => !(d.byId.get(r.id)?.places.length ?? 0));
  return (
    <div className="flex flex-col gap-5">
      {news.length ? (
        <p className="m-0 text-sm text-muted">
          {fr(`${plural(news.length, "actualité")} sur le calcul ${scope} (centres de données, puces, énergie) ; ${plural(places.length, "lieu")} ${s(places.length, "cité", "cités")}, avec le rôle noté pour chaque actualité.`)}
        </p>
      ) : (
        <Empty>{fr(`Aucune actualité sur les centres de données, les puces ou l'énergie ${scope} parmi celles déjà triées.`)}</Empty>
      )}
      {places.length > 0 && (
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
          {places.slice(0, 30).map((e) => (
            <li key={e.key} className={card}>
              <p className="m-0 flex items-baseline justify-between gap-2">
                <span className="font-semibold text-fg">{e.name}</span>
                <span className="text-xs text-subtle">
                  {e.kind ? ONE[e.kind] : "lieu"} · {plural(e.byNews.size, "actualité")}
                </span>
              </p>
              <ul className="m-0 mt-1 flex list-none flex-col p-0">
                {[...e.byNews.values()].sort((a, b) => byImportance(a.r, b.r)).slice(0, 5).map((m) => (
                  <NewsLine key={m.r.id} r={m.r} base={base} note={howLabel(m.hows)} />
                ))}
              </ul>
              <More n={5} total={e.byNews.size} />
            </li>
          ))}
        </ul>
      )}
      <More n={30} total={places.length} />
      {placeless.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="m-0 font-sans text-sm font-semibold text-fg">
            Sans lieu précisé <span className="font-normal text-subtle">{placeless.length}</span>
          </h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {placeless.slice(0, 15).map((r) => (
              <NewsLine key={r.id} r={r} base={base} />
            ))}
          </ul>
          <More n={15} total={placeless.length} />
        </section>
      )}
      <Note>{fr("Actualités sur le calcul repérées par des mots entiers du titre (centre de données, puissance de calcul, GPU, puces, TSMC, énergie, gigawatts...) ; lieux et rôles (siège, concerné, marché visé) notés par l'IA.")}</Note>
      <Cover d={d} scope={scope} field="places" />
    </div>
  );
}

// ───────────── 15. Pays sans relais : des pays dans l'actu, sans média de chez eux recensé ─────────────

/** Nom de pays (français ou anglais) vers son code ISO, à partir des noms connus du moteur ; alias univoques seulement */
const CODES: Map<string, string> = (() => {
  const m = new Map<string, string>();
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const lang of ["en", "fr"])
    try {
      const names = new Intl.DisplayNames([lang], { type: "region" });
      for (const a of A)
        for (const b of A) {
          const code = a + b;
          try {
            const n = names.of(code);
            if (n && n !== code) m.set(keyOf(n), code);
          } catch {
            /* code inconnu */
          }
        }
    } catch {
      /* Intl indisponible */
    }
  // « Europe », « Corée » ou « Amérique » restent sans code : ils peuvent désigner plusieurs pays
  const alias: [string, string][] = [
    ["usa", "US"], ["etats unis", "US"], ["etats unis d amerique", "US"], ["royaume uni", "GB"], ["uk", "GB"], ["grande bretagne", "GB"], ["angleterre", "GB"],
    ["union europeenne", "EU"], ["ue", "EU"], ["hong kong", "HK"], ["macao", "MO"], ["coree du sud", "KR"], ["chine continentale", "CN"], ["taiwan", "TW"], ["emirats arabes unis", "AE"], ["eau", "AE"],
  ];
  for (const [k, c] of alias) m.set(k, c);
  return m;
})();

export async function PaysSansRelaisView(p: ViewProps) {
  const { d, early } = await load(p, "places");
  if (early) return early;
  const { supabase, scope, base } = p;
  const pubs = await fetchPaged<{ key: string; country: string | null }>((from, to) => supabase.from("publishers").select("key, country").order("key").range(from, to));
  if (pubs.error) return <Failed />;
  const editors = new Map<string, number>();
  for (const x of pubs.data) if (x.country) bump(editors, x.country);
  const countries = placesOf(d, (x) => x.kind === "pays" || (x.kind === "region" && CODES.get(x.key) === "EU"));
  const coded = countries.map((e) => ({ e, code: CODES.get(e.key) ?? null }));
  const unknown = coded.filter((x) => !x.code);
  const without = coded.filter((x): x is { e: PEnt; code: string } => !!x.code && !editors.has(x.code));
  const withR = coded.filter((x): x is { e: PEnt; code: string } => !!x.code && editors.has(x.code));
  const known = without.length + withR.length;
  if (!coded.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Aucun pays cité ${scope} dans les actualités déjà triées.`)}</Empty>
        <Cover d={d} scope={scope} field="places" />
      </div>
    );
  const Country = ({ e, name, n = 6 }: { e: PEnt; name: string; n?: number }) => (
    <li className={card}>
      <p className="m-0 flex items-baseline justify-between gap-2">
        <span className="font-semibold text-fg">{name}</span>
        <span className="text-xs text-subtle">{plural(e.byNews.size, "actualité")}</span>
      </p>
      <ul className="m-0 mt-1 flex list-none flex-col p-0">
        {[...e.byNews.values()].sort((a, b) => byImportance(a.r, b.r)).slice(0, n).map((m) => (
          <NewsLine key={m.r.id} r={m.r} base={base} note={howLabel(m.hows)} />
        ))}
      </ul>
      <More n={n} total={e.byNews.size} />
    </li>
  );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {fr(`${plural(known, "pays")} ${s(known, "identifié", "identifiés")} dans l'actu ${scope} ; ${plural(without.length, "pays")} sans aucun média de ce pays recensé par Pulse.`)}
      </p>
      {without.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {without.map(({ e, code }) => (
            <Country key={e.key} e={e} name={countryName(code)} />
          ))}
        </ul>
      ) : (
        known > 0 && <Empty>{fr(`Chaque pays identifié ${scope} a au moins un média recensé par Pulse.`)}</Empty>
      )}
      {withR.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="m-0 font-sans text-sm font-semibold text-fg">Avec au moins un média recensé</h3>
          <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {withR.map(({ e, code }) => (
              <span key={e.key}>
                {countryName(code)} <span className="text-xs text-subtle">{fr(`${plural(e.byNews.size, "actualité")} · ${plural(editors.get(code) ?? 0, "média")}`)}</span>
              </span>
            ))}
          </p>
        </section>
      )}
      {unknown.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="m-0 font-sans text-sm font-semibold text-fg">
            Pays non identifié <span className="font-normal text-subtle">{unknown.length}</span>
          </h3>
          <p className="m-0 text-xs text-subtle">{fr("Nom que Pulse ne sait pas rattacher à un code pays : ces lieux ne sont pas comptés ci-dessus.")}</p>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {unknown.map(({ e }) => (
              <Country key={e.key} e={e} name={e.name} n={3} />
            ))}
          </ul>
        </section>
      )}
      <Note>{fr("Médias : ceux dont Pulse connaît le pays (table des médias). Un média absent de cette table ne compte pas, même s'il existe.")}</Note>
      <Cover d={d} scope={scope} field="places" />
    </div>
  );
}
