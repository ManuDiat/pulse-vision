// Essai temporaire (branche de travail, jamais à fusionner) : flux directs candidats pour remplacer
// les sources « via Google News », avec le client de la collecte (même User-Agent, mêmes limites).
// Pour chaque flux : statut, nombre d'items, longueur de l'extrait, et texte lisible ou non sur la page
// du premier article. Aucun accès à la base. 3 passages espacés pour repérer les refus intermittents.
import { readFileSync, writeFileSync } from "node:fs";
import Parser from "rss-parser";
import { safeFetch } from "../lib/http";
import { articleText, htmlToText } from "../lib/fulltext";
import { stripHtml } from "../lib/text";

const parser = new Parser();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function one(name: string, url: string, pass: number): Promise<string> {
  try {
    const res = await safeFetch(url, { headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" } });
    if (res.status >= 400) return [pass, name, url, `http ${res.status}`, "", "", "", ""].join("\t");
    const f = await parser.parseString(res.text);
    const items = f.items.filter((i) => i.link && i.title);
    const ex = items.map((i) => (stripHtml(i.contentSnippet || i.summary || i.content, 5000) ?? "").length);
    const avg = ex.length ? Math.round(ex.reduce((a, b) => a + b, 0) / ex.length) : 0;
    let page = "";
    if (pass === 1 && items[0]?.link) {
      const html = ((items[0] as Record<string, unknown>)["content:encoded"] as string | undefined) || items[0].content || null;
      const t = await articleText(items[0].link, html ? htmlToText(html) : null);
      page = t.status === "ok" ? `${t.source} ${t.text.length}` : `${t.status} ${"error" in t ? t.error ?? "" : ""}`;
    }
    const newest = items.map((i) => i.isoDate ?? "").sort().pop() ?? "";
    return [pass, name, url, "ok", items.length, avg, newest.slice(0, 16), page.slice(0, 120)].join("\t");
  } catch (e) {
    return [pass, name, url, "erreur", "", "", "", (e instanceof Error ? e.message : String(e)).slice(0, 120)].join("\t");
  }
}

async function main() {
  const feeds = readFileSync("../outils/essai-flux/flux.tsv", "utf8").trim().split("\n").map((l) => l.split("\t"));
  const rows = ["passage\tsource\turl\tstatut\titems\textrait_moyen\tplus_recent\ttexte_page"];
  for (let pass = 1; pass <= 3; pass++) {
    if (pass > 1) await sleep(120_000);
    for (const [name, url] of feeds) {
      const row = await one(name, url, pass);
      rows.push(row);
      console.log(row);
    }
  }
  writeFileSync("../outils/essai-flux/resultat.tsv", rows.join("\n") + "\n");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
