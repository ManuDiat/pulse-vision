"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CategoryIcon, IconAdd, IconDelete, IconDown, IconUp } from "@/components/Icons";
import { createCategory, removeCategory, reorderCategories, saveCategory, type CategoryPatch } from "./category-actions";

export type Category = { id: number; slug: string; name: string; description: string | null; active: boolean; sources: number };

const field = "w-full rounded-lg border border-line-strong bg-bg px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent";
const btn = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-line-strong px-3 text-sm text-fg hover:border-control disabled:opacity-50";
const arrow = "inline-flex size-9 items-center justify-center rounded-lg border border-line-strong text-muted hover:border-control hover:text-fg disabled:opacity-30 disabled:hover:border-line-strong";

function Row({
  c,
  first,
  last,
  onMove,
  onSave,
  onDelete,
}: {
  c: Category;
  first: boolean;
  last: boolean;
  onMove: (dir: -1 | 1) => void;
  onSave: (patch: CategoryPatch) => void;
  onDelete: () => Promise<void>;
}) {
  const [name, setName] = useState(c.name);
  const [desc, setDesc] = useState(c.description ?? "");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(c.name), [c.name]);
  useEffect(() => setDesc(c.description ?? ""), [c.description]);

  return (
    <li className={`flex gap-3 rounded-xl border border-line bg-card p-3 sm:p-4 ${c.active ? "" : "opacity-60"}`}>
      <div className="flex flex-col gap-1.5">
        <button type="button" className={arrow} disabled={first} onClick={() => onMove(-1)} aria-label={`Monter ${c.name} dans le menu`}>
          <IconUp size={16} />
        </button>
        <button type="button" className={arrow} disabled={last} onClick={() => onMove(1)} aria-label={`Descendre ${c.name} dans le menu`}>
          <IconDown size={16} />
        </button>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex items-center gap-2">
          <CategoryIcon slug={c.slug} className="text-subtle" />
          <label className="sr-only" htmlFor={`cat-name-${c.id}`}>Nom</label>
          <input
            id={`cat-name-${c.id}`}
            className={`${field} font-semibold`}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              const n = name.trim();
              if (!n) setName(c.name);
              else if (n !== c.name) onSave({ name: n });
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </div>
        <label className="flex flex-col gap-1.5 text-xs text-subtle">
          Description pour l&apos;IA : ce qu&apos;on range dans ce thème
          <textarea
            className={`${field} min-h-16 resize-y`}
            value={desc}
            maxLength={300}
            rows={2}
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc.trim() !== (c.description ?? "") && onSave({ description: desc.trim() || null })}
          />
        </label>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2 text-muted">
            <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={c.active} onChange={(e) => onSave({ active: e.target.checked })} />
            Affiché dans le menu
          </label>
          <span className="text-xs text-subtle">
            {c.sources} source{c.sources > 1 ? "s" : ""} rangée{c.sources > 1 ? "s" : ""} ici par défaut
          </span>
          {!confirm && (
            <button type="button" onClick={() => setConfirm(true)} className="ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-rose-300 hover:bg-rose-500/10">
              <IconDelete size={16} />
              Supprimer…
            </button>
          )}
        </div>
        {confirm && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm">
            <p className="m-0 text-rose-100">
              Supprimer « {c.name} » ? Ses news n&apos;auront plus de thème
              {c.sources > 0 ? ` et ses ${c.sources} source${c.sources > 1 ? "s" : ""} passeront « sans catégorie »` : ""}. Pour la cacher sans rien perdre, décoche plutôt « Affiché dans le menu ».
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-500/80 px-3 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                onClick={async () => {
                  setBusy(true);
                  await onDelete();
                  setBusy(false);
                  setConfirm(false);
                }}
              >
                <IconDelete size={16} />
                {busy ? "Suppression…" : "Supprimer définitivement"}
              </button>
              <button type="button" className={btn} disabled={busy} onClick={() => setConfirm(false)}>
                Annuler
              </button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

export function CategoriesManager({ categories }: { categories: Category[] }) {
  const router = useRouter();
  const [list, setList] = useState(categories);
  useEffect(() => setList(categories), [categories]);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [adding, setAdding] = useState(false);

  const say = (ok: boolean, text: string) => {
    setToast({ ok, text });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), ok ? 2500 : 7000);
  };

  // Les écritures partent dans l'ordre des clics ; en cas d'échec on réaffiche l'état réel
  function run(task: () => Promise<{ ok: boolean; message?: string; error?: string }>) {
    queue.current = queue.current.then(async () => {
      type R = { ok: boolean; message?: string; error?: string };
      const r: R = await task().catch((): R => ({ ok: false, error: "le serveur ne répond pas" }));
      if (r.ok) say(true, r.message ?? "Enregistré.");
      else {
        say(false, `Non enregistré : ${r.error}`);
        router.refresh();
      }
    });
  }

  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
    const ids = next.map((c) => c.id);
    run(() => reorderCategories(ids));
  }

  function save(id: number, patch: CategoryPatch) {
    setList((l) => l.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    run(() => saveCategory(id, patch));
  }

  return (
    <div>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {list.map((c, i) => (
          <Row
            key={c.id}
            c={c}
            first={i === 0}
            last={i === list.length - 1}
            onMove={(dir) => move(i, dir)}
            onSave={(patch) => save(c.id, patch)}
            onDelete={async () => {
              const r = await removeCategory(c.id).catch(() => ({ ok: false as const, error: "le serveur ne répond pas" }));
              if (r.ok) {
                setList((l) => l.filter((x) => x.id !== c.id));
                say(true, r.message ?? "Supprimée.");
                router.refresh();
              } else say(false, `Non supprimée : ${r.error}`);
            }}
          />
        ))}
      </ol>

      <form
        className="mt-4 flex flex-col gap-3 rounded-xl border border-dashed border-line-strong p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!newName.trim()) return;
          setAdding(true);
          const r = await createCategory(newName, newDesc).catch(() => ({ ok: false as const, error: "le serveur ne répond pas" }));
          setAdding(false);
          if (r.ok) {
            setNewName("");
            setNewDesc("");
            say(true, r.message ?? "Ajoutée.");
            router.refresh();
          } else say(false, r.error);
        }}
      >
        <p className="m-0 inline-flex items-center gap-2 font-semibold text-fg">
          <IconAdd className="text-accent" />
          Nouvelle catégorie
        </p>
        <label className="flex flex-col gap-1.5 text-xs text-subtle">
          Nom
          <input className={field} value={newName} maxLength={80} onChange={(e) => setNewName(e.target.value)} placeholder="ex. Santé et IA" />
        </label>
        <label className="flex flex-col gap-1.5 text-xs text-subtle">
          Description pour l&apos;IA
          <textarea className={`${field} min-h-16`} rows={2} value={newDesc} maxLength={300} onChange={(e) => setNewDesc(e.target.value)} placeholder="ex. IA appliquée à la médecine, diagnostic, recherche pharmaceutique" />
        </label>
        <div>
          <button className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-bg hover:bg-accent-fg disabled:opacity-50" disabled={adding || !newName.trim()}>
            <IconAdd size={16} />
            {adding ? "Ajout…" : "Ajouter la catégorie"}
          </button>
        </div>
      </form>

      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50 max-w-sm">
        {toast && (
          <p className={`m-0 rounded-lg border px-3 py-2 text-sm shadow-lg ${toast.ok ? "border-line-strong bg-raised text-fg" : "border-rose-500/50 bg-rose-950 text-rose-100"}`}>{toast.text}</p>
        )}
      </div>
    </div>
  );
}
