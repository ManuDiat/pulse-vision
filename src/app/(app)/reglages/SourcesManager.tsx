"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  IconAccount,
  IconAdd,
  IconClose,
  IconCommunity,
  IconDelete,
  IconLink,
  IconResearch,
  IconRetry,
  IconSearch,
  IconSite,
  IconWarning,
  IconCheck,
} from "@/components/Icons";
import {
  createSource,
  detectSource,
  removeSource,
  testFeed,
  updateSources,
  type Candidate,
  type Detection,
  type Kind,
  type SourcePatch,
} from "./source-actions";

export type Src = {
  id: number;
  name: string;
  kind: Kind;
  url: string;
  reliability: number;
  default_category: string | null;
  needs_ai_filter: boolean;
  active: boolean;
  /** Source qui fait foi : blog d'un labo, compte X d'une entreprise ou de son dirigeant */
  official: boolean;
  last_status: string | null;
  last_error: string | null;
  last_fetched_at: string | null;
  last_item_count: number | null;
  consecutive_errors: number;
  /** Cause lisible de la dernière erreur, calculée côté serveur */
  cause: string | null;
};
type Cat = { slug: string; name: string };

const FAMILIES = [
  { key: "sites", label: "Sites", kinds: ["rss"], Icon: IconSite },
  { key: "x", label: "Comptes X", kinds: ["x"], Icon: IconAccount },
  { key: "recherche", label: "Recherche", kinds: ["arxiv", "github", "hf_models", "hf_papers"], Icon: IconResearch },
  { key: "communautes", label: "Communautés", kinds: ["hn", "reddit"], Icon: IconCommunity },
] as const;
type FamilyKey = (typeof FAMILIES)[number]["key"];
const familyOf = (k: Kind) => FAMILIES.find((f) => (f.kinds as readonly string[]).includes(k)) ?? FAMILIES[0];

const KIND_LABEL: Record<Kind, string> = {
  rss: "Site",
  x: "Compte X",
  arxiv: "arXiv",
  github: "GitHub",
  hf_models: "Hugging Face",
  hf_papers: "Hugging Face",
  hn: "Hacker News",
  reddit: "Reddit",
};

export const RELIABILITY = [
  { n: 5, label: "Source primaire", ex: "le labo ou l'entreprise qui annonce, un article de recherche, un blog officiel" },
  { n: 4, label: "Média spécialisé reconnu", ex: "rédaction tech sérieuse, chercheur reconnu" },
  { n: 3, label: "Média généraliste ou blog sérieux", ex: "bonne info, mais de seconde main" },
  { n: 2, label: "Agrégateur ou compte perso", ex: "relais, avis, forum" },
  { n: 1, label: "Peu fiable", ex: "rumeurs, contenus sponsorisés" },
];
const relLabel = (n: number) => RELIABILITY.find((r) => r.n === n)?.label ?? "";

type StateKey = "all" | "erreur" | "pause" | "sanscat";
const isError = (s: Src) => s.active && s.last_status === "error";

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const fmt = (d: string) => new Date(d).toLocaleString("fr-FR", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// ---------- Petits éléments partagés ----------

const chip = (on: boolean, tone: "normal" | "bad" = "normal") =>
  `inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm transition-colors ${
    on
      ? "border-accent bg-accent-soft text-accent-fg"
      : tone === "bad"
        ? "border-rose-500/40 text-rose-300 hover:border-rose-400"
        : "border-line-strong text-muted hover:border-control hover:text-fg"
  }`;
const field = "w-full rounded-lg border border-line-strong bg-bg px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent";
const btn = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-line-strong px-3 text-sm text-fg hover:border-control disabled:opacity-50";
const btnPrimary = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-bg hover:bg-accent-fg disabled:opacity-50";

function Dots({ n, size = 8 }: { n: number; size?: number }) {
  return (
    <span className="inline-flex gap-[3px]" aria-label={`Fiabilité ${n} sur 5`} title={`Fiabilité ${n} : ${relLabel(n)}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`rounded-full border border-accent ${i <= n ? "bg-accent" : ""}`} style={{ width: size, height: size }} />
      ))}
    </span>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 text-sm text-fg">
      <span>
        {label}
        {hint && <span className="block text-xs text-subtle">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent ${checked ? "bg-accent" : "bg-line-strong"}`}
      >
        <span className={`absolute top-0.5 size-4 rounded-full bg-bg transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
      </span>
    </label>
  );
}

function ReliabilityPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1.5 text-sm text-muted">Fiabilité</legend>
      {[...RELIABILITY].map((r) => (
        <label
          key={r.n}
          className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-1.5 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${value === r.n ? "border-accent bg-accent-soft" : "border-transparent hover:border-line-strong"}`}
        >
          <input type="radio" name="reliability" checked={value === r.n} onChange={() => onChange(r.n)} className="sr-only" />
          <span className="mt-[5px]"><Dots n={r.n} /></span>
          <span className="min-w-0">
            <span className={value === r.n ? "text-fg" : "text-body"}>{r.label}</span>
            <span className="block text-xs text-subtle">{r.ex}</span>
          </span>
        </label>
      ))}
      <span className="mt-1 text-xs text-subtle">Sert à départager deux news aussi populaires : la source la plus fiable passe devant.</span>
    </fieldset>
  );
}

// ---------- Panneau d'édition ----------

function EditPanel({
  s,
  cats,
  onSave,
  onDeleted,
  onClose,
}: {
  s: Src;
  cats: Cat[];
  onSave: (patch: SourcePatch) => void;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(s.name);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [test, setTest] = useState<{ state: "idle" | "run" } | { state: "done"; ok: boolean; text: string; items?: string[] }>({ state: "idle" });
  useEffect(() => {
    setName(s.name);
    setConfirm(false);
    setTest({ state: "idle" });
    setDeleteError(null);
  }, [s.id, s.name]);

  const href = s.kind === "rss" ? s.url : s.kind === "x" ? `https://x.com/${s.url}` : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-xs text-subtle">{KIND_LABEL[s.kind]}</p>
          <h2 className="m-0 break-words font-serif text-xl font-semibold text-fg">{s.name}</h2>
          {href ? (
            <a href={href} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex max-w-full items-center gap-1 text-xs text-subtle hover:text-accent">
              <IconLink size={13} />
              <span className="truncate">{s.kind === "x" ? `@${s.url}` : s.url}</span>
            </a>
          ) : (
            <p className="m-0 mt-0.5 text-xs text-subtle">{s.url}</p>
          )}
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-subtle hover:bg-raised hover:text-fg" aria-label="Fermer le panneau">
          <IconClose size={18} />
        </button>
      </div>

      {/* État de la collecte */}
      <div className={`rounded-lg border px-3 py-2.5 text-sm ${isError(s) ? "border-rose-500/30 bg-rose-500/10" : "border-line bg-bg"}`}>
        {!s.active ? (
          <p className="m-0 text-muted">En pause : la collecte ne lit plus cette source.{s.cause ? ` Dernière erreur : ${s.cause}.` : ""}</p>
        ) : s.last_status === "error" ? (
          <>
            <p className="m-0 flex items-start gap-2 text-rose-200">
              <IconWarning size={16} className="mt-0.5" />
              <span>
                {s.cause}
                {s.consecutive_errors > 1 ? ` (${s.consecutive_errors} échecs de suite)` : ""}
              </span>
            </p>
            <p className="m-0 mt-1 break-words text-xs text-subtle">{s.last_error}</p>
          </>
        ) : s.last_fetched_at ? (
          <p className="m-0 text-muted">
            {s.last_status === "not_modified" ? "Rien de nouveau" : `${s.last_item_count ?? 0} article${(s.last_item_count ?? 0) > 1 ? "s lus" : " lu"}`} à la collecte du {fmt(s.last_fetched_at)}.
          </p>
        ) : (
          <p className="m-0 text-muted">Pas encore collectée : elle sera lue à la prochaine collecte.</p>
        )}
        {s.kind === "rss" && (
          <div className="mt-2">
            <button
              type="button"
              className={btn}
              disabled={test.state === "run"}
              onClick={async () => {
                setTest({ state: "run" });
                const r = await testFeed(s.id).catch(() => ({ ok: false as const, error: "Le test n'a pas pu aboutir. Réessaie dans un instant." }));
                setTest(r.ok ? { state: "done", ok: true, text: "Le flux répond. Derniers titres :", items: r.preview.items } : { state: "done", ok: false, text: r.error });
              }}
            >
              <IconRetry size={15} className={test.state === "run" ? "animate-spin" : ""} />
              {test.state === "run" ? "Test en cours…" : "Tester maintenant"}
            </button>
            {test.state === "done" && (
              <div className={`mt-2 text-xs ${test.ok ? "text-fresh" : "text-rose-300"}`} aria-live="polite">
                {test.text}
                {test.items && (
                  <ul className="m-0 mt-1 list-disc pl-4 text-muted">
                    {test.items.map((t) => <li key={t}>{t}</li>)}
                  </ul>
                )}
                {test.ok && !s.active && <p className="m-0 mt-1 text-muted">Tu peux la réactiver ci-dessous.</p>}
              </div>
            )}
          </div>
        )}
      </div>

      <label className="flex flex-col gap-1.5 text-sm text-muted">
        Nom
        <input
          className={field}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            const n = name.trim();
            if (!n) setName(s.name); // un nom vide n'est pas enregistré
            else if (n !== s.name) onSave({ name: n });
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm text-muted">
        Catégorie par défaut
        <select className={field} value={s.default_category ?? ""} onChange={(e) => onSave({ default_category: e.target.value || null })}>
          <option value="">Aucune (l&apos;IA choisit pour chaque news)</option>
          {cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
      </label>

      <ReliabilityPicker value={s.reliability} onChange={(n) => onSave({ reliability: n })} />

      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <Toggle label="Garder seulement l'IA" hint="Ne garde que ses articles qui parlent d'IA. Utile pour un média généraliste qui parle aussi d'autre chose." checked={s.needs_ai_filter} onChange={(v) => onSave({ needs_ai_filter: v })} />
        <Toggle label="Source officielle" hint="Blog d'un labo, compte X d'une entreprise ou de son dirigeant, institution : ce qu'elle publie fait foi. Sert aux vues Fuites avant l'annonce et Post faisant foi." checked={s.official} onChange={(v) => onSave({ official: v })} />
        <Toggle label={s.active ? "Collectée" : "En pause"} hint="Lue à chaque collecte. Décoche pour la mettre en pause : ses articles déjà lus restent." checked={s.active} onChange={(v) => onSave({ active: v })} />
      </div>

      <div className="border-t border-line pt-4">
        {!confirm ? (
          <button type="button" onClick={() => setConfirm(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-rose-300 hover:bg-rose-500/10">
            <IconDelete size={16} />
            Supprimer la source…
          </button>
        ) : (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm">
            <p className="m-0 text-rose-100">Supprimer « {s.name} » et tous ses articles ? Les news qu&apos;elle seule apportait disparaissent. Pour arrêter sans rien perdre, mets-la plutôt en pause.</p>
            {deleteError && <p className="m-0 mt-2 text-rose-300">{deleteError}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-500/80 px-3 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                onClick={async () => {
                  setBusy(true);
                  const r = await removeSource(s.id).catch(() => ({ ok: false as const, error: "La suppression n'a pas pu aboutir. Réessaie." }));
                  setBusy(false);
                  if (r.ok) onDeleted();
                  else setDeleteError(r.error);
                }}
              >
                <IconDelete size={16} />
                {busy ? "Suppression…" : "Supprimer définitivement"}
              </button>
              <button type="button" className={btn} disabled={busy} onClick={() => setConfirm(false)}>Annuler</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Ajout guidé ----------

function AddPanel({ cats, onAdded, onClose }: { cats: Cat[]; onAdded: (msg: string) => void; onClose: () => void }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [det, setDet] = useState<Detection | null>(null);
  const [pick, setPick] = useState(0);
  const [name, setName] = useState("");
  const [cat, setCat] = useState<string>("");
  const [rel, setRel] = useState(3);
  const [ai, setAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchId = useRef(0);
  useEffect(() => inputRef.current?.focus(), []);

  const chosen: Candidate | null = det?.ok ? det.candidates[pick] ?? null : null;

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    const ticket = ++searchId.current;
    setBusy(true);
    setError(null);
    setDet(null);
    const r = await detectSource(input).catch(() => ({ ok: false as const, error: "La recherche n'a pas pu aboutir. Réessaie." }));
    if (ticket !== searchId.current) return; // une autre saisie a remplacé celle-ci
    setBusy(false);
    setDet(r);
    if (r.ok) {
      setPick(0);
      setName(r.candidates[0].name);
      setCat(r.suggestion.category ?? "");
      setRel(r.suggestion.reliability);
      setAi(r.suggestion.aiFilter);
    }
  }

  async function add() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    const r = await createSource({ kind: chosen.kind, url: chosen.url, name, reliability: rel, default_category: cat || null, needs_ai_filter: ai }).catch(
      () => ({ ok: false as const, error: "L'ajout n'a pas pu aboutir. Réessaie." }),
    );
    setBusy(false);
    if (r.ok) onAdded(r.message ?? "Source ajoutée.");
    else setError(r.error);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="m-0 font-serif text-xl font-semibold text-fg">Ajouter une source</h2>
          <p className="m-0 mt-1 text-sm text-muted">Colle l&apos;adresse d&apos;un site, un lien x.com ou un @compte, une page arXiv, GitHub ou Hugging Face.</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-subtle hover:bg-raised hover:text-fg" aria-label="Fermer le panneau">
          <IconClose size={18} />
        </button>
      </div>

      <form onSubmit={search} className="flex flex-col gap-2">
        <label className="sr-only" htmlFor="add-input">Lien ou compte</label>
        <input
          id="add-input"
          ref={inputRef}
          className={`${field} text-base sm:text-sm`}
          placeholder="www.latent.space ou @karpathy"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            // Le résultat affiché doit toujours correspondre au lien saisi
            searchId.current++;
            setDet(null);
            setBusy(false);
          }}
          autoComplete="off"
          inputMode="url"
        />
        <button className={`${btnPrimary} self-start`} disabled={busy || !input.trim()}>
          <IconSearch size={16} />
          {busy && !det ? "Recherche…" : "Chercher"}
        </button>
      </form>

      {busy && !det && <p className="m-0 text-sm text-muted" aria-live="polite">Je cherche le flux du site, cela peut prendre quelques secondes…</p>}
      {det && !det.ok && <p className="m-0 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" aria-live="polite">{det.error}</p>}

      {det?.ok && chosen && (
        <div className="flex flex-col gap-4" aria-live="polite">
          {det.candidates.length > 1 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm text-muted">Ce site a {det.candidates.length} flux, choisis le bon :</legend>
              {det.candidates.map((c, i) => (
                <label key={c.url} className={`flex cursor-pointer flex-col gap-1 rounded-lg border px-3 py-2 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${pick === i ? "border-accent bg-accent-soft" : "border-line-strong"}`}>
                  <input type="radio" name="add-candidate" className="sr-only" checked={pick === i} onChange={() => { setPick(i); setName(c.name); }} />
                  <span className="text-fg">{c.name}</span>
                  <span className="break-all text-xs text-subtle">{c.url}</span>
                </label>
              ))}
            </fieldset>
          )}

          <div className="rounded-lg border border-line bg-bg px-3 py-2.5 text-sm">
            <p className="m-0 flex items-center gap-1.5 text-fresh">
              <IconCheck size={16} />
              {chosen.kind === "rss" ? "Flux trouvé" : `${KIND_LABEL[chosen.kind]} reconnu`}
            </p>
            <p className="m-0 mt-0.5 break-all text-xs text-subtle">{chosen.kind === "x" ? `@${chosen.url}` : chosen.url}</p>
            {chosen.preview && chosen.preview.items.length > 0 && (
              <>
                <p className="m-0 mt-2 text-xs text-subtle">Derniers articles</p>
                <ul className="m-0 mt-1 list-disc pl-4 text-muted">
                  {chosen.preview.items.map((t) => <li key={t}>{t}</li>)}
                </ul>
              </>
            )}
            {det.note && <p className="m-0 mt-2 text-xs text-subtle">{det.note}</p>}
          </div>

          {chosen.existing ? (
            <p className="m-0 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
              Déjà dans tes sources sous le nom « {chosen.existing} ».
            </p>
          ) : (
            <>
              <label className="flex flex-col gap-1.5 text-sm text-muted">
                Nom
                <input className={field} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm text-muted">
                Catégorie par défaut {det.suggestion.category && <span className="text-xs text-subtle">(proposée d&apos;après ses titres)</span>}
                <select className={field} value={cat} onChange={(e) => setCat(e.target.value)}>
                  <option value="">Aucune (l&apos;IA choisit pour chaque news)</option>
                  {cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                </select>
              </label>
              <ReliabilityPicker value={rel} onChange={setRel} />
              <Toggle
                label="Garder seulement l'IA"
                hint={det.suggestion.aiFilter ? "Proposé : la plupart de ses derniers titres ne parlent pas d'IA." : "Ne garde que ses articles qui parlent d'IA."}
                checked={ai}
                onChange={setAi}
              />
              {error && <p className="m-0 text-sm text-rose-300">{error}</p>}
              <div>
                <button type="button" className={btnPrimary} disabled={busy || !name.trim()} onClick={add}>
                  <IconAdd size={16} />
                  {busy ? "Ajout…" : "Ajouter la source"}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- Liste ----------

export function SourcesManager({
  sources,
  categories,
  labels,
  initialState,
}: {
  sources: Src[];
  /** Catégories proposées (actives) */
  categories: Cat[];
  /** Toutes les catégories, pour afficher le nom d'une catégorie masquée */
  labels?: Cat[];
  initialState?: StateKey;
}) {
  const router = useRouter();
  const [list, setList] = useState(sources);
  useEffect(() => {
    setList(sources);
    // Une source supprimée ailleurs ne doit plus compter dans la sélection
    const present = new Set(sources.map((s) => s.id));
    setSelected((prev) => (([...prev].every((id) => present.has(id)) ? prev : new Set([...prev].filter((id) => present.has(id))))));
  }, [sources]);
  const [q, setQ] = useState("");
  const [fam, setFam] = useState<FamilyKey | "all">("all");
  const [st, setSt] = useState<StateKey>(initialState ?? "all");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number | "add" | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = (ok: boolean, text: string) => {
    setToast({ ok, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ok ? 2500 : 7000);
  };

  const catName = useMemo(() => new Map((labels ?? categories).map((c) => [c.slug, c.name])), [labels, categories]);

  const counts = useMemo(() => {
    const byFam = Object.fromEntries(FAMILIES.map((f) => [f.key, 0])) as Record<FamilyKey, number>;
    for (const s of list) byFam[familyOf(s.kind).key]++;
    return {
      byFam,
      erreur: list.filter(isError).length,
      pause: list.filter((s) => !s.active).length,
      sanscat: list.filter((s) => !s.default_category).length,
    };
  }, [list]);

  const shown = useMemo(() => {
    const nq = norm(q.trim());
    return list
      .filter((s) => fam === "all" || familyOf(s.kind).key === fam)
      .filter((s) => (st === "erreur" ? isError(s) : st === "pause" ? !s.active : st === "sanscat" ? !s.default_category : true))
      .filter((s) => !nq || norm(`${s.name} ${s.url} ${catName.get(s.default_category ?? "") ?? ""}`).includes(nq))
      .sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
  }, [list, q, fam, st, catName]);

  const openSrc = typeof open === "number" ? list.find((s) => s.id === open) ?? null : null;
  const hiddenSelected = [...selected].filter((id) => !shown.some((s) => s.id === id)).length;
  const allShownSelected = shown.length > 0 && shown.every((s) => selected.has(s.id));

  // Les enregistrements partent un par un, dans l'ordre des clics : la dernière valeur choisie est celle qui reste
  const queue = useRef<Promise<void>>(Promise.resolve());
  function save(idList: number[], patch: SourcePatch) {
    setList((l) => l.map((s) => (idList.includes(s.id) ? { ...s, ...patch } : s)));
    queue.current = queue.current.then(async () => {
      const r = await updateSources(idList, patch).catch(() => ({ ok: false as const, error: "le serveur ne répond pas" }));
      if (r.ok) say(true, r.message ?? "Enregistré.");
      else {
        say(false, `Non enregistré : ${r.error}`);
        router.refresh(); // on réaffiche l'état réel de la base
      }
    });
  }

  // Bloc « À surveiller » : comptes X silencieux depuis 3 collectes (un échec isolé est presque toujours passager)
  const silentX = list.filter((s) => s.kind === "x" && isError(s) && s.consecutive_errors >= 3);

  const panelOpen = open !== null && (open === "add" || openSrc);
  const someShownSelected = shown.some((s) => selected.has(s.id));

  // Sur téléphone, le panneau couvre l'écran : il se comporte comme une fenêtre (focus dedans, reste de la page inerte)
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const f = () => setNarrow(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  const asideRef = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const isPanel = Boolean(panelOpen);
  useEffect(() => {
    if (isPanel) {
      if (narrow) asideRef.current?.querySelector<HTMLElement>("button, input, select")?.focus();
    } else if (trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [isPanel, narrow]);
  const openPanel = (v: number | "add" | null) => {
    if (v !== null && !isPanel) trigger.current = document.activeElement as HTMLElement | null;
    setOpen(v);
  };
  const hideBehind = narrow && isPanel;

  return (
    <div>
      <div inert={hideBehind}>
      {(counts.erreur > 0 || counts.sanscat > 0) && (
        <div className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/[0.07] px-4 py-3">
          <p className="m-0 flex items-center gap-2 text-sm font-semibold text-rose-200">
            <IconWarning size={16} />
            À surveiller
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {counts.erreur > 0 && (
              <button type="button" className={chip(st === "erreur", "bad")} onClick={() => { setSt("erreur"); setFam("all"); setQ(""); }}>
                {counts.erreur} source{counts.erreur > 1 ? "s" : ""} en erreur
              </button>
            )}
            {counts.sanscat > 0 && (
              <button type="button" className={chip(st === "sanscat")} onClick={() => { setSt("sanscat"); setFam("all"); setQ(""); }}>
                {counts.sanscat} sans catégorie
              </button>
            )}
          </div>
          {silentX.length > 0 && (
            <p className="m-0 mt-2 text-sm text-rose-200/90">
              {silentX.length === 1 ? "1 compte X ne renvoie plus rien" : `${silentX.length} comptes X ne renvoient plus rien`} depuis au moins 3 collectes :{" "}
              {silentX.slice(0, 8).map((s) => `@${s.url} (${s.consecutive_errors} échecs, ${s.cause})`).join(", ")}
              {silentX.length > 8 ? "…" : ""}.
            </p>
          )}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-h-10 min-w-0 flex-[1_1_160px] items-center gap-2 rounded-lg border border-line-strong bg-bg px-3 focus-within:border-accent">
          <IconSearch size={16} className="text-subtle" />
          <span className="sr-only">Chercher une source</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Chercher une source"
            className="min-w-0 flex-1 bg-transparent py-2 text-base text-fg outline-none placeholder:text-subtle sm:text-sm"
          />
        </label>
        <button type="button" className={btnPrimary} onClick={() => openPanel("add")}>
          <IconAdd size={16} />
          Ajouter<span className="hidden sm:inline"> une source</span>
        </button>
      </div>

      <div className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" role="group" aria-label="Filtres">
        <button type="button" className={chip(fam === "all" && st === "all")} onClick={() => { setFam("all"); setSt("all"); }}>
          Toutes <span className="text-subtle">{list.length}</span>
        </button>
        {FAMILIES.map((f) => (
          <button key={f.key} type="button" className={chip(fam === f.key)} aria-pressed={fam === f.key} onClick={() => setFam(fam === f.key ? "all" : f.key)}>
            <f.Icon size={15} />
            {f.label} <span className="text-subtle">{counts.byFam[f.key]}</span>
          </button>
        ))}
        <span className="mx-1 hidden w-px self-stretch bg-line sm:block" aria-hidden="true" />
        {counts.erreur > 0 && (
          <button type="button" className={chip(st === "erreur", "bad")} aria-pressed={st === "erreur"} onClick={() => setSt(st === "erreur" ? "all" : "erreur")}>
            En erreur <span className="opacity-70">{counts.erreur}</span>
          </button>
        )}
        <button type="button" className={chip(st === "sanscat")} aria-pressed={st === "sanscat"} onClick={() => setSt(st === "sanscat" ? "all" : "sanscat")}>
          Sans catégorie <span className="text-subtle">{counts.sanscat}</span>
        </button>
        <button type="button" className={chip(st === "pause")} aria-pressed={st === "pause"} onClick={() => setSt(st === "pause" ? "all" : "pause")}>
          En pause <span className="text-subtle">{counts.pause}</span>
        </button>
      </div>

      {selected.size > 0 && (
        <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-accent/60 bg-raised px-3 py-2 text-sm shadow-lg">
          <span className="font-semibold text-fg">
            {selected.size} source{selected.size > 1 ? "s" : ""} cochée{selected.size > 1 ? "s" : ""}
            {hiddenSelected > 0 && <span className="font-normal text-amber-200"> (dont {hiddenSelected} hors du filtre actuel)</span>}
          </span>
          <select
            className="min-h-9 rounded-lg border border-line-strong bg-bg px-2 text-sm text-fg"
            value=""
            aria-label="Classer dans une catégorie"
            onChange={(e) => e.target.value && save([...selected], { default_category: e.target.value === "-" ? null : e.target.value })}
          >
            <option value="">Classer dans…</option>
            {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            <option value="-">Aucune catégorie</option>
          </select>
          <select
            className="min-h-9 rounded-lg border border-line-strong bg-bg px-2 text-sm text-fg"
            value=""
            aria-label="Changer la fiabilité"
            onChange={(e) => e.target.value && save([...selected], { reliability: Number(e.target.value) })}
          >
            <option value="">Fiabilité…</option>
            {RELIABILITY.map((r) => <option key={r.n} value={r.n}>{r.n} · {r.label}</option>)}
          </select>
          <button type="button" className={btn} onClick={() => save([...selected], { active: false })}>Mettre en pause</button>
          <button type="button" className={btn} onClick={() => save([...selected], { active: true })}>Réactiver</button>
          <button type="button" className="ml-auto text-sm text-muted underline underline-offset-4 hover:text-fg" onClick={() => setSelected(new Set())}>
            Tout décocher
          </button>
        </div>
      )}

      </div>
      <div className={`grid gap-5 ${panelOpen ? "lg:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
        <div className="min-w-0" inert={hideBehind}>
          <div className="overflow-hidden rounded-xl border border-line bg-card">
            <div className="flex items-center gap-3 border-b border-line px-3 py-2 text-xs text-subtle">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-accent)]"
                checked={allShownSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someShownSelected && !allShownSelected;
                }}
                aria-label={`Cocher les ${shown.length} sources affichées`}
                onChange={(e) =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    for (const s of shown) {
                      if (e.target.checked) next.add(s.id);
                      else next.delete(s.id);
                    }
                    return next;
                  })
                }
              />
              <span>{shown.length === list.length ? `${shown.length} sources` : `${shown.length} sur ${list.length}`}</span>
            </div>
            {shown.length === 0 && <p className="m-0 px-4 py-6 text-sm text-muted">Aucune source ne correspond.</p>}
            <ul className="m-0 list-none p-0">
              {shown.map((s) => {
                const F = familyOf(s.kind);
                const status = !s.active
                  ? "En pause"
                  : s.last_status === "error"
                    ? s.cause ?? "Erreur"
                    : s.last_fetched_at
                      ? s.last_status === "not_modified"
                        ? "Rien de nouveau"
                        : `${s.last_item_count ?? 0} article${(s.last_item_count ?? 0) > 1 ? "s" : ""}`
                      : "Pas encore collectée";
                const isOpen = open === s.id;
                return (
                  <li key={s.id} className={`flex items-center gap-3 border-b border-line px-3 last:border-b-0 ${isOpen ? "bg-accent-soft/60" : selected.has(s.id) ? "bg-raised" : "hover:bg-raised/60"} ${s.active ? "" : "text-subtle"}`}>
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-[var(--color-accent)]"
                      checked={selected.has(s.id)}
                      aria-label={`Cocher ${s.name}`}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(s.id);
                          else next.delete(s.id);
                          return next;
                        })
                      }
                    />
                    <button type="button" onClick={() => openPanel(isOpen ? null : s.id)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left" aria-expanded={isOpen}>
                      <F.Icon size={16} className="text-subtle" />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm ${s.active ? "text-fg" : "text-muted"}`}>{s.name}</span>
                        <span className={`block truncate text-xs ${isError(s) ? "text-rose-300" : "text-subtle"}`}>
                          {KIND_LABEL[s.kind]} · {status}
                          {s.needs_ai_filter ? " · seulement l'IA" : ""}
                          {s.official ? " · officielle" : ""}
                        </span>
                      </span>
                      <span className="hidden w-44 truncate text-xs text-muted md:block">
                        {s.default_category ? catName.get(s.default_category) ?? s.default_category : <span className="text-subtle">Sans catégorie</span>}
                      </span>
                      <Dots n={s.reliability} />
                      <span
                        className={`size-2 shrink-0 rounded-full ${!s.active ? "bg-line-strong" : isError(s) ? "bg-rose-400" : "bg-fresh"}`}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {panelOpen && (
          <aside
            ref={asideRef}
            role={narrow ? "dialog" : undefined}
            aria-modal={narrow || undefined}
            onKeyDown={(e) => e.key === "Escape" && setOpen(null)}
            className="fixed inset-0 z-40 overflow-y-auto bg-bg px-4 pb-10 pt-5 lg:sticky lg:inset-auto lg:top-4 lg:z-auto lg:max-h-[calc(100vh-2rem)] lg:rounded-xl lg:border lg:border-line lg:bg-card lg:p-5"
            aria-label={open === "add" ? "Ajouter une source" : "Modifier la source"}
          >
            {open === "add" ? (
              <AddPanel
                cats={categories}
                onClose={() => setOpen(null)}
                onAdded={(msg) => {
                  setOpen(null);
                  say(true, msg);
                  router.refresh();
                }}
              />
            ) : (
              openSrc && (
                <EditPanel
                  s={openSrc}
                  cats={categories}
                  onClose={() => setOpen(null)}
                  onSave={(patch) => save([openSrc.id], patch)}
                  onDeleted={() => {
                    setOpen(null);
                    setList((l) => l.filter((x) => x.id !== openSrc.id));
                    setSelected((prev) => {
                      const next = new Set(prev);
                      next.delete(openSrc.id);
                      return next;
                    });
                    say(true, "Source supprimée avec ses articles.");
                    router.refresh();
                  }}
                />
              )
            )}
          </aside>
        )}
      </div>

      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50 max-w-sm">
        {toast && (
          <p className={`m-0 rounded-lg border px-3 py-2 text-sm shadow-lg ${toast.ok ? "border-line-strong bg-raised text-fg" : "border-rose-500/50 bg-rose-950 text-rose-100"}`}>
            {toast.text}
          </p>
        )}
      </div>
    </div>
  );
}
