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
-- le SQL Editor (avec « on conflict do update », sinon l'ancienne empreinte reste), même valeur dans WEEKLY_TOKEN.
-- Le jeton est une chaîne aléatoire de 32 octets : son empreinte ne permet pas de le retrouver.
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

-- News que le bilan peut citer : de la semaine, notée, avec au moins une source, pas écartée par Emmanuel
create or replace function _weekly_eligible(p_id bigint, p_week date) returns boolean
language sql stable
set search_path = public
as $$
  select exists (
    select 1 from clusters c
    where c.id = p_id
      and c.first_at >= p_week::timestamp at time zone 'Asia/Dubai'
      and c.first_at < (p_week + 7)::timestamp at time zone 'Asia/Dubai'
      and c.scored_at is not null and c.source_count > 0 and c.verdict is distinct from -1)
$$;

-- Lien utilisable (http ou https, avec un hôte), sinon null
create or replace function _safe_url(p_url text) returns text
language sql immutable
as $$
  select case when p_url ~* '^https?://[^\s/?#@]+[^\s]*$' and length(p_url) <= 2000 then p_url end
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
        select row_number() over (order by c.relevance desc nulls last, c.popularity desc, c.id) as rank,
               c.id, c.title, c.title_fr, c.summary_fr, c.why_fr, c.category, c.relevance, c.popularity,
               c.source_count, c.verdict, (c.first_at at time zone 'Asia/Dubai')::date as day,
               (select coalesce(array_agg(ct.topic_id), '{}') from cluster_topics ct where ct.cluster_id = c.id) as topic_ids
        from clusters c
        where c.first_at >= w_from and c.first_at < w_to and c.source_count > 0
          and c.scored_at is not null and c.verdict is distinct from -1
        order by c.relevance desc nulls last, c.popularity desc, c.id
        limit 80
      ) x), '[]'),
    -- Sujets suivis actifs, et ceux où l'IA peut proposer des dates clés
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'ai_key_dates', t.ai_key_dates,
        'news_ids', (select coalesce(jsonb_agg(ct.cluster_id order by ct.cluster_id), '[]') from cluster_topics ct
                     where ct.topic_id = t.id and _weekly_eligible(ct.cluster_id, w)),
        'recent_key_dates', (select coalesce(jsonb_agg(jsonb_build_object('date', m.event_date, 'title', m.title) order by m.event_date desc), '[]')
                             from (select * from topic_milestones m where m.topic_id = t.id and m.removed_at is null
                                   order by m.event_date desc limit 10) m)) order by t.position, t.name)
      from topics t where t.archived_at is null), '[]')
  );
end;
$$;

-- Publie le bilan d'une semaine, une seule fois. Tout ce qui vient de l'IA est vérifié :
-- news citables de la semaine uniquement, titres et liens recopiés depuis la base (jamais depuis l'IA),
-- longueurs et nombres bornés, au plus 3 dates clés par sujet dans ce bilan.
-- Une date clé retirée ou déplacée par Emmanuel n'est jamais recréée (index unique sujet + news).
-- p_week : la dernière semaine terminée, ou la précédente (rattrapage) si elle n'a pas de bilan.
create or replace function weekly_publish(p_token text, p_week date, p_brief jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w date := _last_closed_week();
  v_title text;
  v_summary text;
  v_high jsonb := '[]';
  v_topics jsonb := '[]';
  v_seen int[] := '{}';
  v_quota jsonb := '{}';
  v_added int := 0;
  e jsonb;
  c record;
  n int;
  v_tid int;
  v_cid bigint;
begin
  perform _check_weekly(p_token);
  if p_week is null or p_week not in (w, w - 7) then
    raise exception 'semaine attendue : %', w;
  end if;
  -- Une seule publication à la fois ; une reprise après réponse perdue n'est pas une erreur
  perform pg_advisory_xact_lock(hashtext('weekly_publish'));
  if exists (select 1 from weekly_briefs where week_start = p_week) then
    return jsonb_build_object('week_start', p_week, 'already_published', true);
  end if;

  if jsonb_typeof(p_brief) <> 'object' or length(p_brief::text) > 60000
     or jsonb_typeof(coalesce(p_brief->'highlights', '[]')) <> 'array'
     or jsonb_typeof(coalesce(p_brief->'topics', '[]')) <> 'array'
     or jsonb_typeof(coalesce(p_brief->'milestones', '[]')) <> 'array'
     or jsonb_array_length(coalesce(p_brief->'highlights', '[]')) > 8
     or jsonb_array_length(coalesce(p_brief->'topics', '[]')) > 50
     or jsonb_array_length(coalesce(p_brief->'milestones', '[]')) > 60 then
    raise exception 'bilan mal formé (types ou nombre d''éléments)';
  end if;
  v_title := left(trim(coalesce(p_brief->>'title', '')), 160);
  v_summary := left(trim(coalesce(p_brief->>'summary', '')), 4000);
  if length(v_title) < 5 or length(v_summary) < 100 then
    raise exception 'titre ou résumé trop court';
  end if;

  -- Temps forts : news citables de la semaine, sans doublon
  for e in select value from jsonb_array_elements(coalesce(p_brief->'highlights', '[]')) loop
    if coalesce(e->>'cluster_id', '') !~ '^[0-9]{1,18}$' then
      raise exception 'temps fort sans identifiant valide';
    end if;
    v_cid := (e->>'cluster_id')::bigint;
    if not _weekly_eligible(v_cid, p_week) then
      raise exception 'temps fort hors de la semaine ou non citable : %', v_cid;
    end if;
    continue when v_high @> jsonb_build_array(jsonb_build_object('cluster_id', v_cid));
    select coalesce(cl.title_fr, cl.title) as title,
           (select _safe_url(a.url) from articles a where a.cluster_id = cl.id order by a.id limit 1) as url
      into c from clusters cl where cl.id = v_cid;
    v_high := v_high || jsonb_build_array(jsonb_build_object(
      'cluster_id', v_cid, 'title', c.title, 'url', c.url, 'why', left(trim(coalesce(e->>'why', '')), 300)));
  end loop;

  -- Une phrase par sujet suivi actif, une seule fois par sujet
  for e in select value from jsonb_array_elements(coalesce(p_brief->'topics', '[]')) loop
    continue when coalesce(e->>'topic_id', '') !~ '^[0-9]{1,9}$' or length(trim(coalesce(e->>'text', ''))) = 0;
    v_tid := (e->>'topic_id')::int;
    continue when v_tid = any(v_seen);
    select t.id, t.name into c from topics t where t.id = v_tid and t.archived_at is null;
    continue when c.id is null;
    v_seen := v_seen || v_tid;
    v_topics := v_topics || jsonb_build_array(jsonb_build_object('topic_id', c.id, 'name', c.name, 'text', left(trim(e->>'text'), 600)));
  end loop;

  -- Dates clés : au plus 3 par sujet dans ce bilan, news citable rattachée au sujet, sujet qui l'autorise.
  -- Le titre et le lien viennent de la news, jamais de l'IA ; seule la note est rédigée par l'IA.
  for e in select value from jsonb_array_elements(coalesce(p_brief->'milestones', '[]')) loop
    continue when coalesce(e->>'topic_id', '') !~ '^[0-9]{1,9}$' or coalesce(e->>'cluster_id', '') !~ '^[0-9]{1,18}$';
    v_tid := (e->>'topic_id')::int;
    v_cid := (e->>'cluster_id')::bigint;
    continue when coalesce((v_quota->>v_tid::text)::int, 0) >= 3;
    continue when not _weekly_eligible(v_cid, p_week);
    select cl.id, coalesce(cl.title_fr, cl.title) as title, (cl.first_at at time zone 'Asia/Dubai')::date as day,
           (select _safe_url(a.url) from articles a where a.cluster_id = cl.id order by a.id limit 1) as url
      into c
    from clusters cl
    join cluster_topics ct on ct.cluster_id = cl.id and ct.topic_id = v_tid
    join topics t on t.id = ct.topic_id and t.archived_at is null and t.ai_key_dates
    where cl.id = v_cid;
    continue when c.id is null or length(trim(coalesce(c.title, ''))) = 0;
    insert into topic_milestones (topic_id, event_date, title, note, url, origin, source_cluster_key)
    values (v_tid, c.day, left(c.title, 300), nullif(left(trim(coalesce(e->>'note', '')), 500), ''), c.url, 'ia', c.id::text)
    on conflict (coalesce(topic_id, 0), source_cluster_key) where source_cluster_key is not null do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      v_added := v_added + 1;
      v_quota := v_quota || jsonb_build_object(v_tid::text, coalesce((v_quota->>v_tid::text)::int, 0) + 1);
    end if;
  end loop;

  insert into weekly_briefs (week_start, title, summary, highlights, topics, milestones_added)
  values (p_week, v_title, v_summary, v_high, v_topics, v_added);

  return jsonb_build_object('week_start', p_week, 'already_published', false, 'highlights', jsonb_array_length(v_high),
                            'topics', jsonb_array_length(v_topics), 'milestones_added', v_added);
end;
$$;

revoke execute on function _check_weekly(text) from public, anon, authenticated;
revoke execute on function _weekly_eligible(bigint, date) from public, anon, authenticated;
revoke execute on function weekly_claim(text) from public, authenticated;
revoke execute on function weekly_publish(text, date, jsonb) from public, authenticated;
grant execute on function weekly_claim(text) to anon;
grant execute on function weekly_publish(text, date, jsonb) to anon;
grant all on weekly_briefs to service_role;
revoke all on weekly_briefs from anon, authenticated;
