// Teste l'ajout guidé des Réglages sans la base : reconnaît chaque lien et cherche son flux.
// Usage (depuis la racine du repo) : npx tsx --conditions=react-server scripts/tester-ajout-source.mts www.latent.space @karpathy
import { discoverFeeds, recognize, suggest } from "../src/lib/feed";

const CATS = ["llm", "recherche", "robotique", "outils", "business", "regulation"];
for (const input of process.argv.slice(2)) {
  const t0 = Date.now();
  const known = recognize(input);
  if (known) {
    console.log(`${input} -> ${known.kind} « ${known.url} » (${known.name})`);
    continue;
  }
  const url = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  const { feeds, reason } = await discoverFeeds(url);
  const ms = Date.now() - t0;
  if (!feeds.length) {
    console.log(`${input} -> AUCUN FLUX (${ms} ms) : ${reason}`);
    continue;
  }
  const f = feeds[0];
  const s = suggest([f.preview.title, ...f.preview.items], "rss", CATS);
  console.log(`${input} -> ${feeds.length} flux (${ms} ms) : ${feeds.map((x) => x.url).join(" | ")}`);
  console.log(`   titre « ${f.preview.title} » ; derniers : ${f.preview.items.join(" / ")}`);
  console.log(`   proposé : catégorie ${s.category ?? "aucune"}, fiabilité ${s.reliability}, filtre IA ${s.aiFilter ? "oui" : "non"}`);
}
