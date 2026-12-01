/** Affiché dès le clic, pendant que le serveur prépare la page (sinon l'écran restait figé sans signe de vie). */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" data-pv-loading="" className="mx-auto flex max-w-5xl flex-col gap-6">
      <span className="sr-only">Chargement…</span>
      <div className="h-1 w-full overflow-hidden rounded-full bg-line/40" aria-hidden="true">
        <div className="h-full w-1/3 animate-pulse rounded-full bg-accent/60 motion-reduce:animate-none" />
      </div>
      <div className="flex flex-col gap-3 animate-pulse motion-reduce:animate-none" aria-hidden="true">
        <div className="h-4 w-40 rounded bg-line/50" />
        <div className="h-9 w-2/3 rounded bg-line/50" />
        <div className="h-4 w-1/2 rounded bg-line/40" />
      </div>
      <div className="flex flex-col gap-3 animate-pulse motion-reduce:animate-none" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-20 rounded-xl border border-line bg-card" />
        ))}
      </div>
    </div>
  );
}
