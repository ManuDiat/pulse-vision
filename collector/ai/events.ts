// Notation par événement, étape 1 (migration 0060) : rattachement prudent des news à des événements, puis rang
// miroir R. Sans IA et sans effet sur le site : rien de ce qui est écrit ici n'est lu par l'affichage.
// Après chaque collecte, .github/workflows/events.yml appelle events_run directement en base (délai de 90 s, 07/12) ;
// ce script sert aux lancements à la main et à --essai.
// Usage :
//   npx tsx ai/events.ts [--jours 3] [--essai]
//     --jours : fenêtre des news examinées (3 jours ; 30 pour un premier remplissage)
//     --essai : décomptes des paires candidates par décision et par motif, sans rien écrire
//
// Tout se passe en base, dans un seul appel transactionnel (events_run, sous un verrou consultatif) :
// 1. candidats : voisines par l'empreinte (>= 0,93, 10 plus proches, index HNSW) et liens de sens, avec une décision
//    prudente (event_pair_eval) : fusion seulement si sûr (empreinte >= 0,95, <= 36 h d'écart, mêmes acteurs, même
//    action, même polarité, aucune contradiction : avis, dossier, modèle ou nombres différents) ; entre deux
//    empreintes françaises (0068), les seuils deviennent 0,937 et 0,951 ;
// 2. gel des événements devenus contradictoires ;
// 3. fusions, chacune contrôlée sur toutes les paires de news des deux événements (anciennes comprises) et sur les
//    refus d'arbitrage ; au moindre doute, la paire part en event_candidates ;
// 4. profils initialisés à partir des notes Claude déjà payées (1 news : sa note ; 2 : la plus reprise ; 3 et plus :
//    la médiane ; conflits signalés), ménage, paires ambiguës ;
// 5. rang miroir R (formule R-v1, paramètres par défaut documentés dans la migration 0060), publié au même instant
//    que la dernière photo du classement (collector/lib/ranks.ts).
import { db, must } from "../lib/db";
import { isMain } from "../lib/cli";

const DAY = 86_400_000;

export type PairSummary = {
  paires: number;
  decisions: Record<string, number>;
  motifs: Record<string, number>;
  exemples: { a: number; b: number; s: number; decision: string; motif: string }[];
};

/** Décomptes des paires candidates (lecture seule, un seul appel : pas de pagination) */
export async function pairSummary(days: number, max = 40): Promise<PairSummary> {
  const since = new Date(Date.now() - days * DAY).toISOString();
  return must(await db().rpc("event_pair_summary", { p_since: since, p_max: max }), "paires candidates") as PairSummary;
}

export async function runEvents(days = 3, dry = false): Promise<string> {
  if (dry) {
    const s = await pairSummary(days);
    for (const e of s.exemples) console.log(`  ${e.decision} ${e.a} / ${e.b} (${e.s}) : ${e.motif}`);
    return `${s.paires} paire(s) examinée(s) : ${JSON.stringify(s.decisions)} ; motifs ${JSON.stringify(s.motifs)} (essai : rien écrit)`;
  }
  const since = new Date(Date.now() - days * DAY).toISOString();
  const r = must(await db().rpc("events_run", { p_since: since }), "rattachement et rang miroir") as Record<string, unknown> & { rang: Record<string, unknown> | null };
  const ratio = (v: unknown) => (Array.isArray(v) ? `${v[0]}/${v[1]}` : "?");
  const { rang, ...rest } = r;
  return `${JSON.stringify(rest)}. Rang miroir : ${rang?.evenements_classes ?? "?"} événement(s), recouvrement top 20 ${ratio(rang?.recouvrement_top20)}, top 50 ${ratio(rang?.recouvrement_top50)} (ancien rang : ${rang?.ancien_rang ?? "?"})`;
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
