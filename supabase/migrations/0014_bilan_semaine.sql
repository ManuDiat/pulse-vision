-- Pulse Vision : bilan de la semaine et dates clés proposées par l'IA (2026-11-27).
-- Une tâche planifiée Claude tourne le lundi à 8 h (Dubaï). Elle n'a PAS la clé secrète :
-- clé publique + jeton dédié (WEEKLY_TOKEN), distinct du jeton de notation. Ce jeton ne permet que
-- deux choses : lire les news de la semaine écoulée et publier son bilan, une seule fois.

create table if not exists weekly_briefs (
  week_start date primary key,              -- lundi de la semaine résumée (heure de Dubaï)
  title text not null,
  summary text not null,                    -- quelques paragraphes en français
  -- [{cluster_id, title, url, why}] : titres et liens copiés depuis la base, pas depuis l'IA
  highlights jsonb not null default '[]',
  -- [{topic_id, name, text}] : une phrase par sujet suivi actif cette semaine
  topics jsonb not null default '[]',
  milestones_added int not null default 0,
  created_at timestamptz not null default now()
);
alter table weekly_briefs enable row level security;

-- Empreinte du jeton de la tâche du lundi (le jeton lui-même n'est stocké que dans
-- l'environnement de la tâche). Pour le changer : nouveau jeton, nouvelle empreinte ici ou dans
-- le SQL Editor, même valeur dans WEEKLY_TOKEN.
insert into app_config (key, value)
values ('weekly_token_sha256', 'a4bb2c142f8a12b1057e4afb2c80e9d2e173a1774e9bbc30bb1579388e3b66f5')
on conflict (key) do nothing;

create or replace function _check_weekly(p_token text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  select value into v_hash from app_config where key = 'weekly_token_sha256';
  if v_hash is null or p_token is null or length(p_token) < 24
     or encode(extensions.digest(p_token, 'sha256'), 'hex') <> v_hash then
    raise exception 'jeton du bilan invalide' using errcode = '28000';
  end if;
end;
$$;

-- Lundi de la dernière semaine terminée, heure de Dubaï
create or replace function _last_closed_week() returns date
language sql stable
as $$
  select (date_trunc('week', now() at time zone 'Asia/Dubai')::date - 7)
$$;

-- Ce dont la tâche a besoin pour écrire le bilan de la semaine écoulée.
create or replace function weekly_claim(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w date := _last_closed_week();
  w_from timestamptz := w::timestamp at time zone 'Asia/Dubai';
  w_to timestamptz := (w + 7)::timestamp at time zone 'Asia/Dubai';
begin
  perform _check_weekly(p_token);
  if exists (select 1 from weekly_briefs where week_start = w) then
    return jsonb_build_object('week_start', w, 'already_published', true);
  end if;
  perform refresh_weekly_counts(2);

  return jsonb_build_object(
    'week_start', w,
    'already_published', false,
    -- Volume par thème et par sujet : la semaine et les 4 précédentes
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('week', week_start, 'dimension', dimension, 'key', dimension_key,
                                          'label', label, 'n', n, 'coverage', coverage) order by week_start, dimension, label)
      from weekly_counts where week_start between w - 28 and w), '[]'),
    -- Les news de la semaine, les plus pertinentes d'abord
    'news', coalesce((
      select jsonb_agg(x order by x.rank)
      from (
        select row_number() over (order by c.relevance desc nulls last, c.popularity desc) as rank,
               c.id, c.title, c.title_fr, c.summary_fr, c.why_fr, c.category, c.relevance, c.popularity,
               c.source_count, c.verdict, (c.first_at at time zone 'Asia/Dubai')::date as day,
               (select coalesce(array_agg(ct.topic_id), '{}') from cluster_topics ct where ct.cluster_id = c.id) as topic_ids
        from clusters c
        where c.first_at >= w_from and c.first_at < w_to and c.source_count > 0
          and c.scored_at is not null and c.verdict is distinct from -1
        order by c.relevance desc nulls last, c.popularity desc
        limit 80
      ) x), '[]'),
    -- Sujets suivis actifs, et ceux où l'IA peut proposer des dates clés
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'ai_key_dates', t.ai_key_dates,
        'news_ids', (select coalesce(jsonb_agg(ct.cluster_id), '[]') from cluster_topics ct join clusters c on c.id = ct.cluster_id
                     where ct.topic_id = t.id and c.first_at >= w_from and c.first_at < w_to),
        'recent_key_dates', (select coalesce(jsonb_agg(jsonb_build_object('date', m.event_date, 'title', m.title) order by m.event_date desc), '[]')
                             from (select * from topic_milestones m where m.topic_id = t.id and m.removed_at is null
                                   order by m.event_date desc limit 10) m)) order by t.position, t.name)
      from topics t where t.archived_at is null), '[]')
  );
end;
$$;

-- Publie le bilan de la semaine écoulée, une seule fois. Tout ce qui vient de l'IA est vérifié :
-- ids de news de la semaine uniquement, titres et liens recopiés depuis la base, longueurs bornées,
-- au plus 8 temps forts et 3 dates clés par sujet. Une date clé retirée par Emmanuel n'est jamais recréée.
create or replace function weekly_publish(p_token text, p_week date, p_brief jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w date := _last_closed_week();
  w_from timestamptz := w::timestamp at time zone 'Asia/Dubai';
  w_to timestamptz := (w + 7)::timestamp at time zone 'Asia/Dubai';
  v_title text := left(trim(coalesce(p_brief->>'title', '')), 160);
  v_summary text := left(trim(coalesce(p_brief->>'summary', '')), 4000);
  v_high jsonb := '[]';
  v_topics jsonb := '[]';
  v_added int := 0;
  e jsonb;
  c record;
  n int;
begin
  perform _check_weekly(p_token);
  if p_week is distinct from w then
    raise exception 'semaine attendue : %', w;
  end if;
  if exists (select 1 from weekly_briefs where week_start = w) then
    raise exception 'bilan déjà publié pour la semaine du %', w;
  end if;
  if length(v_title) < 5 or length(v_summary) < 100 then
    raise exception 'titre ou résumé trop court';
  end if;

  -- Temps forts : au plus 8, news de la semaine, sans doublon
  for e in select value from jsonb_array_elements(coalesce(p_brief->'highlights', '[]')) limit 8 loop
    select cl.id, coalesce(cl.title_fr, cl.title) as title,
           (select a.url from articles a where a.cluster_id = cl.id order by a.id limit 1) as url
      into c
    from clusters cl
    where cl.id = (e->>'cluster_id')::bigint and cl.first_at >= w_from and cl.first_at < w_to;
    if c.id is null then
      raise exception 'temps fort hors de la semaine : %', e->>'cluster_id';
    end if;
    if v_high @> jsonb_build_array(jsonb_build_object('cluster_id', c.id)) then
      continue;
    end if;
    v_high := v_high || jsonb_build_array(jsonb_build_object(
      'cluster_id', c.id, 'title', c.title, 'url', c.url, 'why', left(trim(coalesce(e->>'why', '')), 300)));
  end loop;

  -- Une phrase par sujet suivi actif
  for e in select value from jsonb_array_elements(coalesce(p_brief->'topics', '[]')) loop
    select t.id, t.name into c from topics t where t.id = (e->>'topic_id')::int and t.archived_at is null;
    if c.id is null or length(trim(coalesce(e->>'text', ''))) = 0 then
      continue;
    end if;
    v_topics := v_topics || jsonb_build_array(jsonb_build_object('topic_id', c.id, 'name', c.name, 'text', left(trim(e->>'text'), 600)));
  end loop;

  -- Dates clés : au plus 3 par sujet, news de la semaine rattachées au sujet, sujet qui l'autorise
  for e in select value from jsonb_array_elements(coalesce(p_brief->'milestones', '[]')) loop
    select count(*) into n from topic_milestones m
    where m.topic_id = (e->>'topic_id')::int and m.origin = 'ia' and m.created_at > now() - interval '6 days';
    continue when n >= 3;
    select cl.id, coalesce(cl.title_fr, cl.title) as title, (cl.first_at at time zone 'Asia/Dubai')::date as day,
           (select a.url from articles a where a.cluster_id = cl.id order by a.id limit 1) as url
      into c
    from clusters cl
    join cluster_topics ct on ct.cluster_id = cl.id and ct.topic_id = (e->>'topic_id')::int
    join topics t on t.id = ct.topic_id and t.archived_at is null and t.ai_key_dates
    where cl.id = (e->>'cluster_id')::bigint and cl.first_at >= w_from and cl.first_at < w_to;
    continue when c.id is null;
    insert into topic_milestones (topic_id, event_date, title, note, url, origin, source_cluster_key)
    values ((e->>'topic_id')::int, c.day,
            coalesce(nullif(left(trim(coalesce(e->>'title', '')), 300), ''), left(c.title, 300)),
            nullif(left(trim(coalesce(e->>'note', '')), 500), ''),
            c.url, 'ia', c.id::text)
    on conflict (coalesce(topic_id, 0), source_cluster_key) where source_cluster_key is not null do nothing;
    get diagnostics n = row_count;
    v_added := v_added + n;
  end loop;

  insert into weekly_briefs (week_start, title, summary, highlights, topics, milestones_added)
  values (w, v_title, v_summary, v_high, v_topics, v_added);

  return jsonb_build_object('week_start', w, 'highlights', jsonb_array_length(v_high),
                            'topics', jsonb_array_length(v_topics), 'milestones_added', v_added);
end;
$$;

revoke execute on function _check_weekly(text) from public, anon, authenticated;
revoke execute on function weekly_claim(text) from public, authenticated;
revoke execute on function weekly_publish(text, date, jsonb) from public, authenticated;
grant execute on function weekly_claim(text) to anon;
grant execute on function weekly_publish(text, date, jsonb) to anon;
grant all on weekly_briefs to service_role;
revoke all on weekly_briefs from anon, authenticated;
