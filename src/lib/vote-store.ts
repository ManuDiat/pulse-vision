"use client";
/**
 * Avis sur une news, partagé par tous les boutons qui la montrent (carte, ligne d'En bref, clavier, balayage).
 *
 * Par news : le dernier état confirmé par le serveur, et une file d'opérations en attente (votes, raisons,
 * annulations), toutes des intentions explicites (« fixer le verdict à X, la raison à Y »), jamais des bascules.
 * L'affichage = l'état confirmé sur lequel on rejoue les opérations en attente : un clic s'affiche tout de suite.
 * Les opérations partent l'une après l'autre ; à chaque réponse, l'opération traitée quitte la file, l'état
 * confirmé suit si elle a réussi, et l'affichage est recalculé. Une opération qui échoue disparaît donc de
 * l'affichage sans emporter celles qui la suivent.
 */
import { useEffect, useSyncExternalStore } from "react";
import { setFeedbackState } from "@/app/actions";
import { isReason, type Reason } from "@/lib/reasons";

export type VoteState = { verdict: number | null; reason: Reason | null };
export type VoteView = VoteState & { error: string | null; pending: boolean };

type Op = {
  n: number;
  verdict: 1 | -1 | null;
  reason: Reason | null;
  /** « retirer ce rejet » : appliquée seulement si la news est rejetée à ce moment-là */
  onlyIfRejected?: boolean;
};
type Entry = { confirmed: VoteState; ops: Op[]; view: VoteView; error: string | null; running: boolean; users: number; server: string };

const entries = new Map<number, Entry>();
const listeners = new Set<() => void>();
let opCounter = 0;
/** Dernière opération lancée par news */
const lastStarted = new Map<number, number>();

const emit = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const apply = (s: VoteState, op: Op): VoteState => (op.onlyIfRejected && s.verdict !== -1 ? s : { verdict: op.verdict, reason: op.reason });
const recompute = (e: Entry) => {
  const s = e.ops.reduce(apply, e.confirmed);
  e.view = { ...s, error: e.error, pending: e.ops.length > 0 };
};

/** Fin d'une opération (le bandeau d'annulation écoute pour passer en erreur) */
export type OpResult = { id: number; n: number; ok: boolean };
const resultListeners = new Set<(r: OpResult) => void>();
export const onOpResult = (l: (r: OpResult) => void) => {
  resultListeners.add(l);
  return () => {
    resultListeners.delete(l);
  };
};
/** Nouvelle opération sur une news (annule un repli programmé, invalide un « Annuler » plus ancien) */
export type OpStart = { id: number; n: number; before: VoteState; after: VoteState; announce?: boolean; title?: string };
const startListeners = new Set<(s: OpStart) => void>();
export const onOpStart = (l: (s: OpStart) => void) => {
  startListeners.add(l);
  return () => {
    startListeners.delete(l);
  };
};

export const getVote = (id: number): VoteView | undefined => entries.get(id)?.view;
/** Numéro de la dernière opération lancée sur une news (0 si aucune) */
export const lastOp = (id: number): number => lastStarted.get(id) ?? 0;

const forget = (id: number) => {
  const e = entries.get(id);
  if (e && e.users <= 0 && !e.ops.length && !e.running) {
    entries.delete(id);
    lastStarted.delete(id);
  }
};

async function run(id: number) {
  const e = entries.get(id);
  if (!e || e.running) return;
  e.running = true;
  while (e.ops.length) {
    const op = e.ops[0];
    let ok = false;
    try {
      const res = await setFeedbackState(id, op.verdict, op.reason, op.onlyIfRejected);
      if (res.ok && res.state) {
        e.confirmed = res.state;
        ok = true;
      }
    } catch {
      ok = false;
    }
    e.ops.shift();
    // Une erreur reste affichée jusqu'à la prochaine opération réussie
    e.error = ok ? null : "Avis non enregistré, réessaie";
    recompute(e);
    emit();
    for (const l of resultListeners) l({ id, n: op.n, ok });
  }
  e.running = false;
  forget(id);
}

function enqueue(id: number, op: Omit<Op, "n">, meta: { announce?: boolean; title?: string } = {}): number {
  const e = entries.get(id);
  if (!e) return 0;
  const before: VoteState = { verdict: e.view.verdict, reason: e.view.reason };
  const full: Op = { ...op, n: ++opCounter };
  e.ops.push(full);
  lastStarted.set(id, full.n);
  recompute(e);
  emit();
  for (const l of startListeners) l({ id, n: full.n, before, after: { verdict: e.view.verdict, reason: e.view.reason }, ...meta });
  void run(id);
  return full.n;
}

/** Résultat d'une opération donnée */
export function whenDone(id: number, n: number): Promise<boolean> {
  return new Promise((resolve) => {
    const off = onOpResult((r) => {
      if (r.id === id && r.n === n) {
        off();
        resolve(r.ok);
      }
    });
  });
}

/**
 * « Plus comme ça » (1) ou « Moins comme ça » (−1) ; le même vote que celui affiché le retire.
 * L'intention est calculée sur l'état affiché au moment du clic, puis envoyée telle quelle.
 */
export function vote(id: number, v: 1 | -1, meta: { announce?: boolean; title?: string } = {}): number {
  const cur = entries.get(id)?.view;
  if (!cur) return 0;
  return enqueue(id, { verdict: cur.verdict === v ? null : v, reason: null }, meta);
}

/** Raison facultative d'un « Moins comme ça » ; la même raison une seconde fois l'enlève. Sans effet hors rejet. */
export function pickReason(id: number, r: Reason): number {
  const cur = entries.get(id)?.view;
  if (!cur || cur.verdict !== -1) return 0;
  return enqueue(id, { verdict: -1, reason: cur.reason === r ? null : r });
}

/** Remet un état précis (Annuler du bandeau : verdict et raison d'avant, ensemble) */
export function restore(id: number, s: VoteState): number {
  return enqueue(id, { verdict: s.verdict === 1 || s.verdict === -1 ? s.verdict : null, reason: s.verdict === -1 ? s.reason : null });
}

/** « Retirer ce rejet » : seulement si la news est rejetée quand l'opération s'applique */
export function retractRejection(id: number): number {
  // Repliée, la news n'a plus de boutons : si son état a été oublié, elle était rejetée
  if (!entries.has(id)) {
    const s: VoteState = { verdict: -1, reason: null };
    entries.set(id, { confirmed: s, ops: [], view: { ...s, error: null, pending: false }, error: null, running: false, users: 0, server: "" });
  }
  return enqueue(id, { verdict: null, reason: null, onlyIfRejected: true });
}

/** Garde l'état d'une news en mémoire tant que le composant est affiché (une carte repliée n'a plus ses boutons) */
export function useVoteHold(id: number) {
  useEffect(() => {
    const e = entries.get(id);
    if (e) e.users++;
    return () => {
      if (e && entries.get(id) === e) e.users--;
      forget(id);
    };
  }, [id]);
}

/**
 * État d'avis d'une news. L'état venu du serveur (props) sert au premier affichage ; s'il change ensuite
 * (page relue, autre onglet) et qu'aucune opération n'est en attente, il devient l'état confirmé.
 */
export function useVote(id: number, verdict: number | null, reason?: string | null): VoteView {
  const r = isReason(reason) ? reason : null;
  const view = useSyncExternalStore(
    subscribe,
    () => entries.get(id)?.view,
    () => undefined,
  );
  useEffect(() => {
    const key = `${verdict}|${r}`;
    let e = entries.get(id);
    if (!e) {
      e = { confirmed: { verdict, reason: r }, ops: [], view: { verdict, reason: r, error: null, pending: false }, error: null, running: false, users: 0, server: key };
      entries.set(id, e);
      emit();
    } else if (e.server !== key) {
      e.server = key;
      if (!e.ops.length) {
        e.confirmed = { verdict, reason: r };
        recompute(e);
        emit();
      }
    }
  }, [id, verdict, r]);
  // Une news qui n'est plus affichée nulle part, sans opération en attente, est oubliée
  useEffect(() => {
    const e = entries.get(id);
    if (e) e.users++;
    return () => {
      const cur = entries.get(id);
      if (cur) cur.users--;
      forget(id);
    };
  }, [id]);
  return view ?? { verdict, reason: r, error: null, pending: false };
}
