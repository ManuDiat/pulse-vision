// Abonne doucement le compte X secondaire n°1 aux comptes donnés : 40 au plus par passage,
// un toutes les 20 à 40 s, vérification après chaque abonnement, arrêt au premier problème.
// Lancement : X_COMPTE_1="auth_token;ct0" npx tsx scripts/abonner-x.ts OpenAI karpathy …
import { xAccountFollow, xAccountView } from "../lib/x";

const MAX = Number(process.env.MAX_FOLLOWS ?? 40);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const following = async (h: string) => ((await xAccountView(h, 1)) as { following: boolean | null }).following === true;

let done = 0;
let already = 0;
for (const h of process.argv.slice(2)) {
  if (done >= MAX) break;
  try {
    if (await following(h)) {
      already++;
      continue;
    }
    await xAccountFollow(h, 1);
    await sleep(3000);
    if (!(await following(h))) {
      console.log(`ARRÊT : @${h} pas suivi après la demande (limite probable de X).`);
      break;
    }
    done++;
    console.log(`@${h} : suivi (${done}/${MAX})`);
    await sleep(20_000 + Math.random() * 20_000);
  } catch (e) {
    console.log(`ARRÊT sur @${h} : ${e instanceof Error ? e.message : e}`);
    break;
  }
}
console.log(`Bilan : ${done} nouveaux abonnements, ${already} déjà suivis.`);
