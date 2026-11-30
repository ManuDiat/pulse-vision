// Notation par événement, étape 1 (migration 0060) : rattachement prudent des news à des événements, puis rang
// miroir R. Sans IA et sans effet sur le site : rien de ce qui est écrit ici n'est lu par l'affichage.
// Lancé à chaque collecte, dans le job « embed » de collect.yml (après les empreintes et les liens de sens).
// Usage :
//   npx tsx ai/events.ts [--jours 3] [--essai]
//     --jours : fenêtre des news examinées (3 jours ; 30 pour un premier remplissage)
//     --essai : calcule et affiche le plan sans rien écrire
//
// 1. Candidats (event_pair_candidates) : voisines par l'empreinte (>= 0,93, 10 plus proches) et liens de sens, avec
//    une décision prudente prise en base : fusion seulement si sûr (empreinte >= 0,95, <= 36 h d'écart, mêmes acteurs,
//    même action, aucune contradiction : avis, dossier, modèle ou nombres différents).
// 2. Groupes « même fait » (lib/events.ts) : jamais deux news contradictoires dans un même groupe, même par transitivité.
// 3. events_refresh : événements créés, fusionnés, profils initialisés à partir des notes Claude déjà payées
//    (1 news : sa note ; 2 : la plus reprise ; 3 et plus : la médiane ; conflits signalés), paires ambiguës listées.
// 4. event_rank_publish : rang miroir R (formule R-v1, paramètres par défaut documentés dans la migration 0060),
//    publié atomiquement au même instant que la dernière photo du classement (collector/lib/ranks.ts).
import { db, must } from "../lib/db";
import { isMain } from "../lib/cli";
import { planMerges, type CandidatePair } from "../lib/events";

const DAY = 86_400_000;

/** Candidats paginés (PostgREST rend 1000 lignes au plus par appel) */
export async function loadCandidates(sinceIso: string): Promise<CandidatePair[]> {
  const out: CandidatePair[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(
      await db().rpc("event_pair_candidates", { p_since: sinceIso }).order("a").order("b").range(from, from + 999),
      "candidats au rattachement",
    ) as CandidatePair[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function runEvents(days = 3, dry = false): Promise<string> {
  const since = new Date(Date.now() - days * DAY).toISOString();
  const pairs = await loadCandidates(since);
  const plan = planMerges(pairs);
  const count = (d: string) => pairs.filter((p) => p.decision === d).length;
  const head = `${pairs.length} paire(s) examinée(s) : ${count("fusion")} même fait, ${count("ambigu")} ambiguë(s), ${count("contradiction")} contradiction(s) ; ${plan.groups.length} groupe(s) à réunir, ${plan.blocked.length} fusion(s) bloquée(s)`;
  if (dry) {
    for (const g of plan.groups) console.log(`  groupe ${g.join(", ")}`);
    for (const a of plan.ambiguous.slice(0, 40)) console.log(`  ambigu ${a.a} / ${a.b} (${a.s}) : ${a.reason}`);
    return `${head} (essai : rien écrit)`;
  }
  const refreshed = must(
    await db().rpc("events_refresh", { p_since: since, p_groups: plan.groups, p_ambiguous: plan.ambiguous }),
    "rattachement aux événements",
  ) as Record<string, number>;
  const rank = must(await db().rpc("event_rank_publish", {}), "rang miroir") as Record<string, unknown>;
  const ratio = (v: unknown) => (Array.isArray(v) ? `${v[0]}/${v[1]}` : "?");
  return `${head}. Base : ${JSON.stringify(refreshed)}. Rang miroir : ${rank.evenements_classes} événement(s), recouvrement top 20 ${ratio(rank.recouvrement_top20)}, top 50 ${ratio(rank.recouvrement_top50)} (ancien rang : ${rank.ancien_rang})`;
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf("--jours");
  const days = i >= 0 ? Number(args[i + 1]) : 3;
  if (!Number.isFinite(days) || days <= 0 || days > 60) throw new Error("--jours : entre 1 et 60");
  console.log(`Événements : ${await runEvents(days, args.includes("--essai"))}`);
}

if (isMain(import.meta.url))
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
