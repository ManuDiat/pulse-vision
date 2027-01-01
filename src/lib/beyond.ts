import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/supabase";
import { CLUSTER_SELECT, DISCUSSION_KINDS, describe, type Cluster } from "@/components/NewsCard";
import { rankedWindow } from "@/lib/ranked-window";
import { isFrench } from "@/lib/lang";
import { mostlyNonLatin, spaceFlags } from "@/lib/script";
import { readArticles } from "@/lib/article-read";
import { contexteOf, lectureOf } from "@/lib/beyond-card";
import { lieuOf } from "@/lib/beyond-lieu";
import { BRIEFING_HOURS, BRIEFING_LIMITS, CONFIRMED_EDITORS, byPriority, inBriefing, pickTiers } from "@/lib/tiers";
import { AGE_MAX_MS, RESUME_FR_MAX, RESUME_MAX, SOURCE_MAX, SUJET_MAX, TITRE_MAX, allege, allegeFichier, categorieOf, cut, dubai, logosOf, score, withImages, withRangs, type BeyondFeed, type BeyondNews } from "@/lib/beyond-format";

/** Source principale de la carte, sauf si c'est une discussion (Hacker News) : alors le média de l'article, quand on l'a */
function mainSourceOf(c: Cluster, d: ReturnType<typeof describe>): string | null {
  const talk = new Set(c.articles.flatMap((a) => a.mentions).flatMap((m) => (m.sources && DISCUSSION_KINDS.has(m.sources.kind) ? [m.sources.name] : [])));
  if (!d.mainSource || !talk.has(d.mainSource)) return d.mainSource;
  return d.sources.find((s) => s.url === d.href && !talk.has(s.name))?.name ?? d.mainSource;
}

/**
 * Nombre de news au plus. Emmanuel en veut davantage que les 17 des étages (D-0174, 1/01/2027) : 100, complétées par
 * l'étage « En bref » (zone « enbref »), les plus prioritaires d'abord. Reste à 17 tant que Beyond 2D n'a pas sa liste
 * « En bref » (feu vert d'Atlas attendu) ; passer à 100 suffit, avec une nouvelle clé de mémoire.
 */
export const NEWS_MAX: number = 17;

/** Un calcul par tranche de 10 minutes (par serveur Vercel si plusieurs démarrent à la fois) : la base n'est lue que là */
export const BEYOND_CACHE_SECONDS = 600;

/**
 * Les cartes du Briefing (24 h, tous les thèmes) pour Beyond : À la une, Pour toi et Notables (17 au plus), puis En bref
 * jusqu'à NEWS_MAX, triées par date. Mêmes règles que la page : inBriefing et pickTiers sont partagés avec elle. Aucune IA.
 *
 * Importance : Beyond met en grand la plus récente des « majeur ». Seules les news d'À la une confirmées par au moins
 * 2 rédactions le sont (à défaut, la première d'À la une) ; les autres gardent leur badge du site, « notable » au plus.
 *
 * La tranche de temps fait partie de la clé de mémoire : une nouvelle tranche est calculée tout de suite. Sans elle,
 * la mémoire de Next servirait d'abord l'ancien résultat (celui de la veille après une nuit sans lecture).
 * Une lecture ratée ou vide lève une erreur et n'est jamais gardée.
 */
const feedCached = unstable_cache(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async (origin: string, slot: number): Promise<BeyondFeed> => {
    const win = await rankedWindow({ hours: BRIEFING_HOURS });
    if (!win) throw new Error("classement indisponible");
    const rows = win.rank(win.rows.filter(inBriefing));
    const ranked = new Map(rows.map((r) => [r.id, r]));
    const { une, pourToi, notables, briefIds } = pickTiers(rows, { ...BRIEFING_LIMITS, brief: Infinity });
    const etages = [...une, ...pourToi, ...notables];
    // Quelques-unes en réserve : une news sans titre lisible ou sans source est écartée plus bas
    // Rien tant que NEWS_MAX reste au total des étages : un jour calme ne doit pas laisser entrer la zone « enbref »
    const places = NEWS_MAX > BRIEFING_LIMITS.une + BRIEFING_LIMITS.pourToi + BRIEFING_LIMITS.notables ? Math.max(0, NEWS_MAX - etages.length) : 0;
    const enBref = places ? briefIds.sort((a, b) => byPriority(ranked.get(a)!, ranked.get(b)!)).slice(0, places + 20) : [];
    const ids = [...etages, ...enBref];
    const now = Date.now();
    if (!ids.length) throw new Error("aucune news");

    const supabase = db();
    const [full, cats, extra, suivis] = await Promise.all([
      supabase.from("clusters").select(CLUSTER_SELECT).in("id", ids),
      supabase.from("categories").select("slug, name").eq("active", true),
      supabase.from("clusters").select("id, actors:ai_extra->actors, places:ai_extra->places").in("id", ids),
      supabase.from("topics").select("id, slug"),
    ]);
    // Une lecture ratée des lieux enlève seulement les points du globe
    if (extra.error) console.error("beyond lieux", extra.error.message);
    // Une lecture ratée des suivis laisse les fonds ordinaires à la place des logos
    if (suivis.error) console.error("beyond suivis", suivis.error.message);
    const slugOf = new Map(((suivis.data ?? []) as { id: number; slug: string }[]).map((t) => [t.id, t.slug]));
    const extras = new Map(((extra.data ?? []) as { id: number; actors: unknown; places: unknown }[]).map((x) => [x.id, x]));
    const error = full.error ?? cats.error;
    if (error) throw new Error(error.message);
    const byId = new Map(((full.data ?? []) as unknown as Cluster[]).map((c) => [c.id, c]));
    const names = new Map(((cats.data ?? []) as { slug: string; name: string }[]).map((c) => [c.slug, c.name]));
    const majeur = new Set(une.filter((id) => ranked.get(id)!.editors >= CONFIRMED_EDITORS));

    const zoneOf = new Map<number, BeyondNews["zone"]>([
      ...une.map((id) => [id, "une"] as const),
      ...pourToi.map((id) => [id, "pourtoi"] as const),
      ...notables.map((id) => [id, "notables"] as const),
      ...enBref.map((id) => [id, "enbref"] as const),
    ]);

    // Lecture sans version longue : l'article déjà lu par la collecte, comme sur la carte (une lecture ratée enlève le bouton)
    const lisibles = [...byId.values()].filter((c) => !c.long_fr?.trim() && !c.lang && describe(c).readable).map((c) => c.id);
    const articles = await readArticles(supabase, lisibles);

    const logos = new Map<string, string[]>();
    const lues = ids.flatMap((id): Omit<BeyondNews, "rang">[] => {
      const c = byId.get(id);
      if (!c) return [];
      const d = describe(c);
      // Source étrangère pas encore traduite : absente du site aussi, jamais le texte d'origine
      if (d.awaitingTranslation) return [];
      // Même texte que la carte du site en mode Originale (choix d'Emmanuel, D-0070) : titre d'origine, anglais traduit
      // pour une langue étrangère ; extrait de la source, à défaut résumé français (voir shownText dans CarteSite)
      const titre = cut(spaceFlags(d.title ?? ""), TITRE_MAX);
      // Champs obligatoires chez Beyond : une news sans titre, sans source ou trop vieille ferait refuser toutes les autres
      const source = cut(mainSourceOf(c, d) ?? "", SOURCE_MAX);
      // Un site qui date son article en avance ne doit pas donner une date future
      const at = Math.min(Date.parse(c.published_at ?? c.first_seen_at), now);
      if (!titre || mostlyNonLatin(titre) || !source || !(now - at < AGE_MAX_MS)) return [];
      const texte = cut(spaceFlags((d.originalIsFrench ? c.summary_fr || d.excerpt : d.excerpt || c.summary_fr) ?? ""), RESUME_MAX);
      const resume = mostlyNonLatin(texte) ? "" : texte;
      // Résumé français sous un titre anglais, à signaler dans Beyond : pas de texte anglais (Google News répète le titre),
      // ou extrait pris dans un article français du même groupe
      const resumeEnFrancais = Boolean(resume) && !d.originalIsFrench && (!d.excerpt || isFrench(resume));
      // Choix Anglais | Français (D-0168), comme canSwitch dans CarteSite : ce que la carte montre en français
      const bascule = !d.originalIsFrench && Boolean(c.title_fr || c.summary_fr);
      const titreFr = bascule ? cut(spaceFlags(c.title_fr || d.title), TITRE_MAX) : "";
      const resumeFr = bascule ? cut(spaceFlags(c.summary_fr || d.excerpt || ""), RESUME_FR_MAX) : "";
      const sujet = cut((c.category && names.get(c.category)) || "", SUJET_MAX);
      const lecture = lectureOf(c, articles.get(id) ?? null);
      const lieu = lieuOf([c.title_fr, titre], extras.get(id)?.actors, extras.get(id)?.places);
      logos.set(`pv-${id}`, logosOf([titre, c.title_fr], ranked.get(id)!.topicIds.flatMap((t) => slugOf.get(t) ?? [])));
      return [
        {
          id: `pv-${id}`,
          titre,
          ...(resume && { resume, ...(resumeEnFrancais && { resume_langue: "fr" as const }) }),
          ...(titreFr && !mostlyNonLatin(titreFr) && { titre_fr: titreFr, ...(resumeFr && !mostlyNonLatin(resumeFr) && { resume_fr: resumeFr }) }),
          categorie: categorieOf(c.category),
          ...(sujet && { sujet }),
          importance: majeur.has(id) ? "majeur" : ranked.get(id)!.m === "mineure" ? "mineur" : "notable",
          source,
          sources: d.sources.length,
          popularite: score(c.popularity),
          pertinence: score(c.relevance),
          zone: zoneOf.get(id)!,
          date: dubai(at),
          ...(lieu && { lieu }),
          adresse: `${origin}/vues?v=loupe&news=${id}`,
          ...(d.href && { source_adresse: d.href }),
          contexte: contexteOf(c, d, now),
          ...(lecture && { lecture }),
        },
      ];
    });
    // ids est dans l'ordre des étages : ce qui dépasse est la fin d'« En bref »
    const kept = lues.slice(0, Math.max(NEWS_MAX, lues.filter((n) => n.zone !== "enbref").length));
    // Levée ici, avant la mise en mémoire : un résultat vide n'est pas gardé, la lecture suivante réessaie
    if (!kept.length) throw new Error("aucune news");
    // Aucune majeure confirmée parmi les news envoyées : la première d'À la une encore présente
    if (!kept.some((n) => n.importance === "majeur")) {
      const first = kept.find((n) => n.zone === "une");
      if (first) first.importance = "majeur";
    }
    // Rangs comptés après le filtrage (sans trou), puis de la plus récente à la plus ancienne
    const news = withRangs(kept);
    news.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    return { maj: dubai(now), news: allegeFichier(withImages(news, logos).map(allege)) };
  },
  ["beyond-v8"],
  { revalidate: BEYOND_CACHE_SECONDS, tags: ["memoire-courte"] },
);

/** Calcul en cours : des lectures simultanées sur le même serveur attendent le même résultat au lieu d'en lancer un chacune */
let pending: { key: string; feed: Promise<BeyondFeed> } | null = null;

export function getBeyondFeed(origin: string, now = Date.now()): Promise<BeyondFeed> {
  const slot = Math.floor(now / (BEYOND_CACHE_SECONDS * 1000));
  const key = `${origin} ${slot}`;
  if (pending?.key === key) return pending.feed;
  const mine = { key, feed: feedCached(origin, slot) };
  pending = mine;
  const clear = () => {
    if (pending === mine) pending = null;
  };
  mine.feed.then(clear, clear);
  return mine.feed;
}
