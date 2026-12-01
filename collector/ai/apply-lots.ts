// Envoi des décisions de l'IA par lots : un appel RPC avec la clé publique a 3 s au plus (rôle anon).
// Le 1er/12, regroup_apply avec ~380 décisions dépassait ce délai et rien n'était enregistré.
export type ApplyResult = { merged: number; none: number; refused: { [k: string]: unknown; raison: string }[] };

export const BATCH = 50;

export async function applyInBatches(
  pairs: Record<string, number | null>,
  send: (part: Record<string, number | null>) => unknown,
  size = BATCH,
): Promise<{ merged: number; none: number; refused: any[] }> {
  const keys = Object.keys(pairs);
  const total = { merged: 0, none: 0, refused: [] as any[] };
  for (let i = 0; i < keys.length; i += size) {
    const part: Record<string, number | null> = {};
    for (const k of keys.slice(i, i + size)) part[k] = pairs[k];
    const r = (await send(part)) as ApplyResult;
    total.merged += r.merged;
    total.none += r.none;
    total.refused.push(...r.refused);
  }
  return total;
}
