-- Pulse Vision : dossiers (2026-11-28).
-- Un dossier relie les épisodes d'une même affaire sur plusieurs jours (OpenAI contre Apple, Nvidia et la Chine…)
-- sans les fusionner : chaque news garde ses sources et sa note. Il sert aux vues en ronds, au métro des affaires
-- et à la carte d'un sujet. L'IA les forme dans une passe à part de la notation (docs/tache-notation.md, étape 8).

create table if not exists dossiers (
  id bigint generated always as identity primary key,
  title_fr text not null check (char_length(title_fr) between 3 and 80),
  created_at timestamptz not null default now(),
  -- Publication de sa news la plus récente : un dossier se « rallume » quand un épisode arrive
  last_at timestamptz not null default now()
);
alter table dossiers enable row level security;
create index if not exists dossiers_last_at on dossiers (last_at desc);

alter table clusters
  add column if not exists dossier_id bigint references dossiers(id) on delete set null,
  -- Examinée par l'IA pour les dossiers (qu'elle en ait un ou pas)
  add column if not exists dossier_at timestamptz;
create index if not exists clusters_dossier on clusters (dossier_id, first_at desc) where dossier_id is not null;
create index if not exists clusters_dossier_todo on clusters (first_at desc)
  where dossier_at is null and scope is not null and not x_only;

-- Une news fusionnée dans une autre lui passe son dossier si l'autre n'en a pas.
-- Copie de la version 0028, avec la seule ligne « dossier » en plus.
create or replace function _merge_cluster(p_src bigint, p_dst bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  s clusters%rowtype;
  d clusters%rowtype;
  v_tmp bigint;
begin
  if p_src = p_dst then return false; end if;
  perform 1 from clusters where id in (p_src, p_dst) order by id for update;
  if _is_x_only(p_dst) and not _is_x_only(p_src) then
    v_tmp := p_src; p_src := p_dst; p_dst := v_tmp;
  end if;
  select * into s from clusters where id = p_src;
  select * into d from clusters where id = p_dst;
  if s.id is null or d.id is null then return false; end if;
  if s.verdict is not null then return false; end if;
  if d.scored_at is null then return false; end if;
  if abs(extract(epoch from (s.first_at - d.first_at))) > 5 * 86400 then return false; end if;
  if exists (select 1 from topic_milestones where source_cluster_key = p_src::text) then return false; end if;

  update articles set cluster_id = p_dst where cluster_id = p_src;
  insert into cluster_topics (cluster_id, topic_id)
    select p_dst, topic_id from cluster_topics where cluster_id = p_src
    on conflict do nothing;
  if d.dossier_id is null and s.dossier_id is not null then
    update clusters set dossier_id = s.dossier_id where id = p_dst;
  end if;
  delete from clusters where id = p_src;
  -- Dossier de la news supprimée resté vide : on le retire
  if s.dossier_id is not null then
    delete from dossiers x where x.id = s.dossier_id and not exists (select 1 from clusters where dossier_id = x.id);
  end if;
  perform refresh_clusters(array[p_dst]);
  return true;
end;
$$;
revoke execute on function _merge_cluster(bigint, bigint) from public, anon, authenticated;

-- News visibles et notées, hors posts X seuls
create or replace function _dossier_eligible(c clusters)
returns boolean
language sql
immutable
as $$
  select c.scored_at is not null and not c.x_only and c.title_fr is not null and c.source_count > 0
     and (c.ai_hidden is null or c.verdict = 1);
$$;
revoke execute on function _dossier_eligible(clusters) from public, anon, authenticated;

-- Ce que l'IA doit examiner :
--  items     : news des 72 dernières heures, déjà évaluées en ampleur, pas encore examinées (150 au plus) ;
--  dossiers  : dossiers actifs (un épisode depuis 21 jours, 80 au plus) avec leurs 3 derniers titres ;
--  earlier   : news des 7 derniers jours sans dossier, pour former un dossier avec un épisode antérieur (400 au plus).
create or replace function dossier_pending(p_token text, p_limit int default 150)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb;
  v_ids bigint[];
begin
  perform _check_scorer(p_token);
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'title_fr', c.title_fr, 'summary_fr', left(c.summary_fr, 300), 'category', c.category,
           'date', to_char(c.first_at at time zone 'UTC', 'YYYY-MM-DD')) order by c.first_at desc), '[]'::jsonb),
         coalesce(array_agg(c.id), '{}')
    into v_items, v_ids
  from (
    select * from clusters c
    where c.dossier_at is null and c.dossier_id is null and c.scope is not null and _dossier_eligible(c)
      and c.first_at > now() - interval '72 hours'
    order by c.first_at desc
    limit least(greatest(p_limit, 1), 150)
  ) c;
  return jsonb_build_object(
    'items', v_items,
    'dossiers', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'title_fr', d.title_fr,
               'last', to_char(d.last_at at time zone 'UTC', 'YYYY-MM-DD'),
               'recent', (select jsonb_agg(t.title_fr) from (select title_fr from clusters
                           where dossier_id = d.id order by first_at desc limit 3) t)) order by d.last_at desc)
      from (select * from dossiers where last_at > now() - interval '21 days' order by last_at desc limit 80) d
    ), '[]'::jsonb),
    'earlier', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title_fr', c.title_fr, 'category', c.category,
               'date', to_char(c.first_at at time zone 'UTC', 'YYYY-MM-DD')) order by c.first_at desc)
      from (select * from clusters c
            where c.dossier_id is null and _dossier_eligible(c) and not (c.id = any(v_ids))
              and c.first_at > now() - interval '7 days'
            order by c.first_at desc limit 400) c
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function dossier_pending(text, int) from public, authenticated;
grant execute on function dossier_pending(text, int) to anon;

-- Enregistre les dossiers.
-- p_examined : ids des items examinés (marqués même sans dossier, pour ne pas être reproposés).
-- p_groups   : [{ "dossier_id": <id existant> | null, "title_fr": "<nom si nouveau>", "ids": [<ids>] }].
--   Un dossier existant gagne les news listées ; un nouveau dossier demande au moins 2 news.
--   Chaque groupe doit contenir une news encore à examiner (le lot en cours).
--   Une news qui a déjà un dossier n'en change jamais. Les entrées refusées sont renvoyées.
--   Une seule tâche de notation tourne à la fois ; les verrous protègent quand même d'un double appel.
create or replace function dossier_apply(p_token text, p_examined jsonb, p_groups jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g jsonb;
  v_rejected jsonb := '[]'::jsonb;
  v_ids bigint[];
  v_free bigint[];
  v_dossier bigint;
  v_linked int := 0;
  v_created int := 0;
  v_examined int := 0;
  v_one int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_examined) is distinct from 'array' or jsonb_typeof(p_groups) is distinct from 'array' then
    raise exception 'examined et groups doivent être des tableaux JSON';
  end if;

  for g in select * from jsonb_array_elements(p_groups) loop
    if jsonb_typeof(g) is distinct from 'object' or jsonb_typeof(g->'ids') is distinct from 'array'
       or jsonb_array_length(g->'ids') = 0
       or exists (select 1 from jsonb_array_elements(g->'ids') e
                  where jsonb_typeof(e) <> 'number' or e::text !~ '^[0-9]{1,18}$')
       or (g ? 'dossier_id' and jsonb_typeof(g->'dossier_id') not in ('number', 'null'))
       or (jsonb_typeof(g->'dossier_id') = 'number' and (g->>'dossier_id') !~ '^[0-9]{1,18}$') then
      v_rejected := v_rejected || jsonb_build_object('item', g, 'error', 'ids (tableau d''entiers non vide) et dossier_id attendus');
      continue;
    end if;
    select array_agg(distinct e::text::bigint) into v_ids from jsonb_array_elements(g->'ids') e;
    -- News éligibles, des 7 derniers jours, encore sans dossier
    -- Verrou dans un ordre stable, puis disponibilité revérifiée sous verrou
    perform 1 from clusters where id = any(v_ids) order by id for update;
    select coalesce(array_agg(c.id), '{}') into v_free from clusters c
    where c.id = any(v_ids) and c.dossier_id is null and _dossier_eligible(c) and c.first_at > now() - interval '7 days';
    if not exists (select 1 from clusters c where c.id = any(v_free) and c.dossier_at is null
                   and c.scope is not null and c.first_at > now() - interval '72 hours') then
      v_rejected := v_rejected || jsonb_build_object('item', g, 'error', 'le groupe doit contenir une news du lot à examiner');
      continue;
    end if;

    if jsonb_typeof(g->'dossier_id') = 'number' then
      select id into v_dossier from dossiers where id = (g->>'dossier_id')::bigint;
      if v_dossier is null then
        v_rejected := v_rejected || jsonb_build_object('item', g, 'error', 'dossier inconnu');
        continue;
      end if;
    else
      if jsonb_typeof(g->'title_fr') is distinct from 'string' or char_length(trim(g->>'title_fr')) not between 3 and 80 then
        v_rejected := v_rejected || jsonb_build_object('item', g, 'error', 'title_fr de 3 à 80 caractères attendu');
        continue;
      end if;
      if cardinality(v_free) < 2 then
        v_rejected := v_rejected || jsonb_build_object('item', g, 'error', 'un nouveau dossier demande 2 news libres au moins');
        continue;
      end if;
      insert into dossiers (title_fr) values (trim(g->>'title_fr')) returning id into v_dossier;
      v_created := v_created + 1;
    end if;

    update clusters set dossier_id = v_dossier where id = any(v_free) and dossier_id is null;
    get diagnostics v_one = row_count;
    v_linked := v_linked + v_one;
    update dossiers set last_at = coalesce((select max(first_at) from clusters where dossier_id = v_dossier), last_at)
    where id = v_dossier;
    if v_one < cardinality(v_ids) then
      v_rejected := v_rejected || jsonb_build_object('item', g, 'error',
        (cardinality(v_ids) - v_one) || ' news déjà dans un dossier, trop anciennes ou inconnues, laissées de côté');
    end if;
  end loop;

  update clusters c set dossier_at = now()
  where c.id in (select e::text::bigint from jsonb_array_elements(p_examined) e
                 where jsonb_typeof(e) = 'number' and e::text ~ '^[0-9]{1,18}$')
    and c.dossier_at is null and c.scope is not null and c.first_at > now() - interval '72 hours';
  get diagnostics v_examined = row_count;

  return jsonb_build_object('linked', v_linked, 'created', v_created, 'examined', v_examined, 'rejected', v_rejected);
end;
$$;
revoke execute on function dossier_apply(text, jsonb, jsonb) from public, authenticated;
grant execute on function dossier_apply(text, jsonb, jsonb) to anon;
