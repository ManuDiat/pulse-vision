"use client";
import { useFilNav } from "./FilTransition";

type Option = { value: string; label: string; href: string };

/** Menu déroulant qui change l'adresse de la page (les filtres restent des liens partageables). */
export function FilterSelect({ label, value, options, className = "" }: { label: string; value: string; options: Option[]; className?: string }) {
  const { go } = useFilNav();
  return (
    <label className={`flex items-center gap-2 ${className}`}>
      {label}
      <select
        value={value}
        onChange={(e) => {
          const o = options.find((x) => x.value === e.target.value);
          if (o) go(o.href);
        }}
        className="min-h-9 rounded-lg border border-line-strong bg-card px-2.5 text-fg"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
