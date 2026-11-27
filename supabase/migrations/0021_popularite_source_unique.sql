-- Pulse Vision : popularité des news à une seule source (2026-11-27).
-- Avant, toute news reprise par une seule rédaction valait 25 : la barre ne départageait rien.
-- Désormais une source seule vaut de 10 à 26 selon sa fiabilité, et X ou les discussions ajoutent leur part.
-- Le reste du calcul (0019) est inchangé.
create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           -- Chaque compte X est une plateforme distincte : plusieurs comptes qui en parlent, c'est un signal
           case when s.kind = 'x' then 'x:' || s.id else source_publisher(s.kind, s.url, s.id) end as platform,
           max(case when s.kind in ('hn', 'reddit')
                    then least(20, 6 * (log(1 + greatest(coalesce(m.points, 0), 0)) + 0.6 * log(1 + greatest(coalesce(m.comments, 0), 0))))
                    -- X : la collecte range dans points le score du post (portée, diffusion, écart à l'habitude du compte)
                    when s.kind = 'x' then least(20, greatest(coalesce(m.points, 0), 0))
                    else 0 end) as engagement,
           min(a.published_at) as published,
           max(least(now(), coalesce(a.published_at, a.first_seen_at))) as latest,
           max(m.last_seen_at) as seen,
           bool_and(s.kind in ('hn', 'reddit', 'x')) as discussion_only,
           bool_and(s.kind = 'x') as is_x,
           max(s.reliability) as reliability
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), agg as (
    select cluster_id, count(*) as n,
           coalesce(sum(engagement) filter (where not is_x), 0)
             -- Tous les comptes X ensemble : au plus 30 points, +3 par compte de plus qui en parle
             + least(30, coalesce(sum(engagement) filter (where is_x), 0)
                         + 3 * greatest(0, count(*) filter (where is_x and engagement > 0) - 1)) as engagement,
           count(*) filter (where not discussion_only) as editors,
           coalesce(max(reliability) filter (where not discussion_only), 1) as editor_reliability,
           min(published) as published, max(latest) as latest, max(seen) as seen
    from per_platform group by cluster_id
  )
  update clusters c set
    source_count = agg.n,
    -- Plusieurs rédactions : 2 → 40, 3 → 50… Une seule : de 10 à 26 selon sa fiabilité (1 à 5).
    -- Aucune (seulement X, Hacker News ou Reddit) : 10. Puis l'engagement (discussions, X) s'ajoute.
    popularity = least(100, round(
      case when agg.editors >= 2 then 25 * ln(1 + agg.editors) / ln(2)
           when agg.editors = 1 then 10 + 4 * (agg.editor_reliability - 1)
           else 10 end
      + agg.engagement))::smallint,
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
select refresh_clusters(array(select id from clusters where latest_at > now() - interval '7 days'));
