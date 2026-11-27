-- Pulse Vision : frise des dates clés (2026-11-27).
-- Une date clé appartient à un sujet suivi (ou à aucun : « Général »). Elle est ajoutée par
-- Emmanuel (depuis une news ou librement) ou proposée par l'IA lors du bilan de la semaine.
-- Elle copie titre et lien : elle reste lisible pour toujours, même quand la news est effacée.
-- Règles : l'IA n'écrase jamais une date modifiée à la main et ne recrée jamais une date retirée.

-- Un sujet qui a des dates clés est archivé au lieu d'être supprimé, pour garder sa frise.
alter table topics add column if not exists archived_at timestamptz;
-- L'IA peut proposer des dates clés pour ce sujet (bilan du lundi)
alter table topics add column if not exists ai_key_dates boolean not null default true;

create table if not exists topic_milestones (
  id bigserial primary key,
  topic_id int references topics(id) on delete cascade,
  event_date date not null,
  title text not null check (length(title) between 1 and 300),
  note text check (length(note) <= 1000),
  url text check (url ~* '^https?://'),
  origin text not null default 'manuel' check (origin in ('manuel', 'ia')),
  -- News d'origine (id de la news, gardé même après son effacement) : empêche les doublons
  source_cluster_key text,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  -- Retirée par Emmanuel : masquée, et jamais recréée par l'IA
  removed_at timestamptz
);
create unique index if not exists topic_milestones_source_uq on topic_milestones (coalesce(topic_id, 0), source_cluster_key)
  where source_cluster_key is not null;
create index if not exists topic_milestones_date_idx on topic_milestones (event_date desc) where removed_at is null;
create index if not exists topic_milestones_topic_idx on topic_milestones (topic_id, event_date desc) where removed_at is null;
alter table topic_milestones enable row level security;

-- Nettoyage : une news gardée comme date clé n'est jamais effacée, comme une news « Intéressant ».
create or replace function prune(p_days int default 90)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_clusters int;
  v_runs int;
begin
  if p_days < 7 then
    raise exception 'rétention trop courte : % jours', p_days;
  end if;
  delete from clusters c
  where c.last_seen_at < now() - make_interval(days => p_days)
    and c.verdict is distinct from 1
    and not exists (
      select 1 from topic_milestones m
      where m.source_cluster_key = c.id::text and m.removed_at is null
    );
  get diagnostics v_clusters = row_count;

  delete from runs where started_at < now() - interval '30 days';
  get diagnostics v_runs = row_count;

  delete from login_attempts where at < now() - interval '1 day';

  return jsonb_build_object('clusters_deleted', v_clusters, 'runs_deleted', v_runs);
end;
$$;

-- Rattachement par variantes : les sujets archivés ne reçoivent plus de news.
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
    where (p_topic is null or t.id = p_topic) and t.archived_at is null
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

grant all on topic_milestones to service_role;
grant all on sequence topic_milestones_id_seq to service_role;
revoke all on topic_milestones from anon, authenticated;
