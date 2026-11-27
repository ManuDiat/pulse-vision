-- Pulse Vision : archives consultables et recherche (2026-11-27).
-- Recherche plein texte sur les news : en français (titre et résumé FR, « pourquoi ça compte »)
-- et en anglais (titre d'origine). Pas de nouvelle notation IA, seulement deux index.
alter table clusters
  add column if not exists search_fr tsvector generated always as (
    to_tsvector('french'::regconfig, coalesce(title_fr, '') || ' ' || coalesce(summary_fr, '') || ' ' || coalesce(why_fr, ''))
  ) stored,
  add column if not exists search_en tsvector generated always as (
    to_tsvector('english'::regconfig, coalesce(title, ''))
  ) stored;
create index if not exists clusters_search_fr_idx on clusters using gin (search_fr);
create index if not exists clusters_search_en_idx on clusters using gin (search_en);
create index if not exists clusters_liked_idx on clusters (first_at desc) where verdict = 1;

-- Les sujets suivis peuvent désormais couvrir toute l'archive (90 jours de rétention).
create or replace function refresh_topic_matches(p_topic int default null, p_ids bigint[] default null, p_days int default 14)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  create temporary table _scope on commit drop as
    select c.id from clusters c
    where (p_ids is not null and c.id = any(p_ids))
       or (p_ids is null and c.last_seen_at > now() - make_interval(days => greatest(1, least(p_days, 400))));

  delete from cluster_topics ct
  using _scope s
  where ct.cluster_id = s.id and ct.method = 'variante' and (p_topic is null or ct.topic_id = p_topic);

  with texts as (
    select a.cluster_id, a.id as article_id, lower(a.title || ' ' || coalesce(a.excerpt, '')) as txt
    from articles a join _scope s on s.id = a.cluster_id
  ),
  hits as (
    select x.cluster_id, x.article_id, t.id as topic_id,
           coalesce(
             _topic_first_match(x.txt, t.terms),
             case when _topic_first_match(x.txt, t.context) is not null then _topic_first_match(x.txt, t.ambiguous) end
           ) as matched,
           _topic_first_match(x.txt, t.excludes) as excluded
    from texts x cross join topics t
    where p_topic is null or t.id = p_topic
  )
  insert into cluster_topics (cluster_id, topic_id, article_id, matched, method)
  select distinct on (cluster_id, topic_id) cluster_id, topic_id, article_id, matched, 'variante'
  from hits
  where matched is not null and excluded is null
  order by cluster_id, topic_id, article_id
  on conflict (cluster_id, topic_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;
