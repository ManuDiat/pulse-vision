// Contrôles partagés des champs IA pour les vues (paquets 1a, 1b, 1c et analyse des dossiers),
// alignés sur la migration 0040 (_check_ai_extra, _check_dossier_analysis). Voir docs/tache-notation.md.

export const isNull = (v: unknown) => v === undefined || v === null;
/** Nombre de caractères comme length() de Postgres : points de code, pas unités UTF-16 (un emoji compte pour un) */
export const chars = (s: string) => {
  let n = 0;
  for (const _ of s) n++;
  return n;
};
/** Texte d'au plus max caractères, avec au moins un caractère non blanc */
export const str = (v: unknown, max: number) => typeof v === "string" && chars(v) <= max && /\S/.test(v);
export const optStr = (v: unknown, max: number) => isNull(v) || str(v, max);
export const oneOf = (v: unknown, vals: string[]) => typeof v === "string" && vals.includes(v);
export const optOneOf = (v: unknown, vals: string[]) => isNull(v) || oneOf(v, vals);
export const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
export const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Objet dont toutes les clés sont dans la liste */
export const objKeys = (v: unknown, keys: string[]): v is Record<string, unknown> => obj(v) && Object.keys(v).every((k) => keys.includes(k));
/** Tableau d'au plus max éléments, ou null */
export const arr = (v: unknown, max: number) => isNull(v) || (Array.isArray(v) && v.length <= max);
export const items = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Date réelle du calendrier : AAAA-MM-JJ, ou aussi AAAA-MM si month (années 1900 à 2100) */
export function date(v: unknown, month: boolean): boolean {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v);
  if (!m || (!m[3] && !month)) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12) return false;
  if (!m[3]) return true;
  const d = Number(m[3]);
  return d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/** Délai borné pour un appel à la base : au-delà, une erreur « délai dépassé » */
export function withTimeout<T>(p: PromiseLike<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} : délai dépassé (${Math.round(ms / 1000)} s)`)), ms);
  });
  return Promise.race([Promise.resolve(p), timeout]).finally(() => clearTimeout(timer));
}

/** Champs des paquets 1a, 1b, 1c (docs/tache-notation.md, étape 2), enregistrés à part dans clusters.ai_extra */
export const EXTRA_KEYS = ["actors", "places", "deadlines", "status", "tone", "certainty", "compass", "doc_lang", "money", "product"] as const;
export const EXTRA_MAX_BYTES = 6000;

const amount = (v: unknown) => isNull(v) || (typeof v === "number" && Number.isFinite(v) && v >= 0);

/** Une règle par champ des paquets, comme la base ; le message dit la forme attendue. */
export const EXTRA_RULES: Record<(typeof EXTRA_KEYS)[number], [(v: unknown) => boolean, string]> = {
  actors: [
    (v) => arr(v, 5) && items(v).every((a) => objKeys(a, ["name", "type", "role"]) && str(a.name, 120) && optOneOf(a.type, ["org", "person"]) && optStr(a.role, 80)),
    "5 au plus, { name, type: org|person, role }",
  ],
  places: [
    (v) => arr(v, 3) && items(v).every((p) => objKeys(p, ["name", "kind", "how"]) && str(p.name, 120)
      && optOneOf(p.kind, ["pays", "ville", "region"]) && optOneOf(p.how, ["siege", "concerne", "marche"])),
    "3 au plus, { name, kind: pays|ville|region, how: siege|concerne|marche }",
  ],
  deadlines: [
    (v) => arr(v, 10) && items(v).every((d) => objKeys(d, ["date", "what"]) && date(d.date, true) && str(d.what, 120)),
    "10 au plus, { date: AAAA-MM-JJ ou AAAA-MM (date réelle), what }",
  ],
  status: [(v) => optOneOf(v, ["confirme", "rapporte", "rumeur"]), "confirme, rapporte, rumeur ou null"],
  tone: [(v) => isNull(v) || int(v, -2, 2), "entier de -2 à 2 ou null"],
  certainty: [(v) => isNull(v) || int(v, 0, 3), "entier de 0 à 3 ou null"],
  compass: [(v) => isNull(v) || (objKeys(v, ["ouvert", "prudence"]) && int(v.ouvert, -2, 2) && int(v.prudence, -2, 2)), "{ ouvert: -2..2, prudence: -2..2 } ou null"],
  doc_lang: [(v) => isNull(v) || (typeof v === "string" && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(v)), "code de langue (en, fr, ja, zh-TW…) ou null"],
  money: [
    (v) => isNull(v) || (objKeys(v, ["amount_usd", "paid", "nature", "valuation_usd", "investors"]) && amount(v.amount_usd) && amount(v.valuation_usd)
      && optOneOf(v.paid, ["promis", "verse"]) && optOneOf(v.nature, ["capital", "dette", "subvention", "contrat", "rachat"])
      && arr(v.investors, 20) && items(v.investors).every((i) => str(i, 120))),
    "{ amount_usd, paid: promis|verse, nature: capital|dette|subvention|contrat|rachat, valuation_usd, investors: [noms] } ou null",
  ],
  product: [
    (v) => isNull(v) || (objKeys(v, ["name", "channels", "retired", "price", "benchmarks"]) && str(v.name, 120)
      && arr(v.channels, 10) && items(v.channels).every((c) => str(c, 40)) && arr(v.retired, 10) && items(v.retired).every((r) => str(r, 120))
      && optStr(v.price, 120) && arr(v.benchmarks, 10)
      && items(v.benchmarks).every((b) => objKeys(b, ["name", "score"]) && str(b.name, 120) && ((typeof b.score === "number" && Number.isFinite(b.score)) || str(b.score, 40)))),
    "{ name, channels: [..], retired: [..], price: texte ou null, benchmarks: [{ name, score }] } ou null",
  ],
};

/** Écriture décimale d'un nombre comme la sortie de numeric, sans exposant (1e21 : un 1 suivi de 21 zéros) */
function numericText(n: number): string {
  const s = String(n);
  const m = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const digits = m[2] + (m[3] ?? "");
  const point = m[2].length + Number(m[4]);
  if (point <= 0) return `${m[1]}0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return m[1] + digits + "0".repeat(point - digits.length);
  return `${m[1]}${digits.slice(0, point)}.${digits.slice(point)}`;
}
/** Octets du texte jsonb d'une valeur déjà passée par JSON */
function jsonbText(v: unknown): number {
  if (v === null) return 4;
  if (typeof v === "boolean") return v ? 4 : 5;
  if (typeof v === "number") return numericText(v).length;
  // Chaîne : mêmes échappements que jsonb (\" \\ \n \u0001…), le reste en UTF-8 brut ; contenu jamais réécrit
  if (typeof v === "string") return Buffer.byteLength(JSON.stringify(v));
  if (Array.isArray(v)) return v.length ? 2 + v.reduce((s: number, x) => s + jsonbText(x), 0) + 2 * (v.length - 1) : 2;
  // Objet : « "clé": valeur », séparés par « , »
  const e = Object.entries(v as Record<string, unknown>);
  return e.length ? 2 + e.reduce((s, [k, x]) => s + Buffer.byteLength(JSON.stringify(k)) + 2 + jsonbText(x), 0) + 2 * (e.length - 1) : 2;
}
/**
 * Taille comptée comme la base : octet_length(valeur::jsonb::text), espace après « : » et « , », nombres sans exposant.
 * La valeur est d'abord normalisée comme à l'envoi (JSON.stringify : undefined retiré, NaN et Infinity changés en null).
 */
export const jsonbBytes = (v: unknown) => {
  const s = JSON.stringify(v);
  return s === undefined ? 0 : jsonbText(JSON.parse(s));
};
