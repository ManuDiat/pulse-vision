// Notation par événement, étape 1 : fonctions pures (sans base) du rattachement prudent cluster → événement.
// La décision par paire (fusion, ambigu, contradiction, distinct) est prise en base par event_pair_candidates
// (migration 0060) ; ici on en tire les groupes « même fait » sans jamais réunir deux news en contradiction,
// même par transitivité (A = B et B = C, mais A contredit C : on ne réunit pas).

export type PairDecision = "fusion" | "ambigu" | "contradiction" | "distinct";

export type CandidatePair = {
  a: number;
  b: number;
  similarity: number;
  decision: PairDecision;
  reason: string;
  /** Événements actuels des deux news (null : pas encore d'événement) */
  event_a: number | null;
  event_b: number | null;
};

export type MergePlan = {
  /** Groupes de news à réunir dans un seul événement (au moins deux news, ou deux événements existants) */
  groups: number[][];
  /** Paires ambiguës restées séparées, pour l'arbitrage de l'étape 2 */
  ambiguous: { a: number; b: number; s: number; reason: string }[];
  /** Paires « même fait » non réunies parce qu'une contradiction aurait été créée */
  blocked: { a: number; b: number; reason: string }[];
};

/** Union-find avec, pour chaque composante, l'ensemble des news qu'elle ne doit jamais rejoindre */
class Groups {
  private parent = new Map<number, number>();
  private members = new Map<number, Set<number>>();
  private forbidden = new Map<number, Set<number>>();

  find(x: number): number {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      this.members.set(x, new Set([x]));
      this.forbidden.set(x, new Set());
    }
    let r = x;
    while (this.parent.get(r) !== r) r = this.parent.get(r)!;
    let y = x;
    while (y !== r) {
      const next = this.parent.get(y)!;
      this.parent.set(y, r);
      y = next;
    }
    return r;
  }

  forbid(a: number, b: number) {
    this.forbidden.get(this.find(a))!.add(b);
    this.forbidden.get(this.find(b))!.add(a);
  }

  /** Vrai si réunir les composantes de a et b mettrait deux news contradictoires ensemble */
  conflicts(a: number, b: number): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    const [small, big] = this.members.get(ra)!.size <= this.members.get(rb)!.size ? [ra, rb] : [rb, ra];
    for (const m of this.members.get(small)!) if (this.forbidden.get(big)!.has(m)) return true;
    for (const m of this.members.get(big)!) if (this.forbidden.get(small)!.has(m)) return true;
    return false;
  }

  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    const [keep, drop] = ra < rb ? [ra, rb] : [rb, ra];
    this.parent.set(drop, keep);
    for (const m of this.members.get(drop)!) this.members.get(keep)!.add(m);
    for (const f of this.forbidden.get(drop)!) this.forbidden.get(keep)!.add(f);
    this.members.delete(drop);
    this.forbidden.delete(drop);
  }

  components(): number[][] {
    const out: number[][] = [];
    for (const [root, m] of this.members) if (this.parent.get(root) === root) out.push([...m].sort((x, y) => x - y));
    return out;
  }
}

/**
 * Groupes « même fait » : on part des événements existants (deux news d'un même événement restent ensemble), on
 * pose les contradictions, puis on réunit les paires « fusion » par similarité décroissante tant qu'aucune
 * contradiction n'entre dans le groupe. Les paires « ambigu » qui ne finissent pas dans le même groupe sont listées.
 */
export function planMerges(pairs: CandidatePair[]): MergePlan {
  const g = new Groups();
  // Événements existants : leurs news sont déjà ensemble (une news par événement suffit comme ancre)
  const anchor = new Map<number, number>();
  for (const p of pairs)
    for (const [c, e] of [
      [p.a, p.event_a],
      [p.b, p.event_b],
    ] as [number, number | null][]) {
      if (e === null) continue;
      const first = anchor.get(e);
      if (first === undefined) anchor.set(e, c);
      else g.union(first, c);
    }
  for (const p of pairs) if (p.decision === "contradiction") g.forbid(p.a, p.b);
  const blocked: MergePlan["blocked"] = [];
  const fusions = pairs.filter((p) => p.decision === "fusion").sort((x, y) => y.similarity - x.similarity || x.a - y.a || x.b - y.b);
  for (const p of fusions) {
    if (g.conflicts(p.a, p.b)) blocked.push({ a: p.a, b: p.b, reason: "contradiction dans le groupe" });
    else g.union(p.a, p.b);
  }
  const eventOf = new Map<number, number | null>();
  for (const p of pairs) {
    eventOf.set(p.a, p.event_a);
    eventOf.set(p.b, p.event_b);
  }
  // Un groupe n'est envoyé que s'il réunit quelque chose de nouveau : au moins deux événements différents, ou une news sans événement avec une autre news
  const groups = g.components().filter((m) => {
    if (m.length < 2) return false;
    const evs = new Set(m.map((c) => eventOf.get(c) ?? `n${c}`));
    return evs.size >= 2;
  });
  const seen = new Set<string>();
  const ambiguous: MergePlan["ambiguous"] = [];
  for (const p of pairs) {
    if (p.decision !== "ambigu" || g.find(p.a) === g.find(p.b)) continue;
    const key = `${Math.min(p.a, p.b)}-${Math.max(p.a, p.b)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ambiguous.push({ a: Math.min(p.a, p.b), b: Math.max(p.a, p.b), s: Math.round(p.similarity * 1000) / 1000, reason: p.reason });
  }
  for (const b of blocked) {
    const key = `${Math.min(b.a, b.b)}-${Math.max(b.a, b.b)}`;
    if (seen.has(key) || g.find(b.a) === g.find(b.b)) continue;
    seen.add(key);
    const p = pairs.find((x) => x.a === b.a && x.b === b.b)!;
    ambiguous.push({ a: Math.min(b.a, b.b), b: Math.max(b.a, b.b), s: Math.round(p.similarity * 1000) / 1000, reason: "même fait, mais contradiction dans le groupe" });
  }
  return { groups, ambiguous, blocked };
}

/** Recouvrement de deux classements (ids), sur les n premiers : numérateur et dénominateur */
export function topOverlap(before: (number | string)[], after: (number | string)[], n: number) {
  const a = new Set(before.slice(0, n));
  const b = new Set(after.slice(0, n));
  let num = 0;
  for (const x of a) if (b.has(x)) num++;
  return { num, den: Math.min(n, a.size) };
}

/** Ramène un classement de news à un classement d'événements : chaque événement à sa première occurrence */
export function collapseToEvents(clusterIds: number[], eventOf: (id: number) => number | null | undefined): (number | string)[] {
  const out: (number | string)[] = [];
  const seen = new Set<number | string>();
  for (const c of clusterIds) {
    const e = eventOf(c);
    const key = e ?? `news${c}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}
