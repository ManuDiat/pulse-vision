"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useTransition } from "react";

/**
 * Navigation du fil avec retour immédiat : pendant le chargement d'un filtre, la liste
 * précédente reste affichée, atténuée, et « Mise à jour du fil » est annoncé.
 */
const Ctx = createContext<{ pending: boolean; go: (href: string) => void }>({ pending: false, go: () => {} });

export function FilTransition({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (href: string) => start(() => router.push(href, { scroll: false }));
  return <Ctx.Provider value={{ pending, go }}>{children}</Ctx.Provider>;
}

export const useFilNav = () => useContext(Ctx);

/** Lien de filtre : garde une vraie adresse (clic molette, copie) mais navigue en transition. */
export function FilLink({ href, className, children, ...rest }: React.ComponentProps<typeof Link> & { href: string }) {
  const { go } = useFilNav();
  return (
    <Link
      href={href}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(href);
      }}
      {...rest}
    >
      {children}
    </Link>
  );
}

/** Case à cocher qui change l'adresse (filtre « Depuis ma dernière visite »). */
export function FilCheckbox({ checked, href, label }: { checked: boolean; href: string; label: string }) {
  const { go } = useFilNav();
  return (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm text-muted hover:text-fg">
      <input type="checkbox" checked={checked} onChange={() => go(href)} className="h-4 w-4 accent-accent" />
      {label}
    </label>
  );
}

/** Zone de résultats : atténuée pendant la mise à jour, avec annonce pour les lecteurs d'écran. */
export function FilResults({ children }: { children: React.ReactNode }) {
  const { pending } = useFilNav();
  return (
    <div className="relative">
      <p role="status" aria-live="polite" className={pending ? "m-0 mb-3 text-sm text-accent" : "sr-only"}>
        {pending ? "Mise à jour du fil…" : ""}
      </p>
      <div aria-busy={pending} className={`transition-opacity motion-reduce:transition-none ${pending ? "opacity-50" : ""}`}>
        {children}
      </div>
    </div>
  );
}
