/**
 * Vues du groupe C, paquet 1b, suite : ton, boussole, langue et certitude (clusters.ai_extra, voir ViewsStatut.tsx).
 * Composants serveur ; tout texte venu des flux ou de l'IA est affiché comme texte, jamais comme HTML.
 */
import Link from "next/link";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { IconCloud, IconCloudSun, IconRain, IconStorm, IconSun } from "@/components/Icons";
import { MagnitudeBadge, TierTitle } from "@/components/Magnitude";
import { dayLabel, dayOf, t, title } from "@/components/ViewsTime";
import { sourceData } from "@/components/ViewsSources";
import type { ViewProps } from "@/components/Views";
import { viewHref, type ViewRow } from "@/lib/viewdata";
import { Coverage, Dot, Empty, Failed, NewsLine, NoRows, Note, Pending, SINCE, byImportance, extrasOf, loupe, parseExtra, pct, plural, signed, withExtra, type Item } from "@/components/ViewsStatut";

const link = "text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent";
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors motion-reduce:transition-none ${
    on ? "border-accent/50 bg-accent-soft font-semibold text-accent-fg" : "border-line-strong text-muted hover:text-fg"
  }`;

// ───────────── Ton ─────────────

export const TONE_NAME: Record<string, string> = { "-2": "très critique", "-1": "critique", "0": "neutre", "1": "favorable", "2": "élogieux" };
/** Barre divergente : moyenne de ton de -2 (à gauche, rose) à +2 (à droite, vert) */
function ToneBar({ v, label }: { v: number; label: string }) {
  const w = Math.min(50, (Math.abs(v) / 2) * 50);
  return (
    <span className="relative inline-block h-2.5 w-full min-w-24 rounded-full bg-line" role="img" aria-label={label}>
      <span className="absolute inset-y-0 left-1/2 w-px bg-line-strong" aria-hidden="true" />
      <span className={`absolute inset-y-0 rounded-full ${v < 0 ? "bg-rose-400" : "bg-fresh"}`} style={v < 0 ? { right: "50%", width: `${w}%` } : { left: "50%", width: `${w}%` }} aria-hidden="true" />
    </span>
  );
}
const moodOf = (v: number) =>
  v <= -0.6
    ? { name: "orageuse", Icon: IconStorm }
    : v <= -0.2
      ? { name: "maussade", Icon: IconRain }
      : v < 0.2
        ? { name: "partagée", Icon: IconCloud }
        : v < 0.6
          ? { name: "plutôt favorable", Icon: IconCloudSun }
          : { name: "enthousiaste", Icon: IconSun };

// 1. Humeur de la semaine : le ton des articles, jour par jour et thème par thème
export async function HumeurView({ supabase, rows, cats, scope, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const pendingText = `Le ton de chaque article (critique à élogieux envers son sujet) est noté depuis le ${SINCE}.`;
  if (!d.items.length) return <Pending>{pendingText}</Pending>;
  const toned = d.items.filter((i): i is Item & { x: { tone: number } } => i.x.tone != null);
  if (!toned.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Aucune des actualités {scope} déjà notées n&apos;a de ton relevé.</Empty>
        <Coverage d={d} n={0} scope={scope} />
      </div>
    );
  const all = avg(toned.map((i) => i.x.tone));
  const mood = moodOf(all);
  // Somme et effectif par jour (date de Dubaï), sans recopier les notes
  const days = new Map<string, { sum: number; n: number }>();
  for (const i of toned) {
    const k = dayOf(t(i.r));
    const a = days.get(k);
    if (a) {
      a.sum += i.x.tone;
      a.n++;
    } else days.set(k, { sum: i.x.tone, n: 1 });
  }
  const dayList = [...days.entries()].map(([k, a]) => [k, a.sum / a.n, a.n] as const).sort((a, b) => a[0].localeCompare(b[0]));
  const themes = cats
    .map((c) => ({ ...c, tones: toned.filter((i) => i.r.category === c.slug).map((i) => i.x.tone) }))
    .filter((c) => c.tones.length)
    .sort((a, b) => avg(a.tones) - avg(b.tones));
  const crit = toned.filter((i) => i.x.tone < 0).sort((a, b) => a.x.tone - b.x.tone || byImportance(a.r, b.r));
  const fav = toned.filter((i) => i.x.tone > 0).sort((a, b) => b.x.tone - a.x.tone || byImportance(a.r, b.r));
  const short = base.periode !== "7j" && base.periode !== "72h";
  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-4 rounded-xl border border-line bg-card p-5">
        <mood.Icon size={40} className="shrink-0 text-accent" />
        <div className="flex flex-col gap-1">
          <p className="m-0 font-serif text-2xl/8 font-semibold text-fg">Humeur {mood.name}</p>
          <p className="m-0 text-sm text-muted">
            Ton moyen {signed(all)} sur une échelle de −2 (très critique) à +2 (élogieux) · sur les news notées {scope}, {pct(crit.length, toned.length)} sont critiques et {pct(fav.length, toned.length)} favorables
          </p>
        </div>
      </div>
      <p className="m-0 text-sm text-muted">
        Le ton est celui de l&apos;article envers son sujet, pas un avis sur l&apos;IA en général : une enquête sévère sur un labo compte comme critique.
        {short && (
          <>
            {" "}
            Pour une vraie humeur de la semaine,{" "}
            <Link href={viewHref({ ...base, periode: "7j" }, "humeur")} className={link}>
              passe sur 7 jours
            </Link>
            .
          </>
        )}
      </p>
      {dayList.length > 1 && (
        <section className="flex flex-col gap-2">
          <TierTitle>Jour par jour</TierTitle>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {dayList.map(([k, mean, count]) => (
              <li key={k} className="grid grid-cols-[4.5rem_1fr_6.5rem] items-center gap-3 text-sm">
                <span className="text-muted">{dayLabel(k)}</span>
                <ToneBar v={mean} label={`${dayLabel(k)} : ton moyen ${signed(mean)}`} />
                <span className="text-right text-xs tabular-nums text-subtle">
                  {signed(mean)} · {plural(count, "news")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {themes.length > 0 && (
        <section className="flex flex-col gap-2">
          <TierTitle>Par thème</TierTitle>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {themes.map((c) => (
              <li key={c.slug} className="grid grid-cols-[minmax(0,9rem)_1fr_6.5rem] items-center gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-muted">
                  <Dot slug={c.slug} />
                  <span className="truncate">{c.name}</span>
                </span>
                <ToneBar v={avg(c.tones)} label={`${c.name} : ton moyen ${signed(avg(c.tones))}`} />
                <span className="text-right text-xs tabular-nums text-subtle">
                  {signed(avg(c.tones))} · {plural(c.tones.length, "news")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        {[
          { name: "Les plus critiques", list: crit },
          { name: "Les plus enthousiastes", list: fav },
        ].map((s) => (
          <section key={s.name} className="flex min-w-0 flex-col">
            <TierTitle note={String(s.list.length)}>{s.name}</TierTitle>
            {s.list.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {s.list.slice(0, 6).map((i) => (
                  <NewsLine key={i.r.id} r={i.r} base={base} note={TONE_NAME[String(i.x.tone)]} />
                ))}
              </ul>
            ) : (
              <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
            )}
            {s.list.length > 6 && <Note>6 affichées sur {s.list.length}.</Note>}
          </section>
        ))}
      </div>
      <Coverage d={d} n={toned.length} scope={scope} />
    </div>
  );
}

// 2. Tonalité par source : quelles rédactions couvrent leurs sujets avec le plus de sévérité ou d'enthousiasme
export async function TonaliteView({ supabase, rows, scope, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const s = await sourceData(supabase, rows);
  if (s.error) return <Failed />;
  const { map, error } = await extrasOf(supabase, [...s.rowsById.keys()]);
  if (error) return <Failed />;
  const tones = new Map<number, number>();
  for (const [id, x] of map) if (x.tone != null) tones.set(id, x.tone);
  if (!tones.size) return <Pending>Chaque rédaction aura son ton moyen dès que ses news auront été notées.</Pending>;
  const eds = s.editors
    .map((e) => {
      const ids = [...new Set(e.pubs.map((p) => p.cluster))].filter((id) => tones.has(id));
      const ts = ids.map((id) => tones.get(id) ?? 0);
      return { ...e, ids, ts, mean: avg(ts) };
    })
    .filter((e) => e.ts.length >= 2);
  const all = avg([...tones.values()]);
  if (!eds.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Pas encore assez de news notées par rédaction {scope} (il en faut au moins deux par rédaction).</Empty>
        <Note>{tonedNote(tones.size)}.</Note>
      </div>
    );
  const neutralOnly = (e: { ts: number[] }) => e.ts.every((v) => v === 0);
  const top = eds.sort((a, b) => b.ts.length - a.ts.length).slice(0, 30).sort((a, b) => a.mean - b.mean || b.ts.length - a.ts.length);
  const rowsById = s.rowsById;
  const pick = (e: (typeof top)[number], dir: 1 | -1) =>
    e.ids
      .map((id) => rowsById.get(id))
      .filter((r): r is ViewRow => !!r)
      .sort((a, b) => dir * ((tones.get(a.id) ?? 0) - (tones.get(b.id) ?? 0)) || byImportance(a, b))[0];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Le ton moyen des news reprises par chaque rédaction {scope}, des sujets couverts au ton moyen le plus critique à ceux au ton moyen le plus favorable (au moins deux news chacune, les 30 rédactions les plus actives). Le ton est noté une fois par news, sur l&apos;ensemble de ses articles : il dit quelles affaires une rédaction choisit de couvrir, plus que la manière dont elle les écrit. Moyenne générale : {signed(all)}.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {top.map((e) => {
          const sample = pick(e, e.mean < 0 ? 1 : -1);
          return (
            <li key={e.slug} className="flex flex-col gap-1 border-b border-line py-2.5 last:border-b-0">
              <span className="grid grid-cols-[minmax(0,10rem)_1fr_6.5rem] items-center gap-3 text-sm">
                <span className="truncate font-semibold text-body">{e.name}</span>
                <ToneBar v={e.mean} label={`${e.name} : ton moyen ${signed(e.mean)}`} />
                <span className="text-right text-xs tabular-nums text-subtle">
                  {signed(e.mean)} · {plural(e.ts.length, "news")}
                </span>
              </span>
              {sample && (
                <Link href={loupe(base, sample.id)} className="truncate text-xs text-subtle hover:text-fg">
                  {neutralOnly(e) ? "Exemple de news au ton neutre" : e.mean < 0 ? "La plus critique" : "La plus favorable"} : {title(sample)}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {s.read < rows.length && <Note>Calcul sur les {s.read} news les plus importantes, sur {rows.length}.</Note>}
      <Note>
        {tonedNote(tones.size)} (notées depuis le {SINCE}).
      </Note>
    </div>
  );
}

const tonedNote = (n: number) => `${plural(n, "news")} de la période ${n > 1 ? "ont" : "a"} déjà un ton`;

// ───────────── Boussole ─────────────

const AXIS = [-2, -1, 0, 1, 2];
const VOTES_MAX = 600;
type Point = { ouvert: number; prudence: number };
const center = (ps: Point[]): Point | null => (ps.length ? { ouvert: avg(ps.map((p) => p.ouvert)), prudence: avg(ps.map((p) => p.prudence)) } : null);
const neutral = (p: Point) => p.ouvert === 0 && p.prudence === 0;
const lean = (v: number, neg: string, pos: string) => (Math.abs(v) < 0.25 ? null : `${Math.abs(v) >= 0.9 ? "nettement" : "un peu"} ${v > 0 ? pos : neg} (${signed(v)})`);

// 3. Boussole personnelle : où se situent les news (fermé ↔ ouvert, accélération ↔ prudence), et où penchent tes avis
export async function BoussoleView({ supabase, rows, scope, base }: ViewProps) {
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const since = new Date(Date.now() - 90 * 86400_000).toISOString();
  // Seuls les avis sur des news dont la position est renseignée sont lus : le plafond ne se remplit pas de lignes inutiles
  const { data, error } = await supabase
    .from("clusters")
    .select("verdict, ai_extra")
    .not("verdict", "is", null)
    .not("ai_extra->>compass", "is", null)
    .gte("verdict_at", since)
    .order("verdict_at", { ascending: false })
    .limit(VOTES_MAX);
  if (error) return <Failed />;
  const votesCapped = (data ?? []).length >= VOTES_MAX;
  const votes = ((data ?? []) as { verdict: number; ai_extra: unknown }[]).flatMap((v) => {
    const c = parseExtra(v.ai_extra)?.compass;
    return c ? [{ verdict: v.verdict, c }] : [];
  });
  const placed = d.items.filter((i): i is Item & { x: { compass: Point } } => i.x.compass != null);
  if (!placed.length && !votes.length && d.items.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Aucune des actualités {scope} déjà notées n&apos;a de position relevée, et aucun de tes avis récents ne porte sur une news placée.</Empty>
        <Coverage d={d} n={0} scope={scope} />
      </div>
    );
  if (!placed.length && !votes.length) return <Pending>La boussole place chaque news entre fermé et ouvert (poids publiés, code libre), et entre accélération et prudence (sécurité, encadrement).</Pending>;
  const liked = votes.filter((v) => v.verdict === 1 && !neutral(v.c)).map((v) => v.c);
  const disliked = votes.filter((v) => v.verdict === -1 && !neutral(v.c)).map((v) => v.c);
  const me = liked.length >= 3 ? center(liked) : null;
  const not = disliked.length >= 3 ? center(disliked) : null;
  const cell = (o: number, p: number) => placed.filter((i) => i.x.compass.ouvert === o && i.x.compass.prudence === p).length;
  const likedCell = (o: number, p: number) => liked.filter((c) => c.ouvert === o && c.prudence === p).length;
  const maxCell = Math.max(1, ...AXIS.flatMap((o) => AXIS.map((p) => (o === 0 && p === 0 ? 0 : cell(o, p)))));
  const S = 60;
  const X = (o: number) => 40 + (o + 2) * S + S / 2;
  const Y = (p: number) => 20 + (2 - p) * S + S / 2;
  const neutralN = placed.filter((i) => neutral(i.x.compass)).length;
  const unvoted = placed.filter((i) => i.r.verdict == null && !neutral(i.x.compass));
  const dist = (p: Point, q: Point) => Math.hypot(p.ouvert - q.ouvert, p.prudence - q.prudence);
  const near = me ? [...unvoted].sort((a, b) => dist(a.x.compass, me) - dist(b.x.compass, me) || byImportance(a.r, b.r)).slice(0, 6) : [];
  // Deux sélections disjointes : une news proposée « dans ta direction » ne revient pas parmi les plus éloignées
  const nearIds = new Set(near.map((i) => i.r.id));
  const far = me ? unvoted.filter((i) => !nearIds.has(i.r.id)).sort((a, b) => dist(b.x.compass, me) - dist(a.x.compass, me) || byImportance(a.r, b.r)).slice(0, 4) : [];
  const occupied = AXIS.flatMap((p) => AXIS.map((o) => ({ o, p, n: o === 0 && p === 0 ? 0 : cell(o, p), l: o === 0 && p === 0 ? 0 : likedCell(o, p) }))).filter((c) => c.n || c.l);
  const where = (p: Point) => [lean(p.ouvert, "vers le fermé", "vers l'ouvert"), lean(p.prudence, "vers l'accélération", "vers la prudence")].filter(Boolean).join(" et ") || "au centre";
  const posLabel = (c: Point) => `${c.ouvert > 0 ? "ouvert" : c.ouvert < 0 ? "fermé" : "neutre"} ${signed(c.ouvert)}, ${c.prudence > 0 ? "prudence" : c.prudence < 0 ? "accélération" : "neutre"} ${signed(c.prudence)}`;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Chaque news {scope} est placée sur deux axes : de fermé (modèle propriétaire, accès restreint) à ouvert (poids publiés, code libre), et d&apos;accélération (aller vite, déréguler) à prudence (sécurité, encadrement). Les cercles gris comptent les news de la période ; les cercles dorés, tes avis « Plus comme ça » des 90 derniers jours sur des news dont la position est renseignée.{neutralN > 0 && ` ${plural(neutralN, "news")} sans orientation (au centre) ${neutralN > 1 ? "ne sont pas dessinées" : "n'est pas dessinée"}.`}
      </p>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <svg viewBox="0 0 380 360" className="w-full max-w-md shrink-0" role="img" aria-label="Boussole : ouvert en abscisse, prudence en ordonnée ; le détail des cases suit sous forme de tableau">
          {AXIS.map((o) =>
            AXIS.map((p) => (
              <rect key={`${o}${p}`} x={40 + (o + 2) * S} y={20 + (2 - p) * S} width={S} height={S} fill="none" stroke="var(--color-line)" strokeWidth="1" />
            )),
          )}
          <line x1={X(0)} y1={20} x2={X(0)} y2={20 + 5 * S} stroke="var(--color-line-strong)" strokeWidth="1.5" />
          <line x1={40} y1={Y(0)} x2={40 + 5 * S} y2={Y(0)} stroke="var(--color-line-strong)" strokeWidth="1.5" />
          {AXIS.map((o) =>
            AXIS.map((p) => {
              if (o === 0 && p === 0) return null;
              const n = cell(o, p);
              const l = likedCell(o, p);
              return (
                <g key={`c${o}${p}`}>
                  {n > 0 && <circle cx={X(o)} cy={Y(p)} r={4 + 22 * Math.sqrt(n / maxCell)} fill="var(--color-line-strong)" opacity="0.8" />}
                  {l > 0 && <circle cx={X(o)} cy={Y(p)} r={Math.min(27, 5 + 4 * Math.sqrt(l))} fill="none" stroke="var(--color-accent)" strokeWidth="1.5" />}
                  {n > 0 && (
                    <text x={X(o)} y={Y(p) + 4} textAnchor="middle" fontSize="11" fill="var(--color-fg)">
                      {n}
                    </text>
                  )}
                </g>
              );
            }),
          )}
          {not && (
            <g>
              <circle cx={X(not.ouvert)} cy={Y(not.prudence)} r="7" fill="none" stroke="#fda4af" strokeWidth="1.5" strokeDasharray="3 2" />
              <title>Centre de tes avis « Moins comme ça »</title>
            </g>
          )}
          {me && (
            <g>
              <path d={`M${X(me.ouvert)} ${Y(me.prudence) - 8}l8 8-8 8-8-8z`} fill="var(--color-accent)" stroke="var(--color-bg)" strokeWidth="1.5" />
              <title>Centre de tes avis « Plus comme ça »</title>
            </g>
          )}
          <text x={40} y={350} fontSize="12" fill="var(--color-subtle)">
            Fermé
          </text>
          <text x={340} y={350} fontSize="12" fill="var(--color-subtle)" textAnchor="end">
            Ouvert
          </text>
          <text x={14} y={30} fontSize="12" fill="var(--color-subtle)" transform="rotate(-90 14 30)" textAnchor="end">
            Prudence
          </text>
          <text x={14} y={320} fontSize="12" fill="var(--color-subtle)" transform="rotate(-90 14 320)" textAnchor="start">
            Accélération
          </text>
        </svg>
        <table className="sr-only">
          <caption>Cases occupées de la boussole</caption>
          <thead>
            <tr>
              <th scope="col">Ouvert</th>
              <th scope="col">Prudence</th>
              <th scope="col">News de la période</th>
              <th scope="col">Tes avis « Plus comme ça »</th>
            </tr>
          </thead>
          <tbody>
            {occupied.map((c) => (
              <tr key={`t${c.o}${c.p}`}>
                <td>{signed(c.o)}</td>
                <td>{signed(c.p)}</td>
                <td>{c.n}</td>
                <td>{c.l}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex min-w-0 flex-col gap-3 text-sm">
          <TierTitle>Ta position</TierTitle>
          {me ? (
            <p className="m-0 text-body">
              Les news que tu trouves intéressantes penchent {where(me)}, d&apos;après {plural(liked.length, "avis")} sur des news orientées.
              {not ? ` Celles que tu écartes penchent ${where(not)}.` : ""}
            </p>
          ) : (
            <p className="m-0 text-muted">
              Il faut au moins trois avis « Plus comme ça » sur des news orientées et notées depuis le {SINCE} pour placer ta position ({plural(liked.length, "avis")} pour l&apos;instant). En attendant, la boussole montre où se situent les news.
            </p>
          )}
          {votesCapped && <Note>Ta position est calculée sur tes {VOTES_MAX} avis les plus récents des 90 derniers jours.</Note>}
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-xs text-subtle">
            <li className="flex items-center gap-2">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M7 1l6 6-6 6-6-6z" fill="var(--color-accent)" />
              </svg>
              Centre de tes avis « Plus comme ça »
            </li>
            <li className="flex items-center gap-2">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <circle cx="7" cy="7" r="5" fill="none" stroke="#fda4af" strokeWidth="1.5" strokeDasharray="3 2" />
              </svg>
              Centre de tes avis « Moins comme ça »
            </li>
          </ul>
        </div>
      </div>
      {me && (
        <div className="grid gap-6 md:grid-cols-2">
          {[
            { name: "Dans ta direction, sans avis", list: near, none: `Aucune news orientée sans avis ${scope}.` },
            { name: "Les plus éloignées de ta position, sans avis", list: far, none: `Aucune autre news orientée sans avis ${scope}.` },
          ].map((s) => (
            <section key={s.name} className="flex min-w-0 flex-col">
              <TierTitle>{s.name}</TierTitle>
              {s.list.length ? (
                <ul className="m-0 flex list-none flex-col p-0">
                  {s.list.map((i) => (
                    <NewsLine key={i.r.id} r={i.r} base={base} note={posLabel(i.x.compass)} />
                  ))}
                </ul>
              ) : (
                <p className="m-0 py-2 text-sm text-muted">{s.none}</p>
              )}
            </section>
          ))}
        </div>
      )}
      <Coverage d={d} n={placed.length} scope={scope} />
    </div>
  );
}

// ───────────── Langue ─────────────

const languages = (() => {
  try {
    return new Intl.DisplayNames(["fr"], { type: "language" });
  } catch {
    return null;
  }
})();
/** Nom français de la langue, ou null si le moteur ne la connaît pas (le code est alors affiché tel quel) */
const knownLang = (code: string): string | null => {
  try {
    const n = languages?.of(code);
    return n && n !== code ? n.charAt(0).toLocaleUpperCase("fr") + n.slice(1) : null;
  } catch {
    return null;
  }
};
const langName = (code: string) => knownLang(code) ?? `Langue « ${code} »`;
const langTitle = (code: string) => {
  const n = knownLang(code);
  return n ? `Nées en ${n.toLocaleLowerCase("fr")}` : `Langue du document (${code})`;
};

// 4. Langue du document : dans quelle langue l'info est-elle née ?
export async function LangueDocumentView({ supabase, rows, scope, params, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const pendingText = "Chaque news dira dans quelle langue est écrit son document d'origine.";
  if (!d.items.length) return <Pending>{pendingText}</Pending>;
  // lang est déjà réduit au sous-code primaire par parseExtra (« en-US » compte comme « en ») ; la chaîne est revérifiée ici
  const withLang = d.items.filter((i): i is Item & { x: { lang: string } } => typeof i.x.lang === "string" && /^[a-z]{2,3}$/.test(i.x.lang));
  if (!withLang.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Aucune des actualités {scope} déjà notées n&apos;a de langue relevée.</Empty>
        <Coverage d={d} n={0} scope={scope} />
      </div>
    );
  const by = new Map<string, Item[]>();
  for (const i of withLang) {
    const l = by.get(i.x.lang);
    if (l) l.push(i);
    else by.set(i.x.lang, [i]);
  }
  const langs = [...by.entries()].map(([code, list]) => ({ code, list: list.sort((a, b) => byImportance(a.r, b.r)) })).sort((a, b) => b.list.length - a.list.length);
  const n = withLang.length;
  const notEn = n - (by.get("en")?.length ?? 0);
  const cur = langs.find((l) => l.code === params.a) ?? langs.find((l) => l.code !== "en") ?? langs[0];
  const maxN = langs[0].list.length;
  const bigAbroad = withLang.filter((i) => i.x.lang !== "en" && i.x.lang !== "fr" && i.r.m !== "mineure").sort((a, b) => byImportance(a.r, b.r));
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        La langue du document d&apos;origine de chaque news {scope} (article, billet, papier ou post), selon l&apos;IA qui l&apos;a lu. Parmi les documents dont la langue est renseignée, {pct(notEn, n)} ne sont pas en anglais. Les sources en japonais, chinois, coréen ou allemand te sont montrées traduites.
      </p>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {langs.map((l) => (
          <li key={l.code}>
            <Link href={viewHref(base, "langue-document", { a: l.code })} aria-current={l.code === cur.code ? "true" : undefined} className="grid min-h-9 grid-cols-[minmax(0,8rem)_1fr_5.5rem] items-center gap-3 text-sm hover:text-fg">
              <span className={`truncate ${l.code === cur.code ? "font-semibold text-accent-fg" : "text-body"}`}>{langName(l.code)}</span>
              <span className="h-2.5 rounded-full bg-line">
                <span className={`block h-full rounded-full ${l.code === cur.code ? "bg-accent" : "bg-control"}`} style={{ width: `${Math.max(2, (100 * l.list.length) / maxN)}%` }} />
              </span>
              <span className="text-right text-xs tabular-nums text-subtle">
                {l.list.length} · {pct(l.list.length, n)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <section className="flex flex-col">
        <TierTitle note={String(cur.list.length)}>{langTitle(cur.code)}</TierTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {cur.list.slice(0, 15).map((i) => (
            <NewsLine key={i.r.id} r={i.r} base={base} note={i.r.m !== "mineure" ? <MagnitudeBadge m={i.r.m} /> : undefined} />
          ))}
        </ul>
        {cur.list.length > 15 && <Note>15 affichées sur {cur.list.length}.</Note>}
      </section>
      {bigAbroad.length > 0 && (
        <section className="flex flex-col">
          <TierTitle note={String(bigAbroad.length)}>Majeures ou notables nées hors anglais et français</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {bigAbroad.slice(0, 8).map((i) => (
              <NewsLine key={i.r.id} r={i.r} base={base} note={langName(i.x.lang)} />
            ))}
          </ul>
          {bigAbroad.length > 8 && <Note>8 affichées sur {bigAbroad.length}.</Note>}
        </section>
      )}
      <Coverage d={d} n={n} scope={scope} />
    </div>
  );
}

// ───────────── Certitude ─────────────

const CERTAINTY = [
  { v: 0, name: "Au jugé", hint: "l'IA a noté presque à l'aveugle" },
  { v: 1, name: "Hésitante", hint: "plusieurs notes possibles" },
  { v: 2, name: "Assez sûre", hint: "la note devrait tenir" },
  { v: 3, name: "Sûre", hint: "aucun doute sur la note" },
];
const forMe = (r: ViewRow) => (r.relevance ?? 0) >= 58;

// 5. Certitude du tri : où l'IA a hésité sur sa note, pour vérifier là où ça compte
export async function CertitudeView({ supabase, rows, cats, scope, params, base }: ViewProps) {
  if (!rows.length) return <NoRows scope={scope} />;
  const d = await withExtra(supabase, rows);
  if (d.error) return <Failed />;
  const pendingText = "Pour chaque news, l'IA dit de 0 à 3 à quel point elle est sûre de sa note.";
  if (!d.items.length) return <Pending>{pendingText}</Pending>;
  // Entiers de 0 à 3 seulement (déjà vérifiés par parseExtra) : protège l'étiquette et le dénominateur des pourcentages
  const rated = d.items.filter((i): i is Item & { x: { certainty: number } } => Number.isInteger(i.x.certainty) && (i.x.certainty as number) >= 0 && (i.x.certainty as number) <= 3);
  if (!rated.length)
    return (
      <div className="flex flex-col gap-4">
        <Empty>Aucune des actualités {scope} déjà notées n&apos;a de certitude relevée.</Empty>
        <Coverage d={d} n={0} scope={scope} />
      </div>
    );
  const n = rated.length;
  const counts = CERTAINTY.map((c) => ({ ...c, n: rated.filter((i) => i.x.certainty === c.v).length }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  const doubt = rated.filter((i) => i.x.certainty <= 1);
  // Doutes qui comptent : en haut du tri (majeure, notable ou pertinente) ; doutes qui cachent : rangées bas
  const top = doubt.filter((i) => i.r.m !== "mineure" || forMe(i.r)).sort((a, b) => a.x.certainty - b.x.certainty || byImportance(a.r, b.r));
  const low = doubt.filter((i) => i.r.m === "mineure" && !forMe(i.r)).sort((a, b) => (b.r.relevance ?? -1) - (a.r.relevance ?? -1));
  const themes = cats
    .map((c) => ({ ...c, cs: rated.filter((i) => i.r.category === c.slug).map((i) => i.x.certainty) }))
    .filter((c) => c.cs.length)
    .sort((a, b) => avg(a.cs) - avg(b.cs));
  const showLow = params.f === "bas";
  const list = showLow ? low : top;
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        À chaque tri, l&apos;IA dit à quel point elle est sûre de ses notes de pertinence et d&apos;apport (de 0, au jugé, à 3, sûre). Tu peux donner ton avis sur les notes hésitantes en haut du tri.
      </p>
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4">
        {counts.map((c) => (
          <li key={c.v} className="flex flex-col gap-1.5 rounded-xl border border-line bg-card p-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-subtle">{c.name}</span>
            <span className="font-serif text-2xl font-semibold tabular-nums text-fg">{pct(c.n, n)}</span>
            <span className="h-1.5 rounded-full bg-line">
              <span className={`block h-full rounded-full ${c.v <= 1 ? "bg-accent" : "bg-control"}`} style={{ width: `${(100 * c.n) / max}%` }} />
            </span>
            <span className="text-xs text-subtle">
              {plural(c.n, "news")} · {c.hint}
            </span>
          </li>
        ))}
      </ul>
      {themes.length > 1 && (
        <Note>
          Thèmes où l&apos;IA hésite le plus :{" "}
          {themes
            .slice(0, 3)
            .map((c) => `${c.name} (${(Math.round(avg(c.cs) * 10) / 10).toLocaleString("fr-FR")} sur 3)`)
            .join(", ")}
          .
        </Note>
      )}
      <nav aria-label="Quelles hésitations" className="flex flex-wrap gap-1.5">
        <Link href={viewHref(base, "certitude")} aria-current={!showLow ? "page" : undefined} className={chip(!showLow)}>
          En haut du tri <span className="text-subtle">{top.length}</span>
        </Link>
        <Link href={viewHref(base, "certitude", { f: "bas" })} aria-current={showLow ? "page" : undefined} className={chip(showLow)}>
          Rangées bas <span className="text-subtle">{low.length}</span>
        </Link>
      </nav>
      {list.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {list.slice(0, 20).map((i) => (
            <li key={i.r.id} className="flex flex-col gap-2 border-b border-line py-3 last:border-b-0 md:flex-row md:items-center md:justify-between md:gap-4">
              <Link href={loupe(base, i.r.id)} className="flex min-w-0 items-baseline gap-2 text-body hover:text-fg">
                <Dot slug={i.r.category} />
                <span className="min-w-0">{title(i.r)}</span>
              </Link>
              <span className="flex flex-wrap items-center gap-3 md:shrink-0">
                <span className="text-xs tabular-nums text-subtle">
                  {(CERTAINTY.find((c) => c.v === i.x.certainty)?.name ?? "certitude inconnue").toLocaleLowerCase("fr")} · {i.r.relevance != null ? `pertinence ${i.r.relevance}` : "pas notée"}
                </span>
                <FeedbackButtons clusterId={i.r.id} verdict={i.r.verdict} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted">{showLow ? "Aucune news rangée bas sur une note hésitante." : "Aucune hésitation sur les news en haut du tri."}</p>
      )}
      {list.length > 20 && <Note>20 affichées sur {list.length}.</Note>}
      <Coverage d={d} n={n} scope={scope} />
    </div>
  );
}

