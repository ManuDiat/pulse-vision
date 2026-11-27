// Découpe un lot réservé en N parts pour la notation en parallèle (une IA par part).
// Chaque part garde les consignes communes (thèmes, exemples de goûts, corrections).
// Usage : npm run split -- [fichier_lot] [nombre_de_parts]
import { readFileSync, writeFileSync } from "node:fs";

const pendingFile = process.argv[2] ?? "ai-pending.json";
const parts = Math.max(1, Math.min(8, Number(process.argv[3] ?? 4)));

const data = JSON.parse(readFileSync(pendingFile, "utf8")) as { items: unknown[] } & Record<string, unknown>;
const n = Math.min(parts, Math.max(1, data.items.length));
for (let i = 0; i < n; i++) {
  const items = data.items.filter((_, k) => k % n === i);
  const out = pendingFile.replace(/\.json$/, `-part-${i + 1}.json`);
  writeFileSync(out, JSON.stringify({ ...data, items }, null, 2));
  console.log(`${out} : ${items.length} news → résultats attendus dans ai-results-${i + 1}.json`);
}
