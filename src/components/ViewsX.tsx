/**
 * Vues du lot 12 : la presse et X, et la qualité du tri (galerie 4). Composants serveur, aucune donnée nouvelle.
 * Un post X est un article dont la source est un compte X (x_posts garde son heure et ses vues) ; la presse, ce sont
 * les articles des flux de rédactions. Heures de Dubaï.
 */
import { TITLE_EXTRA, type TitleFields } from "@/lib/readlang";
import { withShown } from "@/lib/readlang-server";
import Link from "next/link";
import { colorOf } from "@/components/BubbleMap";
import { FeedbackButtons } from "@/components/FeedbackButtons";
import { TitleText } from "@/components/ForeignTitle";
import { TierTitle } from "@/components/Magnitude";
import { at, dur, t, title } from "@/components/ViewsTime";
import type { ViewProps } from "@/components/Views";
import { RANK } from "@/lib/bubbles";
import { PENDING, isForeign, langOfMentions, loadEnglish, shownTitle } from "@/lib/foreign";
import { byPriority, chunks, fetchPaged } from "@/lib/tiers";
import { VIEW_PERIODS, viewHref, type ViewBase, type ViewPeriod, type ViewRow } from "@/lib/viewdata";

const H = 3600_000;
const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-muted">{children}</p>
);
const Capped = ({ n, max }: { n: number; max: number }) => (n >= max ? <p className="m-0 text-xs text-accent">Lecture arrêtée à {max.toLocaleString("fr-FR")} lignes : le résultat est incomplet.</p> : null);
const Failed = () => <Empty>Les données n&apos;ont pas pu être lues. Réessaie dans un instant.</Empty>;
const loupe = (base: ViewBase, id: number) => viewHref(base, "loupe", { news: id });
const byImportance = (a: ViewRow, b: ViewRow) => RANK[b.m] - RANK[a.m] || byPriority(a, b);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 && !w.endsWith("s") && !w.endsWith("x") ? "s" : ""}`;
const Dot = ({ slug }: { slug: string | null }) => <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: slug ? colorOf(slug) : "var(--color-line-strong)" }} aria-hidden="true" />;
const More = ({ shown, total }: { shown: number; total: number }) => (total > shown ? <p className="m-0 pt-1 text-xs text-subtle">{shown} affichées sur {total}.</p> : null);
const fmtViews = (n: number) => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toLocaleString("fr-FR")} M` : n >= 1e3 ? `${Math.round(n / 1e3).toLocaleString("fr-FR")} k` : String(n));
const hoursOf = (base: ViewBase) => (VIEW_PERIODS[base.periode as ViewPeriod] ?? VIEW_PERIODS["24h"])[1];
const sinceOf = (base: ViewBase) => new Date(Date.now() - hoursOf(base) * H).toISOString();
/** Texte d'un post sans le « @compte : » que la collecte met devant */
const postText = (s: string | null) => (s ? s.replace(/^@[\w.]+\s*:\s*/u, "") : null);
const ext = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** Écart signé lisible : « 2 h », « 25 min », « moins d'1 min » */
const gap = (ms: number) => {
  const a = Math.abs(ms);
  if (a < 60_000) return "moins d'1 min";
  if (a < H) return `${Math.round(a / 60_000)} min`;
  return dur(a);
};

type Src = { id: number; name: string; kind: string; url: string | null; lang: string | null };
/** Une apparition sur une news : article de presse (rédaction) ou post X (compte) */
type Item = { cluster: number; who: string; sourceId: number; title: string | null; lang: string | null; url: string | null; at: number; dated: boolean; views: number | null };
type XData = { press: Map<number, Item[]>; posts: Map<number, Item[]>; sources: Map<number, Src>; read: number; error: boolean };

// Comptes d'organisation (labos, entreprises, instituts), par leur nom dans Réglages : les personnes et les médias n'en sont pas
const ORGS = new Set(
  [
    "OpenAI", "Anthropic", "Google DeepMind", "Google AI", "AI at Meta", "Mistral AI", "SpaceX Super Intelligence (ex-xAI)", "DeepSeek", "Qwen", "Kimi / Moonshot AI", "Z.ai",
    "Microsoft Research", "Microsoft AI", "Cohere", "Thinking Machines Lab", "AI21 Labs", "MiniMax", "StepFun", "Tencent Hunyuan", "Black Forest Labs", "World Labs", "Sakana AI", "Ai2",
    "Nous Research", "LightOn", "NVIDIA AI", "NVIDIA", "Together AI", "Scale AI", "Hugging Face", "Perplexity", "Runway", "Midjourney", "ElevenLabs", "Cursor", "Replit", "LangChain",
    "OpenRouter", "Claude", "OpenAI Developers", "OpenAI Newsroom", "Google AI Studio", "Gemini", "Kling AI", "OpenClaw", "vLLM", "Boston Dynamics", "Unitree Robotics", "Skild AI",
    "Figure", "Tesla Optimus", "Physical Intelligence", "Inria", "Aleph Alpha", "Upstage", "Preferred Networks", "LG AI Research", "DeepL", "Neura Robotics", "AgiBot", "METR",
    "Arena (ex-LMArena)", "Artificial Analysis", "Epoch AI", "ARC Prize",
  ].map((n) => n.toLocaleLowerCase("fr")),
);
const accountOf = (s: Src) => s.name.replace(/^X\s*·\s*/, "");
const handleOf = (s: Src | undefined, fallback: string) => (s?.url && /^[A-Za-z0-9_]{1,15}$/.test(s.url) ? `@${s.url}` : fallback);
const viewsLabel = (v: number | null) => (v == null ? "" : ` · ${v ? fmtViews(v) : "0"} vue${v > 1 ? "s" : ""} au dernier relevé`);
const isOrg = (s: Src) => s.kind === "x" && ORGS.has(accountOf(s).toLocaleLowerCase("fr"));

const NEWS_MAX = 600;
/** Presse et posts X des news de la période qui ont au moins un post X (les plus importantes d'abord, plafonnées) */
async function xData(supabase: ViewProps["supabase"], rows: ViewRow[]): Promise<XData> {
  const mixed = rows.filter((r) => (r.x_count ?? 0) > 0).sort(byImportance).slice(0, NEWS_MAX);
  const out: XData = { press: new Map(), posts: new Map(), sources: new Map(), read: mixed.length, error: true };
  if (!mixed.length) return { ...out, error: false };
  const { data: srcs, error: e1 } = await fetchPaged<Src>((from, to) => supabase.from("sources").select("id, name, kind, url, lang").order("id").range(from, to));
  if (e1) return out;
  out.sources = new Map(srcs.map((s) => [s.id, s]));
  if (!mixed.length) return { ...out, error: false };
  type A = { id: number; cluster_id: number; title: string | null; url: string | null; published_at: string | null; first_seen_at: string; origin_name: string | null; mentions: { source_id: number; first_seen_at: string | null }[] | null };
  const xArticles = new Map<number, Item>();
  for (const part of chunks(mixed.map((r) => r.id))) {
    const { data, error } = await fetchPaged<A>((from, to) =>
      supabase.from("articles").select("id, cluster_id, title, url, published_at, first_seen_at, origin_name, mentions(source_id, first_seen_at)").in("cluster_id", part).order("id").range(from, to),
    );
    if (error) return out;
    for (const a of data) {
      // La mention qui dit d'où vient l'article : un compte X ou un flux de rédaction
      const m = (a.mentions ?? []).find((x) => ["x", "rss"].includes(out.sources.get(x.source_id)?.kind ?? ""));
      const src = m ? out.sources.get(m.source_id) : undefined;
      if (!m || !src) continue;
      const seen = Date.parse(m.first_seen_at ?? a.first_seen_at);
      if (src.kind === "x") {
        const it: Item = { cluster: a.cluster_id, who: accountOf(src), sourceId: src.id, title: postText(a.title), lang: null, url: a.url, at: seen, dated: false, views: null };
        xArticles.set(a.id, it);
      } else if (src.kind === "rss") {
        const pub = a.published_at ? Date.parse(a.published_at) : NaN;
        // Une heure de publication dans le futur (fuseau mal déclaré) est ramenée à l'entrée dans Pulse
        // Une heure de publication un peu après l'entrée dans Pulse (horloges décalées) est ramenée à l'entrée, et ne compte plus comme datée
        const usable = Number.isFinite(pub) && pub <= seen + H;
        const dated = usable && pub <= seen;
        const it: Item = { cluster: a.cluster_id, who: a.origin_name?.trim() || src.name, sourceId: src.id, title: a.title, lang: null, url: a.url, at: usable ? Math.min(pub, seen) : seen, dated, views: null };
        const l = out.press.get(a.cluster_id);
        if (l) l.push(it);
        else out.press.set(a.cluster_id, [it]);
      }
    }
  }
  // Heure exacte et vues de chaque post
  for (const part of chunks([...xArticles.keys()])) {
    const { data, error } = await fetchPaged<{ article_id: number; source_id: number; posted_at: string; views: number | null }>((from, to) =>
      supabase.from("x_posts").select("article_id, source_id, posted_at, views").in("article_id", part).order("tweet_id").range(from, to),
    );
    if (error) return out;
    for (const p of data) {
      const it = xArticles.get(p.article_id);
      if (!it) continue;
      const posted = Date.parse(p.posted_at);
      if (Number.isFinite(posted)) {
        it.at = posted;
        it.dated = true;
      }
      it.views = p.views;
      // Le compte est celui du post lui-même
      const src = out.sources.get(p.source_id);
      if (src) {
        it.sourceId = src.id;
        it.who = accountOf(src);
      }
    }
  }
  for (const it of xArticles.values()) {
    const l = out.posts.get(it.cluster);
    if (l) l.push(it);
    else out.posts.set(it.cluster, [it]);
  }
  // Texte étranger (compte ou rédaction en langue étrangère) : le titre anglais de la news, jamais l'original
  const items = [...out.press.values(), ...out.posts.values()].flat();
  const english = await loadEnglish(supabase, items.filter((it) => isForeign(it.title, out.sources.get(it.sourceId)?.lang)).map((it) => it.cluster));
  for (const l of [...out.press.values(), ...out.posts.values()]) {
    for (const it of l) {
      const shown = shownTitle(it.title, out.sources.get(it.sourceId)?.lang, english.get(it.cluster));
      it.title = shown?.text ?? (it.title ? PENDING : null);
      it.lang = shown?.lang ?? null;
    }
    l.sort((a, b) => a.at - b.at);
  }
  return { ...out, error: false };
}
const ReadNote = ({ read, total }: { read: number; total: number }) =>
  total > read ? <p className="m-0 text-xs text-subtle">Lues : les {read} news avec des posts X les plus importantes, sur {total}.</p> : null;

// 129. Presse et X côte à côte : une news, les articles à gauche, les posts à droite, dans l'ordre du temps
export async function CoteACoteView({ supabase, rows, scope, params, base }: ViewProps) {
  const d = await xData(supabase, rows);
  if (d.error) return <Failed />;
  const both = rows.filter((r) => d.press.get(r.id)?.length && d.posts.get(r.id)?.length).sort(byImportance);
  if (!both.length) return <Empty>Aucune news {scope} n&apos;a à la fois des articles de presse et des posts X.</Empty>;
  const asked = params.a && /^\d+$/.test(params.a) ? Number(params.a) : null;
  const cur = both.find((r) => r.id === asked) ?? both[0];
  const press = d.press.get(cur.id) ?? [];
  const posts = d.posts.get(cur.id) ?? [];
  const choices = both.slice(0, 12);
  if (!choices.includes(cur)) choices.push(cur);
  const Col = ({ name, items, x }: { name: string; items: Item[]; x: boolean }) => (
    <section className="flex min-w-0 flex-col">
      <TierTitle note={String(items.length)}>{name}</TierTitle>
      <ol className="m-0 flex list-none flex-col p-0">
        {items.map((it, i) => (
          <li key={i} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0">
            <span className="text-xs text-subtle">
              {at(new Date(it.at).toISOString())}
              {!it.dated && " (heure d'entrée dans Pulse)"} · {x ? handleOf(d.sources.get(it.sourceId), it.who) : it.who}
              {x && viewsLabel(it.views)}
            </span>
            {ext(it.url) ? (
              <a href={ext(it.url)!} target="_blank" rel="noopener noreferrer" className="line-clamp-3 text-sm text-body hover:text-fg">
                <TitleText t={it.title ? { text: it.title, lang: it.lang } : null} empty="Sans texte" />
              </a>
            ) : (
              <span className="line-clamp-3 text-sm text-body">
                <TitleText t={it.title ? { text: it.title, lang: it.lang } : null} empty="Sans texte" />
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Pour une news de la période ({scope}) : les articles de presse (colonne Presse) et les posts X qui lui sont rattachés (colonne Posts X), chacun dans l&apos;ordre de sa publication, heure de Dubaï ; articles et posts peuvent être plus anciens que la période. Les liens ouvrent l&apos;article ou le post d&apos;origine.
      </p>
      <details className="rounded-xl border border-line px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">Choisir une autre news ({both.length > 12 ? `les 12 plus importantes sur ${both.length}` : `${both.length} ont les deux`})</summary>
        <ul className="m-0 flex list-none flex-col p-0 pt-1">
          {choices.map((r) => (
            <li key={r.id}>
              <Link href={viewHref(base, "cote-a-cote", { a: r.id })} aria-current={r.id === cur.id ? "true" : undefined} className={`flex min-h-10 items-baseline gap-2 py-1.5 text-sm ${r.id === cur.id ? "font-semibold text-accent-fg" : "text-body hover:text-fg"}`}>
                <Dot slug={r.category} />
                {title(r)}
              </Link>
            </li>
          ))}
        </ul>
      </details>
      <h2 className="m-0 font-serif text-xl font-semibold text-fg">
        <Link href={loupe(base, cur.id)} className="hover:text-accent">
          {title(cur)}
        </Link>
      </h2>
      <div className="grid gap-6 md:grid-cols-2">
        <Col name="Presse" items={press} x={false} />
        <Col name="Posts X" items={posts} x />
      </div>
      <ReadNote read={d.read} total={rows.filter((r) => (r.x_count ?? 0) > 0).length} />
    </div>
  );
}

/** Pour chaque news qui a les deux : heure du premier article daté et du premier post daté */
function firsts(d: XData, rows: ViewRow[]) {
  const out: { r: ViewRow; press: Item; post: Item; posts: Item[] }[] = [];
  for (const r of rows) {
    const press = (d.press.get(r.id) ?? []).find((i) => i.dated);
    const posts = (d.posts.get(r.id) ?? []).filter((i) => i.dated);
    if (press && posts.length) out.push({ r, press, post: posts[0], posts });
  }
  return out;
}

// 130. Comptes qui lancent : les comptes X qui ont parlé d'une affaire avant le premier article de presse
export async function LanceursView({ supabase, rows, scope }: ViewProps) {
  const d = await xData(supabase, rows);
  if (d.error) return <Failed />;
  const f = firsts(d, rows);
  if (!f.length) return <Empty>Aucune news {scope} n&apos;a à la fois un article de presse daté et un post X.</Empty>;
  const acc = new Map<number, { ahead: number; on: number }>();
  for (const { press, posts } of f) {
    // Un compte compte une fois par news, à son premier post
    const seen = new Set<number>();
    for (const p of posts) {
      if (seen.has(p.sourceId)) continue;
      seen.add(p.sourceId);
      const a = acc.get(p.sourceId) ?? { ahead: 0, on: 0 };
      a.on++;
      if (p.at < press.at) a.ahead++;
      acc.set(p.sourceId, a);
    }
  }
  const list = [...acc.entries()]
    .map(([id, a]) => ({ s: d.sources.get(id)!, ...a }))
    .filter((x) => x.s)
    .sort((a, b) => b.ahead - a.ahead || b.ahead / b.on - a.ahead / a.on || a.s.name.localeCompare(b.s.name, "fr"));
  const leaders = list.filter((x) => x.ahead > 0);
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Sur les {plural(f.length, "news")} de la période ({scope}) qui ont un article de presse daté et des posts X datés, les comptes suivis classés selon le nombre de news où leur premier post est
        arrivé avant le premier article de presse retrouvé. Plusieurs comptes peuvent précéder la presse sur la même news.
      </p>
      {leaders.length ? (
        <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Comptes qui lancent, défilable">
          <table className="w-full min-w-[360px] border-collapse text-sm">
            <caption className="sr-only">Comptes X qui ont précédé la presse {scope}</caption>
            <thead>
              <tr className="text-left text-xs text-subtle">
                <th scope="col" className="py-1.5 pr-3 font-medium">Compte</th>
                <th scope="col" className="py-1.5 pr-3 text-right font-medium">Avant la presse</th>
                <th scope="col" className="py-1.5 pr-3 text-right font-medium">News comparables</th>
                <th scope="col" className="py-1.5 font-medium">Nature</th>
              </tr>
            </thead>
            <tbody>
              {leaders.slice(0, 30).map((x) => (
                <tr key={x.s.id} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-normal text-body">
                    {accountOf(x.s)} <span className="text-xs text-subtle">{handleOf(x.s, "")}</span>
                  </th>
                  <td className="py-2 pr-3 text-right tabular-nums text-fg">{x.ahead}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-muted">{x.on}</td>
                  <td className="py-2 text-muted">{isOrg(x.s) ? "officiel" : "personne ou média"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted">Aucun compte n&apos;a précédé la presse {scope} : aucun post daté n&apos;est arrivé avant le premier article.</p>
      )}
      <More shown={30} total={leaders.length} />
      <ReadNote read={d.read} total={rows.filter((r) => (r.x_count ?? 0) > 0).length} />
    </div>
  );
}

// 131. Du tweet à la news : pour chaque affaire, l'écart entre le premier post X et le premier article
export async function TweetNewsView({ supabase, rows, scope, base }: ViewProps) {
  const d = await xData(supabase, rows);
  if (d.error) return <Failed />;
  const f = firsts(d, rows).map((x) => ({ ...x, delta: x.press.at - x.post.at }));
  if (!f.length) return <Empty>Aucune news {scope} n&apos;a à la fois un article de presse daté et un post X.</Empty>;
  const xFirst = f.filter((x) => x.delta > 0).sort((a, b) => b.delta - a.delta);
  const pressFirst = f.filter((x) => x.delta < 0).sort((a, b) => a.delta - b.delta);
  const same = f.filter((x) => x.delta === 0);
  const med = median(xFirst.map((x) => x.delta));
  const groups = [
    { name: "X d'abord", list: xFirst, note: (x: (typeof f)[number]) => `X ${gap(x.delta)} avant · ${handleOf(d.sources.get(x.post.sourceId), x.post.who)}` },
    { name: "La presse d'abord", list: pressFirst, note: (x: (typeof f)[number]) => `presse ${gap(x.delta)} avant · ${x.press.who}` },
    ...(same.length ? [{ name: "À la même minute", list: same, note: (x: (typeof f)[number]) => `${x.press.who} et ${handleOf(d.sources.get(x.post.sourceId), x.post.who)}` }] : []),
  ];
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Pour chacune des {plural(f.length, "news")} de la période ({scope}) qui ont un article de presse daté et un post X daté : lequel est arrivé en premier entre le premier post d&apos;un compte suivi et le premier article retrouvé, et avec quelle avance. {xFirst.length} fois X d&apos;abord (avance médiane :{" "}
        {xFirst.length ? gap(med) : "–"}), {pressFirst.length} fois la presse d&apos;abord{same.length ? `, ${same.length} fois à la même minute` : ""}. Les posts lus sont ceux des comptes suivis, rattachés à la news.
      </p>
      <div className="flex h-3 overflow-hidden rounded-full" aria-hidden="true">
        <span className="h-full bg-[#7FB3FF]" style={{ width: `${(xFirst.length / f.length) * 100}%` }} />
        <span className="h-full bg-[#F0BC70]" style={{ width: `${(pressFirst.length / f.length) * 100}%` }} />
        <span className="h-full bg-line-strong" style={{ width: `${(same.length / f.length) * 100}%` }} />
      </div>
      {groups.map((g) => (
        <section key={g.name} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{g.name}</TierTitle>
          {g.list.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {g.list.slice(0, 15).map((x) => (
                <li key={x.r.id} className="border-b border-line last:border-b-0">
                  <Link href={loupe(base, x.r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                    <span className="flex min-w-0 items-baseline gap-2">
                      <Dot slug={x.r.category} />
                      {title(x.r)}
                    </span>
                    <span className="pl-4 text-xs text-subtle sm:shrink-0 sm:pl-0">{g.note(x)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 py-2 text-sm text-muted">Aucune.</p>
          )}
          <More shown={15} total={g.list.length} />
        </section>
      ))}
      <ReadNote read={d.read} total={rows.filter((r) => (r.x_count ?? 0) > 0).length} />
    </div>
  );
}

// 132. Voix officielles : les posts des comptes de labos et d'entreprises seulement, sans les commentaires
export async function VoixOfficiellesView({ supabase, scope, base }: ViewProps) {
  const { data: srcs, error: e1 } = await fetchPaged<Src>((from, to) => supabase.from("sources").select("id, name, kind, url, lang").eq("kind", "x").order("id").range(from, to));
  if (e1) return <Failed />;
  const orgs = srcs.filter(isOrg);
  if (!orgs.length) return <Empty>Aucun compte officiel parmi les comptes X suivis.</Empty>;
  const byId = new Map(orgs.map((s) => [s.id, s]));
  const { data: raw, error: e2 } = await fetchPaged<{ article_id: number | null; source_id: number; posted_at: string; views: number | null }>(
    (from, to) =>
      supabase
        .from("x_posts")
        .select("article_id, source_id, posted_at, views")
        .in("source_id", [...byId.keys()])
        .gte("posted_at", sinceOf(base))
        .order("posted_at", { ascending: false })
        .order("tweet_id")
        .range(from, to),
    2000,
  );
  if (e2) return <Failed />;
  const all = raw.filter((p) => byId.has(p.source_id));
  if (!all.length) return <Empty>Aucun post des comptes officiels publié {scope}.</Empty>;
  const accounts = new Set(all.map((p) => p.source_id));
  // Texte des 80 premiers posts ; ceux dont la news est masquée par l'IA (sans « Intéressant ») sont écartés
  const head = all.slice(0, 80);
  const ids = [...new Set(head.map((p) => p.article_id).filter((x): x is number => x != null))];
  const arts = new Map<number, { title: string | null; url: string | null; cluster_id: number | null }>();
  for (const part of chunks(ids)) {
    const { data, error } = await supabase.from("articles").select("id, title, url, cluster_id").in("id", part);
    if (error) return <Failed />;
    for (const a of data ?? []) arts.set(a.id, a);
  }
  const hidden = new Set<number>();
  const cids = [...new Set([...arts.values()].map((a) => a.cluster_id).filter((x): x is number => x != null))];
  for (const part of chunks(cids)) {
    const { data, error } = await supabase.from("clusters").select("id").in("id", part).not("ai_hidden", "is", null).or("verdict.is.null,verdict.neq.1");
    if (error) return <Failed />;
    for (const c of data ?? []) hidden.add(c.id);
  }
  const posts = head.filter((p) => {
    const c = p.article_id != null ? arts.get(p.article_id)?.cluster_id : null;
    return c == null || !hidden.has(c);
  });
  // Post d'un compte étranger : le titre anglais de sa news, jamais le texte d'origine
  const english = await loadEnglish(
    supabase,
    posts.filter((p) => p.article_id != null && isForeign(arts.get(p.article_id)?.title ?? null, byId.get(p.source_id)?.lang)).map((p) => arts.get(p.article_id!)?.cluster_id),
  );
  const textOf = (p: (typeof posts)[number]) => {
    const a = p.article_id != null ? arts.get(p.article_id) : undefined;
    const raw = postText(a?.title ?? null);
    const shown = shownTitle(raw, byId.get(p.source_id)?.lang, a?.cluster_id != null ? english.get(a.cluster_id) : null);
    return shown ?? (raw ? { text: PENDING, lang: null } : null);
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les {plural(all.length, "post")} publiés {scope} par les comptes officiels de labos, d&apos;entreprises et d&apos;instituts ({accounts.size} actif{accounts.size > 1 ? "s" : ""} sur {plural(orgs.length, "compte")} suivi{orgs.length > 1 ? "s" : ""}), du plus récent au plus ancien.
        Comptes officiels : une liste de labos, d&apos;entreprises et d&apos;instituts tenue dans le code ; les comptes de personnes, même dirigeants, et ceux des médias sont laissés de côté. Les posts d&apos;une
        news masquée par l&apos;IA n&apos;apparaissent pas{all.length > head.length ? ` ; les ${head.length} plus récents sont affichés` : ""}.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {posts.map((p, i) => {
          const a = p.article_id != null ? arts.get(p.article_id) : undefined;
          const s = byId.get(p.source_id)!;
          const href = ext(a?.url ?? null);
          return (
            <li key={i} className="flex flex-col gap-0.5 border-b border-line py-2 last:border-b-0">
              <span className="text-xs text-subtle">
                {accountOf(s)} · {at(p.posted_at)}
                {viewsLabel(p.views)}
              </span>
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm text-body hover:text-fg">
                  <TitleText t={textOf(p)} empty="Sans texte" />
                </a>
              ) : (
                <span className="text-sm text-body">
                  <TitleText t={textOf(p)} empty="Sans texte" />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// 133. Thermomètre X : les vues X par heure des news des dernières 24 h
export function ThermometreView({ rows, base }: ViewProps) {
  const now = Date.now();
  const list = rows
    .map((r) => ({ r, age: now - t(r) }))
    .filter(({ r, age }) => (r.x_views ?? 0) > 0 && age >= 0 && age <= 24 * H)
    .map(({ r, age }) => ({ r, age, rate: (r.x_views ?? 0) / Math.max(1, age / H) }))
    .sort((a, b) => b.rate - a.rate || byImportance(a.r, b.r));
  if (!list.length) return <Empty>Aucune news des dernières 24 h n&apos;a de vues X.</Empty>;
  const max = list[0].rate;
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Parmi les news de la période choisie, au plus celles des dernières 24 h, celles qui ont des vues X (posts rattachés), classées par un ratio : les vues relevées au dernier passage de la collecte,
        divisées par l&apos;âge de la news en heures (une heure au moins). Les posts peuvent être plus récents que la news : c&apos;est un ordre de grandeur, pas la vitesse du moment.
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.slice(0, 30).map(({ r, rate, age }) => (
          <li key={r.id} className="border-b border-line last:border-b-0">
            <Link href={loupe(base, r.id)} className="flex min-h-11 flex-col gap-1 py-2 text-body hover:text-fg">
              <span className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-baseline gap-2">
                  <Dot slug={r.category} />
                  {title(r)}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted">{fmtViews(Math.round(rate))} / h</span>
              </span>
              <span className="h-1.5 rounded-full bg-[#7FB3FF]" style={{ width: `${Math.max(2, (rate / max) * 100)}%` }} aria-hidden="true" />
              <span className="text-xs text-subtle">
                {fmtViews(r.x_views ?? 0)} vues au dernier relevé · news apparue il y a {dur(age)} · {plural(r.x_count ?? 0, "post")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <More shown={30} total={list.length} />
    </div>
  );
}

// 145. Doublons fusionnés : les articles regroupés en une news, pour vérifier que c'était justifié
const STOP = new Set("le la les un une des de du d l et en à au aux pour par sur dans avec son sa ses leur qui que ce cette est a the of to and in on for with by an is at its new nouveau nouvelle".split(" "));
const wordsOf = (s: string) => new Set(s.toLocaleLowerCase("fr").normalize("NFD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)));
const overlap = (a: Set<string>, b: Set<string>) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return a.size && b.size ? n / Math.min(a.size, b.size) : 0;
};
export async function DoublonsView({ supabase, rows, scope, base }: ViewProps) {
  const top = rows.filter((r) => r.editors >= 2).sort(byImportance).slice(0, 80);
  if (!top.length) return <Empty>Aucune news {scope} ne regroupe plusieurs rédactions.</Empty>;
  const arts = new Map<number, { title: string; who: string; url: string | null }[]>();
  for (const part of chunks(top.map((r) => r.id))) {
    const { data, error } = await fetchPaged<{ cluster_id: number; title: string | null; url: string | null; origin_name: string | null; mentions: { sources: { name: string; kind: string; lang: string | null } | null }[] | null }>((from, to) =>
      supabase.from("articles").select("cluster_id, title, url, origin_name, mentions(sources(name, kind, lang))").in("cluster_id", part).order("id").range(from, to),
    );
    if (error) return <Failed />;
    for (const a of data) {
      const s = (a.mentions ?? []).map((m) => m.sources).find((x) => x?.kind === "rss");
      // Titres en langue étrangère laissés de côté : jamais affichés dans leur langue d'origine
      if (!s || s.kind !== "rss" || !a.title || isForeign(a.title, langOfMentions(a.mentions))) continue;
      const l = arts.get(a.cluster_id) ?? [];
      l.push({ title: a.title, who: a.origin_name?.trim() || s.name, url: a.url });
      arts.set(a.cluster_id, l);
    }
  }
  // Un article dont le titre partage peu de mots avec tous les autres de sa news est signalé
  const checked = top
    .map((r) => {
      const l = arts.get(r.id) ?? [];
      const ws = l.map((a) => wordsOf(a.title));
      const odd = l.map((_, i) => l.length > 1 && ws[i].size > 0 && ws.every((w, j) => j === i || overlap(ws[i], w) < 0.2));
      // Titres signalés en premier, pour qu'aucun ne soit coupé par la limite d'affichage
      const order = l.map((_, i) => i).sort((a, b) => Number(odd[b]) - Number(odd[a]) || a - b);
      return { r, l: order.map((i) => l[i]), odd: order.map((i) => odd[i]), n: odd.filter(Boolean).length };
    })
    .filter((x) => x.l.length >= 2)
    .sort((a, b) => b.n - a.n || byImportance(a.r, b.r));
  if (!checked.length) return <Empty>Aucune news {scope} ne regroupe plusieurs articles de presse.</Empty>;
  const suspect = checked.filter((x) => x.n > 0).length;
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les {plural(checked.length, "news")} {scope} les plus importantes qui regroupent plusieurs articles de presse, avec le titre de chaque article. Ne sont lues que les news reprises par au moins deux rédactions. Un article est signalé quand son titre partage moins
        d&apos;un mot sur cinq avec chacun des autres (mots de plus de deux lettres, rapportés au titre le plus court) : ce n&apos;est pas forcément une erreur (angles différents), mais c&apos;est là qu&apos;il faut regarder. Les titres en langue étrangère sont laissés de côté. {suspect} news en ont au moins un.
      </p>
      {checked.slice(0, 25).map(({ r, l, odd, n }) => (
        <section key={r.id} className={`flex flex-col gap-1 rounded-xl border p-3 ${n ? "border-accent/50" : "border-line"}`}>
          <Link href={loupe(base, r.id)} className="flex items-baseline gap-2 font-serif text-base font-semibold text-fg hover:text-accent">
            <Dot slug={r.category} />
            {title(r)}
          </Link>
          <ul className="m-0 flex list-none flex-col p-0">
            {l.slice(0, 12).map((a, i) => (
              <li key={i} className="flex flex-col gap-0.5 border-t border-line py-1.5 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                {ext(a.url) ? (
                  <a href={ext(a.url)!} target="_blank" rel="noopener noreferrer" className={odd[i] ? "text-accent-fg hover:text-fg" : "text-body hover:text-fg"}>
                    {a.title}
                  </a>
                ) : (
                  <span className={odd[i] ? "text-accent-fg" : "text-body"}>{a.title}</span>
                )}
                <span className="shrink-0 text-xs text-subtle">
                  {a.who}
                  {odd[i] ? " · à vérifier" : ""}
                </span>
              </li>
            ))}
          </ul>
          {l.length > 12 && <p className="m-0 text-xs text-subtle">12 articles affichés sur {l.length}.</p>}
        </section>
      ))}
      <More shown={25} total={checked.length} />
    </div>
  );
}

// 146. Masqués par l'IA : les news masquées, avec le motif, et « Intéressant » pour les rendre visibles
const HIDDEN: Record<string, string> = { promo: "Promotion (seule nouveauté : le prix)", spam: "Spam ou hors sujet", vide: "Sans contenu" };
export async function MasquesView({ supabase, scope, base }: ViewProps) {
  const { data, error } = await fetchPaged<TitleFields & { shown?: string | null; id: number; title_fr: string | null; ai_hidden: string; first_at: string; category: string | null; verdict: number | null }>(
    (from, to) =>
      supabase
        .from("clusters")
        .select(`id, title_fr, ai_hidden, first_at, category, verdict, ${TITLE_EXTRA}`)
        .not("ai_hidden", "is", null)
        .or("verdict.is.null,verdict.neq.1")
        .eq("x_only", false)
        .gte("first_at", sinceOf(base))
        .order("first_at", { ascending: false })
        .order("id")
        .range(from, to),
    2000,
  );
  if (error) return <Failed />;
  await withShown(data);
  if (!data.length) return <Empty>Aucune news masquée par l&apos;IA {scope}.</Empty>;
  const cap = <Capped n={data.length} max={2000} />;
  const groups = Object.keys(HIDDEN)
    .map((k) => ({ k, list: data.filter((c) => c.ai_hidden === k) }))
    .filter((g) => g.list.length);
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0 text-sm text-muted">
        Les {plural(data.length, "news")} {scope} que l&apos;IA a masquées, rangées par motif. « Plus comme ça » sur une news la rend visible partout (et compte comme un avis) ; elle quitte alors cette liste au prochain chargement.
      </p>
      {cap}
      {groups.map((g) => (
        <section key={g.k} className="flex flex-col">
          <TierTitle note={String(g.list.length)}>{HIDDEN[g.k]}</TierTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {g.list.slice(0, 30).map((c) => (
              <li key={c.id} className="flex flex-col gap-2 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-baseline gap-2 text-body">
                    <Dot slug={c.category} />
                    {(c.shown ?? c.title_fr) ?? "Sans titre"}
                  </span>
                  <span className="pl-4 text-xs text-subtle">{at(c.first_at)}</span>
                </span>
                <span className="shrink-0 pl-4 sm:pl-0">
                  <FeedbackButtons clusterId={c.id} verdict={c.verdict} />
                </span>
              </li>
            ))}
          </ul>
          <More shown={30} total={g.list.length} />
        </section>
      ))}
    </div>
  );
}

// 148. Journal des passages : chaque passage de notation, avec son heure, son nombre de news et sa durée
export async function JournalView({ supabase, scope, base }: ViewProps) {
  const { data, error } = await fetchPaged<{ scored_at: string; x_only: boolean }>(
    (from, to) => supabase.from("clusters").select("scored_at, x_only").gte("scored_at", sinceOf(base)).order("scored_at").order("id").range(from, to),
    20000,
  );
  if (error) return <Failed />;
  if (!data.length) return <Empty>Aucune news notée {scope}.</Empty>;
  // Un passage : des notations qui se suivent à moins de 20 minutes d'écart
  const runs: { start: number; end: number; n: number; x: number }[] = [];
  for (const c of data) {
    const ms = Date.parse(c.scored_at);
    const last = runs[runs.length - 1];
    if (last && ms - last.end < 20 * 60_000) {
      last.end = ms;
      last.n++;
      if (c.x_only) last.x++;
    } else runs.push({ start: ms, end: ms, n: 1, x: c.x_only ? 1 : 0 });
  }
  runs.reverse();
  const journalCap = data.length;
  const max = Math.max(...runs.map((r) => r.n));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">
        Les passages de notation {scope}, du plus récent au plus ancien : {plural(runs.length, "passage")}, {plural(data.length, "news")}. Chaque news ne garde que sa dernière notation : une news
        renotée plus tard quitte son premier passage, qui paraît plus petit qu&apos;il n&apos;a été, voire disparaît ; un passage sans notation ne laisse pas de trace. Un passage regroupe des notations espacées de
        moins de 20 minutes ; sa durée va de la première à la dernière news notée qui lui restent.
      </p>
      <Capped n={journalCap} max={20000} />
      <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Journal des passages, défilable">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Passages de notation {scope}</caption>
          <thead>
            <tr className="text-left text-xs text-subtle">
              <th scope="col" className="py-1.5 pr-3 font-medium">Début</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">News</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">dont posts X</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">Durée</th>
              <th scope="col" className="hidden w-1/3 py-1.5 font-medium sm:table-cell">
                <span className="sr-only">Volume</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {runs.slice(0, 60).map((r) => (
              <tr key={r.start} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-body">
                  {at(new Date(r.start).toISOString())}
                </th>
                <td className="py-2 pr-3 text-right tabular-nums text-fg">{r.n}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-muted">{r.x}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-muted">{r.n < 2 ? "–" : r.end - r.start < 60_000 ? "moins d'1 min" : `${Math.round((r.end - r.start) / 60_000)} min`}</td>
                <td className="hidden py-2 sm:table-cell">
                  <span className="block h-2 rounded-full bg-accent/70" style={{ width: `${Math.max(2, (r.n / max) * 100)}%` }} aria-hidden="true" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <More shown={60} total={runs.length} />
    </div>
  );
}

// 149. Tweets rattachés : la part des posts X rattachés à une news, et les posts restés seuls
export async function RattachesView({ supabase, scope, base }: ViewProps) {
  const { data, error } = await fetchPaged<{ id: number; title_fr: string | null; x_count: number; x_views: number | null; x_only: boolean; category: string | null }>(
    (from, to) =>
      supabase
        .from("clusters")
        .select("id, title_fr, x_count, x_views, x_only, category")
        .gt("x_count", 0)
        .or("ai_hidden.is.null,verdict.eq.1")
        .gte("first_at", sinceOf(base))
        .order("id")
        .range(from, to),
    20000,
  );
  if (error) return <Failed />;
  if (!data.length) return <Empty>Aucun post X {scope}.</Empty>;
  const linked = data.filter((c) => !c.x_only);
  // Vues inconnues après les vues mesurées, même un zéro
  const alone = data.filter((c) => c.x_only).sort((a, b) => (b.x_views ?? -1) - (a.x_views ?? -1) || b.id - a.id);
  const nLinked = linked.reduce((s, c) => s + c.x_count, 0);
  const nAlone = alone.reduce((s, c) => s + c.x_count, 0);
  const share = nLinked / Math.max(1, nLinked + nAlone);
  return (
    <div className="flex flex-col gap-5">
      <p className="m-0 text-sm text-muted">
        Les posts X des news apparues sur la période ({scope}, hors news masquées) : {nLinked} rattachés à une news de presse ({Math.round(share * 100)} %), {nAlone} restés seuls, visibles dans l&apos;onglet Tweets du Fil. En dessous, les posts
        seuls les plus vus : si l&apos;un d&apos;eux parle d&apos;une news existante, c&apos;est un rattachement manqué.
      </p>
      <Capped n={data.length} max={20000} />
      <div className="flex h-3 overflow-hidden rounded-full" aria-hidden="true">
        <span className="h-full bg-accent" style={{ width: `${share * 100}%` }} />
        <span className="h-full bg-line-strong" style={{ width: `${(1 - share) * 100}%` }} />
      </div>
      <section className="flex flex-col">
        <TierTitle note={String(alone.length)}>Posts restés seuls, les plus vus</TierTitle>
        {alone.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {alone.slice(0, 20).map((c) => (
              <li key={c.id} className="flex flex-col gap-0.5 border-b border-line py-2 text-sm last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                <span className="flex min-w-0 items-baseline gap-2 text-body">
                  <Dot slug={c.category} />
                  <span className="line-clamp-2">{postText(c.title_fr) ?? "Sans texte"}</span>
                </span>
                <span className="shrink-0 pl-4 text-xs text-subtle sm:pl-0">{c.x_views == null ? "vues inconnues" : `${fmtViews(c.x_views)} vue${c.x_views > 1 ? "s" : ""}`}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 py-2 text-sm text-muted">Aucun : tous les posts sont rattachés.</p>
        )}
        <More shown={20} total={alone.length} />
      </section>
      <p className="m-0 text-xs text-subtle">
        <Link href="/fil?vue=tweets" className="text-accent underline decoration-accent/40 underline-offset-4">
          Ouvrir l&apos;onglet Tweets du Fil
        </Link>
      </p>
    </div>
  );
}
