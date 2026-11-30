"use client";
/**
 * Avis sur une news, partagé par tous les boutons qui la montrent (carte, ligne d'En bref, clavier, balayage) :
 * le clic s'affiche tout de suite (optimiste), part au serveur, et revient à l'état d'avant si l'envoi échoue.
 * Les envois d'une même news partent l'un après l'autre : le serveur bascule (même avis deux fois = annulé),
 * l'ordre doit donc être celui des clics.
 */
import { useEffect, useSyncExternalStore } from "react";
import { setFeedback, setFeedbackReason } from "@/app/actions";
import { isReason, type Reason } from "@/lib/reasons";

export type VoteState = { verdict: number | null; reason: Reason | null; error: string | null };

const states = new Map<number, VoteState>();
const listeners = new Set<() => void>();
const chains = new Map<number, Promise<unknown>>();
/** Nombre d'envois encore en vol par news : l'état serveur d'une réponse n'est appliqué qu'au dernier */
const inflight = new Map<number, number>();
/** Dernier état de la base vu à l'affichage, par news */
const seenServer = new Map<number, string>();

const emit = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const set = (id: number, s: VoteState) => {
  states.set(id, s);
  emit();
};
export const getVote = (id: number): VoteState | undefined => states.get(id);

/** Annonce lue par les lecteurs d'écran et petit bandeau d'annulation (VoteGestures) */
export type VoteEvent = { id: number; verdict: number | null; title?: string };
const voteListeners = new Set<(e: VoteEvent) => void>();
export const onVote = (l: (e: VoteEvent) => void) => {
  voteListeners.add(l);
  return () => {
    voteListeners.delete(l);
  };
};

function serial<T>(id: number, job: () => Promise<T>): Promise<T> {
  const prev = chains.get(id) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(job);
  chains.set(id, next);
  return next;
}

/**
 * Vote « Plus comme ça » (1) ou « Moins comme ça » (−1) ; le même vote une seconde fois l'annule.
 * `announce` : prévient le bandeau d'annulation (geste clavier ou balayage, où le bouton n'est pas sous les yeux).
 */
export function vote(id: number, v: 1 | -1, opts: { announce?: boolean; title?: string } = {}): Promise<boolean> {
  const before = states.get(id) ?? { verdict: null, reason: null, error: null };
  const verdict = before.verdict === v ? null : v;
  set(id, { verdict, reason: null, error: null });
  if (opts.announce) for (const l of voteListeners) l({ id, verdict, title: opts.title });
  inflight.set(id, (inflight.get(id) ?? 0) + 1);
  return serial(id, async () => {
    try {
      const res = await setFeedback(id, v);
      const last = inflight.get(id) === 1;
      if (!res.ok) {
        set(id, { ...before, error: res.error ?? "Avis non enregistré, réessaie" });
        return false;
      }
      if (last && res.state) set(id, { verdict: res.state.verdict, reason: res.state.reason, error: null });
      return true;
    } catch {
      set(id, { ...before, error: "Avis non enregistré, réessaie" });
      return false;
    } finally {
      inflight.set(id, (inflight.get(id) ?? 1) - 1);
    }
  });
}

/** Raison facultative d'un « Moins comme ça » ; la même raison une seconde fois l'enlève. Renvoie l'état enregistré. */
export function pickReason(id: number, r: Reason): Promise<VoteState | null> {
  const before = states.get(id) ?? { verdict: -1, reason: null, error: null };
  set(id, { ...before, reason: before.reason === r ? null : r, error: null });
  return serial(id, async () => {
    try {
      const res = await setFeedbackReason(id, r);
      if (!res.ok || !res.state) {
        set(id, { ...before, error: res.error ?? "Raison non enregistrée, réessaie" });
        return null;
      }
      const s = { verdict: res.state.verdict, reason: res.state.reason, error: null };
      set(id, s);
      return s;
    } catch {
      set(id, { ...before, error: "Raison non enregistrée, réessaie" });
      return null;
    }
  });
}

/**
 * État d'avis d'une news. L'état venu du serveur (props) sert au premier affichage ; s'il change ensuite
 * (page relue, autre onglet), il remplace l'état local.
 */
export function useVote(id: number, verdict: number | null, reason?: string | null): VoteState {
  const server: VoteState = { verdict, reason: isReason(reason) ? reason : null, error: null };
  const local = useSyncExternalStore(
    subscribe,
    () => states.get(id),
    () => undefined,
  );
  useEffect(() => {
    const cur = states.get(id);
    // Pas encore connue, ou la base a changé depuis le dernier affichage : on reprend la base
    const key = `${verdict}|${server.reason}`;
    if (!cur || seenServer.get(id) !== key) {
      seenServer.set(id, key);
      if (!cur || cur.verdict !== verdict || cur.reason !== server.reason) {
        if (!inflight.get(id)) set(id, server);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, verdict, server.reason]);
  return local ?? server;
}
