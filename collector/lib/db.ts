import { createClient } from "@supabase/supabase-js";

/** Délai maximal d'un appel à Supabase : au-delà, l'appel échoue au lieu de bloquer le job jusqu'à sa limite */
export const DB_TIMEOUT_MS = 60_000;

/** fetch avec délai maximal, en gardant le signal d'annulation éventuel de l'appelant */
const fetchWithTimeout: typeof fetch = (input, init) => {
  const timeout = AbortSignal.timeout(DB_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
};

const options = { auth: { persistSession: false }, global: { fetch: fetchWithTimeout } };

/** Client avec la clé secrète : réservé au collecteur (GitHub Actions). */
export function db() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Il manque SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY dans l'environnement.");
  }
  return createClient(url, key, options);
}

/** Client avec la clé publique : ne peut appeler que les fonctions de notation. */
export function publicDb() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Il manque SUPABASE_URL ou SUPABASE_ANON_KEY dans l'environnement.");
  return createClient(url, key, options);
}

/** Lève une erreur explicite si Supabase en renvoie une, sinon renvoie les données. */
export function must<T>(res: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (res.error) throw new Error(`${what} : ${res.error.message}`);
  return (res.data ?? ([] as unknown)) as NonNullable<T>;
}

/** Délai dépassé côté base (statement_timeout de 3 s du rôle public) */
export const isDbTimeout = (e: { message?: string; code?: string } | null | undefined) =>
  !!e && (e.code === "57014" || /statement timeout/i.test(e.message ?? ""));

/**
 * Appel refait une seule fois, après une pause, s'il dépasse le délai de la base ; toute autre erreur est rendue telle
 * quelle. Réservé aux fonctions rejouables : un délai dépassé annule la transaction, rien n'est écrit à moitié.
 */
export async function onceMoreOnTimeout<R extends { error: { message: string; code?: string } | null }>(
  call: () => PromiseLike<R>,
  what: string,
  waitMs = 15_000,
): Promise<R> {
  const res = await call();
  if (!isDbTimeout(res.error)) return res;
  console.warn(`${what} : délai dépassé en base, nouvel essai dans ${waitMs / 1000} s.`);
  await new Promise((r) => setTimeout(r, waitMs));
  return call();
}

/** Lecture en plusieurs pages : un seul nouvel essai pour toute la lecture, pour borner sa durée */
export function singleRetry(waitMs?: number) {
  let used = false;
  return async <R extends { error: { message: string; code?: string } | null }>(call: () => PromiseLike<R>, what: string): Promise<R> => {
    if (used) return call();
    let calls = 0;
    const res = await onceMoreOnTimeout(() => (calls++, call()), what, waitMs);
    used = calls > 1;
    return res;
  };
}

/**
 * Appel d'une fonction de la base avec de nouveaux essais si elle dépasse son délai : base froide ou chargée
 * (sauvegarde, collecte), le second appel profite du cache chauffé par le premier (tris des 01/12 21 h et 02/12 1 h UTC).
 * Une fonction qui dépasse son délai n'a rien écrit (la transaction est annulée) : réessayer est sans risque.
 */
export async function rpcRetry<T>(name: string, args: Record<string, unknown>, what: string, waits = [10_000, 30_000]): Promise<NonNullable<T>> {
  for (let attempt = 0; ; attempt++) {
    const res = await publicDb().rpc(name, args);
    if (!res.error) return (res.data ?? ([] as unknown)) as NonNullable<T>;
    if (!isDbTimeout(res.error) || attempt >= waits.length) throw new Error(`${what} : ${res.error.message}`);
    console.warn(`${what} : délai dépassé en base, nouvel essai dans ${waits[attempt] / 1000} s.`);
    await new Promise((r) => setTimeout(r, waits[attempt]));
  }
}
