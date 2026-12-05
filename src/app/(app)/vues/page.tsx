import { getReadLang } from "@/lib/readlang-server";
import { serverChrono } from "@/lib/server-chrono";
import Link from "next/link";
import { db } from "@/lib/supabase";
import { countPending } from "@/lib/pending";
import { nextNotationAt } from "@/components/statut/model";
import { formatTime } from "@/components/CollectStatus";
import { colorOf } from "@/components/BubbleMap";
import { IconClose, IconError, IconFollow } from "@/components/Icons";
import { FAMILIES, VIEWS, familyOf, viewBySlug, type ViewDef } from "@/lib/views";
import { VIEW_PERIODS, loadViewData, viewHref, type ViewData, type ViewPeriod } from "@/lib/viewdata";
import { getCategories } from "@/lib/shared-reads";
import { getTopics } from "@/lib/topics";
import { NOT_TOPIC_FILTERABLE, NO_PERIOD, NO_THEME, TOPIC_PERIOD, needsViewRows } from "@/lib/topicviews";
import { applyHiddenActors, visibleActors } from "@/lib/actors";
import { getHiddenActors } from "@/lib/actors-server";
import { FilterPanel, InfoButton, MoreMenu, PeriodMenu, type FilterGroup } from "./Toolbar";
import { CountOpen } from "./CountOpen";
import { ViewTime } from "./ViewTime";
import { BackToViews, RememberIndex } from "./BackToViews";
import { ViewRating } from "./ViewRating";
import { RATING_LABEL, type RatingEntry, type ViewRating as Rating } from "@/lib/viewratings";
import { CardPeek } from "./CardPeek";
import {
  BruitView,
  CarteView,
  FlashView,
  LoupeView,
  MatriceView,
  MurView,
  PileView,
  PupitreView,
  QuartiersView,
  type ViewProps,
} from "@/components/Views";
import { ClassementView, CompositionView, DispersionView, EntonnoirView, EtagesView, FiltresView, IndexView, LabosView, PalmaresView, PodiumView, PoidsPremierView, QuotasView, RangView, SeuilView, TerminalView } from "@/components/ViewsCompare";
import { ArchipelView, CalendrierView, DiptyqueView, EchosView, MetroView, MosaiqueView, RadarView, RiviereView, SemaineView, SismographesView, SujetView } from "@/components/ViewsAtlas";
import { AppartenancesView, AvantCoureursView, CheminView, CotoieView, DossiersLiesView, GrapheActeursView, MemoireActeurView, PasserellesView, PeriodiqueView, RelaisView, SkylineView, ToileView, VoisinagesView } from "@/components/ViewsLinks";
import { AccordView, CouvertureView, CroiseesView, CurseurView, DeuxPeriodesView, EssaiSujetView, ExempleView, FocusView, GoutsView, MixageView, OutilsView, RetraitView, SensibleView, SuspensView } from "@/components/ViewsYou";
import { BandeauContexteView, BourseView, DefilantView, EprouvettesView, EtagereView, FeuxView, IndexPouceView, MeteoView, NotificationView, SousPressionView, StoriesView, UneMainView, WidgetView } from "@/components/ViewsPhone";
import { CarteJourView, CarteMentaleView, IntegrationsView, KiosqueView } from "@/components/ViewsShow";
import { ContradictionsView, DansCeuxCiView, OngletsView, ProximiteView, SoustractionView } from "@/components/ViewsSearch";
import { FenetreView, IndexMiniView, KanbanView, PlateauView, VoletsView } from "@/components/ViewsFormats";
import { AccelerationsView, ArbreReprisesView, AvantApresView, CeJourLaView, DeuxRivesView, EscalierView, FluxSourcesView, LigneCourbeView, MoisPageView, SemaineSemaineView } from "@/components/ViewsReprises";
import { AvisExpositionView, BudgetDefilementView, DepuisPassageView, ErreursPronosticView, HistoriqueView, LecturesMondeView, MonJournalView, RaisonsScoreView, RegretsView, SablierView, ZonesBlanchesView } from "@/components/ViewsMoi";
import { ArgentParThemeView, BruitSourceView, CasesSansMesureView, CompteurMilliardsView, EchelleMontantsView, EffetRecrutementView, EventailView, FraicheurCompteursView, InvestisseursView, RendementSourceView, ResumeAncreView, TelegrammeView, XParThemeView } from "@/components/ViewsTextes";
import { ALirePlusTardView, AnglesMortsView, CheminsView, EcranMuralView, EditionPlieeView, LigneVieProduitView, ReprisParagrapheView, RequetesVeilleView, SagaView, TailleModelesView, VillesView } from "@/components/ViewsLecture";
import { DeuxPanneauxView, PaletteView, PremierePageBisView, SignetsView, ThemesHesitantsView, TriAveugleView } from "@/components/ViewsApp";
import { HuggingFaceView, LanguesView, PapiersView, VoixView } from "@/components/ViewsMore";
import { EnChiffresView, FacettesView, FilContinuView, LectureLongueView, ParDateView, PhrasesView } from "@/components/ViewsNav";
import { AvisDossierView, EnvahissantsView, ExAequoView, FraicheurView } from "@/components/ViewsTri";
import { SignauxView } from "@/components/ViewsSignaux";
import { CoteACoteView, DoublonsView, JournalView, LanceursView, MasquesView, RattachesView, ThermometreView, TweetNewsView, VoixOfficiellesView } from "@/components/ViewsX";
import { ChineUsaView, CohortesView, EmploisView, EuropeView, FuseauxView, LeveesView, PersistantsView, PlancherView, SansVedetteView } from "@/components/ViewsWorld";
import { BenchmarksView, CalendrierSortiesView, ConcurrentsView, CouverturesView, CourseModelesView, DirigeantsView, FicheEntrepriseView, FicheProduitView, JoursSemaineView, OuvertFermeView, StatutLancementsView, TrombinoscopeView } from "@/components/ViewsMarket";
import { BinomesView, CarteSourceView, DuelsView, EndormiesView, ExclusivitesView, HorairesView, MurSourcesView, PremiersView, SansElleView, SourceSujetView, SuiveursView, TableauSourcesView, TicketView } from "@/components/ViewsSources";
import { BristolView, ChiffresView, CitationsView, ConcordanceView, ConsequenceView, ExpressionsView, IncipitsView, LexiqueView, MargeView, OrphelinesView, SiglesView } from "@/components/ViewsWords";
import { AmpleurRecurrenteView, Courbe90View, HorsHabitudeView, IlYaUnMoisView, MotsQuiMontentView, SujetsJumeauxView } from "@/components/ViewsHistoire";
import { AgeEgalView, AuteursView, FilXView, FuitesView, ParutionView, PassagesView, PaysView, PiecesView, PostFoiView, ProprietairesView, ProvenanceView, RecruterView, RectificationsView, StabiliteView, TrousView } from "@/components/ViewsDonnees";
// Groupe C, paquet 1c : argent et produits
import { ArdoiseView, ArgentVerseView, BancView, CanauxView, CompatibilitesView, DoublesCasquettesView, NatureFondsView, RecusView, RetiresView, ValorisationView } from "@/components/ViewsArgent";
// Groupe C, paquet 1a : acteurs et lieux
import { CarnetView, ChaisesView, FaceAFaceView, InteretsView, MandatsView, OrganigrammeView, PositionsView, QuiDecideView, RachatsView, VaguesView } from "@/components/ViewsActeurs";
import { AtlasCalculView, IciAilleursView, PaysSansRelaisView, TerrainsView, TerritoiresView } from "@/components/ViewsLieux";
import { AnneauxView, DemiVieView, DureesView, HeuresView, HorlogeView, IntervallesView, NuitView, SilenceView } from "@/components/ViewsTime";
// Groupe C, paquet 2 : passe par dossier
import { AnnuleesView, ApportView, BarreView, ConditionsView, DiffereesView, EnVigueurView, PapierUsageView, PrecedentsView, PromessesEchuesView, QuestionsView, RicochetsView, SuitesView } from "@/components/ViewsDossiers";
// Groupe C, paquet 1b
import { AgendaView, DatesDeplaceesView, DepartsView, MaturationView, ProcesView, StatutView } from "@/components/ViewsStatut";
import { BoussoleView, CertitudeView, HumeurView, LangueDocumentView, TonaliteView } from "@/components/ViewsStatut2";
// Site vivant (maquettes V12, V13, V19, V20, V23)
import { BancTriView, EcranAmbiantView, InconnuesView, LaUneView, UneALaFoisView } from "@/components/ViewsVivant";

export const dynamic = "force-dynamic";

// Page « Vues » : toutes les manières de regarder les news qu'Emmanuel a voulu essayer.
// Chaque ouverture d'une vue est comptée (view_usage) pour retirer plus tard celles qui ne servent pas.
const COMPONENTS: Record<string, (p: ViewProps) => React.ReactNode | Promise<React.ReactNode>> = {
  carte: CarteView,
  quartiers: QuartiersView,
  loupe: LoupeView,
  matrice: MatriceView,
  mur: MurView,
  pupitre: PupitreView,
  flash: FlashView,
  bruit: BruitView,
  pile: PileView,
  silence: SilenceView,
  durees: DureesView,
  intervalles: IntervallesView,
  anneaux: AnneauxView,
  horloge: HorlogeView,
  nuit: NuitView,
  "demi-vie": DemiVieView,
  heures: HeuresView,
  "loupe-semaine": SemaineView,
  sujet: SujetView,
  "graphe-acteurs": GrapheActeursView,
  cotoie: CotoieView,
  chemin: CheminView,
  "dossiers-lies": DossiersLiesView,
  passerelles: PasserellesView,
  appartenances: AppartenancesView,
  voisinages: VoisinagesView,
  toile: ToileView,
  skyline: SkylineView,
  periodique: PeriodiqueView,
  "memoire-acteur": MemoireActeurView,
  "avant-coureurs": AvantCoureursView,
  relais: RelaisView,
  accord: AccordView,
  suspens: SuspensView,
  exemple: ExempleView,
  gouts: GoutsView,
  retrait: RetraitView,
  croisees: CroiseesView,
  couverture: CouvertureView,
  sensible: SensibleView,
  curseur: CurseurView,
  "deux-periodes": DeuxPeriodesView,
  "essai-sujet": EssaiSujetView,
  focus: FocusView,
  outils: OutilsView,
  mixage: MixageView,
  "index-pouce": IndexPouceView,
  "bandeau-contexte": BandeauContexteView,
  "sous-pression": SousPressionView,
  widget: WidgetView,
  stories: StoriesView,
  "une-main": UneMainView,
  defilant: DefilantView,
  notification: NotificationView,
  etagere: EtagereView,
  eprouvettes: EprouvettesView,
  meteo: MeteoView,
  bourse: BourseView,
  feux: FeuxView,
  chiffres: ChiffresView,
  concordance: ConcordanceView,
  expressions: ExpressionsView,
  citations: CitationsView,
  lexique: LexiqueView,
  marge: MargeView,
  incipits: IncipitsView,
  sigles: SiglesView,
  bristol: BristolView,
  orphelines: OrphelinesView,
  duels: DuelsView,
  ticket: TicketView,
  binomes: BinomesView,
  "tableau-sources": TableauSourcesView,
  premiers: PremiersView,
  suiveurs: SuiveursView,
  "sans-elle": SansElleView,
  "carte-source": CarteSourceView,
  endormies: EndormiesView,
  exclusivites: ExclusivitesView,
  horaires: HorairesView,
  "mur-sources": MurSourcesView,
  "source-sujet": SourceSujetView,
  "jours-semaine": JoursSemaineView,
  couvertures: CouverturesView,
  trombinoscope: TrombinoscopeView,
  dirigeants: DirigeantsView,
  "fiche-entreprise": FicheEntrepriseView,
  "calendrier-sorties": CalendrierSortiesView,
  "fiche-produit": FicheProduitView,
  benchmarks: BenchmarksView,
  "ouvert-ferme": OuvertFermeView,
  "course-modeles": CourseModelesView,
  "statut-lancements": StatutLancementsView,
  concurrents: ConcurrentsView,
  levees: LeveesView,
  emplois: EmploisView,
  plancher: PlancherView,
  persistants: PersistantsView,
  "sans-vedette": SansVedetteView,
  cohortes: CohortesView,
  fuseaux: FuseauxView,
  "chine-usa": ChineUsaView,
  europe: EuropeView,
  provenance: ProvenanceView,
  pays: PaysView,
  proprietaires: ProprietairesView,
  fuites: FuitesView,
  "post-foi": PostFoiView,
  pieces: PiecesView,
  recruter: RecruterView,
  trous: TrousView,
  parution: ParutionView,
  stabilite: StabiliteView,
  rectifications: RectificationsView,
  passages: PassagesView,
  "age-egal": AgeEgalView,
  "fil-x": FilXView,
  auteurs: AuteursView,
  "ampleur-recurrente": AmpleurRecurrenteView,
  "il-y-a-un-mois": IlYaUnMoisView,
  "courbe-90-jours": Courbe90View,
  "mots-qui-montent": MotsQuiMontentView,
  "sujets-jumeaux": SujetsJumeauxView,
  habitude: HorsHabitudeView,
  "cote-a-cote": CoteACoteView,
  lanceurs: LanceursView,
  signaux: SignauxView,
  "tweet-news": TweetNewsView,
  "voix-officielles": VoixOfficiellesView,
  thermometre: ThermometreView,
  rattaches: RattachesView,
  doublons: DoublonsView,
  masques: MasquesView,
  journal: JournalView,
  "ex-aequo": ExAequoView,
  envahissants: EnvahissantsView,
  "avis-dossier": AvisDossierView,
  fraicheur: FraicheurView,
  "fil-continu": FilContinuView,
  "par-date": ParDateView,
  facettes: FacettesView,
  phrases: PhrasesView,
  "lecture-longue": LectureLongueView,
  "en-chiffres": EnChiffresView,
  kiosque: KiosqueView,
  "carte-jour": CarteJourView,
  "carte-mentale": CarteMentaleView,
  integrations: IntegrationsView,
  contradictions: ContradictionsView,
  proximite: ProximiteView,
  soustraction: SoustractionView,
  "dans-ceux-ci": DansCeuxCiView,
  onglets: OngletsView,
  fenetre: FenetreView,
  volets: VoletsView,
  "index-miniature": IndexMiniView,
  plateau: PlateauView,
  kanban: KanbanView,
  voix: VoixView,
  "hugging-face": HuggingFaceView,
  papiers: PapiersView,
  langues: LanguesView,
  "deux-panneaux": DeuxPanneauxView,
  signets: SignetsView,
  palette: PaletteView,
  "themes-hesitants": ThemesHesitantsView,
  "tri-aveugle": TriAveugleView,
  "premiere-page-bis": PremierePageBisView,
  escalier: EscalierView,
  "arbre-reprises": ArbreReprisesView,
  "ligne-courbe": LigneCourbeView,
  accelerations: AccelerationsView,
  "deux-rives": DeuxRivesView,
  "flux-sources": FluxSourcesView,
  "semaine-semaine": SemaineSemaineView,
  mois: MoisPageView,
  "avant-apres": AvantApresView,
  "ce-jour-la": CeJourLaView,
  "erreurs-pronostic": ErreursPronosticView,
  regrets: RegretsView,
  "raisons-score": RaisonsScoreView,
  "mon-journal": MonJournalView,
  "lectures-monde": LecturesMondeView,
  "zones-blanches": ZonesBlanchesView,
  sablier: SablierView,
  historique: HistoriqueView,
  depuis: DepuisPassageView,
  "avis-exposition": AvisExpositionView,
  "budget-defilement": BudgetDefilementView,
  "resume-ancre": ResumeAncreView,
  eventail: EventailView,
  telegramme: TelegrammeView,
  "cases-sans-mesure": CasesSansMesureView,
  "fraicheur-compteurs": FraicheurCompteursView,
  "x-par-theme": XParThemeView,
  "rendement-source": RendementSourceView,
  "bruit-source": BruitSourceView,
  "effet-recrutement": EffetRecrutementView,
  "echelle-montants": EchelleMontantsView,
  "argent-theme": ArgentParThemeView,
  "compteur-milliards": CompteurMilliardsView,
  investisseurs: InvestisseursView,
  "taille-modeles": TailleModelesView,
  "ligne-vie-produit": LigneVieProduitView,
  villes: VillesView,
  saga: SagaView,
  "reprise-paragraphe": ReprisParagrapheView,
  "requetes-veille": RequetesVeilleView,
  "a-lire-plus-tard": ALirePlusTardView,
  "ecran-mural": EcranMuralView,
  edition: EditionPlieeView,
  "angles-morts": AnglesMortsView,
  chemins: CheminsView,
  consequence: ConsequenceView,
  archipel: ArchipelView,
  metro: MetroView,
  calendrier: CalendrierView,
  riviere: RiviereView,
  mosaique: MosaiqueView,
  sismographes: SismographesView,
  diptyque: DiptyqueView,
  radar: RadarView,
  echos: EchosView,
  rang: RangView,
  dispersion: DispersionView,
  "poids-premier": PoidsPremierView,
  composition: CompositionView,
  podium: PodiumView,
  classement: ClassementView,
  labos: LabosView,
  palmares: PalmaresView,
  filtres: FiltresView,
  etages: EtagesView,
  quotas: QuotasView,
  seuil: SeuilView,
  terminal: TerminalView,
  index: IndexView,
  entonnoir: EntonnoirView,
  // Groupe C, paquet 2 : passe par dossier
  ricochets: RicochetsView,
  barre: BarreView,
  questions: QuestionsView,
  apport: ApportView,
  "promesses-echues": PromessesEchuesView,
  precedents: PrecedentsView,
  conditions: ConditionsView,
  annulees: AnnuleesView,
  "papier-usage": PapierUsageView,
  differees: DiffereesView,
  "en-vigueur": EnVigueurView,
  suites: SuitesView,
  // Groupe C, paquet 1c : argent et produits
  banc: BancView,
  "argent-verse": ArgentVerseView,
  "nature-fonds": NatureFondsView,
  "doubles-casquettes": DoublesCasquettesView,
  valorisation: ValorisationView,
  canaux: CanauxView,
  retires: RetiresView,
  compatibilites: CompatibilitesView,
  recus: RecusView,
  ardoise: ArdoiseView,
  // Groupe C, paquet 1b
  agenda: AgendaView,
  statut: StatutView,
  departs: DepartsView,
  boussole: BoussoleView,
  proces: ProcesView,
  "dates-deplacees": DatesDeplaceesView,
  maturation: MaturationView,
  humeur: HumeurView,
  tonalite: TonaliteView,
  "langue-document": LangueDocumentView,
  certitude: CertitudeView,
  // Groupe C, paquet 1a : acteurs et lieux
  "face-a-face": FaceAFaceView,
  acteurs: CarnetView,
  terrains: TerrainsView,
  chaises: ChaisesView,
  mandats: MandatsView,
  "qui-decide": QuiDecideView,
  positions: PositionsView,
  interets: InteretsView,
  organigramme: OrganigrammeView,
  rachats: RachatsView,
  vagues: VaguesView,
  "ici-ailleurs": IciAilleursView,
  territoires: TerritoiresView,
  "atlas-calcul": AtlasCalculView,
  "pays-sans-relais": PaysSansRelaisView,
  // Site vivant
  "la-une": LaUneView,
  "une-a-la-fois": UneALaFoisView,
  inconnues: InconnuesView,
  "banc-tri": BancTriView,
  "ecran-ambiant": EcranAmbiantView,
};
const DEFAULT_PERIOD: ViewPeriod = "24h";
const FROM_LABEL: Record<ViewDef["from"], string> = { "1": "Galerie 1", "2": "Galerie 2", "3": "Galerie 3", "4": "Galerie 4", C: "Idée de Claude" };

type Params = Record<string, string | string[] | undefined>;
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;

export default async function Vues({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const view = viewBySlug.get(one(p.v) ?? "");
  const Component = view?.ready ? COMPONENTS[view.slug] : undefined;
  if (!view || !Component) return <Index suivi={one(p.suivi)} tri={one(p.tri)} avis={one(p.avis)} usage={one(p.usage)} />;

  const supabase = db();
  // Chrono serveur : jusqu'aux news de la période (les vues qui font leurs propres lectures les font ensuite)
  const chrono = serverChrono("/vues", view.slug);
  const topicFilterable = !NOT_TOPIC_FILTERABLE.has(view.slug);
  // Lectures indépendantes en parallèle : chaque aller-retour vers la base compte dans le temps d'ouverture
  const [ratings, { data: categories }, topics, hiddenActors] = await Promise.all([
    supabase
      .from("view_ratings")
      .select("rating, note, created_at")
      .eq("view", view.slug)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(20),
    getCategories(),
    getTopics(),
    getHiddenActors(),
  ]);
  // Acteurs masqués dans Réglages : retirés de toutes les vues pour cette ouverture
  applyHiddenActors(hiddenActors);
  const history: RatingEntry[] = ((ratings.data ?? []) as { rating: Rating; note: string | null; created_at: string }[]).map((r) => ({ rating: r.rating, note: r.note, at: r.created_at }));
  const usesPeriod = !NO_PERIOD.has(view.slug);
  const usesTheme = !NO_THEME.has(view.slug);
  const asked = one(p.periode);
  const period: ViewPeriod = asked && Object.hasOwn(VIEW_PERIODS, asked) ? (asked as ViewPeriod) : DEFAULT_PERIOD;
  const [periodLabel, hours] = VIEW_PERIODS[period];
  const cats = (categories ?? []) as { slug: string; name: string }[];
  // Filtres à plusieurs valeurs (theme=llm,outils ; suivi=… ; acteur=…), validés contre les listes connues
  // Seuls les choix connus sont gardés (thèmes, sujets, acteurs existants) : pas besoin d'autre plafond
  const many = (v: string | undefined) => [...new Set((v ?? "").slice(0, 2000).split(",").filter(Boolean))];
  const themes = usesTheme ? cats.filter((c) => many(one(p.theme)).includes(c.slug)) : [];
  const actorChoices = visibleActors(hiddenActors, topics.map((t) => t.name));
  const followedList = topicFilterable ? topics.filter((t) => many(one(p.suivi)).includes(t.slug)) : [];
  const actorList = topicFilterable ? actorChoices.filter((a) => many(one(p.acteur)).includes(a.slug)) : [];
  const followed = followedList[0] ?? null;
  const lostTopic = topicFilterable && many(one(p.suivi)).length > followedList.length;
  const readLang = await getReadLang();
  // Les vues qui font leurs propres lectures (sans `rows` ni `dossiers`) ne chargent pas les news de la période
  const withRows = needsViewRows(view.slug);
  const [{ rows, dossiers, error }, pendingCount]: [ViewData, number] = await Promise.all([
    withRows
      ? loadViewData(
          supabase,
          hours,
          themes.map((c) => c.slug),
          followedList.map((t) => t.id),
          readLang,
          actorList.map((a) => a.test),
        )
      : Promise.resolve({ rows: [], dossiers: new Map(), error: null } as ViewData),
    // News de la période pas encore notées : les vues ne calculent que sur des news notées, on dit seulement combien attendent
    withRows && usesPeriod
      ? countPending(supabase, hours, themes.map((c) => c.slug))
      : Promise.resolve(0),
  ]);
  chrono.done();
  // Seuls des paramètres validés arrivent aux vues : identifiants entiers, choix dans une liste fermée
  const id = (v: string | undefined) => (v && /^\d{1,12}$/.test(v) ? v : undefined);
  const short = (v: string | undefined, re: RegExp) => (v && re.test(v) ? v : undefined);
  const jour = one(p.jour);
  const sujet = one(p.sujet);
  const params = {
    news: id(one(p.news)),
    dossier: id(one(p.dossier)),
    min: one(p.min),
    tiroir: one(p.tiroir),
    jour: jour && /^\d$/.test(jour) ? jour : undefined,
    sujet: sujet && /^[a-z0-9-]{1,48}$/.test(sujet) ? sujet : undefined,
    f: short(one(p.f), /^[a-z,-]{1,80}$/),
    ordre: short(one(p.ordre), /^[a-z,]{1,16}$/),
    tri: short(one(p.tri), /^[a-z]{1,10}$/),
    mix: short(one(p.mix), /^\d{1,3}$/),
    poids: short(one(p.poids), /^[a-z0-9-]{1,40}:[0-3](,[a-z0-9-]{1,40}:[0-3]){0,15}$/),
    a: short(one(p.a), /^[a-z0-9-]{1,32}$/),
    b: short(one(p.b), /^[a-z0-9-]{1,32}$/),
    mot: short(one(p.mot)?.trim().toLowerCase(), /^[\p{Ll}\p{N}][\p{Ll}\p{N}-]{1,39}$/u),
    q: short(one(p.q)?.replace(/\s+/g, " ").trim(), /^[\p{L}\p{N}][\p{L}\p{N} '’-]{0,79}$/u),
    date: short(one(p.date), /^\d{4}-\d{2}-\d{2}$/),
  };
  const csv = (xs: string[]) => (xs.length ? xs.join(",") : undefined);
  const base = {
    periode: period === DEFAULT_PERIOD ? undefined : period,
    theme: csv(themes.map((c) => c.slug)),
    suivi: csv(followedList.map((t) => t.slug)),
    acteur: csv(actorList.map((a) => a.slug)),
  };
  const names = (xs: string[]) => (xs.length <= 2 ? xs.join(" et ") : `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}`);
  const subjects = [...followedList.map((t) => t.name), ...actorList.map((a) => a.name)];
  const scope = `${subjects.length ? `sur ${names(subjects)}, ` : ""}${period === "7j" ? "sur 7 jours" : `sur ${periodLabel}`}${themes.length ? ` en ${names(themes.map((c) => c.name))}` : ""}`;
  // Lien qui garde tout sauf ce qui change ; changer de sujet oublie le choix local de la carte d'un sujet
  const href = (change: Partial<typeof base>) => viewHref({ ...base, ...change }, view.slug, "suivi" in change || "acteur" in change ? { ...params, sujet: undefined } : params);
  const without = (key: "theme" | "suivi" | "acteur", value: string) => href({ [key]: csv((base[key] ?? "").split(",").filter((x) => x && x !== value)) });
  const tokens = [
    ...themes.map((c) => ({ key: `t-${c.slug}`, label: c.name, color: colorOf(c.slug), href: without("theme", c.slug), mine: false })),
    ...followedList.map((t) => ({ key: `s-${t.slug}`, label: t.name, color: "var(--color-accent)", href: without("suivi", t.slug), mine: true })),
    ...actorList.map((a) => ({ key: `a-${a.slug}`, label: a.name, color: "var(--color-subtle)", href: without("acteur", a.slug), mine: false })),
  ];
  const groups: FilterGroup[] = [];
  if (usesTheme) groups.push({ key: "theme", title: "Thèmes", options: cats.map((c) => ({ id: c.slug, label: c.name, color: colorOf(c.slug) })), selected: themes.map((c) => c.slug) });
  if (topicFilterable && topics.length) groups.push({ key: "suivi", title: "Mes sujets", hint: "créés par toi", options: topics.map((t) => ({ id: t.slug, label: t.name, color: "var(--color-accent)" })), selected: followedList.map((t) => t.slug) });
  if (topicFilterable) groups.push({ key: "acteur", title: "Acteurs repérés", hint: "automatiques, réglables dans Réglages", options: actorChoices.map((a) => ({ id: a.slug, label: a.name })), selected: actorList.map((a) => a.slug) });

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <header className="flex flex-col gap-3 border-b border-line pb-4">
        <CountOpen slug={view.slug} />
        <ViewTime slug={view.slug} />
        <CardPeek />
        <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-72 items-center gap-1.5">
            <BackToViews fallback={followed ? `/vues?suivi=${encodeURIComponent(followed.slug)}` : "/vues"} slug={view.slug} />
            <h1 className="m-0 min-w-0 font-serif text-3xl/9 font-bold md:text-4xl/10">{view.name}</h1>
            <InfoButton question={view.question} />
          </div>
          <div className="flex items-center gap-2">
            {usesPeriod && (
              <PeriodMenu
                current={VIEW_PERIODS[period][0]}
                items={(Object.keys(VIEW_PERIODS) as ViewPeriod[]).map((k) => ({ key: k, label: VIEW_PERIODS[k][0], on: period === k, href: href({ periode: k === DEFAULT_PERIOD ? undefined : k }) }))}
              />
            )}
            {groups.length > 0 && (
              <FilterPanel groups={groups} note={groups.some((g) => g.key !== "theme") ? "Sujets et acteurs se cumulent : la vue garde les news qui parlent d'au moins un d'entre eux, puis seulement dans les thèmes cochés." : undefined} />
            )}
            <MoreMenu>
              <ViewRating key={view.slug} slug={view.slug} initial={history} loadError={!!ratings.error} bare />
            </MoreMenu>
          </div>
        </div>
        {(tokens.length > 0 || lostTopic || !usesPeriod) && (
          <div className="flex flex-wrap items-center gap-1.5 md:pl-11">
            {tokens.map((tk) => (
              <Link key={tk.key} href={tk.href} aria-label={`Retirer le filtre ${tk.label}`} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line-strong bg-card pl-2.5 pr-2 text-xs text-body hover:border-subtle hover:text-fg">
                <span className="inline-block size-2 rounded-full" style={{ background: tk.color }} aria-hidden="true" />
                {tk.mine && <IconFollow size={12} />}
                {tk.label}
                <IconClose size={12} className="text-subtle" />
              </Link>
            ))}
            {tokens.length > 1 && (
              <Link href={href({ theme: undefined, suivi: undefined, acteur: undefined })} className="px-1.5 text-xs text-subtle underline decoration-line-strong underline-offset-4 hover:text-fg">
                Tout effacer
              </Link>
            )}
            {followed && followedList.length === 1 && !actorList.length && (
              <Link href={`/fil?sujet=${encodeURIComponent(followed.slug)}`} className="px-1.5 text-xs text-accent-fg underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                Page {followed.name}
              </Link>
            )}
            {lostTopic && <span className="text-xs text-subtle">Un sujet suivi a été renommé ou retiré : il n&apos;est plus filtré.</span>}
            {!usesPeriod && !tokens.length && <span className="text-xs text-subtle">Cette vue a sa propre fenêtre de temps : pas de choix de période ici.</span>}
          </div>
        )}
      </header>
      {error ? (
        <p role="alert" className="m-0 flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-100">
          <IconError /> Impossible de charger les news : {error.message}
        </p>
      ) : (
        <>
          {pendingCount > 0 && (
            <p className="m-0 text-sm text-subtle">
              {pendingCount === 1 ? "1 news arrivée attend" : `${pendingCount} news arrivées attendent`} le prochain tri, à {formatTime(new Date(nextNotationAt(Date.now())))} : cette vue les
              comptera ensuite.{" "}
              <Link href="/#en-attente" className="text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                Les voir en version brute
              </Link>
            </p>
          )}
          <Component supabase={supabase} rows={rows} dossiers={dossiers} cats={cats} scope={scope} params={params} base={base} readLang={readLang} />
        </>
      )}
    </div>
  );
}

type Usage = { opens: number; opens30: number; seconds: number; last: string | null };
type Current = { rating: Rating; note: string | null; at: string };
const SORTS = {
  famille: "Par famille",
  ouvertures: "Plus ouvertes",
  moins: "Moins ouvertes",
  recentes: "Vues récemment",
  temps: "Plus de temps passé",
  avis: "Par avis",
} as const;
type Sort = keyof typeof SORTS;
const AVIS = { utile: "Utile", bof: "Bof", retirer: "À retirer", sans: "Sans avis" } as const;
type AvisFilter = keyof typeof AVIS;
// Par avis : d'abord ce qui est à retirer, pour faire le ménage, les vues sans avis à la fin
const AVIS_ORDER: Record<Rating | "sans", number> = { retirer: 0, bof: 1, utile: 2, sans: 3 };
const RATING_TONE: Record<Rating, string> = {
  utile: "border-emerald-400/40 text-emerald-200",
  bof: "border-accent/40 text-accent-fg",
  retirer: "border-rose-400/40 text-rose-200",
};

const duration = (s: number) => {
  if (s <= 0) return "0 min";
  if (s < 60) return "< 1 min";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};
const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Sommaire : les vues prêtes rangées par famille (ou triées par usage ou par avis), avec leur avis,
 * leurs ouvertures, le temps passé et la dernière visite ; puis celles à venir.
 * Filtres : avis (Utile, Bof, À retirer, sans avis) et « jamais ouvertes » pour faire le ménage.
 */
async function Index({ suivi, tri, avis, usage }: { suivi?: string; tri?: string; avis?: string; usage?: string }) {
  // Arrivée depuis la page d'un sujet : chaque vue s'ouvre filtrée sur lui, sur 7 jours
  const followed = suivi ? (await getTopics()).find((t) => t.slug === suivi) ?? null : null;
  const lostTopic = !!suivi && !followed;
  let sort: Sort = tri && Object.hasOwn(SORTS, tri) ? (tri as Sort) : "famille";
  let avisF: AvisFilter | null = avis && Object.hasOwn(AVIS, avis) ? (avis as AvisFilter) : null;
  let never = usage === "jamais";
  const open = (slug: string) =>
    followed && !NOT_TOPIC_FILTERABLE.has(slug) ? viewHref({ periode: TOPIC_PERIOD, suivi: followed.slug }, slug) : `/vues?v=${slug}`;
  const here = (change: { tri?: Sort; avis?: AvisFilter | null; usage?: boolean }) => {
    const q = new URLSearchParams();
    if (followed) q.set("suivi", followed.slug);
    const t = "tri" in change ? change.tri : sort;
    if (t && t !== "famille") q.set("tri", t);
    const a = "avis" in change ? change.avis : avisF;
    if (a) q.set("avis", a);
    if ("usage" in change ? change.usage : never) q.set("usage", "jamais");
    const s = q.toString();
    return s ? `/vues?${s}` : "/vues";
  };

  const ready = VIEWS.filter((v) => v.ready);
  const soon = VIEWS.filter((v) => !v.ready);
  const supabase = db();
  const [usageRes, ratingRes] = await Promise.all([
    supabase.from("view_usage_totals").select("view, opens, opens30, seconds, last_open_at"),
    supabase.from("view_ratings_current").select("view, rating, note, created_at"),
  ]);
  const stats = new Map<string, Usage>();
  for (const r of (usageRes.data ?? []) as { view: string; opens: number | null; opens30: number | null; seconds: number | null; last_open_at: string | null }[])
    stats.set(r.view, { opens: r.opens ?? 0, opens30: r.opens30 ?? 0, seconds: r.seconds ?? 0, last: r.last_open_at });
  const current = new Map<string, Current>();
  for (const r of (ratingRes.data ?? []) as { view: string; rating: Rating; note: string | null; created_at: string }[])
    current.set(r.view, { rating: r.rating, note: r.note, at: r.created_at });
  // Lecture en échec : ni « jamais ouverte » ni « sans avis » à tort (relecture Codex) ; tris et filtres concernés suspendus
  const usageOk = !usageRes.error;
  const ratingsOk = !ratingRes.error;
  const usageOf = (slug: string): Usage => stats.get(slug) ?? { opens: 0, opens30: 0, seconds: 0, last: null };
  const avisOf = (slug: string): Rating | "sans" => current.get(slug)?.rating ?? "sans";

  if (!usageOk) {
    never = false;
    if (sort !== "avis") sort = "famille";
  }
  if (!ratingsOk) {
    avisF = null;
    if (sort === "avis") sort = "famille";
  }
  const neverOpened = ready.filter((v) => usageOf(v.slug).opens === 0);
  const counts = { utile: 0, bof: 0, retirer: 0, sans: 0 } as Record<AvisFilter, number>;
  for (const v of ready) counts[avisOf(v.slug)] += 1;
  const shown = ready.filter((v) => (!avisF || avisOf(v.slug) === avisF) && (!never || usageOf(v.slug).opens === 0));
  const byName = (a: ViewDef, b: ViewDef) => a.name.localeCompare(b.name, "fr");
  const compare: Record<Exclude<Sort, "famille">, (a: ViewDef, b: ViewDef) => number> = {
    // Même compteur que celui affiché sur les cartes : ouvertures sur 30 jours
    ouvertures: (a, b) => usageOf(b.slug).opens30 - usageOf(a.slug).opens30 || byName(a, b),
    moins: (a, b) => usageOf(a.slug).opens30 - usageOf(b.slug).opens30 || byName(a, b),
    recentes: (a, b) => (usageOf(b.slug).last ?? "").localeCompare(usageOf(a.slug).last ?? "") || byName(a, b),
    temps: (a, b) => usageOf(b.slug).seconds - usageOf(a.slug).seconds || byName(a, b),
    avis: (a, b) => AVIS_ORDER[avisOf(a.slug)] - AVIS_ORDER[avisOf(b.slug)] || byName(a, b),
  };
  const flat = sort !== "famille" || never;
  const sorted = flat ? [...shown].sort(sort === "famille" ? byName : compare[sort]) : shown;

  const card = (v: ViewDef) => {
    const u = usageOf(v.slug);
    const c = current.get(v.slug);
    return (
      <li key={v.slug} id={`vue-${v.slug}`} className="scroll-mt-24">
        <Link href={open(v.slug)} className="flex h-full flex-col gap-1.5 rounded-xl border border-line bg-card p-4 transition-colors hover:border-accent/50 motion-reduce:transition-none">
          <span className="flex items-start justify-between gap-2">
            <span className="font-serif text-lg/6 font-semibold text-fg">{v.name}</span>
            {c && <span className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${RATING_TONE[c.rating]}`}>{RATING_LABEL[c.rating]}</span>}
          </span>
          <span className="text-sm text-muted">{v.question}</span>
          {c?.note && <span className="text-sm italic text-body">« {c.note} »</span>}
          <span className="mt-auto flex flex-wrap justify-between gap-x-3 gap-y-0.5 pt-1 text-xs text-subtle">
            <span>
              {flat ? FAMILIES.find((f) => f.key === familyOf(v.slug))?.name : FROM_LABEL[v.from]}
              {followed && NOT_TOPIC_FILTERABLE.has(v.slug) ? " · tous sujets" : ""}
            </span>
            {!usageOk ? (
              <span>usage indisponible</span>
            ) : u.opens === 0 ? (
              <span>jamais ouverte</span>
            ) : (
              <span className="tabular-nums">
                {plural(u.opens30, "ouverture")} · {duration(u.seconds)}
                {u.last ? ` · ${when(u.last)}` : ""}
              </span>
            )}
          </span>
        </Link>
      </li>
    );
  };
  const grid = "m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10">
      <header className="flex flex-col gap-3">
        <h1 className="m-0 font-serif text-4xl/10 font-bold md:text-5xl/[52px]">Vues</h1>
        <p className="m-0 max-w-2xl text-base text-muted">
          D&apos;autres façons de regarder les news, rangées par famille. Donne ton avis en haut de chaque vue (Utile, Bof, À retirer) ; les ouvertures et le temps passé se comptent tout seuls.
        </p>
        {lostTopic && (
          <p role="status" className="m-0 text-sm text-muted">
            Sujet suivi introuvable (renommé ou retiré) : les vues s&apos;ouvrent sur tous les sujets.
          </p>
        )}
        <RememberIndex />
        {followed && (
          <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-fg">
            <IconFollow size={16} />
            <span>
              Les vues s&apos;ouvrent filtrées sur <strong>{followed.name}</strong>, sur 7 jours. Celles marquées « tous sujets » ne se filtrent pas.
            </span>
            <Link href="/vues" className="underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
              Retirer le sujet
            </Link>
          </p>
        )}
        <p className="m-0 text-sm text-subtle">
          {ready.length} vues prêtes
          {usageOk ? ` · ${neverOpened.length} jamais ouvertes · ouvertures sur 30 jours, temps passé depuis le début` : " · compteurs indisponibles pour l'instant"}
          {ratingsOk ? "" : " · avis indisponibles pour l'instant"}
        </p>
        <nav aria-label="Trier" className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-sm text-subtle">Trier</span>
          {(Object.keys(SORTS) as Sort[]).filter((k) => k === "famille" || (k === "avis" ? ratingsOk : usageOk)).map((k) => (
            <Link key={k} href={here({ tri: k })} aria-current={sort === k ? "page" : undefined} className={chip(sort === k)}>
              {SORTS[k]}
            </Link>
          ))}
        </nav>
        <nav aria-label="Filtrer par avis et par usage" className="flex flex-wrap items-center gap-1.5">
          {ratingsOk && (
            <>
          <span className="mr-1 text-sm text-subtle">Avis</span>
          <Link href={here({ avis: null })} aria-current={!avisF ? "page" : undefined} className={chip(!avisF)}>
            Tous
          </Link>
          {(Object.keys(AVIS) as AvisFilter[]).map((k) => (
            <Link key={k} href={here({ avis: avisF === k ? null : k })} aria-current={avisF === k ? "page" : undefined} className={chip(avisF === k)}>
              {AVIS[k]} <span className="tabular-nums text-subtle">{counts[k]}</span>
            </Link>
          ))}
              <span className="mx-1 text-line-strong" aria-hidden="true">|</span>
            </>
          )}
          {usageOk && (
            <Link href={here({ usage: !never })} aria-current={never ? "page" : undefined} className={chip(never)}>
              Jamais ouvertes <span className="tabular-nums text-subtle">{neverOpened.length}</span>
            </Link>
          )}
        </nav>
      </header>
      {flat ? (
        <section aria-labelledby="liste" className="flex flex-col gap-4">
          <h2 id="liste" className="m-0 font-sans text-lg/7 font-semibold">
            {never ? "Jamais ouvertes" : SORTS[sort]}
            {avisF ? ` · ${AVIS[avisF]}` : ""} <span className="text-subtle">{sorted.length}</span>
          </h2>
          {never && <p className="m-0 -mt-2 text-sm text-muted">Pour faire le ménage : ouvre-les une fois pour juger, ou marque-les « À retirer ».</p>}
          {sorted.length ? <ul className={grid}>{sorted.map(card)}</ul> : <p className="m-0 text-sm text-muted">Aucune vue ne correspond.</p>}
        </section>
      ) : (
        <>
          {!shown.length && <p className="m-0 text-sm text-muted">Aucune vue ne correspond.</p>}
          {FAMILIES.map((f) => {
            const list = shown.filter((v) => familyOf(v.slug) === f.key);
            if (!list.length) return null;
            return (
              <section key={f.key} aria-labelledby={`fam-${f.key}`} className="flex flex-col gap-4">
                <h2 id={`fam-${f.key}`} className="m-0 font-sans text-lg/7 font-semibold">
                  {f.name} <span className="text-subtle">{list.length}</span>
                </h2>
                {f.key === "controle" && <p className="m-0 -mt-2 text-sm text-muted">Pour vérifier et régler le tri, la notation et les sources, plutôt que pour lire.</p>}
                <ul className={grid}>{list.map(card)}</ul>
              </section>
            );
          })}
        </>
      )}
      {!avisF && !never && (
        <section aria-labelledby="a-venir" className="flex flex-col gap-4">
          <h2 id="a-venir" className="m-0 font-sans text-lg/7 font-semibold">
            À venir <span className="text-subtle">{soon.length}</span>
          </h2>
          <ul className={grid}>
            {soon.map((v) => (
              <li key={v.slug} className="flex flex-col gap-1.5 rounded-xl border border-dashed border-line-strong p-4">
                <span className="font-serif text-base/6 font-semibold text-muted">{v.name}</span>
                <span className="text-sm text-subtle">{v.question}</span>
                <span className="mt-auto pt-1 text-xs text-subtle">
                  {FROM_LABEL[v.from]}
                  {v.needs ? ` · il manque ${v.needs}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
