"use client";
import { createContext, useContext, useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { READ_LANG_COOKIE, type ReadLang } from "@/lib/readlang";
import { IconLanguage } from "./Icons";

const Ctx = createContext<ReadLang>("vo");

/** Langue de lecture globale, lue du cookie par le serveur et transmise aux composants client (cartes) */
export function ReadLangProvider({ value, children }: { value: ReadLang; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useReadLang = () => useContext(Ctx);

/** Réglage « Langue de lecture » du menu : Originale | Français, mémorisé un an, pour tout le site */
/** words : « Anglais | Français » (menu, sous le titre « News étrangères en ») au lieu de « VO | FR » */
export function ReadLangSwitch({ compact = false, words = false }: { compact?: boolean; words?: boolean }) {
  const server = useReadLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  // Choix affiché tout de suite, avant la réponse du serveur ; un second clic remplace le premier
  const [mode, setMode] = useState<ReadLang>(server);
  useEffect(() => setMode(server), [server]);
  const name = useId();
  const set = (v: ReadLang) => {
    if (v === mode) return;
    setMode(v);
    document.cookie = `${READ_LANG_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  const opts: { v: ReadLang; short: string; long: string }[] = [
    { v: "vo", short: words ? "Anglais" : compact ? "VO" : "Originale", long: words ? "News étrangères traduites en anglais (les news françaises et anglaises restent dans leur langue)" : "Langue d'origine (anglais pour les langues étrangères)" },
    { v: "fr", short: words || !compact ? "Français" : "FR", long: words ? "Tout en français, news anglaises et étrangères comprises" : "Tout en français" },
  ];
  return (
    <fieldset
      data-ev-lang-global
      className={`m-0 flex items-center gap-1 rounded-lg border border-control/60 bg-bg p-0.5 ${pending ? "opacity-60" : ""}`}
      title={words ? "Langue d'affichage des news en langue étrangère, pour tout le site. Chaque carte garde sa bascule Anglais | Français pour une exception." : "Langue de lecture de tout le site. Chaque carte garde sa bascule VO | FR pour une exception."}
    >
      <legend className="sr-only">{words ? "Langue des news étrangères" : "Langue de lecture du site"}</legend>
      <IconLanguage size={16} className="mx-1.5 shrink-0 text-muted" aria-hidden="true" />
      {opts.map((o) => (
        <label key={o.v} className="relative flex-1">
          <input type="radio" name={name} className="peer sr-only" checked={mode === o.v} onChange={() => set(o.v)} aria-label={o.long} />
          <span
            aria-hidden="true"
            className={`flex min-h-8 cursor-pointer items-center justify-center whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors motion-reduce:transition-none peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent ${
              mode === o.v ? "bg-accent text-bg" : "text-muted hover:text-fg"
            }`}
          >
            {o.short}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Texte d'une news dans la langue de lecture du menu : `vo` (langue d'origine, anglais pour une langue étrangère)
 * ou `fr`, avec repli sur l'autre version quand l'une manque. Utilisable dans les composants serveur des vues.
 */
export function LangText({ vo, fr }: { vo: string | null | undefined; fr: string | null | undefined }) {
  const mode = useReadLang();
  const text = mode === "fr" ? fr || vo : vo || fr;
  // La langue suit le texte réellement affiché (un repli anglais en mode FR n'est pas marqué français)
  return <span lang={text && text === fr && text !== vo ? "fr" : undefined}>{text ?? ""}</span>;
}
