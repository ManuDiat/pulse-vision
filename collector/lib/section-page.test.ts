import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregatorOrigin, isSectionPage } from "./fetchers";

const src = [{ _: "politico.eu", $: { url: "https://www.politico.eu" } }];
const gn = (titre: string) => isSectionPage(aggregatorOrigin("https://news.google.com/rss/articles/x", titre, src));

test("Google News : pages de rubrique écartées", () => {
  assert.equal(gn("Artificial Intelligence – Page 49 - politico.eu"), true);
  assert.equal(gn("Drones – Page 55 - politico.eu"), true);
});

test("articles gardés", () => {
  assert.equal(gn("10 charts that explain Europe's 2026 — and what comes next - politico.eu"), false);
  assert.equal(gn("Google rewrites its search page 2 - politico.eu"), false);
  assert.equal(gn("RTX 5090 Review - Page 2 - politico.eu"), false);
  // Flux direct : jamais filtré
  assert.equal(isSectionPage(aggregatorOrigin("https://exemple.org/a", "Bilan – Page 2", null)), false);
});
