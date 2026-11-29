import { LangFlag } from "@/components/Flags";

/**
 * Titre prêt à afficher dans une vue. Un texte étranger est remplacé par le titre anglais de sa news :
 * il porte le drapeau de sa langue d'origine et la mention « titre traduit de la news », pour ne pas être pris pour le texte de la source.
 */
export function TitleText({ t, empty = "Sans titre" }: { t: { text: string; lang: string | null } | null | undefined; empty?: string }) {
  if (!t?.lang) return <>{t?.text || empty}</>;
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <LangFlag lang={t.lang} className="self-center" />
      <span>
        {t.text} <span className="text-xs text-subtle">(titre traduit de la news)</span>
      </span>
    </span>
  );
}
