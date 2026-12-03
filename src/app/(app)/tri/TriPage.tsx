"use client";
import "@/components/labo/labo.css";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { nextTriBatch } from "./actions";
import { Quadrant } from "@/components/labo/Quadrant";
import { lifeOf } from "@/components/labo/signaux";
import type { Ctx } from "@/components/labo/parts";
import type { LaboData } from "@/lib/labo";
import type { TriData } from "@/lib/tri";
import { TRI_BATCH } from "@/lib/tri-config";
import { CardPeek } from "@/app/(app)/vues/CardPeek";
import { dropFromPile, useTriChoices } from "@/components/TriFil";
import { IconClock, IconClose, IconLongRead, IconSort } from "@/components/Icons";
import { ICON_BTN } from "@/components/CardText";

/** Ouvre la carte d'une news par-dessus la page : CardPeek repère les liens marqués data-peek */
function peek(id: number) {
  const a = document.createElement("a");
  a.href = `/vues?v=loupe&news=${id}`;
  a.dataset.peek = String(id);
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
}

export function TriPage({ data, hours, autoStart }: { data: TriData; hours: number; autoStart: boolean }) {
  const [open, setOpen] = useState(autoStart);
  // Période retenue pour le bouton « Trier les news » du Fil
  useEffect(() => {
    try {
      localStorage.setItem("pv_tri_h", String(hours));
    } catch {
      /* non retenue */
    }
  }, [hours]);
  const choices = useTriChoices();
  // Toute la période compte : un premier lot chargé en entier, le reste chargé par lots pendant le tri
  const [news, setNews] = useState(data.news);
  const [rest, setRest] = useState(data.rest);
  const loading = useRef(false);
  const todo = (n: { id: number; kind: string | null; magnitude: string | null; firstAt: number; latestAt: number }) =>
    !lifeOf(n, data.now).expired && (!choices[n.id] || choices[n.id].d === "tard");
  const loadedLeft = news.filter((n) => !lifeOf(n, data.now).expired && !choices[n.id]).length;
  const restTodo = rest.filter(todo);
  const left = news.filter(todo).length + restTodo.length;
  useEffect(() => {
    if (loading.current || loadedLeft >= 15 || !restTodo.length) return;
    loading.current = true;
    const ids = restTodo.slice(0, TRI_BATCH).map((n) => n.id);
    nextTriBatch(ids, hours)
      .then((more) => {
        setNews((cur) => [...cur, ...more.filter((m) => !cur.some((x) => x.id === m.id))]);
        setRest((cur) => cur.filter((x) => !ids.includes(x.id)));
      })
      .catch(() => {
        /* lot non chargé : nouvel essai au prochain geste */
      })
      .finally(() => {
        loading.current = false;
      });
  }, [loadedLeft, restTodo, hours]);
  // Le tri du labo attend le contexte du labo : seules les news, les thèmes, l'heure et l'ouverture d'une news servent
  const ctx = useMemo(
    () => ({ d: { now: data.now, news, themes: data.themes } as unknown as LaboData, arrived: new Set<number>(), reading: null, open: peek }) as unknown as Ctx,
    [data.now, data.themes, news],
  );
  const byId = useMemo(() => new Map(news.map((n) => [n.id, n])), [news]);
  const pile = (d: "lire" | "tard") =>
    Object.entries(choices)
      .filter(([id, v]) => v.d === d && (byId.has(Number(id)) || v.t))
      .sort((a, b) => b[1].at - a[1].at)
      .map(([id, v]) => ({ id: Number(id), t: byId.get(Number(id))?.title ?? v.t! }));
  const lire = pile("lire");
  const tard = pile("tard");

  const list = (items: { id: number; t: string }[], drop: boolean) => (
    <ul className="m-0 flex list-none flex-col p-0">
      {items.map((n) => (
        <li key={n.id} className="flex items-center gap-2 border-b border-line/60 py-1.5 last:border-b-0">
          <a
            href={`/vues?v=loupe&news=${n.id}`}
            data-peek={n.id}
            onClick={() => drop && dropFromPile(n.id)}
            className="min-w-0 flex-1 text-sm text-body underline-offset-4 hover:text-fg hover:underline"
          >
            {n.t}
          </a>
          <button type="button" onClick={() => dropFromPile(n.id)} className={`${ICON_BTN} text-subtle hover:text-fg`} aria-label={`Retirer « ${n.t} »`}>
            <IconClose size={14} />
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="m-0 font-serif text-4xl font-bold">Tri rapide</h1>
        <p className="m-0 max-w-prose text-muted">
          Les news {hours === 168 ? "des 7 derniers jours" : `des dernières ${hours} h`} encore en vie, une à une, les plus importantes pour toi d&apos;abord. Glisse la carte ou utilise les
          flèches : à droite pour la mettre dans « À lire », à gauche pour passer, en haut pour la revoir au prochain tri, en bas pour « Moins comme ça ». Chaque geste apprend tes
          goûts.
        </p>
        <nav aria-label="Période du tri" className="inline-flex w-fit gap-0.5 rounded-full border border-line-strong p-1">
          {[12, 24, 48, 168].map((h) => (
            <Link
              key={h}
              href={`/tri?h=${h}`}
              aria-current={h === hours ? "page" : undefined}
              className={`flex min-h-8 items-center rounded-full px-3 text-sm transition ${h === hours ? "bg-accent-soft font-semibold text-accent-fg" : "text-muted hover:text-fg"}`}
            >
              {h === 168 ? "7 j" : `${h} h`}
            </Link>
          ))}
        </nav>
        {data.error && <p className="m-0 text-sm text-rose-300">Une partie des news n&apos;a pas pu être chargée.</p>}
        {!!data.pending && (
          <p className="m-0 text-sm text-subtle">
            {data.pending === 1 ? "1 news arrivée attend" : `${data.pending} news arrivées attendent`} le prochain tri, à{" "}
            {new Date(data.nextAt).toLocaleTimeString("fr-FR", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" })} : elles rejoindront le tri rapide ensuite.
          </p>
        )}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg bg-accent px-4 font-semibold text-bg transition-opacity hover:opacity-90 motion-reduce:transition-none"
        >
          <IconSort size={18} />
          {left ? `Commencer le tri (${left} à trier)` : "Ouvrir le tri"}
        </button>
      </header>

      <section aria-labelledby="pile-lire">
        <h2 id="pile-lire" className="m-0 mb-2 inline-flex items-center gap-2 text-lg font-semibold text-fg">
          <IconLongRead size={18} className="text-accent" />À lire ({lire.length})
        </h2>
        {lire.length ? list(lire, true) : <p className="m-0 text-sm text-subtle">Rien pour l&apos;instant : glisse une news vers la droite pendant le tri.</p>}
      </section>

      <section aria-labelledby="pile-tard">
        <h2 id="pile-tard" className="m-0 mb-2 inline-flex items-center gap-2 text-lg font-semibold text-fg">
          <IconClock size={18} className="text-muted" />
          Plus tard ({tard.length})
        </h2>
        {tard.length ? list(tard, true) : <p className="m-0 text-sm text-subtle">Les news envoyées vers le haut reviennent à la fin du prochain tri.</p>}
      </section>

      {/* Le tri du labo garde ses propres styles (classes lb-*, sous .labo) */}
      <div className="labo lb-embed">{open && <Quadrant c={ctx} onClose={() => setOpen(false)} remaining={left} keepOrder />}</div>
      <CardPeek />
    </div>
  );
}
