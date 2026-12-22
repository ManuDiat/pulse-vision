-- Bilan de la semaine : weekly_claim dépassait les 3 s de la clé publique (7 échecs sur 7 le 21/12), bilan non publié.
-- Causes, mesurées sur la base réelle :
--   - refresh_weekly_counts relisait les ~8 400 news de la semaine une fois pour le total, une fois pour les thèmes,
--     puis TOUTES les news de tous les sujets une par une, pour chacune des deux semaines recalculées
--     (~3,1 s en moyenne et 7,8 s au pire à la collecte, dont l'API coupe à 8 s) ;
--   - weekly_claim relançait ce calcul alors que la collecte vient de le faire (toutes les heures) ;
--   - weekly_claim relisait aussi chaque news de chaque sujet une par une (_weekly_eligible).
-- Mêmes contrats et mêmes résultats : chaque semaine est lue une seule fois.

create or replace function refresh_weekly_counts(p_recent int default 2)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  cur date := date_trunc('week', now() at time zone 'Asia/Dubai')::date;
  first_run timestamptz := (select min(started_at) from runs where kind = 'collect');
  w date;
  w_from timestamptz;
  w_to timestamptz;
  runs_ok int;
  cov text;
  done int := 0;
begin
  if first_run is null then
    return 0;
  end if;
  -- Un seul recalcul à la fois (collecte et tâche du lundi peuvent tomber ensemble)
  perform pg_advisory_xact_lock(hashtext('refresh_weekly_counts'));
  for w in
    select (cur - 7 * k) from generate_series(1, 12) as k
    order by 1
  loop
    w_from := w::timestamp at time zone 'Asia/Dubai';
    w_to := (w + 7)::timestamp at time zone 'Asia/Dubai';
    -- Semaine terminée avant la toute première collecte connue : rien à compter
    continue when w_to <= first_run;
    continue when w < cur - 7 * greatest(1, least(p_recent, 12))
              and exists (select 1 from weekly_counts wc where wc.week_start = w);

    -- Heures distinctes avec une collecte réussie (plusieurs essais dans la même heure comptent pour un)
    select count(distinct date_trunc('hour', started_at)) into runs_ok from runs
    where kind = 'collect' and status in ('ok', 'partial') and started_at >= w_from and started_at < w_to;
    -- 120 collectes sur 168 heures possibles, ou semaine où la collecte a démarré en cours de route
    cov := case when runs_ok >= 120 and first_run <= w_from then 'complete' else 'partielle' end;

    -- Pas d'effacement : un sujet archivé ou un thème désactivé depuis garde ses comptes passés.
    -- Les news de la semaine sont lues une seule fois (s), puis comptées par thème et par sujet.
    with s as materialized (
      select c.id, c.category from clusters c where c.first_at >= w_from and c.first_at < w_to
    ),
    par_theme as (select s.category, count(*) as n from s group by s.category),
    par_sujet as (
      select ct.topic_id, count(*) as n from cluster_topics ct join s on s.id = ct.cluster_id group by ct.topic_id
    )
    insert into weekly_counts (week_start, dimension, dimension_key, label, n, coverage)
    select w, 'total', 'all', 'Toutes les news', count(*), cov from s
    union all
    select w, 'category', cat.slug, cat.name, coalesce(p.n, 0), cov
    from categories cat left join par_theme p on p.category = cat.slug
    where cat.active
    union all
    select w, 'topic', t.id::text, t.name, coalesce(p.n, 0), cov
    from topics t left join par_sujet p on p.topic_id = t.id
    where t.archived_at is null
    on conflict (week_start, dimension, dimension_key)
      do update set n = excluded.n, label = excluded.label, coverage = excluded.coverage, computed_at = now();

    done := done + 1;
  end loop;
  return done;
end;
$$;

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
  -- La collecte recalcule ces comptes toutes les heures : on ne le refait que si elle ne l'a pas encore fait
  -- depuis la fin de la semaine.
  if not exists (
    select 1 from weekly_counts
    where week_start = w and dimension = 'total' and dimension_key = 'all' and computed_at >= w_to
  ) then
    perform refresh_weekly_counts(1);
  end if;

  return (
    -- News citables de la semaine (mêmes conditions que _weekly_eligible), lues une seule fois
    with elig as materialized (
      select c.id, c.relevance, c.popularity from clusters c
      where c.first_at >= w_from and c.first_at < w_to and c.source_count > 0
        and c.scored_at is not null and c.verdict is distinct from -1
    ),
    top as (
      select e.id, row_number() over (order by e.relevance desc nulls last, e.popularity desc, e.id) as rank
      from elig e
      order by e.relevance desc nulls last, e.popularity desc, e.id
      limit 80
    ),
    par_sujet as (
      select ct.topic_id, jsonb_agg(ct.cluster_id order by ct.cluster_id) as ids
      from cluster_topics ct join elig e on e.id = ct.cluster_id
      group by ct.topic_id
    )
    select jsonb_build_object(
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
          select top.rank, c.id, c.title, c.title_fr, c.summary_fr, c.why_fr, c.category, c.relevance, c.popularity,
                 c.source_count, c.verdict, (c.first_at at time zone 'Asia/Dubai')::date as day,
                 (select coalesce(array_agg(ct.topic_id order by ct.topic_id), '{}') from cluster_topics ct where ct.cluster_id = c.id) as topic_ids
          from top join clusters c on c.id = top.id
        ) x), '[]'),
      -- Sujets suivis actifs, et ceux où l'IA peut proposer des dates clés
      'topics', coalesce((
        select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'ai_key_dates', t.ai_key_dates,
          'news_ids', coalesce((select p.ids from par_sujet p where p.topic_id = t.id), '[]'),
          'recent_key_dates', (select coalesce(jsonb_agg(jsonb_build_object('date', m.event_date, 'title', m.title) order by m.event_date desc), '[]')
                               from (select * from topic_milestones m where m.topic_id = t.id and m.removed_at is null
                                     order by m.event_date desc limit 10) m)) order by t.position, t.name)
        from topics t where t.archived_at is null), '[]')
    )
  );
end;
$$;

revoke execute on function refresh_weekly_counts(int) from public, anon, authenticated;
grant execute on function refresh_weekly_counts(int) to service_role;
revoke execute on function weekly_claim(text) from public, authenticated;
grant execute on function weekly_claim(text) to anon;
