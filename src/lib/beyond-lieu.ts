/**
 * Le lieu d'une news sur le globe de Beyond 2D (demande d'Emmanuel, D-0172 ; règles : lieu-des-news.md, projet Atlas).
 * Sans IA : la notation a déjà relevé les lieux et les acteurs, des tables fixes donnent les coordonnées.
 * 1. l'endroit des faits (ville, sinon région précise) ; 2. la capitale pour une décision d'État ; 3. le siège de
 * l'entreprise dont parle la news. Au moindre doute, rien : une news mal placée trompe plus qu'une news sans lieu.
 * Un pays seul ne situe jamais une entreprise : Pékin serait faux pour une news de Hangzhou.
 */
import { ADJECTIFS, CAPITALES, REGIONS, SIEGES, VILLES, type Lieu } from "@/lib/beyond-lieux";

type Place = { name: string; kind: string | null; how: string | null };
type Actor = { name: string; /** Sans la parenthèse : « Rednote (Xiaohongshu) » */ court: string; type: string | null; role: string | null };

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

/** Le pays que ces mots désignent (« gouvernement canadien », « ministre de la Corée du Sud ») ; rien si deux pays */
function paysDit(mots: string): Lieu | null {
  // L'adjectif composé d'abord : « nord-coréen » n'est pas « coréen »
  let reste = ` ${mots}`;
  const trouves = new Map<string, Lieu>();
  const garde = (l: Lieu | undefined) => l && trouves.set(l[0], l);
  for (const [debut, pays] of Object.entries(ADJECTIFS)) {
    if (!reste.includes(` ${debut}`)) continue;
    garde(CAPITALES[pays]);
    reste = reste.replaceAll(` ${debut}`, " ");
  }
  for (const [nom, l] of capitales) if (nomme(reste, nom)) garde(l);
  return trouves.size === 1 ? [...trouves.values()][0] : null;
}

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const str = (v: unknown) => (typeof v === "string" ? v : null);
/** Points différents trouvés dans la table pour ces noms */
const pointsDe = (xs: { name: string }[], t: Map<string, Lieu>) => [...new Map(xs.map((x) => t.get(x.name)).filter((l) => !!l).map((l) => [l.join(), l] as const)).values()];
const nomme = (titre: string, nom: string) => ` ${titre} `.includes(` ${nom} `);

/** [longitude, latitude], ou null quand l'endroit n'est pas clair. titres : les titres de la news, toutes langues lisibles */
export function lieuOf(titres: (string | null | undefined)[], actorsRaw: unknown, placesRaw: unknown): [number, number] | null {
  const places = list(placesRaw).flatMap((p): Place[] => (str(p.name) ? [{ name: norm(str(p.name)!), kind: str(p.kind), how: str(p.how) }] : []));
  const actors = list(actorsRaw).flatMap((a): Actor[] => (str(a.name) ? [{ name: norm(str(a.name)!), court: norm(str(a.name)!.replace(/\s*\(.*$/, "")), type: str(a.type), role: norm(str(a.role) ?? "") }] : []));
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
    if (points.length !== 1 || !noms.every((p) => t.has(p.name))) return null;
    // Une ville ici et une région d'un autre pays là : pas clair non plus
    return pointsDe(ici.filter((p) => p.kind === "region"), regions).every((r) => r[0] === points[0][0]) ? points[0] : null;
  }
  const paysIci = ici.filter((p) => p.kind === "pays");
  const cites = pointsDe(paysIci, capitales);
  if (cites.length === 1 && CITES.has(cites[0][0]) && paysIci.every((p) => capitales.has(p.name))) return cites[0];

  const premier = actors[0];
  if (!premier) return null;
  // Décision d'État : c'est l'État qui agit, nommé en premier par la notation. Sa capitale, jamais celle du pays visé :
  // le pays vient de ses propres mots, sinon du sujet du titre (« La Chine lance… », « Corée du Sud : … »)
  if (premier.type === "org" ? ETAT.test(premier.name) || premier.role === "regulateur" : CHEF.test(premier.role ?? "")) {
    const sujets = places.filter((p) => p.kind === "pays" && p.how !== "marche" && new RegExp(`^(le |la |les |l )?${p.name}\\b`).test(titre));
    return sieges.get(premier.name) ?? paysDit(`${premier.name} ${premier.role ?? ""}`) ?? chefDuTitre(titre) ?? pointsDe(sujets, capitales)[0] ?? null;
  }

  // Siège de la seule organisation dont parle le titre
  const orgs = actors.filter((a) => a.type === "org");
  const auTitre = orgs.filter((a) => nomme(titre, a.name) || nomme(titre, a.court) || (PRODUITS[a.name] ?? []).some((x) => nomme(titre, x)));
  if (auTitre[0] !== premier || SECOND_ROLE.test(premier.role ?? "")) return null;
  const connus = auTitre.every((a) => sieges.has(a.name)) ? pointsDe(auTitre, sieges) : [];
  // À défaut de la table, la ville de siège relevée par la notation : sûre seulement si aucune autre organisation n'est citée
  const releves = places.filter((p) => p.kind === "ville" && p.how === "siege");
  const points = connus.length || orgs.length > 1 || !releves.every((p) => villes.has(p.name)) ? connus : pointsDe(releves, villes);
  if (points.length !== 1) return null;
  // La news touche un autre pays que celui du siège (service retiré en France, condamnation à l'étranger) : pas clair
  return places.every((p) => p.kind !== "pays" || p.how === "siege" || capitales.get(p.name)?.[0] === points[0][0]) ? points[0] : null;
}

/** « le président sud-coréen », « le gouvernement canadien » dans le titre */
function chefDuTitre(titre: string): Lieu | null {
  const m = titre.match(/\b(?:president|presidente|ministre|gouvernement|ministere|parlement|senat|regulateur)((?: \S+){1,2})/);
  return m && paysDit(m[1]);
}
