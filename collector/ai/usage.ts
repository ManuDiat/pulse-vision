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

/** Tarif public de l'API (relevé le 2026-11-29), en $ par million de jetons : entrée, sortie, lecture du cache, écriture 5 min, écriture 1 h. */
const PRICES: Record<string, [number, number, number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2, 5, 8],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5, 4],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125, 0.2],
};
/** Haiku 5.5 : tarif multiplié par 5 pour une requête de plus de 100 000 jetons d'entrée (cache compris). Oublié
 *  jusqu'au 01/12 : le relevé du tri de 21 h UTC donnait 3,97 $ pour 6,16 $ réels. */
const LONG_PROMPT: Record<string, { over: number; factor: number }> = { "claude-haiku-5-5": { over: 100_000, factor: 5 } };

type Usage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
};
type Line = { type?: string; timestamp?: string; message?: { id?: string; model?: string; usage?: Usage } };

/** Dossiers « projects » possibles des journaux Claude Code. 04/12 : trois tris d'affilée sans relevé, /root/.claude/projects
 *  absent alors que HOME=/root : la session peut écrire ailleurs (autre utilisateur, CLAUDE_CONFIG_DIR propre au CLI). */
function projectRoots(): string[] {
  const bases = [process.env.CLAUDE_CONFIG_DIR, join(homedir(), ".claude"), "/root/.claude", "/home/claude/.claude"];
  try {
    for (const u of readdirSync("/home")) bases.push(join("/home", u, ".claude"));
  } catch {
    /* pas de /home */
  }
  const seen = new Set<string>();
  return bases
    .filter((d): d is string => !!d)
    .map((d) => join(d, "projects"))
    .filter((d) => !seen.has(d) && (seen.add(d), true));
}

/** Cherche <id>.jsonl hors des dossiers connus (profondeur bornée), en dernier recours. */
function findJournal(sessionId: string): string | null {
  const target = `${sessionId}.jsonl`;
  const skip = new Set(["/proc", "/sys", "/dev", "/mnt", "/nix", "/usr", "/lib", "/bin", "/sbin", "/etc", "/boot", "/run", "/snap"]);
  const walk = (dir: string, depth: number): string | null => {
    if (depth > 6 || skip.has(dir)) return null;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return null;
    }
    if (names.includes(target)) return join(dir, target);
    for (const n of names) {
      if (n === "node_modules" || n === ".git") continue;
      const p = join(dir, n);
      try {
        if (statSync(p).isDirectory()) {
          const r = walk(p, depth + 1);
          if (r) return r;
        }
      } catch {
        /* illisible */
      }
    }
    return null;
  };
  return walk("/", 0);
}

/** Journaux .jsonl de la session : le principal (<id>.jsonl) et ceux de ses sous-agents (dossier <id>/). */
function transcripts(sessionId: string): { files: string[]; mains: Set<string>; incomplete: boolean } {
  const files: string[] = [];
  const mains = new Set<string>();
  let incomplete = false;
  const under = (dir: string) => {
    try {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) under(p);
        else if (name.endsWith(".jsonl")) files.push(p);
      }
    } catch {
      incomplete = true;
    }
  };
  const take = (main: string) => {
    files.push(main);
    mains.add(main);
    const sub = main.replace(/\.jsonl$/, "");
    if (existsSync(sub)) under(sub);
  };
  const roots = projectRoots().filter((r) => existsSync(r));
  // 1. Journal sous l'id de session, dans chaque dossier connu
  for (const root of roots)
    for (const project of readdirSync(root)) {
      const main = join(root, project, `${sessionId}.jsonl`);
      if (existsSync(main)) take(main);
    }
  // 2. Ailleurs sur le disque (profondeur bornée)
  if (!files.length) {
    const found = findJournal(sessionId);
    if (found) {
      console.warn(`Journal trouvé hors des dossiers habituels : ${found}`);
      take(found);
    }
  }
  // 3. Le conteneur ne sert qu'à ce passage : journal principal le plus récent d'un dossier connu
  if (!files.length) {
    let best: { path: string; at: number } | null = null;
    for (const root of roots)
      for (const project of readdirSync(root))
        for (const name of readdirSync(join(root, project))) {
          if (!name.endsWith(".jsonl")) continue;
          const path = join(root, project, name);
          const at = statSync(path).mtimeMs;
          if (!best || at > best.at) best = { path, at };
        }
    if (best) {
      console.warn(`Journal ${sessionId}.jsonl introuvable : journal le plus récent pris à la place (${best.path}).`);
      take(best.path);
    }
  }
  if (!files.length) {
    incomplete = true;
    // Diagnostic pour la prochaine correction : où sont les dossiers .claude, qui tourne
    const seen = projectRoots().map((r) => `${r} ${existsSync(r) ? "présent" : "absent"}`);
    // 04-05/12 : les tâches planifiées n'écrivent plus de journal sur le disque (cherché partout). Ce n'est pas une
    // panne : le coût est relevé après coup par le fil « Mesurer et réduire le coût de la notation » (bilan de session).
    if (process.env.USAGE_DEBUG)
      console.warn(`HOME=${homedir()}, CLAUDE_CONFIG_DIR=${process.env.CLAUDE_CONFIG_DIR ?? "(vide)"}. Dossiers : ${seen.join(" ; ")}.`);
  }
  return { files, mains, incomplete };
}

/** Fusionne deux relevés du même message : les compteurs sont cumulatifs, on garde le plus grand de chaque champ. */
function mergeUsage(a: Usage, b: Usage): Usage {
  const max = (x?: number, y?: number) => Math.max(x ?? 0, y ?? 0);
  return {
    input_tokens: max(a.input_tokens, b.input_tokens),
    output_tokens: max(a.output_tokens, b.output_tokens),
    cache_read_input_tokens: max(a.cache_read_input_tokens, b.cache_read_input_tokens),
    cache_creation_input_tokens: max(a.cache_creation_input_tokens, b.cache_creation_input_tokens),
    cache_creation: {
      ephemeral_5m_input_tokens: max(a.cache_creation?.ephemeral_5m_input_tokens, b.cache_creation?.ephemeral_5m_input_tokens),
      ephemeral_1h_input_tokens: max(a.cache_creation?.ephemeral_1h_input_tokens, b.cache_creation?.ephemeral_1h_input_tokens),
    },
  };
}

/** Étapes du passage : nombre d'éléments et taille des fichiers lus (in) et écrits (out) par l'IA, lot par lot.
 *  Une ligne compte si elle porte l'id de session du passage, ou à défaut si elle est postérieure à son début. */
function readSteps(sessionId: string, started: string | null) {
  const steps: Record<string, { items: number; done: number; in_kb: number; out_kb: number; lots: number; stats?: Record<string, number> }> = {};
  let first: string | null = null;
  if (existsSync(STEP_LOG)) {
    for (const raw of readFileSync(STEP_LOG, "utf8").split("\n")) {
      if (!raw.trim()) continue;
      try {
        const s = JSON.parse(raw) as { session?: string | null; step: string; dir: "in" | "out" | "stats"; items: number; bytes: number; stats?: Record<string, number>; at: string };
        if (s.session ? s.session !== sessionId : started === null || s.at < started) continue;
        if (!first || s.at < first) first = s.at;
        const o = (steps[s.step] ??= { items: 0, done: 0, in_kb: 0, out_kb: 0, lots: 0 });
        if (s.dir === "stats") {
          const acc = (o.stats ??= {});
          for (const [k, v] of Object.entries(s.stats ?? {})) if (typeof v === "number") acc[k] = (acc[k] ?? 0) + v;
        } else if (s.dir === "in") {
          o.items += s.items;
          o.lots += 1;
          o.in_kb += Math.round(s.bytes / 1024);
        } else {
          o.done += s.items;
          o.out_kb += Math.round(s.bytes / 1024);
        }
      } catch {
        /* ligne illisible */
      }
    }
  }
  return { steps, first };
}

/** Identifiant du passage en base : le même que le relevé complet, pour qu'un rattrapage du coût remplace la ligne. */
function runSession(sessionId: string) {
  return (process.env.CLAUDE_CODE_REMOTE_SDK_URL?.match(/cse_[A-Za-z0-9]+/)?.[0] ?? sessionId).slice(0, 80);
}

/** Relevé sans journal de session (tâches planifiées depuis le 04/12) : heure et étapes du passage, sans jetons ni coût
 *  (turns = 0, cost_complete = false). Sans lui, la page Statut croit que le tri n'est pas passé (07/12). */
function lightRun(label: string) {
  const sessionId = process.env.CLAUDE_CODE_SESSION_ID;
  if (!sessionId) throw new Error("CLAUDE_CODE_SESSION_ID absent : ce script doit tourner dans une session Claude Code.");
  const { steps, first } = readSteps(sessionId, null);
  if (!first) throw new Error("Aucune étape du passage dans le journal local : relevé non enregistré.");
  return {
    session: runSession(sessionId),
    label,
    started_at: first,
    finished_at: new Date().toISOString(),
    model: null,
    turns: 0,
    input_tokens: 0,
    cache_write_tokens: 0,
    cache_read_tokens: 0,
    output_tokens: 0,
    cost_usd: 0,
    cost_complete: false,
    steps,
  };
}

function measure(label: string) {
  const sessionId = process.env.CLAUDE_CODE_SESSION_ID;
  if (!sessionId) throw new Error("CLAUDE_CODE_SESSION_ID absent : ce script doit tourner dans une session Claude Code.");
  // Le même échange peut apparaître sur plusieurs lignes (une par bloc) : une seule fois par id de message
  const byId = new Map<string, { model: string; usage: Usage; main: boolean }>();
  let first = "";
  const { files, mains, incomplete } = transcripts(sessionId);
  for (const file of files) {
    for (const raw of readFileSync(file, "utf8").split("\n")) {
      if (!raw.trim()) continue;
      let e: Line;
      try {
        e = JSON.parse(raw) as Line;
      } catch {
        continue;
      }
      const m = e.message;
      if (e.type === "assistant" && m?.id && m.usage) {
        // Début = première réponse de l'IA : une session peut être créée à l'heure prévue et ne démarrer
        // que bien plus tard (30/11 : créée à 20:59, partie à 21:54) ; la première ligne fausserait la durée
        if (e.timestamp && (!first || e.timestamp < first)) first = e.timestamp;
        const prev = byId.get(m.id);
        byId.set(m.id, { model: m.model || prev?.model || "", usage: prev ? mergeUsage(prev.usage, m.usage) : m.usage, main: mains.has(file) });
      }
    }
  }
  const t = { input: 0, output: 0, read: 0, write5: 0, write1h: 0 };
  const models = new Map<string, number>();
  const subModels = new Map<string, number>();
  let cost = 0;
  const unknown = new Set<string>();
  for (const { model, usage: u, main: isMain } of byId.values()) {
    const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    // Compteur explicite en priorité ; la soustraction seulement si le détail par durée manque
    const w5 = u.cache_creation?.ephemeral_5m_input_tokens || Math.max(0, (u.cache_creation_input_tokens ?? 0) - w1h);
    const row = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, read: u.cache_read_input_tokens ?? 0, write5: w5, write1h: w1h };
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += row[k];
    const name = model.replace(/\[.*\]$/, "");
    // Modèle du passage = celui de la session principale, pas des sous-agents (plus nombreux mais moins chers)
    (isMain ? models : subModels).set(name, ((isMain ? models : subModels).get(name) ?? 0) + 1);
    const p = PRICES[name];
    if (!p) {
      unknown.add(name || "?");
      continue;
    }
    const long = LONG_PROMPT[name];
    const factor = long && row.input + row.read + row.write5 + row.write1h > long.over ? long.factor : 1;
    cost += (factor * (row.input * p[0] + row.output * p[1] + row.read * p[2] + row.write5 * p[3] + row.write1h * p[4])) / 1e6;
  }
  const started = first || new Date().toISOString();
  const { steps } = readSteps(sessionId, started);
  if (byId.size === 0) throw new Error(`Aucun journal de session exploitable${incomplete ? " (lecture incomplète)" : ""} : relevé non enregistré.`);
  const main = [...(models.size ? models : subModels).entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    session: runSession(sessionId),
    label,
    started_at: started,
    finished_at: new Date().toISOString(),
    model: main || null,
    turns: byId.size,
    input_tokens: t.input,
    cache_write_tokens: t.write5 + t.write1h,
    cache_read_tokens: t.read,
    output_tokens: t.output,
    cost_usd: Math.round(cost * 10000) / 10000,
    // Tarif inconnu pour un modèle ou journal lu en partie : le coût est un minimum
    cost_complete: unknown.size === 0 && !incomplete,
    steps,
  };
}

function summary(r: ReturnType<typeof measure>) {
  const min = Math.round((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 60000);
  const k = (n: number) => `${Math.round(n / 1000)} k`;
  const scored = r.steps.notation?.done ?? 0;
  return (
    `Consommation du passage : ${r.turns} échanges (${r.model ?? "?"}), ${min} min, ` +
    `lu ${k(r.cache_read_tokens)} en cache + ${k(r.cache_write_tokens)} mis en cache + ${k(r.input_tokens)}, écrit ${k(r.output_tokens)} ; ` +
    `≈ ${r.cost_usd.toFixed(2)} $ au tarif API${r.cost_complete ? "" : " (minimum : tarif ou journal incomplet)"}${scored ? `, soit ${((r.cost_usd / scored) * 100).toFixed(1)} cents par news notée (${scored})` : ""}.`
  );
}

const LIGHT_MSG =
  "Consommation du passage : passage enregistré sans le coût (pas de journal de session dans une tâche planifiée), coût relevé après coup par le fil coût.";

async function main() {
  const [mode, label] = process.argv.slice(2);
  const lbl = (label ?? "notation").toLowerCase();
  if (!/^[a-z0-9-]{1,40}$/.test(lbl)) throw new Error("label : lettres minuscules, chiffres et tirets.");
  let run: ReturnType<typeof measure>;
  let light = false;
  try {
    run = measure(lbl);
  } catch (e) {
    if (mode !== "record") throw e;
    try {
      run = lightRun(lbl);
      light = true;
    } catch (e2) {
      console.log(`Consommation du passage : non lisible dans cette session, passage non enregistré (${e2 instanceof Error ? e2.message : String(e2)}).`);
      return;
    }
  }
  if (mode === "show") {
    console.log(JSON.stringify(run, null, 2));
    console.log(summary(run));
    return;
  }
  if (mode !== "record") throw new Error("Usage : npm run usage -- record|show [label]");
  const token = process.env.SCORER_TOKEN;
  if (!token) throw new Error("Il manque SCORER_TOKEN dans l'environnement.");
  // Le relevé ne doit jamais bloquer ni faire échouer la notation : 20 s au plus, échec signalé sans erreur
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("délai dépassé (20 s)")), 20_000));
  try {
    must(await Promise.race([publicDb().rpc("scoring_log_run", { p_token: token, p_run: run }), timeout]), "enregistrement du relevé");
    console.log(light ? LIGHT_MSG : summary(run));
  } catch (e) {
    console.log(`${light ? "Consommation du passage : non lisible (tâche planifiée)." : summary(run)}\nAvertissement : relevé non enregistré (${e instanceof Error ? e.message : String(e)}).`);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
