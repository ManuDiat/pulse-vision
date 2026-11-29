/** Avis d'Emmanuel sur une vue (table view_ratings, migration 0044). Le plus récent fait foi. */
export type ViewRating = "utile" | "bof" | "retirer";
export type RatingEntry = { rating: ViewRating; note: string | null; at: string };
export const RATING_LABEL: Record<ViewRating, string> = { utile: "Utile", bof: "Bof", retirer: "À retirer" };
export const isRating = (v: unknown): v is ViewRating => v === "utile" || v === "bof" || v === "retirer";
