import { LangText } from "./ReadLang";
import Link from "next/link";
import { viewHref } from "@/lib/viewdata";
import { hoursLabel, onTen, type Signal, type Track } from "@/lib/signals";
import { NewsCard } from "./NewsCard";

/**
 * Idée 18, signaux précoces : une ligne par news où un émetteur a parlé avant toutes les rédactions (maquette 18).
 * Le bilan « N fois sur 10 » dit combien de ses annonces en avance ont été reprises ensuite par une rédaction (30 jours).
 */

const ago = (ms: number) => {
  const h = (Date.now() - ms) / 3600_000;
  return h < 1 ? `il y a ${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `il y a ${Math.round(h)} h` : `il y a ${Math.round(h / 24)} jours`;
};
const pickedLabel = (n: number) => (n === 0 ? "aucune reprise pour l'instant" : n === 1 ? "une reprise" : `${n} reprises`);
export const emitterLabel = (t: Pick<Track, "label" | "isX">) => (t.isX ? `${t.label}, compte X` : t.label);

/** Barre sur 10, verte pour un émetteur fiable, grise pour un émetteur qui annonce beaucoup */
export function TrackBar({ t, tone }: { t: Pick<Track, "tracked" | "confirmed">; tone: Signal["tone"] }) {
  const n = onTen(t);
  return (
    <span className="flex flex-col gap-1">
      <span className="block h-2 w-full max-w-40 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <span className={`block h-full rounded-full ${tone === "faible" ? "bg-line-strong" : "bg-[#7BC796]"}`} style={{ width: `${n * 10}%` }} />
      </span>
      <span className={`text-xs tabular-nums ${tone === "faible" ? "text-subtle" : "text-body"}`}>
        {n} fois sur 10 <span className="text-subtle">({t.confirmed} sur {t.tracked})</span>
      </span>
    </span>
  );
}

export function SignalRow({ s, compact = false }: { s: Signal; compact?: boolean }) {
  const faint = s.tone === "faible";
  return (
    <li className={`flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-start ${s.tone === "fort" ? "border-accent/50 bg-accent-soft" : "border-line"}`}>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <Link href={viewHref({ periode: "7j" }, "loupe", { news: s.c.id })} className={`font-serif ${compact ? "text-base/6" : "text-lg/7"} font-semibold ${faint ? "text-muted" : "text-fg"} hover:underline`}>
          <LangText vo={s.title} fr={s.c.title_fr} />
        </Link>
        <span className={`text-sm ${faint ? "text-subtle" : "text-body"}`}>
          {emitterLabel(s)}
          {faint ? " · ses annonces sont rarement reprises" : ""}
        </span>
        <span className="text-xs text-subtle">
          Avance médiane {hoursLabel(s.leadHours)} · {ago(s.at)} · {pickedLabel(s.picked)}
        </span>
      </span>
      <span className="shrink-0 sm:w-40">
        <TrackBar t={s} tone={s.tone} />
      </span>
    </li>
  );
}

/**
 * Vue « Signaux précoces » : la carte adaptative du site (choix d'Emmanuel le 1/12), avec sous la carte l'émetteur,
 * son avance et son bilan.
 */
export function SignalCards({ signals, cats }: { signals: Signal[]; cats: { slug: string; name: string }[] }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {signals.map((s) => (
        <li key={s.c.id}>
          <NewsCard c={s.c} categoryName={cats.find((x) => x.slug === s.c.category)?.name}>
            <span className={`flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-start ${s.tone === "fort" ? "border-accent/50 bg-accent-soft" : "border-line"}`}>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className={`text-sm ${s.tone === "faible" ? "text-subtle" : "text-body"}`}>
                  Signal précoce : {emitterLabel(s)}
                  {s.tone === "faible" ? " · ses annonces sont rarement reprises" : ""}
                </span>
                <span className="text-xs text-subtle">
                  Avance médiane {hoursLabel(s.leadHours)} · {ago(s.at)} · {pickedLabel(s.picked)}
                </span>
              </span>
              <span className="shrink-0 sm:w-40">
                <TrackBar t={s} tone={s.tone} />
              </span>
            </span>
          </NewsCard>
        </li>
      ))}
    </ul>
  );
}

export function SignalList({ signals, compact = false }: { signals: Signal[]; compact?: boolean }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {signals.map((s) => (
        <SignalRow key={s.c.id} s={s} compact={compact} />
      ))}
    </ul>
  );
}
