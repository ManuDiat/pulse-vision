// Outils communs aux scripts de notation lancés en ligne de commande.
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Entrées mal formées dans un fichier de résultats de l'IA : à corriger puis renvoyer (pas une panne).
 * done : éléments déjà enregistrés malgré tout (écriture partielle), pour le journal de consommation.
 */
export class InputError extends Error {
  constructor(message: string, readonly done?: number) {
    super(message);
    this.name = "InputError";
  }
}

/** La base a tout refusé parce que les données préparées ont changé entre-temps : l'étape est à repréparer. */
export class StaleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaleError";
  }
}

function canonical(path: string): string {
  let p = resolve(path);
  try {
    p = realpathSync(p);
  } catch {
    /* fichier introuvable : chemin résolu tel quel */
  }
  return process.platform === "win32" ? p.toLowerCase() : p;
}

/** Vrai si le module est le script lancé (npm run …), faux s'il est importé (par annexes.ts). */
export function isMain(moduleUrl: string): boolean {
  const entry = process.argv[1];
  return !!entry && canonical(entry) === canonical(fileURLToPath(moduleUrl));
}
