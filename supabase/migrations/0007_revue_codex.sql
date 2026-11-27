-- Pulse Vision : revue Codex (2026-11-27).
-- 1) Popularité et nombre de sources comptés par éditeur (site) et non plus par flux :
--    deux flux du même site ne font qu'une source. Les hébergeurs partagés par plusieurs
--    éditeurs (YouTube, GitHub raw, Medium, Feedburner…) restent comptés par flux.
-- 2) Notation : les sujets les plus frais d'abord, et seulement ceux de moins de 72 h.

create or replace function source_publisher(p_kind text, p_url text, p_id int)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_kind <> 'rss' then p_kind
    else coalesce(
      (select case
         when h in ('raw.githubusercontent.com', 'youtube.com', 'medium.com', 'feeds.feedburner.com',
                    'feeds.feedblitz.com', 'rss.app', 'feeds.simplecast.com', 'anchor.fm', 'news.google.com')
           then 'rss:' || p_id
         else 'site:' || h
       end
       from (select lower(substring(p_url from '^https?://(?:www\.)?([^/:?#]+)')) as h) x
       where h is not null),
      'rss:' || p_id)
  end
$$;

create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           source_publisher(s.kind, s.url, s.id) as platform,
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


create or replace function scoring_pending(p_token text, p_limit int default 60)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_items jsonb;
begin
  perform _check_scorer(p_token);
  p_limit := least(greatest(coalesce(p_limit, 60), 1), 100);

  -- Priorité : les sujets les plus frais d'abord ; au-delà de 72 h, ils ne s'affichent plus
  -- dans le fil, inutile de les noter
  update clusters set score_batch = v_batch, score_reserved_at = now(), score_attempts = score_attempts + 1
  where id in (
    select id from clusters
    where scored_at is null
      and score_attempts < 3
      and (score_reserved_at is null or score_reserved_at < now() - interval '2 hours')
      and latest_at > now() - interval '72 hours'
    order by latest_at desc, popularity desc
    limit p_limit
    for update skip locked
  );

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'title', c.title,
      'popularity', c.popularity,
      'source_count', c.source_count,
      'published_at', c.published_at,
      'suggested_category', c.category,
      'articles', (
        select coalesce(jsonb_agg(x), '[]'::jsonb) from (
          select jsonb_build_object(
            'title', a.title, 'url', a.url, 'excerpt', a.excerpt,
            'sources', (
              select jsonb_agg(jsonb_build_object('name', s.name, 'reliability', s.reliability,
                                                  'points', m.points, 'comments', m.comments))
              from mentions m join sources s on s.id = m.source_id where m.article_id = a.id
            )
          ) as x
          from articles a where a.cluster_id = c.id order by a.id limit 5
        ) t
      )
    ) order by c.popularity desc), '[]'::jsonb)
  into v_items
  from clusters c where c.score_batch = v_batch;

  return jsonb_build_object(
    'batch_id', v_batch,
    'generated_at', now(),
    'backlog', (select count(*) from clusters where scored_at is null and score_attempts < 3
                and latest_at > now() - interval '72 hours'),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'description', description) order by position), '[]'::jsonb)
                   from categories where active),
    'taste_examples', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'verdict', case when verdict = 1 then 'intéressant' else 'pas intéressant' end,
        'title', coalesce(title_fr, title), 'category', category)), '[]'::jsonb)
      from (select * from clusters where verdict is not null order by verdict_at desc limit 60) f
    ),
    'items', v_items
  );
end;
$$;

revoke execute on function scoring_pending(text, int) from public, authenticated;
grant execute on function scoring_pending(text, int) to anon;

select refresh_clusters(array(select id from clusters));
