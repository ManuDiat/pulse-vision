/**
 * Le lieu d'une news sur le globe de Beyond 2D (demande d'Emmanuel, D-0172 ; règles : lieu-des-news.md, projet Atlas).
 * Sans IA : la notation a déjà relevé les lieux et les acteurs, des tables fixes donnent les coordonnées.
 * 1. l'endroit des faits (ville, sinon région précise) ; 2. la capitale pour une décision d'État ; 3. le siège de
 * l'entreprise dont parle la news. Au moindre doute, rien : une news mal placée trompe plus qu'une news sans lieu.
 * Un pays seul ne situe jamais une entreprise : Pékin serait faux pour une news de Hangzhou.
 */
import { CAPITALES, REGIONS, SIEGES, VILLES, type Lieu } from "@/lib/beyond-lieux";

type Place = { name: string; kind: string | null; how: string | null };
type Actor = { name: string; type: string | null; role: string | null };

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, " ").trim();
const table = (t: Record<string, Lieu>) => new Map(Object.entries(t).map(([k, v]) => [norm(k), v]));
const [villes, regions, capitales, sieges] = [VILLES, REGIONS, CAPITALES, SIEGES].map(table);
/** Cités-États : le pays est déjà un endroit précis */
const CITES = new Set(["SG", "MC", "VA"]);
/** Ensembles trop vastes pour un point ; ils n'empêchent pas un lieu plus précis */
const VAGUES = new Set(["europe", "union europeenne", "zone euro", "espace economique europeen", "asie", "asie pacifique", "asie du sud est", "asie centrale", "amerique du nord", "amerique latine", "afrique", "moyen orient", "indo pacifique", "emea", "monde", "golfe"]);

/** Produits dont le nom dit l'entreprise, quand le titre ne la nomme pas */
const PRODUITS: Record<string, string[]> = { openai: ["chatgpt", "codex"], anthropic: ["claude"], google: ["gemini"], "mistral ai": ["mistral"], "samsung electronics": ["samsung"] };
/** L'acteur n'est que cité, comparé, critiqué ou à la source : la news ne se passe pas chez lui */
const SECOND_ROLE = /\b(cite|citee|cites|compare|comparee|reference|concurrent|concurrente|critique|critiquee|visee|source|outil|plateforme|compatible|modele (utilise|teste|cite)|employeur|hebergeur|investisseur|partenaire|media)\b/;
const ETAT = /\b(gouvernement|ministere|congres|senat|parlement|assemblee nationale|maison blanche|departement (de|du|d)|regulateur|cour supreme|administration)\b/;
/** « président » seul : un chef d'État ; « président de Doosan » n'en est pas un */
const CHEF = /^(president|presidente)( de la republique)?$|^(vice )?premi(er|ere) ministre\b|^ministre\b/;

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const str = (v: unknown) => (typeof v === "string" ? v : null);
/** Points différents trouvés dans la table pour ces noms */
const pointsDe = (xs: { name: string }[], t: Map<string, Lieu>) => [...new Map(xs.map((x) => t.get(x.name)).filter((l) => !!l).map((l) => [l.join(), l] as const)).values()];
const nomme = (titre: string, nom: string) => ` ${titre} `.includes(` ${nom} `);

/** [longitude, latitude], ou null quand l'endroit n'est pas clair. titres : les titres de la news, toutes langues lisibles */
export function lieuOf(titres: (string | null | undefined)[], actorsRaw: unknown, placesRaw: unknown): [number, number] | null {
  const places = list(placesRaw).flatMap((p): Place[] => (str(p.name) ? [{ name: norm(str(p.name)!), kind: str(p.kind), how: str(p.how) }] : []));
  const actors = list(actorsRaw).flatMap((a): Actor[] => (str(a.name) ? [{ name: norm(str(a.name)!), type: str(a.type), role: norm(str(a.role) ?? "") }] : []));
  const l = trouve(titres.map((t) => norm(t ?? "")).join(" | "), actors, places);
  return l && [l[1], l[2]];
}

function trouve(titre: string, actors: Actor[], places: Place[]): Lieu | null {
  // Un marché visé n'est pas un endroit où ça se passe
  const ici = places.filter((p) => p.how === "concerne" && !VAGUES.has(p.name));
  // Endroit des faits. Plusieurs, ou un nom absent de la table : pas clair, et surtout pas le siège à la place
  for (const [kind, t] of [["ville", villes], ["region", regions]] as const) {
    const noms = ici.filter((p) => p.kind === kind);
    if (!noms.length) continue;
    const points = pointsDe(noms, t);
    return points.length === 1 && noms.every((p) => t.has(p.name)) ? points[0] : null;
  }
  const paysCites = places.filter((p) => p.kind === "pays" && p.how !== "marche");
  const pays = pointsDe(paysCites, capitales);
  const paysInconnu = paysCites.some((p) => !capitales.has(p.name));
  if (pays.length === 1 && !paysInconnu && CITES.has(pays[0][0])) return pays[0];

  const premier = actors[0];
  // Décision d'État : c'est l'État qui agit, nommé en premier par la notation
  if (premier && (premier.type === "org" ? ETAT.test(premier.name) || premier.role === "regulateur" : CHEF.test(premier.role ?? ""))) {
    const chez = sieges.get(premier.name);
    if (chez) return chez;
    return pays.length === 1 && !paysInconnu ? pays[0] : null;
  }

  // Siège relevé par la notation, sinon celui de la table, pour la seule organisation dont parle le titre
  const villesSiege = places.filter((p) => p.kind === "ville" && p.how === "siege");
  if (villesSiege.length) {
    const points = pointsDe(villesSiege, villes);
    return points.length === 1 && villesSiege.every((p) => villes.has(p.name)) ? points[0] : null;
  }
  const orgs = actors.filter((a) => a.type === "org");
  const auTitre = orgs.filter((a) => nomme(titre, a.name) || (PRODUITS[a.name] ?? []).some((x) => nomme(titre, x)));
  if (!auTitre.length || auTitre[0] !== premier || SECOND_ROLE.test(premier.role ?? "")) return null;
  const points = pointsDe(auTitre, sieges);
  if (points.length !== 1 || !auTitre.every((a) => sieges.has(a.name))) return null;
  // La news concerne d'autres pays que celui du siège (un service retiré en France, par exemple) : pas clair
  if (paysCites.length && !paysCites.some((p) => capitales.get(p.name)?.[0] === points[0][0])) return null;
  return points[0];
}
