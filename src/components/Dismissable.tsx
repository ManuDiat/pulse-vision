"use client";
import { createContext, useCallback, useContext, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { setFeedback } from "@/app/actions";
import { REASONS, type Reason } from "@/lib/reasons";
import { IconNotForMe } from "./Icons";

/**
 * Une news qu'Emmanuel vient d'écarter (« Pas pour moi » + une raison) se replie tout de suite en une ligne
 * « Masquée », avec « Annuler ». Les cartes imbriquées (carte dépliée d'une ligne d'En bref) remontent la
 * demande : c'est le bloc le plus extérieur qui se replie, la ligne avec.
 */
type Ctx = { hide: (reason: Reason) => void };
const DismissCtx = createContext<Ctx | null>(null);

export function useDismiss() {
  return useContext(DismissCtx);
}

export function Dismissable({ clusterId, children, className }: { clusterId: number; children: ReactNode; className?: string }) {
  const parent = useContext(DismissCtx);
  const [hidden, setHidden] = useState<Reason | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const hide = useCallback((reason: Reason) => (parent ? parent.hide(reason) : setHidden(reason)), [parent]);
  if (hidden && !parent) {
    const found = REASONS.find((r) => r.key === hidden)?.label;
    const label = found ? found.charAt(0).toLowerCase() + found.slice(1) : "pas pour toi";
    return (
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-3 text-sm text-subtle ${className ?? ""}`} role="status">
        <IconNotForMe size={15} />
        <span>Masquée : {label}.</span>
        <button
          type="button"
          disabled={pending}
          className="min-h-9 text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent disabled:opacity-50"
          onClick={() =>
            start(async () => {
              setError(null);
              try {
                // Recliquer « Pas pour moi » annule l'avis (et sa raison)
                const res = await setFeedback(clusterId, -1);
                if (res.ok && res.state?.verdict !== -1) {
                  setHidden(null);
                  // La carte revient : la page est relue pour que ses boutons reprennent l'état de la base
                  // (setFeedback ne recharge plus la page à chaque avis)
                  router.refresh();
                } else setError(res.error ?? "Échec, réessaie");
              } catch {
                setError("Échec, réessaie");
              }
            })
          }
        >
          Annuler
        </button>
        {error && <span className="text-rose-300">{error}</span>}
      </div>
    );
  }
  return <DismissCtx.Provider value={{ hide }}>{children}</DismissCtx.Provider>;
}
