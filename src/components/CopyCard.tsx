"use client";
/** Copie le texte d'une carte (titre, résumé et lien vers la news sur ce site) ; en cas d'échec, le même texte s'affiche à sélectionner */
import { useState } from "react";

export function CopyCard({ text, path }: { text: string; path: string }) {
  const [state, setState] = useState<"idle" | "ok" | "error">("idle");
  const [full, setFull] = useState("");
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-3">
        <button
          type="button"
          onClick={async () => {
            const s = `${text}\n\n${window.location.origin}${path}`;
            setFull(s);
            try {
              await navigator.clipboard.writeText(s);
              setState("ok");
            } catch {
              setState("error");
            }
          }}
          className="inline-flex min-h-11 items-center rounded-xl border border-accent/50 bg-accent-soft px-4 text-sm font-semibold text-accent-fg hover:bg-accent/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Copier le texte
        </button>
        <span role="status" className="text-center text-sm text-muted">
          {state === "ok" ? "Copié." : state === "error" ? "La copie a échoué : le texte est ci-dessous, à sélectionner." : ""}
        </span>
      </div>
      {state === "error" && (
        <textarea
          readOnly
          value={full}
          rows={6}
          aria-label="Texte de la carte à copier"
          onFocus={(e) => e.currentTarget.select()}
          className="w-full max-w-xl rounded-xl border border-line-strong bg-card p-3 text-sm text-body focus:outline-2 focus:outline-accent"
        />
      )}
    </div>
  );
}
