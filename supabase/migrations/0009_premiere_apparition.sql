-- Pulse Vision : date de première apparition d'un sujet (2026-11-27).
-- first_at = publication d'origine, à défaut première détection. Le fil et le Briefing
-- écartent les sujets dont la première apparition date de plus de 72 h, même s'ils
-- viennent d'être repris, pour ne jamais présenter une vieille news comme fraîche.
alter table clusters
  add column if not exists first_at timestamptz generated always as (coalesce(published_at, first_seen_at)) stored;
create index if not exists clusters_first_at_idx on clusters (first_at desc);
