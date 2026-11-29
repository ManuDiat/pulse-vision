// Outils communs aux scripts de notation lancés en ligne de commande.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Entrées mal formées dans un fichier de résultats de l'IA : à corriger puis renvoyer (pas une panne). */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

/** Vrai si le module est le script lancé (npm run …), faux s'il est importé (par annexes.ts). */
export function isMain(moduleUrl: string): boolean {
  const entry = process.argv[1];
  return !!entry && pathToFileURL(resolve(entry)).href === moduleUrl;
}
