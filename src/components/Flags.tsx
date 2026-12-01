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
  fr: "français",
  "en-US": "anglais",
  "en-GB": "anglais",
  "en-IN": "anglais",
  en: "anglais",
};

/** Article lu dans sa langue (français ou anglais) : le drapeau dit le pays du média, pas une traduction */
const NATIVE: Record<string, string> = {
  fr: "Article en français",
  "en-US": "Article en anglais, média américain ou international",
  "en-GB": "Article en anglais, média britannique",
  "en-IN": "Article en anglais, média indien",
  en: "Article en anglais",
  "en-TW": "Article en anglais, média taïwanais",
  "en-JP": "Article en anglais, média japonais",
  "en-KR": "Article en anglais, média coréen",
  "en-CN": "Article en anglais, média chinois",
  "en-HK": "Article en anglais, média de Hong Kong",
  "en-SG": "Article en anglais, média singapourien",
  "en-AU": "Article en anglais, média australien",
  "en-CA": "Article en anglais, média canadien",
  "en-IE": "Article en anglais, média irlandais",
  "en-AE": "Article en anglais, média émirien",
};

// Médias anglophones d'un autre pays que les États-Unis, repérés par leur domaine (sans IA)
const GB_HOSTS = /(^|\.)(bbc\.com|theguardian\.com|ft\.com|economist\.com|reuters\.com|sky\.com|newscientist\.com|theregister\.com|independent\.co\.uk|telegraph\.co\.uk|thetimes\.com|cityam\.com|sifted\.eu|uktech\.news|techradar\.com|computerweekly\.com|standard\.co\.uk|dailymail\.com|deepmind\.google|deepmind\.com|techuk\.org|thestack\.technology|itpro\.com)$|\.uk$/;
const IN_HOSTS = /(^|\.)(analyticsindiamag\.com|aimresearch\.co|economictimes\.com|indiatimes\.com|yourstory\.com|medianama\.com|inc42\.com|livemint\.com|thehindu\.com|hindustantimes\.com|moneycontrol\.com|ndtv\.com|business-standard\.com|entrackr\.com)$|\.in$/;

/**
 * Autres médias anglophones avec le drapeau de leur pays (1er décembre : Emmanuel veut un drapeau sur chaque carte,
 * pas une pastille « EN »). Seuls les pays sans drapeau dessiné gardent la pastille.
 */
const EN_COUNTRY: [RegExp, string][] = [
  [/(^|\.)(digitimes\.com|taipeitimes\.com|focustaiwan\.tw)$|\.tw$/, "en-TW"],
  [/(^|\.)(japantimes\.co\.jp|nikkei\.com)$|\.jp$/, "en-JP"],
  [/(^|\.)(koreaherald\.com|koreatimes\.co\.kr)$|\.kr$/, "en-KR"],
  [/(^|\.)(technode\.com|kr-asia\.com)$/, "en-CN"],
  [/(^|\.)scmp\.com$|\.hk$/, "en-HK"],
  [/(^|\.)straitstimes\.com$|\.sg$/, "en-SG"],
  [/\.au$/, "en-AU"],
  [/(^|\.)(theglobeandmail\.com|thestar\.com|betakit\.com)$|\.ca$/, "en-CA"],
  [/(^|\.)irishtimes\.com$|\.ie$/, "en-IE"],
  [/(^|\.)(thenationalnews\.com|gulfnews\.com|khaleejtimes\.com)$|\.ae$/, "en-AE"],
];

const OTHER_EN_HOSTS = /\.(au|ca|ie|nz|sg|za|hk|ph|ng|ke)$|(^|\.)(abc\.net\.au|theglobeandmail\.com|scmp\.com|straitstimes\.com|irishtimes\.com|thestar\.com|cbc\.ca|smh\.com\.au|afr\.com|itnews\.com\.au|betakit\.com|technode\.com|kr-asia\.com|restofworld\.org|koreaherald\.com|koreatimes\.co\.kr|japantimes\.co\.jp|taipeitimes\.com|focustaiwan\.tw|digitimes\.com|nikkei\.com|asia\.nikkei\.com|thenationalnews\.com|gulfnews\.com|khaleejtimes\.com)$/;

/**
 * Drapeau d'une news lue dans sa langue : français, ou anglais avec le pays du média (domaine de l'article).
 * `url` : lien de l'article principal ; `host` : média d'origine quand l'article vient d'un agrégateur.
 */
export function nativeFlag(isFrench: boolean, url: string | null | undefined, host?: string | null): string {
  if (isFrench) return "fr";
  let h = (host ?? "").toLowerCase();
  if (!h && url) {
    try {
      h = new URL(url).hostname.toLowerCase();
    } catch {
      h = "";
    }
  }
  h = h.replace(/^www\./, "");
  if (GB_HOSTS.test(h)) return "en-GB";
  if (IN_HOSTS.test(h)) return "en-IN";
  // Autres pays anglophones repérables (Australie, Canada, Irlande, Singapour…) : pas de drapeau américain trompeur
  for (const [re, code] of EN_COUNTRY) if (re.test(h)) return code;
  if (OTHER_EN_HOSTS.test(h)) return "en";
  return "en-US";
}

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
  fr: (
    <>
      <rect width="10" height="20" fill="#002395" />
      <rect x="10" width="10" height="20" fill="#fff" />
      <rect x="20" width="10" height="20" fill="#ED2939" />
    </>
  ),
  "en-US": (
    <>
      <rect width="30" height="20" fill="#fff" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} y={(i * 20) / 6.5} width="30" height={20 / 13} fill="#B22234" />
      ))}
      <rect width="13" height={(20 * 7) / 13} fill="#3C3B6E" />
      <g fill="#fff">
        {[2, 5, 8, 11].flatMap((x) => [2.2, 5.4, 8.6].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.7" />))}
      </g>
    </>
  ),
  "en-GB": (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#fff" strokeWidth="4" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#C8102E" strokeWidth="1.6" />
      <path d="M15 0v20M0 10h30" stroke="#fff" strokeWidth="6" />
      <path d="M15 0v20M0 10h30" stroke="#C8102E" strokeWidth="3.4" />
    </>
  ),
  "en-IN": (
    <>
      <rect width="30" height="6.67" fill="#FF9933" />
      <rect y="6.67" width="30" height="6.67" fill="#fff" />
      <rect y="13.33" width="30" height="6.67" fill="#138808" />
      <circle cx="15" cy="10" r="2.6" fill="none" stroke="#000080" strokeWidth="0.7" />
      <circle cx="15" cy="10" r="0.6" fill="#000080" />
    </>
  ),
};
FLAG.pt = FLAG["pt-BR"];
FLAG["en-TW"] = FLAG["zh-TW"];
FLAG["en-JP"] = FLAG.ja;
FLAG["en-KR"] = FLAG.ko;
FLAG["en-CN"] = FLAG.zh;
FLAG["en-HK"] = (
  <>
    <rect width="30" height="20" fill="#DE2910" />
    <g fill="#fff">
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} cx="15" cy="7.2" rx="1.5" ry="2.8" transform={`rotate(${a} 15 10)`} />
      ))}
    </g>
  </>
);
FLAG["en-SG"] = (
  <>
    <rect width="30" height="10" fill="#EF3340" />
    <rect y="10" width="30" height="10" fill="#fff" />
    <circle cx="6.5" cy="5" r="3.3" fill="#fff" />
    <circle cx="7.8" cy="5" r="3.1" fill="#EF3340" />
    <g fill="#fff">
      {[[10, 2.6], [12, 4], [11.2, 6.3], [8.8, 6.3], [8, 4]].map(([x, y]) => (
        <circle key={`${x}`} cx={x} cy={y} r="0.6" />
      ))}
    </g>
  </>
);
FLAG["en-AU"] = (
  <>
    <rect width="30" height="20" fill="#012169" />
    <path d="M0 0 15 10M15 0 0 10" stroke="#fff" strokeWidth="2" />
    <path d="M0 0 15 10M15 0 0 10" stroke="#C8102E" strokeWidth="0.8" />
    <path d="M7.5 0v10M0 5h15" stroke="#fff" strokeWidth="3" />
    <path d="M7.5 0v10M0 5h15" stroke="#C8102E" strokeWidth="1.7" />
    <g fill="#fff">
      <circle cx="7.5" cy="15" r="1.6" />
      {[[22.5, 4], [19.5, 9], [25.5, 8], [22.5, 16], [24, 11.5]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="0.9" />
      ))}
    </g>
  </>
);
FLAG["en-CA"] = (
  <>
    <rect width="30" height="20" fill="#fff" />
    <rect width="7.5" height="20" fill="#D80621" />
    <rect x="22.5" width="7.5" height="20" fill="#D80621" />
    <path d="M15 4.2l1.1 2.2 1.4-.6-.5 3 1.9-1.6.5 1.2 1.6-.3-.6 1.9.9.5-3 2.4.3 1.2-3.2-.4v2.8h-.8v-2.8l-3.2.4.3-1.2-3-2.4.9-.5-.6-1.9 1.6.3.5-1.2 1.9 1.6-.5-3 1.4.6z" fill="#D80621" />
  </>
);
FLAG["en-IE"] = (
  <>
    <rect width="10" height="20" fill="#169B62" />
    <rect x="10" width="10" height="20" fill="#fff" />
    <rect x="20" width="10" height="20" fill="#FF883E" />
  </>
);
FLAG["en-AE"] = (
  <>
    <rect width="30" height="6.67" fill="#00732F" />
    <rect y="6.67" width="30" height="6.67" fill="#fff" />
    <rect y="13.33" width="30" height="6.67" fill="#000" />
    <rect width="8" height="20" fill="#FF0000" />
  </>
);

/**
 * Drapeau de la langue d'origine, avec l'info-bulle « Traduit du japonais par l'IA ».
 * Pour une langue sans drapeau dessiné, une étiquette du code (« FI »), jamais rien d'illisible.
 */
export function LangFlag({ lang, className = "" }: { lang: string; className?: string }) {
  const label = NATIVE[lang] ?? `Traduit ${fromLang(lang)} par l'IA`;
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
