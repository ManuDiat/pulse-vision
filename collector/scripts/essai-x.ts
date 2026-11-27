// Essai sans base : lit quelques comptes X et affiche ce que la collecte en tirerait.
// Lancement : npx tsx scripts/essai-x.ts OpenAI karpathy …
import { fetchXPosts, xScore } from "../lib/x";

const handles = process.argv.slice(2).length ? process.argv.slice(2) : ["OpenAI", "karpathy", "ylecun", "huggingface", "AnthropicAI", "natolambert"];
for (const h of handles) {
  try {
    const posts = await fetchXPosts(h);
    const recent = posts.filter((p) => Date.now() - new Date(p.posted_at).getTime() < 72 * 3600_000);
    console.log(`\n@${h} : ${posts.length} posts (${posts[0]?.method}), ${recent.length} de moins de 72 h`);
    for (const p of recent.slice(0, 4)) {
      console.log(`  ${p.posted_at.slice(0, 16)} vues=${p.views} likes=${p.likes} reposts=${p.reposts} score=${xScore(p, null)} liens=${p.links.length} | ${p.text.slice(0, 70).replace(/\n/g, " ")}`);
    }
  } catch (e) {
    console.log(`\n@${h} : ÉCHEC ${e instanceof Error ? e.message : e}`);
  }
}
