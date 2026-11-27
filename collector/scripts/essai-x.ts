// Essai sans base : lit des comptes X et affiche ce que la collecte en tirerait.
// Lancement : npx tsx scripts/essai-x.ts OpenAI karpathy …   (--court : seulement le bilan)
import { fetchXPosts, xScore } from "../lib/x";

const args = process.argv.slice(2);
const short = args.includes("--court");
const list = args.filter((a) => a !== "--court");
const handles = list.length ? list : ["OpenAI", "karpathy", "ylecun", "huggingface", "AnthropicAI", "natolambert"];
const t0 = Date.now();
const tally = { fx: 0, invite: 0, compte: 0, echec: 0, sansRecent: 0, posts: 0, scores: 0 };
const failed: string[] = [];
const stale: string[] = [];
for (const h of handles) {
  try {
    const posts = await fetchXPosts(h);
    const recent = posts.filter((p) => Date.now() - new Date(p.posted_at).getTime() < 72 * 3600_000);
    if (posts[0]) tally[posts[0].method]++;
    if (!recent.length) { tally.sansRecent++; stale.push(`${h}(${posts[0]?.method ?? "vide"})`); }
    tally.posts += recent.length;
    tally.scores += recent.filter((p) => xScore(p, null) > 0).length;
    if (short) continue;
    console.log(`\n@${h} : ${posts.length} posts (${posts[0]?.method ?? "vide"}), ${recent.length} de moins de 72 h`);
    for (const p of recent.slice(0, 4)) {
      console.log(`  ${p.posted_at.slice(0, 16)} vues=${p.views} likes=${p.likes} reposts=${p.reposts} score=${xScore(p, null)} liens=${p.links.length} | ${p.text.slice(0, 70).replace(/\n/g, " ")}`);
    }
  } catch (e) {
    tally.echec++;
    failed.push(h);
    if (!short) console.log(`\n@${h} : ÉCHEC ${e instanceof Error ? e.message : e}`);
  }
}
console.log(`\nBilan sur ${handles.length} comptes en ${Math.round((Date.now() - t0) / 1000)} s :`, JSON.stringify(tally));
console.log("Échecs :", failed.join(", ") || "aucun");
console.log("Sans post récent :", stale.join(", ") || "aucun");
