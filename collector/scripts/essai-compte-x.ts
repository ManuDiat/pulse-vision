// Essai sans base de la lecture avec compte secondaire (X_COMPTE_1..3) sur quelques comptes.
// Lancement : X_COMPTE_1="auth_token;ct0" npx tsx scripts/essai-compte-x.ts huggingface ylecun
import { viaAccount, xAccountsReport } from "../lib/x";

for (const h of process.argv.slice(2)) {
  const r = await viaAccount(h);
  if (!Array.isArray(r)) {
    console.log(`@${h} : ${r ?? "rien"}`);
    continue;
  }
  const recent = r.filter((p) => Date.now() - new Date(p.posted_at).getTime() < 72 * 3600_000);
  console.log(`@${h} : ${r.length} posts, ${recent.length} de moins de 72 h, le plus récent ${r.map((p) => p.posted_at).sort().at(-1)?.slice(0, 16)}`);
}
console.log("Comptes :", JSON.stringify(xAccountsReport()));
