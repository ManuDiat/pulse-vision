import { LangFlag } from "@/components/Flags";

/** Titre prêt à afficher dans une vue : traduit d'une langue étrangère, il porte le drapeau de sa langue d'origine */
export function TitleText({ t, empty = "Sans titre" }: { t: { text: string; lang: string | null } | null | undefined; empty?: string }) {
  if (!t?.lang) return <>{t?.text || empty}</>;
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <LangFlag lang={t.lang} className="self-center" />
      <span>{t.text}</span>
    </span>
  );
}
