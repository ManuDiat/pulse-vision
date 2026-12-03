// Envoi des décisions de l'IA par lots : un appel RPC avec la clé publique a 3 s au plus (rôle anon).
// Le 1er/12, regroup_apply avec ~380 décisions dépassait ce délai et rien n'était enregistré.
export type ApplyResult = { merged: number; none: number; refused: { [k: string]: unknown; raison: string }[] };

export const BATCH = 50;

/** Délai dépassé en base (code 57014, ou message relayé par must/rpcRetry) */
const isTimeout = (e: unknown) => e instanceof Error && /statement timeout|57014/i.test(e.message);

export async function applyInBatches(
  pairs: Record<string, number | null>,
  send: (part: Record<string, number | null>) => unknown,
  size = BATCH,
): Promise<{ merged: number; none: number; refused: any[] }> {
  const keys = Object.keys(pairs);
  const total = { merged: 0, none: 0, refused: [] as any[] };
  // 02/12 05:09 UTC : un lot de 50 rattachements X (fusions lourdes) a dépassé les 3 s et tout xlink est passé en
  // échec technique. Un lot trop lent est annulé en entier par la base (rien d'écrit) : on le recoupe en deux.
  const sendPart = async (ks: string[]): Promise<void> => {
    const part: Record<string, number | null> = {};
    for (const k of ks) part[k] = pairs[k];
    let r: ApplyResult;
    try {
      r = (await send(part)) as ApplyResult;
    } catch (e) {
      if (!isTimeout(e) || ks.length < 2) throw e;
      console.warn(`Lot de ${ks.length} trop lent pour la base, recoupé en deux.`);
      const half = Math.ceil(ks.length / 2);
      await sendPart(ks.slice(0, half));
      await sendPart(ks.slice(half));
      return;
    }
    total.merged += r.merged;
    total.none += r.none;
    total.refused.push(...r.refused);
  };
  for (let i = 0; i < keys.length; i += size) await sendPart(keys.slice(i, i + size));
  return total;
}
