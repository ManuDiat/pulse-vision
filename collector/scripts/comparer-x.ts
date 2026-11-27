// Diagnostic temporaire, lecture seule : nos méthodes de lecture ratent-elles des posts récents ?
// Référence : fil du compte connecté (UserTweets) + recherche « from:compte » triée par date (Latest).
import { _diag } from "../lib/x";
const { viaFx, readTimeline, gql, collectTweets, accounts } = _diag;
const acc = accounts[0];
const H = 72 * 3600_000;
const recent = (ps: { id: string; posted_at: string }[] | null | "absent") =>
  Array.isArray(ps) ? ps.filter((p) => Date.now() - new Date(p.posted_at).getTime() < H) : [];
const ordered = (ps: { posted_at: string }[]) => ps.every((p, i) => !i || ps[i - 1].posted_at >= p.posted_at);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function search(h: string) {
  const t = await gql<unknown>("SearchTimeline", { rawQuery: `from:${h} -filter:replies -filter:nativeretweets`, count: 40, querySource: "typed_query", product: "Latest" }, acc);
  const out: Parameters<typeof collectTweets>[1] = [];
  collectTweets(t, out);
  return out
    .filter((tw) => tw.rest_id && tw.legacy?.created_at && !tw.legacy.in_reply_to_status_id_str && !tw.legacy.retweeted_status_result)
    .map((tw) => ({ id: tw.rest_id!, posted_at: new Date(tw.legacy!.created_at!).toISOString() }));
}

const tot = { ref: 0, fx: 0, inv: 0, fxOk: 0, invOk: 0 };
for (const h of process.argv.slice(2)) {
  const fx = await viaFx(h); await sleep(1500);
  const inv = await readTimeline(h); await sleep(1500);
  let co: Awaited<ReturnType<typeof readTimeline>> = null, se: { id: string; posted_at: string }[] = [];
  try { co = await readTimeline(h, acc); } catch (e) { console.log(`@${h} compte : ${e}`); }
  await sleep(1500);
  try { se = await search(h); } catch (e) { console.log(`@${h} recherche : ${e}`); }
  await sleep(1500);
  const ref = new Map<string, string>();
  for (const p of [...recent(co), ...recent(se)]) ref.set(p.id, p.posted_at);
  const has = (ps: ReturnType<typeof recent>) => new Set(ps.map((p) => p.id));
  const fxS = has(recent(fx)), invS = has(recent(inv));
  const miss = (s: Set<string>) => [...ref.keys()].filter((id) => !s.has(id));
  const fxAll = Array.isArray(fx) ? fx : [], invAll = Array.isArray(inv) ? inv : [];
  console.log(
    `@${h} : réf ${ref.size} posts < 72 h (compte ${recent(co).length}, recherche ${se.filter((p) => ref.has(p.id)).length})` +
      ` | FxTwitter ${fx ? `${fxS.size} récents/${fxAll.length}, rate ${miss(fxS).length}, ordre ${ordered(fxAll) ? "chrono" : "MÉLANGÉ"}` : "muet"}` +
      ` | invité ${Array.isArray(inv) ? `${invS.size} récents/${invAll.length}, rate ${miss(invS).length}, ordre ${ordered(invAll) ? "chrono" : "MÉLANGÉ"}, plus ancien ${invAll.at(-1)?.posted_at.slice(0, 10)}` : inv}`,
  );
  tot.ref += ref.size; tot.fx += fx ? miss(fxS).length : ref.size; tot.inv += miss(invS).length;
  if (fx) tot.fxOk++; if (Array.isArray(inv)) tot.invOk++;
}
console.log(`TOTAL : ${tot.ref} posts de référence ; ratés FxTwitter ${tot.fx}, ratés invité ${tot.inv}`);
