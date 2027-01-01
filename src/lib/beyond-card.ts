/**
 * Onglets Contexte et Lecture de la carte, pour Beyond 2D (demande d'Emmanuel, 1/01/2027) : le même contenu que sur le
 * site (CarteSite et SourceDetails), en données. Aucune IA. Les scores et l'heure sont déjà dans la news.
 */
import { DISCUSSION_KINDS, RELIABILITY, signalsOf, timelineOf, type Cluster, type describe } from "@/components/NewsCard";
import type { ArticleText } from "@/lib/article-read";
import { isFrench } from "@/lib/lang";
import { mostlyNonLatin, spaceFlags } from "@/lib/script";
import { RESUME_FR_MAX, RESUME_MAX, cut, dubai, type BeyondContexte, type BeyondLecture, type BeyondNews } from "@/lib/beyond-format";

const minutes = (t: string) => Math.max(1, Math.round(t.split(/\s+/).length / 220));

/** Jamais un texte en écriture étrangère (règle du 28/11) */
const latin = (t: string | null | undefined) => (t && !mostlyNonLatin(t) ? t : null);

/** Source principale de la carte, sauf si c'est une discussion (Hacker News) : alors le média de l'article, quand on l'a */
export function mainSourceOf(c: Cluster, d: ReturnType<typeof describe>): string | null {
  const talk = new Set(c.articles.flatMap((a) => a.mentions).flatMap((m) => (m.sources && DISCUSSION_KINDS.has(m.sources.kind) ? [m.sources.name] : [])));
  if (!d.mainSource || !talk.has(d.mainSource)) return d.mainSource;
  return d.sources.find((s) => s.url === d.href && !talk.has(s.name))?.name ?? d.mainSource;
}

/** Résumé et version française, les mêmes dans news.jsonl et dans les fichiers du Fil ; un champ vide est absent */
export function textesOf(c: Cluster, d: ReturnType<typeof describe>, titreMax: number): Pick<BeyondNews, "resume" | "resume_langue" | "titre_fr" | "resume_fr"> {
  const texte = cut(spaceFlags((d.originalIsFrench ? c.summary_fr || d.excerpt : d.excerpt || c.summary_fr) ?? ""), RESUME_MAX);
  const resume = mostlyNonLatin(texte) ? "" : texte;
  // Résumé français sous un titre anglais, à signaler dans Beyond : pas de texte anglais (Google News répète le titre),
  // ou extrait pris dans un article français du même groupe
  const resumeEnFrancais = Boolean(resume) && !d.originalIsFrench && (!d.excerpt || isFrench(resume));
  // Choix Anglais | Français (D-0168), comme canSwitch dans CarteSite : ce que la carte montre en français
  const bascule = !d.originalIsFrench && Boolean(c.title_fr || c.summary_fr);
  const titreFr = bascule ? cut(spaceFlags(c.title_fr || d.title), titreMax) : "";
  const resumeFr = bascule ? cut(spaceFlags(c.summary_fr || d.excerpt || ""), RESUME_FR_MAX) : "";
  return {
    ...(resume && { resume, ...(resumeEnFrancais && { resume_langue: "fr" as const }) }),
    ...(titreFr && !mostlyNonLatin(titreFr) && { titre_fr: titreFr, ...(resumeFr && !mostlyNonLatin(resumeFr) && { resume_fr: resumeFr }) }),
  };
}

export function contexteOf(c: Cluster, d: ReturnType<typeof describe>, now: number): BeyondContexte {
  const s = signalsOf(c, d, now);
  const pourquoi = latin(c.why_fr?.trim());
  return {
    ...(pourquoi && { pourquoi }),
    confiance: { niveau: s.stamp, texte: s.trustLine },
    chronologie: timelineOf(c, d).map((e) => ({
      date: dubai(Date.parse(e.at)),
      type: e.kind,
      nom: e.label,
      ...(e.url && { adresse: e.url }),
      ...(e.reliability > 0 && { fiabilite: e.reliability, fiabilite_texte: RELIABILITY[e.reliability] }),
      ...(e.seen && { heure_de_reperage: true as const }),
      ...(e.detail && { detail: e.detail }),
      ...(e.discussion && { discussion: e.discussion }),
      ...(e.quote && { citation: e.quote }),
    })),
    reperee: dubai(Date.parse(c.first_seen_at)),
  };
}

/** Version longue et ses intertitres, à défaut l'article lisible sur le site ; rien sinon (bouton Lecture absent) */
export function lectureOf(c: Cluster, article: ArticleText | null): BeyondLecture | null {
  const long = c.long_fr?.trim();
  if (long) {
    const paras = long.split(/\n+/).flatMap((p) => p.trim() || []);
    const heads = new Map((c.long_heads ?? []).filter((h) => h.at > 0 && h.at < paras.length).map((h) => [h.at, h.t]));
    const parties: BeyondLecture["parties"] = [];
    paras.forEach((p, i) => {
      if (!latin(p)) return;
      const titre = latin(heads.get(i));
      if (titre || !parties.length) parties.push({ ...(titre && { titre }), paragraphes: [p] });
      else parties[parties.length - 1].paragraphes.push(p);
    });
    if (!parties.length) return null;
    return { type: "version_longue", mention: "Version longue rédigée par l'IA d'après l'article", minutes: minutes(long), parties };
  }
  if (article?.status !== "ok") return null;
  return {
    type: "article",
    mention: `Article${article.source ? ` · ${article.source}` : ""}`,
    minutes: minutes(article.paragraphs.join(" ")),
    parties: [{ paragraphes: article.paragraphs }],
  };
}
