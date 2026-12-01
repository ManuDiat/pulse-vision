import "server-only";
import { after } from "next/server";
import { db } from "@/lib/supabase";

/**
 * Chrono côté serveur (vitesse du site, 2e passe) : temps passé à préparer une page, découpé en étapes,
 * enregistré dans page_timings (kind « server ») après l'envoi de la réponse. Sans effet sur la page :
 * une écriture ratée est simplement perdue. « cold » : première page servie par cette instance (démarrage à froid).
 */
let warm = false;

export function serverChrono(path: string, detail: string | null = null) {
  const cold = !warm;
  warm = true;
  const t0 = performance.now();
  let last = t0;
  const steps: Record<string, number> = {};
  return {
    /** Fin d'une étape : durée depuis l'étape précédente */
    step(name: string) {
      const now = performance.now();
      steps[name] = Math.round(now - last);
      last = now;
    },
    /** Durée d'une lecture lancée en parallèle des autres, de son départ à sa fin */
    time<T>(name: string, p: PromiseLike<T>): Promise<T> {
      const start = performance.now();
      return Promise.resolve(p).then((v) => {
        steps[name] = Math.round(performance.now() - start);
        return v;
      });
    },
    done() {
      const ms = Math.round(performance.now() - t0);
      try {
        after(async () => {
          try {
            await db().from("page_timings").insert({ path, detail, kind: "server", ms: Math.min(ms, 600_000), cold, steps });
          } catch {
            /* mesure perdue */
          }
        });
      } catch {
        /* hors requête : rien à mesurer */
      }
    },
  };
}
