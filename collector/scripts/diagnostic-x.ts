// Diagnostic des comptes X muets, lecture seule (rien n'est écrit, ni en base ni sur X).
// Lancement manuel : workflow « Diagnostic des comptes X » (onglet Actions), ou en local :
//   X_COMPTE_1="auth_token;ct0" X_COMPTE_1_NOM=pulsevisionX SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npx tsx scripts/diagnostic-x.ts [noms…]
// Sans nom en argument : les comptes X actifs sans post collecté depuis JOURS jours (6 par défaut), MAX au plus (70).
// Pour chacun : X le connaît-il encore (nom, identifiant), @pulsevisionX le suit-il, que montre sa page
// (dernier post original réel, réponses, reposts), le fil Abonnements l'a-t-il montré ; puis la cause probable.
import { appendFileSync } from "node:fs";
import { db } from "../lib/db";
import { xHomeAuthors, xHomeReport, xLoadHome, xProfileActivity, xReadsPaused } from "../lib/x";

const DAYS = Number(process.env.JOURS ?? 6);
const MAX = Number(process.env.MAX ?? 70);
const since = Date.now() - DAYS * 86_400_000;
const supabase = db();

type Src = { id: number; name: string; url: string; etag: string | null };
const { data: srcData, error: srcErr } = await supabase.from("sources").select("id, name, url, etag").eq("kind", "x").eq("active", true).order("id");
if (srcErr) throw new Error(`lecture des comptes X : ${srcErr.message}`);
const sources = (srcData ?? []) as Src[];

// Dernier post collecté par compte (30 jours), lu par pages
const lastOurs = new Map<number, string>();
for (let from = 0; ; from += 1000) {
  const { data, error } = await supabase
    .from("x_posts")
    .select("source_id, posted_at")
    .gt("posted_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order("posted_at", { ascending: false })
    .range(from, from + 999);
  if (error) throw new Error(`lecture des posts X : ${error.message}`);
  for (const r of data ?? []) if (!lastOurs.has(r.source_id)) lastOurs.set(r.source_id, r.posted_at);
  if (!data || data.length < 1000) break;
}

const args = process.argv.slice(2).map((h) => h.replace(/^@/, "").toLowerCase());
const targets = (args.length
  ? sources.filter((s) => args.includes(s.url.toLowerCase()))
  : sources.filter((s) => !lastOurs.has(s.id) || Date.parse(lastOurs.get(s.id)!) < since)
).slice(0, MAX);
console.log(`${targets.length} compte(s) à examiner (sans post collecté depuis ${DAYS} j) sur ${sources.length} comptes X actifs.`);

const followed = await xLoadHome().catch((e) => {
  console.log(`Fil Abonnements illisible : ${e instanceof Error ? e.message : e}`);
  return null;
});
console.log(`Fil Abonnements : ${JSON.stringify(xHomeReport())}`);

const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 16).replace("T", " ") : "—");
const rows: string[][] = [];
const byCause = new Map<string, string[]>();
for (const s of targets) {
  if (xReadsPaused()) {
    console.log(`Arrêt : compte X en pause (limite de X ?). ${rows.length} compte(s) examinés.`);
    break;
  }
  const h = s.url;
  const a = await xProfileActivity(h);
  const recentOrig = a.originaux.filter((o) => Date.parse(o.at) >= since);
  const lastOrig = a.originaux.map((o) => o.at).sort().at(-1) ?? null;
  const recentReplies = a.reponses.filter((d) => Date.parse(d) >= since).length;
  const recentReposts = a.reposts.filter((d) => Date.parse(d) >= since).length;
  const ours = lastOurs.get(s.id) ?? null;
  const inList = followed ? followed.has(h.toLowerCase()) : null;
  const seen = xHomeAuthors().get(h.toLowerCase());
  const missed = recentOrig.filter((o) => !ours || Date.parse(o.at) > Date.parse(ours));
  let cause: string;
  if (a.etat === "erreur") cause = `?   lecture impossible (${a.erreur})`;
  else if (a.etat === "absent") cause = "c   nom inconnu de X (renommé, suspendu ou supprimé) : retrouver le nouveau nom";
  else if (s.etag && /^\d+$/.test(s.etag) && a.id && a.id !== s.etag) cause = `c   le nom désigne un autre compte (id ${a.id}, gardé ${s.etag}) : renommé ?`;
  else if (a.etat === "protege") cause = "c   compte protégé : posts invisibles sans abonnement accepté";
  else if (missed.length && a.suivi === false) cause = `c   ${missed.length} post(s) manqué(s), @pulsevisionX ne le suit pas (et pas lu sur sa page ?)`;
  else if (missed.length && inList) cause = `d/c ${missed.length} post(s) manqué(s) : suivi, mais absent du fil Abonnements lu`;
  else if (missed.length && a.suivi && inList === false) cause = `d   ${missed.length} post(s) manqué(s) : suivi selon X mais absent de la liste d'abonnements lue`;
  else if (missed.length) cause = `d   ${missed.length} post(s) manqué(s) alors que la page les montre`;
  else if (!recentOrig.length && recentReplies + recentReposts > 0) cause = "b   seulement des réponses ou reposts (exclus volontairement)";
  else if (!recentOrig.length) cause = "a   peu actif : aucun post en " + DAYS + " j";
  else cause = "ok  posts récents déjà collectés";
  const key = cause.split(" ")[0];
  byCause.set(key, [...(byCause.get(key) ?? []), `@${h}`]);
  const row = [
    `@${h}`,
    cause,
    day(lastOrig),
    day(ours),
    `${recentOrig.length}/${recentReplies}/${recentReposts}`,
    a.suivi == null ? "?" : a.suivi ? "oui" : "non",
    inList == null ? "?" : inList ? "oui" : "non",
    seen ? `${seen.originaux}/${seen.reponses}/${seen.reposts}` : "rien",
  ];
  rows.push(row);
  console.log(row.join(" | "));
}

const head = ["compte", "cause probable", "dernier original réel (UTC)", "notre dernier post", `orig./rép./reposts ${DAYS} j`, "suivi (X)", "dans la liste lue", "vu au fil 24 h (o/r/rp)"];
console.log("\nBilan par cause :");
for (const [k, v] of byCause) console.log(`  ${k} : ${v.length} — ${v.join(", ")}`);

// Résumé lisible dans la page du passage (onglet Actions)
if (process.env.GITHUB_STEP_SUMMARY) {
  const md = [
    `## Diagnostic des comptes X muets (${DAYS} j)`,
    "",
    "Causes : a = peu actif · b = seulement réponses/reposts · c = abonnement ou nom (non suivi, renommé, suspendu, protégé) · d = bug de collecte · d/c = suivi mais absent du fil Abonnements",
    "",
    `Fil Abonnements : \`${JSON.stringify(xHomeReport())}\``,
    "",
    ...[...byCause].map(([k, v]) => `- **${k}** : ${v.length} — ${v.join(", ")}`),
    "",
    `| ${head.join(" | ")} |`,
    `|${head.map(() => "---").join("|")}|`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
}
