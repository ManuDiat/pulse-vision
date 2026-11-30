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
