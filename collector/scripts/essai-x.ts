// Essai sans base : lit des comptes X avec le compte connecté (X_COMPTE_1) et affiche ce que la collecte en tirerait.
// Lancement : X_COMPTE_1="auth_token;ct0" npx tsx scripts/essai-x.ts OpenAI karpathy …   (--court : seulement le bilan)
import { fetchXPosts, xAccountsReport, xScore } from "../lib/x";

const args = process.argv.slice(2);
const short = args.includes("--court");
const list = args.filter((a) => a !== "--court");
const handles = list.length ? list : ["OpenAI", "karpathy", "ylecun", "huggingface", "AnthropicAI", "natolambert"];
const t0 = Date.now();
const tally = { ok: 0, echec: 0, sansRecent: 0, posts: 0, scores: 0, desordre: 0 };
const failed: string[] = [];
const stale: string[] = [];
for (const h of handles) {
  try {
    const { posts } = await fetchXPosts(h);
    tally.ok++;
    const recent = posts.filter((p) => Date.now() - new Date(p.posted_at).getTime() < 72 * 3600_000);
    // hors post épinglé (le premier), la page doit aller du plus récent au plus ancien
    if (posts.slice(1).some((p, i, a) => i && a[i - 1].posted_at < p.posted_at)) tally.desordre++;
    if (!recent.length) stale.push(h), tally.sansRecent++;
    tally.posts += recent.length;
    tally.scores += recent.filter((p) => xScore(p, null) > 0).length;
    if (short) continue;
    console.log(`\n@${h} : ${posts.length} posts, ${recent.length} de moins de 72 h, plus ancien ${posts.at(-1)?.posted_at.slice(0, 10)}`);
    for (const p of recent.slice(0, 4)) {
      console.log(`  ${p.posted_at.slice(0, 16)} vues=${p.views} likes=${p.likes} reposts=${p.reposts} score=${xScore(p, null)} liens=${p.links.length} | ${p.text.slice(0, 70).replace(/\n/g, " ")}`);
    }
  } catch (e) {
    tally.echec++;
    failed.push(`${h} (${e instanceof Error ? e.message.slice(0, 80) : e})`);
  }
}
console.log(`\nBilan sur ${handles.length} comptes en ${Math.round((Date.now() - t0) / 1000)} s :`, JSON.stringify(tally));
console.log("Compte :", JSON.stringify(xAccountsReport()));
console.log("Échecs :", failed.join(", ") || "aucun");
console.log("Sans post récent :", stale.join(", ") || "aucun");
