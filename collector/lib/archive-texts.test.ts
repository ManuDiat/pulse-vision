// Tests sans réseau : npx tsx --test lib/archive-texts.test.ts (dans collector)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { archiveTextDay, freePart, readTextFile, type Store, type TextRow } from "../archive-texts";
import { cleanText, storable } from "./fulltext";

const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
const row = (id: number, content: string): TextRow => ({ id, cluster_id: id, url: `https://ex.org/${id}`, title: `T${id}`, content, md5: md5(content) });
const DAY = "2026-12-01";

/** Fausse base (textes, enregistrements) et faux dépôt ; alter abîme le fichier relu */
function setup(rows: TextRow[], opts: { names?: string[]; alter?: (b: Buffer) => Buffer; failFirst?: boolean } = {}) {
  const commits: Record<string, unknown>[] = [];
  let failed = false;
  const supabase = {
    rpc: async (fn: string, a: Record<string, unknown>) => {
      if (fn === "article_texts_page") return { data: rows.filter((r) => r.id > (a.p_after as number)).slice(0, a.p_limit as number), error: null };
      if (opts.failFirst && !failed) {
        failed = true;
        return { data: null, error: { code: "57014", message: "délai" } };
      }
      commits.push(a);
      return { data: (a.p_items as unknown[]).length, error: null };
    },
  } as unknown as SupabaseClient;
  const files = new Map<string, Buffer>();
  const gh = {
    release: async () => ({ id: 1, tag_name: "mois-2026-12" }),
    assets: async () => (opts.names ?? []).map((name, id) => ({ id, name, size: 1, state: "uploaded" })),
    upload: async (_r: unknown, name: string, data: Buffer) => (files.set(name, data), { id: 9, name, size: data.length, state: "uploaded" }),
    download: async (a: { name: string }) => (opts.alter ?? ((b: Buffer) => b))(files.get(a.name)!),
  } as unknown as Store;
  return { supabase, gh, commits, files };
}

test("un jour : fichier relu, puis seuls ses textes sont vidés, page par page", async () => {
  const rows = Array.from({ length: 450 }, (_, i) => row(i + 1, `Texte ${i} é 東京 🚀`));
  const s = setup(rows);
  const r = await archiveTextDay(s.supabase, s.gh, { day: DAY, texts: 450, next_part: 1 });
  assert.equal(r.texts, 450);
  assert.equal(s.commits.length, 1);
  assert.deepEqual(s.commits[0].p_items, rows.map((x) => ({ id: x.id, md5: x.md5 })));
  assert.deepEqual(readTextFile(s.files.get("textes-2026-12-01.json.gz")!, DAY, 1).texts, rows);
});

test("fichier relu abîmé : rien n'est vidé", async () => {
  const s = setup([row(1, "abc")], { alter: (b) => Buffer.concat([b, Buffer.from([0])]) });
  await assert.rejects(archiveTextDay(s.supabase, s.gh, { day: DAY, texts: 1, next_part: 1 }), /relu différent/);
  assert.equal(s.commits.length, 0);
});

test("texte différent du md5 de la base : rien n'est envoyé ni vidé", async () => {
  const s = setup([{ ...row(1, "abc"), md5: md5("autre") }]);
  await assert.rejects(archiveTextDay(s.supabase, s.gh, { day: DAY, texts: 1, next_part: 1 }), /md5/);
  assert.equal(s.files.size + s.commits.length, 0);
});

test("délai à l'enregistrement : second essai avec le même fichier", async () => {
  const s = setup([row(1, "abc")], { failFirst: true });
  assert.equal((await archiveTextDay(s.supabase, s.gh, { day: DAY, texts: 1, next_part: 1 })).cleared, 1);
  assert.equal(s.files.size, 1);
});

test("partie libre au-dessus des fichiers déjà présents", () => {
  assert.equal(freePart(DAY, 1, []), 1);
  assert.equal(freePart(DAY, 1, ["textes-2026-12-01.json.gz", "textes-2026-12-01.p2.json.gz", "jour-2026-12-01.json.gz"]), 3);
});

test("texte accepté par la base : sans caractère nul ni moitié d'emoji", () => {
  assert.equal(cleanText("Bon\u0000jour\r\n\n\u0000\n\nmonde"), "Bonjour\n\nmonde");
  assert.equal(storable("a🚀", 2), "a");
  assert.equal(storable("a🚀", 3), "a🚀");
});
