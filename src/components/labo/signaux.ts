/**
 * Péremption et Confiance de la carte adaptative (pistes choisies par Emmanuel le 1/12/2026). Calculs purs, sans IA,
 * à partir de ce que le labo charge déjà : genre de la news, ampleur, date de la dernière reprise, domaines des articles.
 */

/* ---------- Péremption ---------- */

/** Durée de vie de base par genre (heures), comptée depuis la dernière reprise ; à régler à l'usage */
const LIFE_BY_KIND: Record<string, number> = { annonce: 48, etude: 72, tutoriel: 72, outil: 48, opinion: 24, autre: 24 };
const DEFAULT_LIFE = 24;
const MAG_FACTOR: Record<string, number> = { majeure: 1.5, notable: 1, mineure: 0.75 };

export type Life = { total: number; left: number; ratio: number; expired: boolean; kindLabel: string };

const KIND_LABEL: Record<string, string> = { annonce: "annonce", etude: "étude", tutoriel: "tutoriel", outil: "outil", opinion: "opinion", autre: "news" };

export function lifeOf(n: { kind: string | null; magnitude: string | null; firstAt: number; latestAt: number }, now: number): Life {
  const total = (LIFE_BY_KIND[n.kind ?? ""] ?? DEFAULT_LIFE) * (MAG_FACTOR[n.magnitude ?? ""] ?? 1);
  // Une nouvelle reprise relance le compteur
  const from = Math.max(n.firstAt, Number.isFinite(n.latestAt) ? n.latestAt : 0);
  const age = Math.max(0, (now - from) / 3600_000);
  const left = Math.max(0, total - age);
  return { total, left, ratio: left / total, expired: left <= 0, kindLabel: KIND_LABEL[n.kind ?? ""] ?? "news" };
}

export const lifeText = (l: Life) => (l.expired ? "sortie du fil" : l.left >= 48 ? `encore ${Math.round(l.left / 24)} j` : `encore ${Math.max(1, Math.round(l.left))} h`);

/* ---------- Confiance ---------- */

export type SourceClass = "officiel" | "presse" | "agregateur";

/** Sources directes : labos, entreprises, institutions, prépublications ; liste à compléter à l'usage */
const OFFICIAL =
  /(^|\.)(anthropic\.com|claude\.com|openai\.com|deepmind\.google|deepmind\.com|blog\.google|ai\.google|research\.google|ai\.meta\.com|about\.fb\.com|mistral\.ai|huggingface\.co|nvidia\.com|nvidianews\.nvidia\.com|microsoft\.com|x\.ai|apple\.com|aboutamazon\.com|amazon\.science|aws\.amazon\.com|deepseek\.com|qwenlm\.github\.io|alibabacloud\.com|cohere\.com|stability\.ai|perplexity\.ai|github\.blog|arxiv\.org|europa\.eu|whitehouse\.gov|nist\.gov|gouv\.fr|gov\.uk|samsung\.com|tsmc\.com|baidu\.com|tencent\.com|moonshot\.ai|z\.ai|minimaxi?\.com|ibm\.com|intel\.com|amd\.com|figure\.ai|tesla\.com)$/i;
const AGGREGATOR = /(^|\.)(news\.google\.com|techmeme\.com|news\.ycombinator\.com|reddit\.com|feedly\.com|flipboard\.com|msn\.com|yahoo\.com)$/i;

export const classOf = (host: string | null): SourceClass => (!host ? "presse" : OFFICIAL.test(host) ? "officiel" : AGGREGATOR.test(host) ? "agregateur" : "presse");

export type Trust = { stamp: "Officiel" | "Rapporté" | "Rumeur"; line: string; officiel: number; presse: number; agregateur: number; x: number };

export function trustOf(n: { articles: { host: string | null; source: string }[]; xCount: number }): Trust {
  const seen = new Set<string>();
  const counts = { officiel: 0, presse: 0, agregateur: 0 };
  for (const a of n.articles) {
    // Un média ne compte qu'une fois
    const key = a.host ?? a.source;
    if (seen.has(key)) continue;
    seen.add(key);
    counts[classOf(a.host)]++;
  }
  const x = n.xCount;
  const stamp = counts.officiel > 0 ? "Officiel" : counts.presse + counts.agregateur > 0 ? "Rapporté" : "Rumeur";
  const parts = [
    counts.officiel && `${counts.officiel} source${counts.officiel > 1 ? "s" : ""} directe${counts.officiel > 1 ? "s" : ""}`,
    counts.presse && `${counts.presse} média${counts.presse > 1 ? "s" : ""}`,
    counts.agregateur && `${counts.agregateur} agrégateur${counts.agregateur > 1 ? "s" : ""}`,
    x && `${x} post${x > 1 ? "s" : ""} X`,
  ].filter(Boolean);
  return { stamp, line: parts.join(", ") || "source inconnue", ...counts, x };
}
