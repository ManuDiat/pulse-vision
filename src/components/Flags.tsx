/**
 * Drapeaux des sources en langues étrangères, dessinés en SVG simplifié (jamais d'emoji, choix
 * d'Emmanuel). Petits (format 3:2), avec un liseré fin pour rester lisibles sur le fond sombre.
 * L'info-bulle et le texte pour lecteur d'écran disent la langue d'origine.
 */

/** Nom de la langue d'origine, pour l'info-bulle (« Traduit du japonais »). */
export const LANG_NAME: Record<string, string> = {
  ja: "japonais",
  zh: "chinois",
  "zh-TW": "chinois (Taïwan)",
  ko: "coréen",
  de: "allemand",
  es: "espagnol",
  it: "italien",
  "pt-BR": "portugais (Brésil)",
  pt: "portugais",
  ru: "russe",
  he: "hébreu",
  vi: "vietnamien",
};

/** « du japonais », « de l'allemand », « de l'italien »… */
export function fromLang(lang: string): string {
  const name = LANG_NAME[lang] ?? lang;
  return /^[aeiouéh]/i.test(name) ? `de l'${name}` : `du ${name}`;
}

const star = (cx: number, cy: number, r: number) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.4 : r;
    return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
  });
  return <polygon points={pts.join(" ")} fill="#FFDE00" />;
};

/** Dessin de chaque drapeau sur une toile de 30 × 20. */
const FLAG: Record<string, React.ReactNode> = {
  ja: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <circle cx="15" cy="10" r="6" fill="#BC002D" />
    </>
  ),
  zh: (
    <>
      <rect width="30" height="20" fill="#DE2910" />
      {star(6, 6, 3.4)}
      {star(11, 2.6, 1.1)}
      {star(13.2, 5, 1.1)}
      {star(13.2, 8.2, 1.1)}
      {star(11, 10.4, 1.1)}
    </>
  ),
  "zh-TW": (
    <>
      <rect width="30" height="20" fill="#FE0000" />
      <rect width="15" height="10" fill="#000095" />
      <circle cx="7.5" cy="5" r="3.2" fill="#fff" />
      <circle cx="7.5" cy="5" r="1.9" fill="#000095" />
      <circle cx="7.5" cy="5" r="1.5" fill="#fff" />
    </>
  ),
  ko: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <path d="M10 10a5 5 0 0 1 10 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 0-5 0z" fill="#CD2E3A" />
      <path d="M10 10a5 5 0 0 0 10 0a2.5 2.5 0 0 0-5 0a2.5 2.5 0 0 1-5 0z" fill="#0047A0" />
      <g stroke="#000" strokeWidth="1">
        <path d="M3.5 4.5l3-2M4.3 5.7l3-2M5.1 6.9l3-2M22.9 2.5l3 2M22.1 3.7l3 2M21.3 4.9l3 2M3.5 15.5l3 2M4.3 14.3l3 2M5.1 13.1l3 2M22.9 17.5l3-2M22.1 16.3l3-2M21.3 15.1l3-2" />
      </g>
    </>
  ),
  de: (
    <>
      <rect width="30" height="7" fill="#000" />
      <rect y="6.67" width="30" height="6.67" fill="#DD0000" />
      <rect y="13.33" width="30" height="6.67" fill="#FFCE00" />
    </>
  ),
  es: (
    <>
      <rect width="30" height="20" fill="#AA151B" />
      <rect y="5" width="30" height="10" fill="#F1BF00" />
    </>
  ),
  it: (
    <>
      <rect width="10" height="20" fill="#009246" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#CE2B37" />
    </>
  ),
  "pt-BR": (
    <>
      <rect width="30" height="20" fill="#009C3B" />
      <path d="M15 2.5 27 10 15 17.5 3 10z" fill="#FFDF00" />
      <circle cx="15" cy="10" r="4.2" fill="#002776" />
    </>
  ),
  ru: (
    <>
      <rect width="30" height="6.67" fill="#fff" />
      <rect y="6.67" width="30" height="6.67" fill="#0039A6" />
      <rect y="13.33" width="30" height="6.67" fill="#D52B1E" />
    </>
  ),
  he: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect y="2" width="30" height="2.4" fill="#0038B8" />
      <rect y="15.6" width="30" height="2.4" fill="#0038B8" />
      <path d="M15 6.2 18.3 12H11.7zM15 13.8 11.7 8H18.3z" fill="none" stroke="#0038B8" strokeWidth="0.9" />
    </>
  ),
  vi: (
    <>
      <rect width="30" height="20" fill="#DA251D" />
      {star(15, 10.4, 5)}
    </>
  ),
};
FLAG.pt = FLAG["pt-BR"];

/**
 * Drapeau de la langue d'origine, avec l'info-bulle « Traduit du japonais par l'IA ».
 * Pour une langue sans drapeau dessiné, une étiquette du code (« FI »), jamais rien d'illisible.
 */
export function LangFlag({ lang, className = "" }: { lang: string; className?: string }) {
  const label = `Traduit ${fromLang(lang)} par l'IA`;
  const art = FLAG[lang];
  return (
    <span title={label} className={`inline-flex shrink-0 items-center ${className}`}>
      {art ? (
        <svg viewBox="0 0 30 20" width="21" height="14" role="img" aria-label={label} className="rounded-[2px] ring-1 ring-line-strong">
          {art}
        </svg>
      ) : (
        <span role="img" aria-label={label} className="rounded border border-line-strong px-1 text-[11px] font-semibold uppercase text-muted">
          {lang.slice(0, 2)}
        </span>
      )}
    </span>
  );
}
