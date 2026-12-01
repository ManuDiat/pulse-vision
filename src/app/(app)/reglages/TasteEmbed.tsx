import Link from "next/link";
import { db } from "@/lib/supabase";
import { TASTE_EMBED_POINTS } from "@/lib/tiers";
import { IconInteresting, IconNotForMe } from "@/components/Icons";
import { setTasteEmbed } from "./actions";

type Item = { id: number; title: string; taste: number };
type Report = {
  active: boolean;
  liked: number;
  rejected_taste: number;
  rejected_other: number;
  implicit: number;
  skipped?: number;
  ready: boolean;
  pairs: number;
  separation: number | null;
  top: Item[];
  bottom: Item[];
};

/** En dessous, la fiabilité affichée repose sur trop peu de news distinctes pour être stable */
const FEW_LIKED = 20;
const FEW_REJECTED = 10;

const fmt = (t: number) => `${t > 0 ? "+" : t < 0 ? "−" : ""}${Math.abs(t).toFixed(2).replace(".", ",")}`;

/**
 * Note de goût par empreintes de sens (migration 0056) : ce que le site pense qu'Emmanuel aime, d'après ses
 * votes et ses lectures, avec la mesure de sa fiabilité et l'interrupteur qui la fait compter dans l'ordre.
 */
export async function TasteEmbed() {
  const { data, error } = await db().rpc("taste_embed_report");
  if (error) console.error("taste_embed_report", error.code, error.message);
  if (error || !data)
    return (
      <p className="m-0 text-sm text-muted">
        Note de goût indisponible pour l&apos;instant.
      </p>
    );
  const r = data as Report;
  const votes = r.liked + r.rejected_taste + r.rejected_other;
  const sep = r.separation === null ? null : Math.round(r.separation * 100);
  const list = (items: Item[], tone: "yes" | "no") =>
    items.length === 0 ? (
      <p className="m-0 py-2 text-sm text-subtle">Rien à montrer pour l&apos;instant.</p>
    ) : (
      <ol className="m-0 flex list-none flex-col p-0">
        {items.map((it) => (
          <li key={it.id} className="flex items-baseline gap-3 border-b border-line/60 py-2 last:border-b-0">
            <span className={`w-12 shrink-0 text-right text-sm font-semibold tabular-nums ${tone === "yes" ? "text-fresh" : "text-muted"}`}>{fmt(it.taste)}</span>
            <Link href={`/vues?v=loupe&news=${it.id}`} className="min-w-0 text-sm text-body underline-offset-4 hover:text-fg hover:underline">
              {it.title}
            </Link>
          </li>
        ))}
      </ol>
    );
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="m-0 mb-1 text-lg font-semibold text-fg">Ce que le site pense que tu aimes</h2>
        <p className="m-0 max-w-prose text-sm text-muted">
          Chaque news reçoit une note de goût, de −1 à +1 : sa ressemblance par le sens aux news que tu as aimées (« Plus comme ça », et à
          moitié celles que tu as ouvertes, lues 20 secondes ou mises en « Lire » au tri rapide), moins sa ressemblance à celles que tu as
          rejetées pour le goût (« Moins comme ça » sans raison, ou « Pas mon goût »), et un peu à celles que tu as passées au tri rapide. 0 = une news ordinaire. Calcul gratuit, sur les empreintes de sens, sans IA payante.
        </p>
      </div>
      <dl className="m-0 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-5">
        {(
          [
            ["Votes", String(votes)],
            ["Plus comme ça", String(r.liked)],
            ["Moins, pour le goût", String(r.rejected_taste)],
            ["Lectures sans vote", String(r.implicit)],
            ["Passées au tri", String(r.skipped ?? 0)],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-lg bg-raised px-3 py-2">
            <dt className="text-xs text-subtle">{k}</dt>
            <dd className="m-0 text-xl font-semibold tabular-nums text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 max-w-prose text-sm text-muted">
        {sep === null
          ? "Fiabilité pas encore mesurable : il faut assez de « Plus comme ça » et au moins un rejet pour le goût."
          : `Fiabilité mesurée sur tes votes : ${sep} % des paires (news aimée, news rejetée) sont bien rangées, chaque paire étant notée sans ses deux news (50 % = hasard, 100 % = parfait, ${r.pairs} paires). `}
        {sep !== null && (r.liked < FEW_LIKED || r.rejected_taste < FEW_REJECTED)
          ? `Encore peu de votes (${r.liked} aimées et ${r.rejected_taste} rejetées pour le goût, il en faudrait au moins ${FEW_LIKED} et ${FEW_REJECTED}) : le chiffre bougera. `
          : ""}
        {r.rejected_other > 0 ? ` Les ${r.rejected_other} rejets pour une autre raison (hors sujet, pub, doublon…) ne comptent pas dans le goût.` : ""}
      </p>
      {!r.ready ? (
        <p className="m-0 text-sm text-subtle">La note apparaît après 5 votes, dont 3 « Plus comme ça ».</p>
      ) : (
        <div className="grid max-w-4xl gap-6 md:grid-cols-2">
          <section aria-labelledby="gout-proches">
            <h3 id="gout-proches" className="m-0 mb-1 flex items-center gap-2 text-base font-semibold text-fg">
              <IconInteresting size={16} className="text-fresh" />
              Les plus proches de tes goûts
            </h3>
            <p className="m-0 mb-1 text-xs text-subtle">News des dernières 48 h sans avis</p>
            {list(r.top, "yes")}
          </section>
          <section aria-labelledby="gout-loin">
            <h3 id="gout-loin" className="m-0 mb-1 flex items-center gap-2 text-base font-semibold text-fg">
              <IconNotForMe size={16} className="text-muted" />
              Les plus éloignées
            </h3>
            <p className="m-0 mb-1 text-xs text-subtle">News des dernières 48 h sans avis</p>
            {list(r.bottom, "no")}
          </section>
        </div>
      )}
      <form action={setTasteEmbed} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="on" value={r.active ? "0" : "1"} />
        <span className={`inline-flex rounded-lg border px-3 py-1.5 text-sm ${r.active ? "border-accent/50 text-accent-fg" : "border-line-strong text-muted"}`}>
          {r.active
            ? `Note active : jusqu'à ${TASTE_EMBED_POINTS} points de pertinence en plus ou en moins dans l'ordre du Fil et du Briefing.`
            : "Note à l'essai : calculée ici, elle ne change pas encore l'ordre."}
        </span>
        <button
          type="submit"
          aria-pressed={r.active}
          className="inline-flex min-h-9 items-center rounded-lg border border-line-strong px-3 text-sm text-fg transition-colors hover:border-control motion-reduce:transition-none"
        >
          {r.active ? "Remettre à l'essai" : "Activer dans l'ordre"}
        </button>
      </form>
    </div>
  );
}
