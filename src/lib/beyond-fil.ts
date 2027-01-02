import "server-only";
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, describe, signalsOf, type Cluster } from "@/components/NewsCard";
import { readArticles } from "@/lib/article-read";
import { contexteOf, lectureOf, mainSourceOf, textesOf } from "@/lib/beyond-card";
import { SOURCE_MAX, SUJET_MAX, categorieOf, cut, dubai, score } from "@/lib/beyond-format";
import { lieuOf } from "@/lib/beyond-lieu";
import { toBubbles } from "@/lib/bubbles";
import type { Bubble } from "@/components/BubbleMap";
import { WEIGHT_MIN } from "@/lib/priority";
import { mostlyNonLatin, spaceFlags } from "@/lib/script";
import { BRIEFING_LIMITS, BUBBLES_MAX, CONFIRMED_EDITORS, GEMS_COUNT, chunks, inBriefing, pickTiers, rankInputs, rankWith, readEditors, tasteBonus, type LightRow, type RankInputs, type Ranked } from "@/lib/tiers";

/**
 * Les fichiers du Briefing, du Fil et de la carte à ronds pour Beyond 2D (accord d'Emmanuel, D-0219, 1/01/2027), au format 1
 * d'Atlas (briefing-et-fil.md). Le programme du PC les demande toutes les heures et les range dans beyond-2d\. Aucune IA.
 *
 * Le Fil est découpé en tranches de 6 h (heure de Dubaï), refaites en entier : de la tranche qui contient « il y a 24 h »
 * jusqu'à maintenant. Les textes longs sont dans un fichier par heure (details-<tranche>-1 à -6), renvoyé seulement si son
 * contenu a changé depuis ce que le PC dit avoir déjà.
 *
 * Un Briefing par durée (demande d'Emmanuel du 2/01/2027), calculé comme la page Briefing du site : DUREES.
 *
 * Pour ménager la base : une lecture légère de toutes les news, puis les textes seulement pour les heures nouvelles ou
 * modifiées. Le reste vient de la mémoire de Next.
 */
const H = 3600_000;
const TITRE_FIL_MAX = 300;
const EXTRAIT_MAX = 200;
/** Atlas demande 950 000 octets au plus par fichier */
export const FICHIER_2D_MAX = 900_000;
/** Vercel refuse une réponse de plus de 4,5 Mo : au-delà de ces parts, les extraits raccourcissent et les détails attendent la demande suivante */
const LISTES_MAX = 2_200_000;
const DETAILS_MAX = 1_500_000;
/** Les textes d'une heure récente sont relus à chaque passage ; ceux d'une heure plus ancienne, s'ils ont changé ou toutes les 6 h */
const RECENT_H = 6;
const EN_MEME_TEMPS = 4;
/** Briefings en heures. 6 h : seulement jusqu'à ce que Beyond 2D ne le lise plus */
const DUREES = [4, 6, 12, 24, 72, 168] as const;
/** Au-delà du Fil (24 à 30 h), les news bougent peu : lues toutes les 3 h et gardées. Le classement, lui, est refait à chaque passage */
const ANCIENNES_H = 3;

type Leger = LightRow & {
  kind: string | null;
  scored_at: string | null;
  first_seen_at: string;
  latest_at: string;
  source_count: number;
  x_count: number | null;
  x_views: number | null;
  x_only: boolean | null;
};
const LEGER_SELECT =
  "id, relevance, popularity, first_at, scope, consequence, verdict, category, dossier_id, press_reliability, kind, scored_at, first_seen_at, latest_at, source_count, x_count, x_views, x_only";

/** Les textes de la carte du site, plus les acteurs et les lieux relevés par la notation (pour le globe) */
const LOT_SELECT = `${CLUSTER_SELECT}, actors:ai_extra->actors, places:ai_extra->places`;
type ClusterLieu = Cluster & { actors: unknown; places: unknown };

/** Ce qui ne change qu'avec les textes de la news : gardé en mémoire d'un passage à l'autre */
type Textes = { titre: string; titre_fr?: string; extrait?: string; source: string; sources: number; confiance: string; /** [longitude, latitude], absent quand l'endroit n'est pas clair */ lieu?: [number, number] };
type Lot = { empreinte: string; octets: number; textes: [number, Textes][] };
type Details = Record<string, Record<string, unknown>>;

export type NewsFil = Textes & {
  id: string;
  genre: "presse" | "x";
  date: string;
  repere: string;
  categorie: string;
  sujet?: string;
  importance: "majeur" | "notable" | "mineur";
  pertinence?: number;
  popularite?: number;
  poids: number;
  nouveaute?: true;
  vues?: number;
  details: number;
};
export type Fichiers2D = {
  maj: string;
  /** La plus récente d'abord, comme dans sommaire.json */
  tranches: { nom: string; presse: number; x: number; details: number }[];
  /** Empreinte de chaque fichier de détails, même ceux qui ne sont pas renvoyés */
  empreintes: Record<string, string>;
  /** Fichiers de détails encore à demander (réponse trop grosse) */
  reste: number;
  fichiers: [nom: string, contenu: string][];
};

const octets = (s: string) => Buffer.byteLength(s);
const latin = (t: string) => (t && !mostlyNonLatin(t) ? t : "");
const empreinteDe = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Tranche de 6 h et numéro de l'heure dans la tranche (1 à 6), heure de Dubaï */
export function placeOf(ms: number): { tranche: string; lot: number } {
  const s = dubai(ms);
  const h = Number(s.slice(11, 13));
  return { tranche: `${s.slice(0, 10)}-${String(h - (h % 6)).padStart(2, "0")}`, lot: (h % 6) + 1 };
}
const nomDetails = (tranche: string, lot: number) => `details-${tranche}-${lot}.json`;

/** Fichier de détails ; trop gros, il perd Lecture puis Contexte des news les plus longues, jamais une news */
export function fichierDetails(tranche: string, details: Details, max = FICHIER_2D_MAX): string {
  const texte = (d: Details) => JSON.stringify({ format: 1, nom: tranche, news: d });
  let s = texte(details);
  const out: Details = { ...details };
  for (const champ of ["lecture", "contexte"]) {
    const parTaille = Object.keys(out).sort((a, b) => JSON.stringify(out[b][champ] ?? "").length - JSON.stringify(out[a][champ] ?? "").length);
    for (const id of parTaille) {
      if (octets(s) <= max) return s;
      out[id] = Object.fromEntries(Object.entries(out[id]).filter(([k]) => k !== champ));
      s = texte(out);
    }
  }
  return s;
}

/** Liste d'une tranche ; trop grosse, ses extraits sont raccourcis puis retirés (demande d'Atlas) */
export function fichierFil(nom: string, news: NewsFil[], max = FICHIER_2D_MAX): string {
  const texte = (n: NewsFil[]) => JSON.stringify({ format: 1, nom, news: n });
  let s = texte(news);
  for (const taille of [100, 0]) {
    if (octets(s) <= max) break;
    s = texte(news.map(({ extrait, ...n }) => ({ ...n, ...(extrait && taille && { extrait: cut(extrait, taille) }) }) as NewsFil));
  }
  return s;
}

/** Lit les textes de ces news et prépare leur part de la liste et leurs détails. Une lecture ratée lève une erreur : jamais gardée. */
async function lireLot(ids: number[], origin: string, now: number): Promise<{ textes: [number, Textes][]; details: Details }> {
  const supabase = db();
  const byId = new Map<number, ClusterLieu>();
  for (const part of chunks(ids, 120)) {
    const { data, error } = await supabase.from("clusters").select(LOT_SELECT).in("id", part);
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as unknown as ClusterLieu[]) byId.set(c.id, c);
  }
  const lisibles = [...byId.values()].filter((c) => !c.long_fr?.trim() && !c.lang && describe(c).readable).map((c) => c.id);
  const articles = await readArticles(supabase, lisibles);
  if (lisibles.some((id) => (articles.get(id)?.status ?? "error") === "error")) throw new Error("lecture des articles");
  const textes: [number, Textes][] = [];
  const details: Details = {};
  for (const id of ids) {
    const c = byId.get(id);
    const lu = c && textesDe(c, now);
    if (!lu) continue;
    const { d, t, resumes } = lu;
    const lecture = lectureOf(c, articles.get(id) ?? null);
    textes.push([id, t]);
    details[`pv-${id}`] = { ...resumes, adresse: `${origin}/vues?v=loupe&news=${id}`, ...(d.href && { source_adresse: d.href }), ...(t.lieu && { lieu: t.lieu }), contexte: contexteOf(c, d, now), ...(lecture && { lecture }) };
  }
  return { textes, details };
}

/** La part de la liste qui vient des textes ; null : news que le site ne montre pas non plus */
function textesDe(c: ClusterLieu, now: number): { d: ReturnType<typeof describe>; t: Textes; resumes: Record<string, unknown> } | null {
  const d = describe(c);
  // Source étrangère pas encore traduite : absente du site aussi, jamais le texte d'origine
  if (d.awaitingTranslation) return null;
  const x = !!c.x_only;
  // Post X : son texte (sa traduction s'il est en langue étrangère), sans le nom du compte déjà donné par la source
  const post = x ? (latin(spaceFlags(d.originalIsFrench || !c.lang ? (d.excerpt ?? "") : "")) || (d.title ?? "")).replace(/^@\w+ : /, "") : "";
  const titre = cut(spaceFlags(x ? post : (d.title ?? "")), TITRE_FIL_MAX);
  const source = cut((mainSourceOf(c, d) ?? "").replace(/^X · /, ""), SOURCE_MAX);
  if (!titre || mostlyNonLatin(titre) || !source) return null;
  const { titre_fr, ...resumes } = textesOf(c, d, TITRE_FIL_MAX);
  const extrait = latin(cut(spaceFlags(c.summary_fr || (x ? "" : d.excerpt) || ""), EXTRAIT_MAX)).replace(/\.…$/, "…");
  // Mêmes règles que news.jsonl (D-0172), sans IA
  const lieu = lieuOf([c.title_fr, titre], c.actors, c.places);
  return { d, resumes, t: { titre, ...(titre_fr && { titre_fr }), ...(extrait && { extrait }), source, sources: d.sources.length, confiance: signalsOf(c, d, now).stamp, ...(lieu && { lieu }) } };
}

/** Plusieurs tâches, quelques-unes à la fois : la base gratuite ne les reçoit pas toutes ensemble */
async function parPaquets<T>(xs: T[], faire: (x: T) => Promise<void>) {
  const file = [...xs];
  await Promise.all(Array.from({ length: EN_MEME_TEMPS }, async () => { for (let x = file.shift(); x; x = file.shift()) await faire(x); }));
}

/** News plus anciennes que le Fil : ce qu'il faut pour les classer, et les textes de celles qui sont affichées */
type Anciennes = {
  /** id, relevance, popularity, first_at (s), scope, consequence, verdict, category, dossier_id, press_reliability, editors, sujets suivis, goût */
  rows: [number, number | null, number, number, number | null, number | null, number | null, string | null, number | null, number | null, number, number[], number | null][];
  /** Articles de presse pas encore triés : leur date (s) */
  attente: number[];
  /** Meilleurs posts X de chaque durée longue */
  pepites: Leger[];
};
type TexteAncien = Textes & { repere: string };

/** Presse triée, entre ces deux instants : mêmes filtres que la page Briefing. Une lecture ratée lève une erreur : jamais gardée. */
async function lireAnciennes(debut: number, fin: number, now: number): Promise<Anciennes> {
  const supabase = db();
  const [de, a] = [debut, fin].map((t) => new Date(t).toISOString());
  const visibles = "verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)";
  const rows: Anciennes["rows"] = [];
  const sansEditors: number[] = [];
  for (let page = 1000, apres = 0; page === 1000; ) {
    const { data, error } = await supabase
      .from("clusters")
      .select("id, relevance, popularity, first_at, scope, consequence, verdict, category, dossier_id, press_reliability, kind, editors, cluster_topics(topic_id)")
      .gte("first_at", de)
      .lt("first_at", a)
      .gt("source_count", 0)
      .eq("x_only", false)
      .not("scored_at", "is", null)
      .or(visibles)
      .gt("id", apres)
      .order("id")
      .limit(1000);
    if (error) throw new Error(error.message);
    page = data.length;
    for (const r of data as unknown as (LightRow & { kind: string | null; editors: number | null; cluster_topics: { topic_id: number }[] | null })[]) {
      apres = r.id;
      if (!inBriefing({ kind: r.kind, scored_at: "oui" })) continue;
      if (r.editors == null) sansEditors.push(r.id);
      rows.push([r.id, r.relevance, r.popularity, Date.parse(r.first_at) / 1000, r.scope, r.consequence, r.verdict, r.category, r.dossier_id, r.press_reliability, r.editors ?? 0, (r.cluster_topics ?? []).map((t) => t.topic_id), null]);
    }
  }
  const editors = new Map<number, number>();
  for (const part of chunks(sansEditors)) {
    const error = await readEditors(supabase, part, editors);
    if (error) throw new Error(error.message);
  }
  const gouts = () => tasteBonus(supabase, rows.map((r) => r[0]));
  let { scores, embed } = await gouts();
  // Lecture ratée : un seul nouvel essai, pour ne pas garder 3 h un classement sans les goûts
  if (embed && rows.length && !scores.size) ({ scores, embed } = await gouts());
  for (const r of rows) {
    r[10] = editors.get(r[0]) ?? r[10];
    r[12] = scores.get(r[0]) ?? null;
  }
  const base = () => supabase.from("clusters").select(LEGER_SELECT).gt("source_count", 0).or(visibles).lt("first_at", a);
  const [attente, ...pepites] = await Promise.all([
    base().gte("first_at", de).eq("x_only", false).is("scored_at", null).limit(1000),
    ...DUREES.filter((h) => now - h * H < fin).map((h) =>
      base()
        .gte("first_at", new Date(now - h * H).toISOString())
        .eq("x_only", true)
        .not("scored_at", "is", null)
        .order("relevance", { ascending: false, nullsFirst: false })
        .order("popularity", { ascending: false })
        // Quelques-unes de plus : d'ici la prochaine lecture, les plus vieilles sortent de la période
        .limit(GEMS_COUNT * 3),
    ),
  ]);
  const rate = attente.error ?? pepites.find((p) => p.error)?.error;
  if (rate) throw new Error(rate.message);
  const posts = new Map(pepites.flatMap((p) => (p.data ?? []) as unknown as Leger[]).map((r) => [r.id, r]));
  return { rows, attente: ((attente.data ?? []) as unknown as Leger[]).map((r) => Date.parse(r.first_at) / 1000), pepites: [...posts.values()] };
}

async function lireTextesAnciens(ids: number[], now: number): Promise<[number, TexteAncien | null][]> {
  const out: [number, TexteAncien | null][] = [];
  for (const part of chunks(ids, 60)) {
    const { data, error } = await db().from("clusters").select(LOT_SELECT).in("id", part);
    if (error) throw new Error(error.message);
    const byId = new Map(((data ?? []) as unknown as ClusterLieu[]).map((c) => [c.id, c]));
    for (const id of part) {
      const c = byId.get(id);
      const lu = c && textesDe(c, now);
      out.push([id, lu ? { ...lu.t, repere: c.first_seen_at } : null]);
    }
  }
  return out;
}

/** Tout ce qui manque au Fil pour les Briefings de 3 et 7 jours */
async function lireLongues(light: Leger[], frais: RankInputs, { premiere, depuis, heure, now }: { premiere: string; depuis: number; heure: number; now: number }) {
  const supabase = db();
  // Même clé pendant 3 h (heure de Dubaï), et jamais d'une tranche à l'autre : aucun trou entre ces news et celles du Fil
  const garde = <T,>(nom: string, lire: () => Promise<T>) =>
    unstable_cache(lire, ["beyond-2d-anciennes-v1", nom, premiere, String(Math.floor((heure + 4) / ANCIENNES_H))], { revalidate: 24 * 3600 })();
  const debut = now - Math.max(...DUREES) * H;
  const [base, avis] = await Promise.all([
    garde("rangs", () => lireAnciennes(debut, depuis, now)),
    // Les avis d'Emmanuel comptent tout de suite, comme sur le site
    supabase.from("clusters").select("id, verdict").gte("first_at", new Date(debut).toISOString()).lt("first_at", new Date(depuis).toISOString()).not("verdict", "is", null).limit(1000),
  ]);
  if (avis.error) throw new Error(avis.error.message);
  const avisDe = new Map((avis.data as { id: number; verdict: number }[]).map((v) => [v.id, v.verdict]));
  const actuel = <T extends { id: number; verdict: number | null }>(r: T): T[] => {
    const verdict = avisDe.get(r.id) ?? null;
    return verdict === null || verdict === 1 ? [{ ...r, verdict }] : [];
  };
  // Une news redatée depuis la lecture est déjà dans le Fil
  const auFil = new Set(light.map((r) => r.id));
  const inputs: RankInputs = { editors: new Map(frais.editors), topicIds: new Map(frais.topicIds), taste: { ...frais.taste, scores: new Map(frais.taste.scores) } };
  const rows = base.rows.flatMap(([id, relevance, popularity, at, scope, consequence, verdict, category, dossier_id, press_reliability, editors, sujets, gout]): LightRow[] => {
    if (auFil.has(id)) return [];
    inputs.editors.set(id, editors);
    if (sujets.length) inputs.topicIds.set(id, sujets);
    if (gout != null) inputs.taste.scores.set(id, gout);
    return actuel({ id, relevance, popularity, first_at: new Date(at * 1000).toISOString(), scope, consequence, verdict, category, title_fr: null, dossier_id, press_reliability });
  });
  const pepites = base.pepites.filter((r) => !auFil.has(r.id)).flatMap(actuel);

  /** Lit les textes des news affichées et les noms des affaires qui manquent encore */
  const completer = async (ids: number[], bulles: string[], noms: Map<number, string>, ranger: (r: Leger, t: Textes, k: Ranked) => void) => {
    const lignes = new Map([...rows, ...pepites].map((r) => [r.id, r]));
    const voulues = [...new Set(ids)].filter((id) => lignes.has(id)).sort((a, b) => a - b);
    const affaires = [...new Set(bulles.filter((k) => k.startsWith("d")).map((k) => Number(k.slice(1))))].filter((d) => !noms.has(d));
    const [gardes, dossiers] = await Promise.all([
      garde("textes", () => lireTextesAnciens(voulues, now)),
      affaires.length ? supabase.from("dossiers").select("id, title_fr").in("id", affaires) : null,
    ]);
    // Un nom manquant n'empêche rien : le rond prend le titre de sa news principale
    for (const d of (dossiers?.data ?? []) as { id: number; title_fr: string }[]) noms.set(d.id, d.title_fr);
    const textes = new Map(gardes);
    // Entrées dans la liste depuis la lecture gardée : quelques-unes par passage
    for (const [id, t] of await lireTextesAnciens(voulues.filter((id) => !textes.has(id)), now)) textes.set(id, t);
    for (const k of rankWith(voulues.map((id) => lignes.get(id)!), inputs, 24)) {
      const t = textes.get(k.id);
      const post = { kind: null, scored_at: null, latest_at: "", source_count: 0, x_count: null, x_views: null, x_only: null, ...lignes.get(k.id)! };
      if (t) ranger({ ...post, first_seen_at: t.repere }, t, k);
    }
    return true;
  };
  return { rows, inputs, pepites, attente: base.attente.map((s) => s * 1000), completer };
}

/** connus : empreinte des fichiers de détails que le PC a déjà, par nom */
export async function getFichiers2D(origin: string, connus: Map<string, string>, now = Date.now()): Promise<Fichiers2D> {
  const supabase = db();
  // Depuis le début de la tranche qui contient « il y a 24 h » : une tranche n'est jamais réécrite à moitié
  const premiere = placeOf(now - 24 * H).tranche;
  const depuis = Date.parse(`${premiere.slice(0, 10)}T${premiere.slice(11)}:00:00+04:00`);
  // Page par page, à partir du dernier numéro lu : une news qui change pendant la lecture n'en fait pas sauter une autre
  const light: (Leger & { title_fr: null })[] = [];
  for (let page = 1000; page === 1000; ) {
    const { data, error } = await supabase
      .from("clusters")
      .select(LEGER_SELECT)
      .gte("first_at", new Date(depuis).toISOString())
      .gt("source_count", 0)
      .or("verdict.eq.1,and(verdict.is.null,ai_hidden.is.null)")
      .gt("id", light.at(-1)?.id ?? 0)
      .order("id")
      .limit(1000);
    if (error) throw new Error(error.message);
    page = data.length;
    light.push(...(data as unknown as Leger[]).map((r) => ({ ...r, title_fr: null })));
  }
  if (!light.length) throw new Error("aucune news");
  const dossierIds = [...new Set(light.flatMap((r) => (r.x_only || r.dossier_id == null ? [] : [r.dossier_id])))];
  const [classement, cats, ...dossiers] = await Promise.all([
    rankInputs(supabase, light.map((r) => r.id)),
    supabase.from("categories").select("slug, name").eq("active", true),
    ...chunks(dossierIds).map((part) => supabase.from("dossiers").select("id, title_fr").in("id", part)),
  ]);
  const rate = classement.error ?? cats.error ?? dossiers.find((r) => r.error)?.error;
  if (rate || !classement.inputs) throw new Error(rate?.message ?? "lecture du classement");
  const themes = new Map(((cats.data ?? []) as { slug: string; name: string }[]).map((c) => [c.slug, c.name]));
  const noms = new Map(dossiers.flatMap((r) => (r.data ?? []) as { id: number; title_fr: string }[]).map((x) => [x.id, x.title_fr]));
  const ranked = rankWith(light, classement.inputs, 24);

  // Un site qui date son article en avance ne doit pas donner une date future
  const dateDe = (r: Leger) => Math.min(Date.parse(r.first_at), now);
  type Groupe = { tranche: string; lot: number; rows: Leger[] };
  const groupes = new Map<string, Groupe>();
  for (const r of light) {
    const place = placeOf(dateDe(r));
    const nom = nomDetails(place.tranche, place.lot);
    (groupes.get(nom) ?? groupes.set(nom, { ...place, rows: [] }).get(nom)!).rows.push(r);
  }
  const heure = Math.floor(now / H);
  const lots = new Map<string, Lot>();
  const prets = new Map<string, string>();
  const preparer = async (tranche: string, ids: number[]) => {
    const { textes, details } = await lireLot(ids, origin, now);
    const contenu = fichierDetails(tranche, details);
    return { contenu, lot: { empreinte: empreinteDe(contenu), octets: octets(contenu), textes } satisfies Lot };
  };
  await parPaquets([...groupes], async ([nom, g]) => {
    const rows = [...g.rows].sort((a, b) => a.id - b.id);
    const ids = rows.map((r) => r.id);
    const age = (now - Date.parse(`${g.tranche.slice(0, 10)}T${g.tranche.slice(11)}:00:00+04:00`)) / H - (g.lot - 1);
    const fraicheur = age < RECENT_H ? heure : Math.floor((heure + g.lot) / 6);
    const signature = empreinteDe(JSON.stringify(rows.map((r) => [r.id, r.scored_at, r.latest_at, r.source_count, r.x_count])));
    const lire = unstable_cache(
      async () => {
        const { contenu, lot } = await preparer(g.tranche, ids);
        prets.set(nom, contenu);
        return lot;
      },
      ["beyond-2d-v3", origin, nom, signature, String(fraicheur)],
      { revalidate: 24 * 3600 },
    );
    lots.set(nom, await lire());
  });

  // Une heure sans news avant la dernière de sa tranche : un fichier vide, pour que les numéros se suivent
  const dernier = new Map<string, number>();
  for (const g of groupes.values()) dernier.set(g.tranche, Math.max(dernier.get(g.tranche) ?? 0, g.lot));
  for (const [tranche, max] of dernier)
    for (let lot = 1; lot < max; lot++) {
      const nom = nomDetails(tranche, lot);
      if (lots.has(nom)) continue;
      const contenu = fichierDetails(tranche, {});
      prets.set(nom, contenu);
      lots.set(nom, { empreinte: empreinteDe(contenu), octets: octets(contenu), textes: [] });
    }

  // Détails que le PC n'a pas dans cette version, les plus récents d'abord, au moins un par réponse
  const aEnvoyer: string[] = [];
  let reste = 0;
  let total = 0;
  for (const nom of [...lots.keys()].sort().reverse()) {
    const lot = lots.get(nom)!;
    if (connus.get(nom) === lot.empreinte) continue;
    if (reste || (aEnvoyer.length && total + lot.octets > DETAILS_MAX)) reste++;
    else {
      aEnvoyer.push(nom);
      total += lot.octets;
    }
  }
  // Mémoire sans le contenu (premier passage en plusieurs fois, PC resté éteint) : relu ici. La liste prend les mêmes textes,
  // et l'empreinte annoncée reste celle de la mémoire, sinon le fichier repartirait à chaque passage jusqu'à sa prochaine relecture
  await parPaquets(aEnvoyer.filter((nom) => !prets.has(nom)), async (nom) => {
    const g = groupes.get(nom)!;
    const { contenu, lot } = await preparer(g.tranche, g.rows.map((r) => r.id).sort((a, b) => a - b));
    prets.set(nom, contenu);
    lots.set(nom, { ...lot, empreinte: lots.get(nom)!.empreinte });
  });

  const textes = new Map([...lots.values()].flatMap((l) => l.textes));
  const classe = new Map(ranked.map((r) => [r.id, r]));
  const parId = new Map<number, NewsFil & { tranche: string }>();
  const ranger = (r: Leger, t: Textes, k: Ranked) => {
    const { tranche, lot } = placeOf(dateDe(r));
    const { titre, titre_fr, extrait, source, sources, confiance, lieu } = t;
    const sujet = cut((r.category && themes.get(r.category)) || "", SUJET_MAX);
    const notee = k.relevance != null;
    parId.set(r.id, {
      id: `pv-${r.id}`,
      genre: r.x_only ? "x" : "presse",
      titre,
      ...(titre_fr && { titre_fr }),
      ...(extrait && { extrait }),
      source,
      sources,
      date: dubai(dateDe(r)),
      repere: dubai(Date.parse(r.first_seen_at)),
      ...(lieu && { lieu }),
      categorie: categorieOf(r.category),
      ...(sujet && { sujet }),
      importance: k.m === "majeure" && k.editors >= CONFIRMED_EDITORS ? "majeur" : k.m === "mineure" ? "mineur" : "notable",
      ...(r.relevance != null && { pertinence: score(r.relevance) }),
      ...(r.popularity != null && { popularite: score(r.popularity) }),
      // Tri « Importantes » du site ; une news pas encore notée passe après les autres
      poids: notee ? Math.round(k.forMe * 10) / 10 : 0,
      // Règle du tri « Nouveautés » du Fil
      ...((notee || k.editors >= 3) && k.heft >= WEIGHT_MIN && { nouveaute: true as const }),
      confiance,
      ...(r.x_only && { vues: r.x_views ?? 0 }),
      details: lot,
      tranche,
    });
  };
  for (const r of light.sort((a, b) => dateDe(b) - dateDe(a) || b.id - a.id)) {
    const t = textes.get(r.id);
    if (t) ranger(r, t, classe.get(r.id)!);
  }

  const fichiers: [string, string][] = [];
  const listes = new Map<string, NewsFil[]>();
  const tranches: Fichiers2D["tranches"] = [];
  for (const nom of [...dernier.keys()].sort().reverse()) {
    const news = [...parId.values()].filter((n) => n.tranche === nom).map((n): NewsFil => { const { tranche, ...reste } = n; void tranche; return reste; });
    tranches.push({ nom, presse: news.filter((n) => n.genre === "presse").length, x: news.filter((n) => n.genre === "x").length, details: dernier.get(nom)! });
    listes.set(nom, news);
  }
  const poids = new Map([...listes].map(([nom, news]) => [nom, octets(fichierFil(nom, news))]));
  const tous = [...poids.values()].reduce((a, b) => a + b, 0);
  for (const [nom, news] of listes) fichiers.push([`fil-${nom}.json`, fichierFil(nom, news, tous > LISTES_MAX ? Math.floor((poids.get(nom)! * LISTES_MAX) / tous) : undefined)]);

  // Une panne ici retire seulement les Briefings de 3 et 7 jours ; le programme du PC note ceux qui manquent
  const sansLongues = (e: unknown) => {
    console.error("beyond anciennes", e instanceof Error ? e.message : e);
    return null;
  };
  const longues = await lireLongues(light, classement.inputs, { premiere, depuis, heure, now }).catch(sansLongues);
  const presse = light.filter((r) => !r.x_only);
  const tousPlans = DUREES.filter((h) => longues || h <= 24).map((heures) => {
    const long = heures > 24 ? longues : null;
    const dans = (r: { first_at: string }) => Date.parse(r.first_at) >= now - heures * H;
    const lignes = [...(long?.rows ?? []), ...presse.filter(inBriefing)].filter(dans);
    const rows = rankWith(lignes, long?.inputs ?? classement.inputs!, heures);
    const pepites = [...(long?.pepites ?? []), ...light.filter((r) => r.x_only && r.scored_at)]
      .filter(dans)
      .sort((a, b) => (b.relevance ?? -1) - (a.relevance ?? -1) || b.popularity - a.popularity)
      .slice(0, GEMS_COUNT)
      .map((r) => r.id);
    const attente = (long?.attente ?? []).filter((t) => t >= now - heures * H).length + presse.filter((r) => dans(r) && !r.scored_at).length;
    return { heures, rows, pepites, attente, t: pickTiers(rows, BRIEFING_LIMITS), bulles: toBubbles(rows, noms, heures === 168 ? BUBBLES_MAX.week : BUBBLES_MAX.short, String) };
  });
  const complet = longues && (await longues.completer(tousPlans.flatMap((p) => [...p.t.une, ...p.t.pourToi, ...p.t.notables, ...p.t.briefIds, ...p.pepites, ...p.bulles.flatMap((b) => b.items.map((i) => i.id))]), tousPlans.flatMap((p) => p.bulles.map((b) => b.key)), noms, ranger).catch(sansLongues));
  const plans = tousPlans.filter((p) => complet || p.heures <= 24);
  for (const { heures, rows, pepites, attente, t, bulles } of plans) {
    const zone = (cle: string, nom: string, ids: number[], total?: number) => ({ cle, nom, ...(total != null && { total }), news: ids.flatMap((id) => parId.get(id) ?? []) });
    const zones = [zone("une", "À la une", t.une), zone("pourtoi", "Pour toi", t.pourToi), zone("notables", "Notables", t.notables), zone("enbref", "En bref", t.briefIds, t.briefTotal), zone("pepites", "Pépites X", pepites)];
    // nombre et attente : « 14 news sur 4 h » et « 60 résumés en préparation » en haut du Briefing du site
    fichiers.push([`briefing-${heures}.json`, JSON.stringify({ format: 1, heures, maj: dubai(now), nombre: rows.length, attente, zones: zones.filter((z) => z.news.length), carte: carteOf(bulles, noms, themes, parId) })]);
  }

  for (const nom of aEnvoyer) fichiers.push([nom, prets.get(nom)!]);
  const empreintes = Object.fromEntries([...lots].map(([nom, lot]) => [nom, lot.empreinte]));
  return { maj: dubai(now), tranches, empreintes, reste, fichiers };
}

/** La carte à ronds du Briefing, du rond le plus important au moins important ; épisodes du plus récent au plus ancien */
function carteOf(bulles: Bubble[], noms: Map<number, string>, themes: Map<string, string>, parId: Map<number, NewsFil & { tranche: string }>) {
  return bulles.flatMap((b) => {
    // items : par importance, la news principale d'abord
    const episodes = b.items.flatMap((i) => {
      const n = parId.get(i.id);
      return n ? [{ id: n.id, medias: i.editors, tranche: n.tranche, date: n.date, titre: n.titre, ...(n.titre_fr && { titre_fr: n.titre_fr }), source: n.source, details: n.details }] : [];
    });
    if (!episodes.length) return [];
    const principal = episodes[0];
    const dossier = b.key.startsWith("d") ? Number(b.key.slice(1)) : null;
    const nom = dossier != null ? noms.get(dossier) : undefined;
    const sujet = b.category && themes.get(b.category);
    return [
      {
        cle: `${dossier != null ? "affaire" : "news"}-${b.key.slice(1)}`,
        titre: nom ?? principal.titre,
        ...(!nom && principal.titre_fr && { titre_fr: principal.titre_fr }),
        categorie: categorieOf(b.category),
        ...(sujet && { sujet }),
        medias: b.editors,
        ampleur: Math.round((b.weight / 6.5) * 100),
        majeure: b.magnitude === "majeure",
        principal: principal.id,
        episodes: episodes.map((e, i) => ({ ...e, rang: i + 1 })).sort((x, y) => y.date.localeCompare(x.date)),
      },
    ];
  });
}

/** Première ligne : l'en-tête ; puis une ligne par fichier, « nom<tabulation>contenu » (un JSON n'a ni saut de ligne ni tabulation) */
export const toLignes = ({ fichiers, ...tete }: Fichiers2D) =>
  [JSON.stringify({ format: 1, ...tete, nombre: fichiers.length }), ...fichiers.map(([nom, contenu]) => `${nom}\t${contenu}`)].join("\n") + "\n";
