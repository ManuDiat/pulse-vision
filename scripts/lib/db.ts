import { createClient } from "@supabase/supabase-js";

export function db() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Il manque SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY dans l'environnement.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}
