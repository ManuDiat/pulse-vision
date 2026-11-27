// Essai du texte complet sur de vrais flux, sans rien écrire en base.
// Usage : npx tsx scripts/essai-texte.ts flux1 flux2 …   (adresses de flux RSS/Atom)
// Pour chaque flux : le dernier article, d'où vient son texte (flux ou page) et sa longueur.
import Parser from "rss-parser";
import { safeFetch } from "../lib/http";
import { articleText, htmlToText } from "../lib/fulltext";

const parser = new Parser();

async function main() {
  const feeds = process.argv.slice(2);
  const rows: Record<string, string | number>[] = [];
  let total = 0;
  for (const feed of feeds) {
    const host = new URL(feed).hostname;
    try {
      const f = await parser.parseString((await safeFetch(feed)).text);
      const it = f.items.find((x) => x.link);
      if (!it?.link) {
        rows.push({ site: host, statut: "flux vide" });
        continue;
      }
      const html = ((it as Record<string, unknown>)["content:encoded"] as string | undefined) || it.content || null;
      const r = await articleText(it.link, html ? htmlToText(html) : null);
      if (r.status === "ok") total += r.text.length;
      rows.push({
        site: host,
        statut: r.status,
        source: r.status === "ok" ? r.source : "",
        caracteres: r.status === "ok" ? r.text.length : 0,
        debut: r.status === "ok" ? r.text.slice(0, 70).replace(/\s+/g, " ") : (r as { error?: string }).error?.slice(0, 70) ?? "",
      });
    } catch (e) {
      rows.push({ site: host, statut: "flux illisible", debut: (e instanceof Error ? e.message : String(e)).slice(0, 70) });
    }
  }
  console.table(rows);
  const ok = rows.filter((r) => r.statut === "ok").length;
  console.log(`${ok}/${rows.length} avec texte, ${Math.round(total / Math.max(ok, 1))} caractères en moyenne.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
