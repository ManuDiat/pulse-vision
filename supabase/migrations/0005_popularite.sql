-- Pulse Vision : nouveau calcul de la popularité (2026-11-27).
-- Plusieurs recherches sur la même plateforme ne comptent plus comme plusieurs sources,
-- et les étoiles GitHub / likes Hugging Face pèsent moins. À coller dans SQL Editor.

-- Recalcule nombre de sources, popularité (0..100) et dates des clusters donnés,
-- et supprime ceux qui n'ont plus aucun article.
-- Une « plateforme » = un flux RSS, ou un type d'agrégateur (Hacker News, GitHub, arXiv…) :
-- deux recherches Hacker News qui voient la même news ne comptent qu'une fois.
-- Engagement : log10 des votes et commentaires, pondéré par plateforme (les étoiles
-- GitHub et les likes Hugging Face sont plus faciles à obtenir qu'un vote HN).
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
           max(m.last_seen_at) as seen
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), agg as (
    select cluster_id, count(*) as n, sum(engagement) as engagement,
           min(published) as published, max(seen) as seen
    from per_platform group by cluster_id
  )
  update clusters c set
    source_count = agg.n,
    popularity = least(100, round(8 * agg.n + 10 * agg.engagement))::smallint,
    published_at = agg.published,
    last_seen_at = greatest(c.last_seen_at, agg.seen)
  from agg
  where c.id = agg.cluster_id;

  delete from clusters c
  where c.id = any(p_ids)
    and not exists (select 1 from articles a where a.cluster_id = c.id);
$$;

revoke execute on function refresh_clusters(bigint[]) from public, anon, authenticated;
grant execute on function refresh_clusters(bigint[]) to service_role;

-- Recalcule toutes les news existantes
select refresh_clusters(array(select id from clusters));
