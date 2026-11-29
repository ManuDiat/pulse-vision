/**
 * Vues du groupe C, paquet 1a (2026-11-29), suite : les lieux relevés par l'IA à chaque tri (clusters.ai_extra.places).
 * Jusqu'à 3 { name, kind: pays|ville|region, how: siege|concerne|marche } par news. Outils communs dans ViewsActeurs.tsx.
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
  NewsLine,
  Note,
  byImportance,
  card,
  chip,
  fr,
  keyOf,
  load,
  loupe,
  plural,
  s,
  slugOf,
  type ExtraData,
  type Place,
  type PlaceHow,
  type PlaceKind,
} from "@/components/ViewsActeurs";

const HOW: Record<string, string> = { siege: "siège", concerne: "concerné", marche: "marché visé" };
const KIND: Record<string, string> = { pays: "Pays", region: "Régions", ville: "Villes" };
const ONE: Record<string, string> = { pays: "pays", region: "région", ville: "ville" };
const howLabel = (h: PlaceHow) => (h ? HOW[h] : "lieu");

type PEnt = { key: string; slug: string; name: string; kind: PlaceKind; how: Map<string, number>; byNews: Map<number, { r: ViewRow; how: PlaceHow }> };
function placesOf(d: ExtraData, keep: (x: Place, r: ViewRow) => boolean = () => true): PEnt[] {
  const by = new Map<string, PEnt & { names: Map<string, number>; kinds: Map<string, number> }>();
  for (const r of d.rows)
    for (const x of d.byId.get(r.id)?.places ?? []) {
      if (!keep(x, r)) continue;
      const e = by.get(x.key) ?? { key: x.key, slug: slugOf(x.key), name: x.name, kind: null, how: new Map(), byNews: new Map(), names: new Map(), kinds: new Map() };
      e.names.set(x.name, (e.names.get(x.name) ?? 0) + 1);
      if (x.kind) e.kinds.set(x.kind, (e.kinds.get(x.kind) ?? 0) + 1);
      if (!e.byNews.has(r.id)) {
        e.byNews.set(r.id, { r, how: x.how });
        e.how.set(x.how ?? "", (e.how.get(x.how ?? "") ?? 0) + 1);
      }
      by.set(x.key, e);
    }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return [...by.values()]
    .map(({ names, kinds, ...e }) => ({ ...e, name: top(names) ?? e.name, kind: (top(kinds) as PlaceKind) ?? null }))
    .sort((a, b) => b.byNews.size - a.byNews.size || a.name.localeCompare(b.name, "fr"));
}
const howText = (e: PEnt) =>
  [...e.how.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([h, n]) => `${h ? HOW[h] : "sans précision"} ${n}`)
    .join(" · ");

function PlacePills({ label, items, current, href }: { label: string; items: PEnt[]; current: PEnt | null; href: (e: PEnt) => string }) {
  const shown = items.slice(0, 16);
  if (current && !shown.includes(current)) shown.unshift(current);
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1.5">
      {shown.map((e) => (
        <Link key={e.key} href={href(e)} aria-current={e === current ? "true" : undefined} className={chip(e === current)}>
          {e.name}
          <span className="text-xs tabular-nums text-subtle">{e.byNews.size}</span>
        </Link>
      ))}
    </nav>
  );
}
/** Détail d'un lieu : ses news, avec la façon dont il est touché */
function PlaceDetail({ e, d, scope, base, back }: { e: PEnt; d: ExtraData; scope: string; base: ViewBase; back: string }) {
  const ms = [...e.byNews.values()].sort((a, b) => byImportance(a.r, b.r));
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm">
        <Link href={viewHref(base, back)} className="text-muted hover:text-fg">
          Tous les lieux
        </Link>
      </p>
      <h2 className="m-0 font-serif text-2xl font-bold">{e.name}</h2>
      <p className="m-0 text-sm text-muted">{fr(`${plural(e.byNews.size, "news")} ${scope} : ${howText(e)}.`)}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {ms.map((m) => (
          <NewsLine key={m.r.id} r={m.r} base={base} note={howLabel(m.how)} />
        ))}
      </ul>
      <Cover d={d} scope={scope} what="Lieux" />
    </div>
  );
}

// ───────────── 11. Terrains d'effet : pour chaque annonce, où elle change quelque chose ─────────────

export async function TerrainsView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const { scope, base } = p;
  const news = d.rows
    .map((r) => {
      const ps = d.byId.get(r.id)?.places ?? [];
      return { r, effect: ps.filter((x) => x.how !== "siege"), seat: ps.filter((x) => x.how === "siege") };
    })
    .filter((x) => x.effect.length > 0);
  const touched = placesOf(d, (x) => x.how !== "siege");
  return (
    <div className="flex flex-col gap-5">
      {news.length ? (
        <>
          <p className="m-0 text-sm text-muted">{fr(`${plural(news.length, "news")} ${scope} qui touchent un lieu précis, hors siège de l'acteur. Les terrains les plus touchés :`)}</p>
          <PlacePills label="Terrains les plus touchés" items={touched} current={null} href={(e) => viewHref(base, "territoires", { a: e.slug })} />
        </>
      ) : (
        <Empty>{fr(`Aucune news ${scope} ne désigne encore un pays, une région ou une ville où elle a un effet.`)}</Empty>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {news.slice(0, 50).map(({ r, effect, seat }) => (
          <li key={r.id} className={card}>
            <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 font-semibold text-fg hover:text-accent-fg">
              <Dot slug={r.category} />
              {title(r)}
            </Link>
            <p className="m-0 mt-2 flex flex-wrap gap-1.5 text-xs">
              {effect.map((x) => (
                <span key={x.key} className="rounded-full border border-accent/40 px-2 py-0.5 text-accent-fg">
                  {x.name} <span className="text-subtle">· {howLabel(x.how)}</span>
                </span>
              ))}
              {seat.map((x) => (
                <span key={x.key} className="rounded-full border border-line-strong px-2 py-0.5 text-muted">
                  {fr(`depuis ${x.name}`)}
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
      <Note>{fr("« Concerné » : le lieu subit l'effet (loi, panne, emploi) ; « marché visé » : l'acteur y vend ou s'y lance. Le siège est montré à part.")}</Note>
      <Cover d={d} scope={scope} what="Lieux" />
    </div>
  );
}

// ───────────── 12. Ici vu d'ailleurs : ce qui se décide ailleurs et touche un lieu ─────────────

export async function IciAilleursView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const { scope, params, base } = p;
  const targets = placesOf(d, (x) => x.how !== "siege" && x.kind !== "ville");
  if (!targets.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Aucun pays ni région concerné ${scope} dans les news déjà triées.`)}</Empty>
        <Cover d={d} scope={scope} what="Lieux" />
      </div>
    );
  const here = targets.find((e) => e.slug === params.a) ?? targets.find((e) => e.key === "france") ?? targets[0];
  type Item = { r: ViewRow; how: PlaceHow; from: string[] };
  const away: Item[] = [];
  const home: Item[] = [];
  const unknown: Item[] = [];
  for (const { r, how } of here.byNews.values()) {
    const seats = (d.byId.get(r.id)?.places ?? []).filter((x) => x.how === "siege");
    const from = seats.filter((x) => x.key !== here.key).map((x) => x.name);
    const it = { r, how, from };
    if (from.length) away.push(it);
    else if (seats.length) home.push(it);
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
            <NewsLine key={x.r.id} r={x.r} base={base} note={x.from.length ? fr(`depuis ${x.from.join(", ")} · ${howLabel(x.how)}`) : howLabel(x.how)} />
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <div className="flex flex-col gap-5">
      <PlacePills label="Lieu" items={targets} current={here} href={(e) => viewHref(base, "ici-ailleurs", { a: e.slug })} />
      <p className="m-0 text-sm text-muted">
        {fr(`${here.name} : ${plural(here.byNews.size, "news")} ${scope}, dont ${plural(away.length, "news")} ${s(away.length, "décidée", "décidées")} ailleurs.`)}
      </p>
      <Part head="Décidé ailleurs" items={away} hint="L'acteur a son siège dans un autre lieu : l'effet arrive de l'extérieur." />
      <Part head="Décidé sur place" items={home} hint="Le siège de l'acteur est dans ce même lieu." />
      <Part head="Origine non précisée" items={unknown} hint="La news ne dit pas d'où vient l'acteur." />
      <Cover d={d} scope={scope} what="Lieux" />
    </div>
  );
}

// ───────────── 13. Territoires concernés : pays, régions et villes de la période ─────────────

export async function TerritoiresView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const { scope, params, base } = p;
  const all = placesOf(d);
  const focus = all.find((e) => e.slug === params.a);
  if (focus) return <PlaceDetail e={focus} d={d} scope={scope} base={base} back="territoires" />;
  if (!all.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Aucun lieu relevé ${scope} dans les news déjà triées.`)}</Empty>
        <Cover d={d} scope={scope} what="Lieux" />
      </div>
    );
  const max = all[0].byNews.size;
  const withPlace = d.rows.filter((r) => (d.byId.get(r.id)?.places.length ?? 0) > 0).length;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">{fr(`${plural(all.length, "lieu")} ${s(all.length, "cité", "cités")} dans ${plural(withPlace, "news")} ${scope}. Choisis-en un pour ses news.`)}</p>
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
                      <span className="text-xs tabular-nums text-muted">{plural(e.byNews.size, "news")}</span>
                    </span>
                    <span className="h-2 rounded-full bg-line" aria-hidden="true">
                      <span className="block h-2 rounded-full bg-accent" style={{ width: `${Math.max(3, (100 * e.byNews.size) / max)}%` }} />
                    </span>
                    <span className="text-xs text-subtle">{howText(e)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <Cover d={d} scope={scope} what="Lieux" />
    </div>
  );
}

// ───────────── 14. Atlas du calcul : où se construit la puissance de calcul ─────────────

const COMPUTE =
  /data ?cent|centres? de donn|datacenter|\bgpu|puces?\b|semi-?conduct|supercalcul|calcul|\btpu|nvidia|tsmc|fonderie|gigawatt|m[ée]gawatt|\d ?[gm]w\b|[ée]nergie|[ée]lectricit|nucl[ée]aire|serveurs?\b|\bhpc\b|exaflop|stargate|colossus|refroidiss|hynix|hbm|wafer|lithograph|asml/i;
export async function AtlasCalculView(p: ViewProps) {
  const { d, early } = await load(p);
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
          {fr(`${plural(news.length, "news")} sur le calcul ${scope} (centres de données, puces, énergie), situées dans ${plural(places.length, "lieu")}.`)}
        </p>
      ) : (
        <Empty>{fr(`Aucune news sur les centres de données, les puces ou l'énergie ${scope} parmi celles déjà triées.`)}</Empty>
      )}
      {places.length > 0 && (
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
          {places.slice(0, 30).map((e) => (
            <li key={e.key} className={card}>
              <p className="m-0 flex items-baseline justify-between gap-2">
                <span className="font-semibold text-fg">{e.name}</span>
                <span className="text-xs text-subtle">
                  {e.kind ? ONE[e.kind] : "lieu"} · {plural(e.byNews.size, "news")}
                </span>
              </p>
              <ul className="m-0 mt-1 flex list-none flex-col p-0">
                {[...e.byNews.values()].sort((a, b) => byImportance(a.r, b.r)).slice(0, 5).map((m) => (
                  <NewsLine key={m.r.id} r={m.r} base={base} note={howLabel(m.how)} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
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
        </section>
      )}
      <Note>{fr("News sur le calcul repérées par leur titre (centre de données, GPU, puces, TSMC, énergie, gigawatts...) ; lieux notés par l'IA.")}</Note>
      <Cover d={d} scope={scope} what="Lieux" />
    </div>
  );
}

// ───────────── 15. Pays sans relais : des pays dans l'actu, sans rédaction de chez eux ─────────────

/** Nom de pays (français ou anglais) vers son code ISO, à partir des noms connus du navigateur */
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
  const alias: [string, string][] = [
    ["usa", "US"], ["etats unis", "US"], ["etats unis d amerique", "US"], ["amerique", "US"], ["royaume uni", "GB"], ["uk", "GB"], ["grande bretagne", "GB"], ["angleterre", "GB"],
    ["union europeenne", "EU"], ["ue", "EU"], ["europe", "EU"], ["hong kong", "HK"], ["macao", "MO"], ["coree", "KR"], ["chine continentale", "CN"], ["taiwan", "TW"], ["emirats arabes unis", "AE"], ["eau", "AE"],
  ];
  for (const [k, c] of alias) m.set(k, c);
  return m;
})();

export async function PaysSansRelaisView(p: ViewProps) {
  const { d, early } = await load(p);
  if (early) return early;
  const { supabase, scope, base } = p;
  const pubs = await fetchPaged<{ key: string; country: string | null }>((from, to) => supabase.from("publishers").select("key, country").order("key").range(from, to));
  if (pubs.error) return <Failed />;
  const editors = new Map<string, number>();
  for (const x of pubs.data) if (x.country) editors.set(x.country, (editors.get(x.country) ?? 0) + 1);
  const countries = placesOf(d, (x) => x.kind === "pays" || (x.kind === "region" && CODES.get(x.key) === "EU"));
  const coded = countries.map((e) => ({ e, code: CODES.get(e.key) ?? null }));
  const without = coded.filter((x) => !x.code || !editors.has(x.code));
  const withR = coded.filter((x) => x.code && editors.has(x.code));
  if (!coded.length)
    return (
      <div className="flex flex-col gap-3">
        <Empty>{fr(`Aucun pays cité ${scope} dans les news déjà triées.`)}</Empty>
        <Cover d={d} scope={scope} what="Lieux" />
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        {fr(`${plural(coded.length, "pays")} dans l'actu ${scope} ; ${plural(without.length, "pays")} sans aucune rédaction de chez lui parmi celles que Pulse connaît : on n'en a que le regard extérieur.`)}
      </p>
      {without.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {without.map(({ e, code }) => (
            <li key={e.key} className={card}>
              <p className="m-0 flex items-baseline justify-between gap-2">
                <span className="font-semibold text-fg">{code ? countryName(code) : e.name}</span>
                <span className="text-xs text-subtle">
                  {plural(e.byNews.size, "news")}
                  {code ? "" : " · pays non reconnu"}
                </span>
              </p>
              <ul className="m-0 mt-1 flex list-none flex-col p-0">
                {[...e.byNews.values()].sort((a, b) => byImportance(a.r, b.r)).slice(0, 6).map((m) => (
                  <NewsLine key={m.r.id} r={m.r} base={base} note={howLabel(m.how)} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{fr(`Chaque pays cité ${scope} a au moins une rédaction de chez lui parmi les sources.`)}</Empty>
      )}
      {withR.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="m-0 font-sans text-sm font-semibold text-fg">Avec relais</h3>
          <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {withR.map(({ e, code }) => (
              <span key={e.key}>
                {countryName(code)} <span className="text-xs text-subtle">{fr(`${plural(e.byNews.size, "news")} · ${plural(editors.get(code!) ?? 0, "rédaction")}`)}</span>
              </span>
            ))}
          </p>
        </section>
      )}
      <Note>{fr("Rédactions : celles dont Pulse connaît le pays (table des médias). Une rédaction absente de cette table ne compte pas, même si elle existe.")}</Note>
      <Cover d={d} scope={scope} what="Lieux" />
    </div>
  );
}
