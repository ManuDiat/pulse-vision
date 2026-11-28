-- Agrégateurs (Google News) : un article relayé par Google News compte pour son vrai média, jamais comme
-- une rédaction de plus (vu le 2026-11-28 : Journal du Geek « +1 », le +1 étant Google News qui renvoie au même article).
-- 1. articles.origin_host / origin_name : le média d'origine d'un article d'agrégateur (balise <source> du flux).
-- 2. mention_publisher : l'éditeur compté pour une mention, le média d'origine s'il est connu.
--    refresh_clusters (reprises, popularité, nombre de sources) et la vue cluster_editors (ampleur) l'utilisent.
-- 3. Rattrapage des articles Google News déjà enregistrés : le média est lu à la fin du titre (« … - Journal du Geek »).

alter table articles
  add column if not exists origin_host text,
  add column if not exists origin_name text;

create or replace function mention_publisher(p_kind text, p_url text, p_id int, p_origin_host text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when p_kind = 'rss' and nullif(p_origin_host, '') is not null
              then 'site:' || regexp_replace(lower(p_origin_host), '^www\.', '')
              else source_publisher(p_kind, p_url, p_id) end
$$;
revoke execute on function mention_publisher(text, text, int, text) from public, anon, authenticated;
grant execute on function mention_publisher(text, text, int, text) to service_role;

create or replace function ingest_batch(p_source_id int, p_items jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  it jsonb;
  v_article_id bigint;
  v_cluster_id bigint;
  v_new boolean;
  v_category text;
  v_added jsonb := '[]'::jsonb;
  v_touched bigint[] := '{}';
begin
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items doit être un tableau JSON';
  end if;
  select default_category into v_category from sources where id = p_source_id;
  if not found then
    raise exception 'source % inconnue', p_source_id;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_new := false;
    select id, cluster_id into v_article_id, v_cluster_id
      from articles where url_norm = it->>'url_norm';

    if v_article_id is null then
      v_cluster_id := nullif(it->>'cluster_id', '')::bigint;
      if v_cluster_id is not null and not exists (select 1 from clusters where id = v_cluster_id) then
        v_cluster_id := null;
      end if;
      if v_cluster_id is null then
        insert into clusters (title, published_at, category)
        values (left(it->>'title', 500), nullif(it->>'published_at', '')::timestamptz, v_category)
        returning id into v_cluster_id;
      end if;
      insert into articles (cluster_id, url, url_norm, title, title_norm, fuzzy, excerpt, author, published_at, origin_host, origin_name)
      values (
        v_cluster_id, it->>'url', it->>'url_norm', left(it->>'title', 500), it->>'title_norm',
        coalesce((it->>'fuzzy')::boolean, true), left(it->>'excerpt', 1000), left(it->>'author', 200),
        nullif(it->>'published_at', '')::timestamptz,
        left(nullif(regexp_replace(lower(it->>'origin_host'), '^www\.', ''), ''), 200), left(nullif(it->>'origin_name', ''), 200)
      )
      returning id into v_article_id;
      v_new := true;
    elsif nullif(it->>'origin_host', '') is not null then
      -- Article d'agrégateur déjà connu : on note son vrai média s'il manquait
      update articles set origin_host = left(regexp_replace(lower(it->>'origin_host'), '^www\.', ''), 200), origin_name = left(nullif(it->>'origin_name', ''), 200)
      where id = v_article_id and origin_host is null;
    end if;

    insert into mentions (article_id, source_id, points, comments, discussion_url)
    values (
      v_article_id, p_source_id,
      greatest(0, coalesce((it->>'points')::int, 0)),
      greatest(0, coalesce((it->>'comments')::int, 0)),
      nullif(it->>'discussion_url', '')
    )
    on conflict (article_id, source_id) do update
      set points = excluded.points,
          comments = excluded.comments,
          discussion_url = coalesce(excluded.discussion_url, mentions.discussion_url),
          last_seen_at = now();

    if v_new then
      v_added := v_added || jsonb_build_object('url_norm', it->>'url_norm', 'cluster_id', v_cluster_id);
    end if;
    v_touched := array_append(v_touched, v_cluster_id);
    v_article_id := null;
  end loop;

  return jsonb_build_object(
    'added', v_added,
    'clusters', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from unnest(v_touched) x)
  );
end;
$$;
revoke execute on function ingest_batch(int, jsonb) from public, anon, authenticated;
grant execute on function ingest_batch(int, jsonb) to service_role;

create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           case when s.kind = 'x' then 'x:' || s.id else mention_publisher(s.kind, s.url, s.id, a.origin_host) end as platform,
           -- Dépôts (arXiv, Hugging Face, GitHub) : une seule origine pour la reprise
           bool_or(s.kind in ('arxiv', 'hf_papers', 'hf_models', 'github')) as is_depot,
           max(case when s.kind = 'hn' then greatest(coalesce(m.points, 0), 0) else 0 end) as hn_points,
           max(case when s.kind = 'reddit' then greatest(coalesce(m.points, 0), 0) else 0 end) as rd_points,
           min(a.published_at) as published,
           max(least(now(), coalesce(a.published_at, a.first_seen_at))) as latest,
           max(m.last_seen_at) as seen,
           bool_and(s.kind in ('hn', 'reddit', 'x')) as discussion_only,
           max(s.reliability) filter (where s.kind not in ('hn', 'reddit', 'x')) as press_rel
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), xr as (
    select a.cluster_id, sum(xp.reposts) as reposts
    from articles a join x_posts xp on xp.article_id = a.id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id
  ), agg as (
    select p.cluster_id, count(*) as n,
           count(distinct case when not p.discussion_only then (case when p.is_depot then 'depot' else p.platform end) end) as editors,
           sum(p.hn_points) as hn, sum(p.rd_points) as rd,
           min(p.published) as published, max(p.latest) as latest, max(p.seen) as seen,
           max(p.press_rel) as press_rel
    from per_platform p group by p.cluster_id
  ), score as (
    select agg.*,
           greatest(agg.editors - 1, 0) as e,
           coalesce(xr.reposts, 0) / 50.0 + agg.hn / 100.0 + agg.rd / 100.0 as q
    from agg left join xr on xr.cluster_id = agg.cluster_id
  )
  update clusters c set
    source_count = score.n,
    pickups = least(score.e, 32767)::smallint,
    press_reliability = score.press_rel,
    popularity = least(100, round(75.0 * score.e / (score.e + 2) + 25.0 * score.q / (1 + score.q)))::smallint,
    published_at = score.published,
    latest_at = coalesce(score.latest, c.first_seen_at),
    last_seen_at = greatest(c.last_seen_at, score.seen)
  from score
  where c.id = score.cluster_id;

  delete from clusters c
  where c.id = any(p_ids)
    and not exists (select 1 from articles a where a.cluster_id = c.id);
$$;
revoke execute on function refresh_clusters(bigint[]) from public, anon, authenticated;
grant execute on function refresh_clusters(bigint[]) to service_role;

create or replace view cluster_editors with (security_invoker = true) as
select a.cluster_id,
       count(distinct case when s.kind in ('arxiv', 'hf_papers', 'hf_models', 'github') then 'depot'
                           else mention_publisher(s.kind, s.url, s.id, a.origin_host) end)::int as editors
from articles a
join mentions m on m.article_id = a.id
join sources s on s.id = m.source_id
where s.kind not in ('hn', 'reddit', 'x')
group by a.cluster_id;
revoke all on cluster_editors from public, anon, authenticated;
grant select on cluster_editors to service_role;

-- Rattrapage : articles relayés par un flux Google News, média lu à la fin du titre (« Titre - Média »).
-- Le site du média vient d'une de nos sources du même nom ; sinon un nom normalisé, qui regroupe au moins
-- les relais Google News d'un même média entre eux.
with gn as (
  select distinct on (a.id) a.id, trim(substring(a.title from ' - ([^-]+)$')) as pub
  from articles a
  join mentions m on m.article_id = a.id
  join sources s on s.id = m.source_id
  where s.kind = 'rss' and s.url ilike '%news.google.com%' and a.origin_host is null
    and a.first_seen_at > now() - interval '30 days'
    and a.title ~ ' - [^-]+$'
), named as (
  select gn.id, gn.pub,
         (select regexp_replace(lower(substring(s2.url from '^https?://(?:www\.)?([^/:?#]+)')), '^www\.', '')
          from sources s2
          where s2.kind = 'rss' and s2.url not ilike '%news.google.com%' and lower(s2.name) = lower(gn.pub)
          order by s2.id limit 1) as host
  from gn where length(gn.pub) between 2 and 80
)
update articles a set
  origin_name = named.pub,
  origin_host = coalesce(named.host, 'nom:' || lower(named.pub)),
  title = left(regexp_replace(a.title, ' - [^-]+$', ''), 500)
from named
where a.id = named.id;

select refresh_clusters(array(select id from clusters where latest_at > now() - interval '7 days'));
