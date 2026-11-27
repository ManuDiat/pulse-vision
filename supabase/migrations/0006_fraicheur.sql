-- Pulse Vision : fraîcheur des news (2026-11-27).
-- latest_at = date de la publication la plus récente sur le sujet (ou, à défaut de date,
-- de sa première détection). Le fil filtre sur cette date, et non plus sur le dernier
-- passage de la collecte, pour ne montrer que des sujets frais.
-- Hugging Face (modèles), GitHub et arXiv : leur date ne dit rien de la fraîcheur ;
-- on compte à partir de la première détection (entrée en tendance, annonce).

alter table clusters add column if not exists latest_at timestamptz not null default now();
create index if not exists clusters_latest_idx on clusters (latest_at desc);

create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           case when s.kind = 'rss' then 'rss:' || s.id else s.kind end as platform,
           max(
             (log(1 + m.points) + 0.6 * log(1 + m.comments))
             * case s.kind when 'github' then 0.5 when 'hf_models' then 0.5 when 'hf_papers' then 0.7 else 1 end
           ) as engagement,
           min(a.published_at) as published,
           max(least(now(), coalesce(a.published_at, a.first_seen_at))) as latest,
           max(m.last_seen_at) as seen
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), agg as (
    select cluster_id, count(*) as n, sum(engagement) as engagement,
           min(published) as published, max(latest) as latest, max(seen) as seen
    from per_platform group by cluster_id
  )
  update clusters c set
    source_count = agg.n,
    popularity = least(100, round(8 * agg.n + 10 * agg.engagement))::smallint,
    published_at = agg.published,
    latest_at = coalesce(agg.latest, c.first_seen_at),
    last_seen_at = greatest(c.last_seen_at, agg.seen)
  from agg
  where c.id = agg.cluster_id;

  delete from clusters c
  where c.id = any(p_ids)
    and not exists (select 1 from articles a where a.cluster_id = c.id);
$$;

revoke execute on function refresh_clusters(bigint[]) from public, anon, authenticated;
grant execute on function refresh_clusters(bigint[]) to service_role;

-- Modèles Hugging Face, dépôts GitHub et papiers arXiv déjà en base : on oublie leur date
-- (création du modèle/dépôt, dépôt arXiv), la première détection fait foi
update articles a set published_at = null
where exists (
  select 1 from mentions m join sources s on s.id = m.source_id
  where m.article_id = a.id and s.kind in ('github', 'hf_models', 'arxiv')
);

select refresh_clusters(array(select id from clusters));
