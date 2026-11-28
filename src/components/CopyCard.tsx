"use client";
/** Copie le texte d'une carte (titre, résumé et lien vers la news sur ce site) dans le presse-papiers */
import { useState } from "react";

export function CopyCard({ text, path }: { text: string; path: string }) {
  const [state, setState] = useState<"idle" | "ok" | "error">("idle");
  return (
    <span className="inline-flex items-center gap-3">
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(`${text}\n\n${window.location.origin}${path}`);
            setState("ok");
          } catch {
            setState("error");
          }
        }}
        className="inline-flex min-h-11 items-center rounded-xl border border-accent/50 bg-accent-soft px-4 text-sm font-semibold text-accent-fg hover:bg-accent/20"
      >
        Copier le texte
      </button>
      <span role="status" className="text-sm text-muted">
        {state === "ok" ? "Copié." : state === "error" ? "La copie a échoué : sélectionne le texte à la main." : ""}
      </span>
    </span>
  );
}
