import { createClient } from "@supabase/supabase-js";

/** Client avec la clé secrète : réservé au collecteur (GitHub Actions). */
export function db() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Il manque SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY dans l'environnement.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Client avec la clé publique : ne peut appeler que les fonctions de notation. */
export function publicDb() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Il manque SUPABASE_URL ou SUPABASE_ANON_KEY dans l'environnement.");
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Lève une erreur explicite si Supabase en renvoie une, sinon renvoie les données. */
export function must<T>(res: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (res.error) throw new Error(`${what} : ${res.error.message}`);
  return (res.data ?? ([] as unknown)) as NonNullable<T>;
}
