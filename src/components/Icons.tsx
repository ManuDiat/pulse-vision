/**
 * Icônes de Pulse Vision, style « Ligne claire » (dessiné avec Codex) : trait fin de 1,5,
 * extrémités arrondies, couleur héritée du texte. Les icônes génériques viennent de Lucide,
 * réglées sur le même trait pour rester cohérentes. Toujours décoratives : le texte voisin
 * porte le sens.
 */
import type { SVGProps } from "react";
import {
  Archive,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Sun,
  ArrowLeft,
  ArrowRight,
  Bot,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  CircleAlert,
  Clock,
  Cpu,
  Inbox,
  Microscope,
  Radar,
  Plus,
  Scale,
  Search,
  Tag,
  Trash2,
  TriangleAlert,
  Wrench,
  type LucideIcon,
  TrendingUp,
  Milestone,
  CalendarPlus,
  Pencil,
  TrendingDown,
  Check,
  MessagesSquare,
  Newspaper,
  Globe,
  AtSign,
  FlaskConical,
  FlaskRound,
  Pin,
  PanelLeftClose,
  PanelLeftOpen,
  PinOff,
  Users,
  Link as LinkIcon,
  RefreshCw,
  X as XMark,
  Lightbulb,
  ArrowUp,
  ArrowDown,
  LayoutGrid,
  ClipboardList,
  Undo2,
  CircleHelp,
  Activity,
} from "lucide-react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, className = "", ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconInteresting = (p: P) => <Svg {...p}><path d="M6 4h12v17l-6-4-6 4z" /></Svg>;
export const IconNotForMe = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M8 12h8" /></Svg>;
export const IconHot = (p: P) => (
  <Svg {...p}><path d="M13 2c1 5-3 6-2 10 2-1 3-3 4-5 2 2 5 5 4 9a7.2 7.2 0 0 1-14-2c0-4 3-6 4-8 0 3 1 4 1 4s3-4 3-8z" /></Svg>
);
export const IconNew = (p: P) => <Svg {...p}><path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z" /></Svg>;
export const IconLanguage = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></Svg>;
export const IconBriefing = (p: P) => <Svg {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M7 9h10M7 13h4m3 0h3M7 16h4" /></Svg>;
export const IconFeed = (p: P) => <Svg {...p}><path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14" /><circle cx="6" cy="18" r="1.5" /></Svg>;
/** Tri rapide : une carte et quatre directions, même trait */
export const IconSort = (p: P) => <Svg {...p}><rect x="8" y="8" width="8" height="8" rx="1.5" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" /></Svg>;
export const IconSettings = (p: P) => <Svg {...p}><path d="M3 7h4m6 0h8M3 17h10m6 0h2" /><circle cx="10" cy="7" r="3" /><circle cx="16" cy="17" r="3" /></Svg>;
export const IconSources = (p: P) => <Svg {...p}><path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" /></Svg>;
export const IconExternal = (p: P) => <Svg {...p}><path d="M14 4h6v6m0-6-10 10m0-8H5v13h13v-5" /></Svg>;
/** Accueil : une maison, même trait */
export const IconHome = (p: P) => <Svg {...p}><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" /></Svg>;
/** Question suivie : bulle avec point d'interrogation */
export const IconQuestion = (p: P) => (
  <Svg {...p}>
    <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6l-4.5 3.5V17H6a2 2 0 0 1-2-2z" />
    <path d="M10 8.8a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.3" />
    <path d="M12 14.2h.01" />
  </Svg>
);
/** Aperçu de l'affaire (dessiné avec Codex, 30/11) : un dossier à onglet */
export const IconCase = (p: P) => <Svg {...p}><path d="M3 18V6a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></Svg>;
/** Chronologie de l'affaire dans la loupe (Codex, 30/11) : une frise verticale à jalons */
export const IconTimeline = (p: P) => (
  <Svg {...p}><circle cx="6" cy="5" r="1.75" /><circle cx="6" cy="12" r="1.75" /><circle cx="6" cy="19" r="1.75" /><path d="M6 6.75v3.5m0 3.5v3.5M12 5h8m-8 7h6m-6 7h8" /></Svg>
);
/** Version longue (Codex, 30/11) : une page de texte */
export const IconLongRead = (p: P) => <Svg {...p}><rect x="5.5" y="2.5" width="13" height="19" rx="1.75" /><path d="M9 7h4m-4 3.5h6M9 14h6m-6 3.5h5" /></Svg>;
/** À quoi sert cette vue */
export const IconInfo = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8.5v.01" /></Svg>;
/** Plus d'options */
export const IconMore = (p: P) => (
  <Svg {...p}><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></Svg>
);
/** Marque « Œil de veille » */
export const IconBrand = (p: P) => <Svg {...p}><path d="M2 12Q12-2 22 12Q12 26 2 12z" /><circle cx="12" cy="12" r="3" /></Svg>;

/** Icône Lucide réglée sur le trait de la maison. */
function lucide(I: LucideIcon) {
  const Wrapped = ({ size = 16, className = "" }: { size?: number; className?: string }) => (
    <I size={size} strokeWidth={1.5} aria-hidden="true" focusable="false" className={`shrink-0 ${className}`} />
  );
  return Wrapped;
}

export const IconChevron = lucide(ChevronDown);
export const IconPrev = lucide(ArrowLeft);
export const IconNext = lucide(ArrowRight);
export const IconError = lucide(CircleAlert);
export const IconWarning = lucide(TriangleAlert);
export const IconClock = lucide(Clock);
export const IconEmpty = lucide(Inbox);
export const IconAdd = lucide(Plus);
export const IconArchive = lucide(Archive);
export const IconSearch = lucide(Search);
/** Sujet suivi */
export const IconFollow = lucide(Radar);
export const IconDelete = lucide(Trash2);
export const IconMilestone = lucide(Milestone);
export const IconViews = lucide(LayoutGrid);
/** Bilan du lundi (menu) */
export const IconReport = lucide(ClipboardList);
export const IconStatus = lucide(Activity);
/** Labo (modes d'accueil expérimentaux) */
export const IconLab = lucide(FlaskRound);
/** Menu : épingler une page en haut, la retirer */
export const IconPin = lucide(Pin);
export const IconUnpin = lucide(PinOff);
/** Menu : replier en rail d'icônes, déplier */
export const IconCollapse = lucide(PanelLeftClose);
export const IconExpand = lucide(PanelLeftOpen);
export const IconTag = lucide(Tag);
export const IconKeyDate = lucide(CalendarPlus);
export const IconEdit = lucide(Pencil);
export const IconTrendUp = lucide(TrendingUp);
export const IconTrendDown = lucide(TrendingDown);
export const IconSun = lucide(Sun);
export const IconCloudSun = lucide(CloudSun);
export const IconCloud = lucide(Cloud);
export const IconRain = lucide(CloudRain);
export const IconStorm = lucide(CloudLightning);
/** Posts X (réseau social) */
export const IconSocial = lucide(MessagesSquare);
export const IconArticle = lucide(Newspaper);

const CATEGORY: Record<string, LucideIcon> = {
  llm: Cpu,
  recherche: Microscope,
  robotique: Bot,
  outils: Wrench,
  business: ChartNoAxesColumnIncreasing,
  regulation: Scale,
};
/** Icône d'un thème (Tag pour un thème ajouté plus tard dans les Réglages). */
export function CategoryIcon({ slug, size = 16, className }: { slug: string; size?: number; className?: string }) {
  const I = lucide(CATEGORY[slug] ?? Tag);
  return <I size={size} className={className} />;
}
export const IconCheck = lucide(Check);

/** Réglages des sources : familles et actions */
export const IconSite = lucide(Globe);
export const IconAccount = lucide(AtSign);
export const IconResearch = lucide(FlaskConical);
export const IconCommunity = lucide(Users);
export const IconLink = lucide(LinkIcon);
export const IconRetry = lucide(RefreshCw);
export const IconClose = lucide(XMark);
/** Annuler la dernière réponse (Réglages > Contrôle) */
export const IconUndo = lucide(Undo2);
/** « Je ne sais pas » (Réglages > Contrôle) */
export const IconUnsure = lucide(CircleHelp);
export const IconIdea = lucide(Lightbulb);
export const IconUp = lucide(ArrowUp);
export const IconDown = lucide(ArrowDown);

/** Icônes du bloc « Vues utiles » d'un sujet suivi (même trait « Ligne claire ») */
const TOPIC_VIEW_PATHS: Record<string, React.ReactNode> = {
  metro: <><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /><path d="M7 12h3m4 0h3" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4m8-4v4" /><path d="M8 14h2m4 0h2m-8 3h2" /></>,
  frise: <><path d="M3 18h18" /><path d="M6 18v-6m6 6V6m6 12v-9" /><circle cx="6" cy="10.5" r="1.5" /><circle cx="12" cy="4.5" r="1.5" /><circle cx="18" cy="7.5" r="1.5" /></>,
  lines: <path d="M4 6h16M4 10h12M4 14h16M4 18h9" />,
  graph: <><circle cx="12" cy="12" r="2.5" /><circle cx="5" cy="5" r="2" /><circle cx="19" cy="6" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18.5" cy="18" r="1.5" /><path d="m6.5 6.5 3.7 3.7m7.3-3-3.5 3.3m-6.6 6.6 3-3m3.3 1.3 2.6 2.6" /></>,
  tree: <><circle cx="12" cy="4.5" r="1.5" /><path d="M12 6v4m0 0-6 5m6-5 6 5m-6-5v5" /><circle cx="6" cy="17" r="1.5" /><circle cx="12" cy="17" r="1.5" /><circle cx="18" cy="17" r="1.5" /></>,
  split: <><rect x="3" y="4.5" width="7.5" height="15" rx="1.5" /><rect x="13.5" y="4.5" width="7.5" height="15" rx="1.5" /><path d="M5.5 9h2.5m-2.5 3h2.5m8-3h2.5m-2.5 3h2.5" /></>,
  trend: <path d="m3 17 6-6 4 4 8-8m-6 0h6v6" />,
  flag: <path d="M5 21V4m0 0h11l-2 4 2 4H5" />,
  arrow: <><path d="M4 7h7a3 3 0 0 1 3 3v7" /><path d="m11 14 3 3 3-3" /><circle cx="4" cy="7" r="1" /></>,
  play: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="m10 9 5 3-5 3z" /></>,
  number: <path d="M9 4 7 20M17 4l-2 16M4 9h16M3.5 15h16" />,
};
export function TopicViewIcon({ name, size = 18, className = "" }: { name: string; size?: number; className?: string }) {
  return <Svg size={size} className={className}>{TOPIC_VIEW_PATHS[name] ?? TOPIC_VIEW_PATHS.lines}</Svg>;
}

/** Vues « site vivant » (La Une, Une à la fois, Bureau des inconnues, Banc d'essai du tri, Écran mural ambiant) */
export const IconVPlay = (p: P) => <Svg {...p}><path d="M7 4.5v15l12-7.5z" /></Svg>;
export const IconVPause = (p: P) => <Svg {...p}><path d="M8 5v14m8-14v14" /></Svg>;
export const IconVFullscreen = (p: P) => <Svg {...p}><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5" /></Svg>;
export const IconVSkip = (p: P) => <Svg {...p}><path d="M5 5l8 7-8 7M15 5v14" /></Svg>;
export const IconVLock = (p: P) => <Svg {...p}><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></Svg>;
export const IconVOpen = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" strokeDasharray="3 2.6" /></Svg>;
export const IconVHalf = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" /></Svg>;
export const IconVDone = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="m8.5 12 2.5 2.5 4.5-5" /></Svg>;
export const IconVChevronLeft = (p: P) => <Svg {...p}><path d="m14.5 6-6 6 6 6" /></Svg>;
export const IconVChevronRight = (p: P) => <Svg {...p}><path d="m9.5 6 6 6-6 6" /></Svg>;
export const IconVSun = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2m0 15v2M4.6 4.6 6 6m12 12 1.4 1.4M2.5 12h2m15 0h2M4.6 19.4 6 18M18 6l1.4-1.4" /></Svg>;
