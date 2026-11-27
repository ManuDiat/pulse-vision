/** Raisons facultatives d'un « Pas pour moi ». Seule « gout » apprend les goûts à la notation. */
export const REASONS = [
  { key: "gout", label: "Pas mon goût" },
  { key: "hors_sujet", label: "Hors sujet (ni IA ni robotique)" },
  { key: "pub", label: "Pub ou bon plan" },
  { key: "doublon", label: "Doublon" },
  { key: "pas_nouveau", label: "Pas de nouveauté" },
] as const;
export type Reason = (typeof REASONS)[number]["key"];
export const isReason = (v: unknown): v is Reason => REASONS.some((r) => r.key === v);
