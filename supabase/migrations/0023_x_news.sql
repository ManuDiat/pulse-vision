-- Posts X et news : résumé X de chaque news (nombre de posts, vues), repérage des « pépites »
-- (news faites uniquement de posts X) et liens cités par les posts, pour les rattacher après coup.
-- Ne touche pas à refresh_clusters (fil de l'analyse IA) : calcul à part, relancé par la collecte X.

alter table x_posts add column if not exists links text[] not null default '{}';

alter table clusters
  add column if not exists x_count int not null default 0,
  add column if not exists x_views bigint not null default 0,
  add column if not exists x_only boolean not null default false;

create index if not exists clusters_x_only_idx on clusters (first_at desc) where x_only;

-- Recalcule le résumé X des news récentes (fusions IA comprises), renvoie le nombre de news modifiées
create or replace function refresh_x_stats(p_days int default 4)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  with recent as (
    select c.id from clusters c where c.latest_at > now() - make_interval(days => greatest(1, least(p_days, 30)))
  ),
  agg as (
    select r.id,
           count(distinct xp.tweet_id)::int as posts,
           coalesce(sum(xp.views), 0)::bigint as views,
           count(*) filter (where s.kind <> 'x') as other_mentions,
           count(*) filter (where s.kind = 'x') as x_mentions
    from recent r
    join articles a on a.cluster_id = r.id
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    left join x_posts xp on xp.article_id = a.id and s.kind = 'x'
    group by r.id
  )
  update clusters c
     set x_count = agg.posts,
         x_views = agg.views,
         x_only  = agg.x_mentions > 0 and agg.other_mentions = 0
    from agg
   where c.id = agg.id
     and (c.x_count, c.x_views, c.x_only) is distinct from (agg.posts, agg.views, agg.x_mentions > 0 and agg.other_mentions = 0);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function refresh_x_stats(int) from public, anon, authenticated;
grant execute on function refresh_x_stats(int) to service_role;
