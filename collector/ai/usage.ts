// Suivi de consommation de la notation (voir docs/tache-notation.md, dernière étape).
// Lit le journal de la session Claude en cours (jetons réellement consommés à chaque échange, sous-agents
// compris) et le journal local des étapes (ai-usage-log.jsonl), puis enregistre un relevé du passage en base.
// N'utilise PAS la clé secrète : clé publique + jeton de notation (SCORER_TOKEN).
// Usage :
//   npm run usage -- record [label]     enregistre le passage (label « notation » par défaut)
//   npm run usage -- show [label]       affiche le relevé sans rien enregistrer
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { must, publicDb } from "../lib/db";
import { STEP_LOG } from "../lib/steplog";

/** Tarif public de l'API en $ par million de jetons : entrée, sortie, lecture du cache, écriture 5 min, écriture 1 h. */
const PRICES: Record<string, [number, number, number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2, 5, 8],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5, 4],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125, 0.2],
};

type Usage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
};
type Line = { type?: string; timestamp?: string; message?: { id?: string; model?: string; usage?: Usage } };

/** Tous les journaux .jsonl de la session : le principal et ceux des sous-agents. */
function transcripts(sessionId: string): string[] {
  const root = join(homedir(), ".claude", "projects");
  if (!existsSync(root)) return [];
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory() && depth < 4) walk(p, depth + 1);
      else if (name.endsWith(".jsonl") && (p.includes(sessionId))) found.push(p);
    }
  };
  walk(root, 0);
  return found;
}

function measure(label: string) {
  const sessionId = process.env.CLAUDE_CODE_SESSION_ID;
  if (!sessionId) throw new Error("CLAUDE_CODE_SESSION_ID absent : ce script doit tourner dans une session Claude Code.");
  // Le même échange peut apparaître sur plusieurs lignes (une par bloc) : une seule fois par id de message
  const byId = new Map<string, { model: string; usage: Usage }>();
  let first = "";
  for (const file of transcripts(sessionId)) {
    for (const raw of readFileSync(file, "utf8").split("\n")) {
      if (!raw.trim()) continue;
      let e: Line;
      try {
        e = JSON.parse(raw) as Line;
      } catch {
        continue;
      }
      if (e.timestamp && (!first || e.timestamp < first)) first = e.timestamp;
      const m = e.message;
      if (e.type === "assistant" && m?.id && m.usage) byId.set(m.id, { model: m.model ?? "", usage: m.usage });
    }
  }
  const t = { input: 0, output: 0, read: 0, write5: 0, write1h: 0 };
  const models = new Map<string, number>();
  let cost = 0;
  for (const { model, usage: u } of byId.values()) {
    const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    const w5 = (u.cache_creation_input_tokens ?? 0) - w1h;
    const row = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, read: u.cache_read_input_tokens ?? 0, write5: Math.max(0, w5), write1h: w1h };
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += row[k];
    models.set(model, (models.get(model) ?? 0) + 1);
    const p = PRICES[model.replace(/\[.*\]$/, "")] ?? PRICES["claude-opus-5-5"];
    cost += (row.input * p[0] + row.output * p[1] + row.read * p[2] + row.write5 * p[3] + row.write1h * p[4]) / 1e6;
  }
  const started = first || new Date().toISOString();
  // Étapes : nombre d'éléments et taille des fichiers lus (in) et écrits (out) par l'IA, lot par lot
  const steps: Record<string, { items: number; in_kb: number; out_kb: number; lots: number }> = {};
  if (existsSync(STEP_LOG)) {
    for (const raw of readFileSync(STEP_LOG, "utf8").split("\n")) {
      if (!raw.trim()) continue;
      try {
        const s = JSON.parse(raw) as { step: string; dir: "in" | "out"; items: number; bytes: number; at: string };
        if (s.at < started) continue;
        const o = (steps[s.step] ??= { items: 0, in_kb: 0, out_kb: 0, lots: 0 });
        if (s.dir === "in") {
          o.items += s.items;
          o.lots += 1;
          o.in_kb += Math.round(s.bytes / 1024);
        } else o.out_kb += Math.round(s.bytes / 1024);
      } catch {
        /* ligne illisible */
      }
    }
  }
  const main = [...models.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    session: (process.env.CLAUDE_CODE_REMOTE_SDK_URL?.match(/cse_[A-Za-z0-9]+/)?.[0] ?? sessionId).slice(0, 80),
    label,
    started_at: started,
    finished_at: new Date().toISOString(),
    model: main ? main.replace(/\[.*\]$/, "") : null,
    turns: byId.size,
    input_tokens: t.input,
    cache_write_tokens: t.write5 + t.write1h,
    cache_read_tokens: t.read,
    output_tokens: t.output,
    cost_usd: Math.round(cost * 10000) / 10000,
    steps,
  };
}

function summary(r: ReturnType<typeof measure>) {
  const min = Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 60000);
  const k = (n: number) => `${Math.round(n / 1000)} k`;
  const scored = r.steps.notation?.items ?? 0;
  return (
    `Consommation du passage : ${r.turns} échanges (${r.model ?? "?"}), ${min} min, ` +
    `lu ${k(r.cache_read_tokens)} en cache + ${k(r.cache_write_tokens)} mis en cache + ${k(r.input_tokens)}, écrit ${k(r.output_tokens)} ; ` +
    `≈ ${r.cost_usd.toFixed(2)} $ au tarif API${scored ? `, soit ${((r.cost_usd / scored) * 100).toFixed(1)} cents par news notée (${scored})` : ""}.`
  );
}

async function main() {
  const [mode, label] = process.argv.slice(2);
  const lbl = (label ?? "notation").toLowerCase();
  if (!/^[a-z0-9-]{1,40}$/.test(lbl)) throw new Error("label : lettres minuscules, chiffres et tirets.");
  const run = measure(lbl);
  if (mode === "show") {
    console.log(JSON.stringify(run, null, 2));
    console.log(summary(run));
    return;
  }
  if (mode !== "record") throw new Error("Usage : npm run usage -- record|show [label]");
  const token = process.env.SCORER_TOKEN;
  if (!token) throw new Error("Il manque SCORER_TOKEN dans l'environnement.");
  must(await publicDb().rpc("scoring_log_run", { p_token: token, p_run: run }), "enregistrement du relevé");
  console.log(summary(run));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
