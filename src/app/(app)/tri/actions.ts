"use server";
import { loadTriBatch, triHours } from "@/lib/tri";
import type { LaboNews } from "@/lib/labo";

/** Lot suivant du tri rapide, chargé pendant qu'Emmanuel trie */
export async function nextTriBatch(ids: number[], hours: number): Promise<LaboNews[]> {
  return loadTriBatch(ids, triHours(String(hours)));
}
