// Diagnostic, lecture seule : le fil Abonnements donne-t-il les mêmes posts récents que la page de chaque compte ?
// Lancement : X_COMPTE_1="auth_token;ct0" X_COMPTE_1_NOM=pulsevisionX npx tsx scripts/comparer-x.ts OpenAI huggingface …
import { fetchXPosts, xFollowed, xProfilePosts } from "../lib/x";
const recent = (ps: { id: string; posted_at: string }[]) => ps.filter((p) => Date.now() - new Date(p.posted_at).getTime() < 20 * 3600_000);
let ref = 0, missed = 0, extra = 0;
for (const h of process.argv.slice(2)) {
  const { posts } = await fetchXPosts(h);
  const followed = (await xFollowed())?.has(h.toLowerCase());
  if (!followed) { console.log(`@${h} : pas suivi, lu page par page (${recent(posts).length} posts < 20 h)`); continue; }
  const prof = recent(await xProfilePosts(h));
  const homeIds = new Set(recent(posts).map((p) => p.id));
  const profIds = new Set(prof.map((p) => p.id));
  const miss = prof.filter((p) => !homeIds.has(p.id)).length;
  const plus = [...homeIds].filter((id) => !profIds.has(id)).length;
  ref += prof.length; missed += miss; extra += plus;
  console.log(`@${h} : suivi | page ${prof.length} posts < 20 h | fil Abonnements ${homeIds.size} | ratés ${miss} | en plus ${plus}`);
}
console.log(`TOTAL comptes suivis : ${ref} posts sur les pages, ${missed} ratés par le fil Abonnements, ${extra} en plus`);
