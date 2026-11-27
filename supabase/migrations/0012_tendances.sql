-- Pulse Vision : tendances (2026-11-27).
-- Nombre de news par semaine (lundi à dimanche, heure de Dubaï), par sujet suivi,
-- par thème et au total. Calculé seulement pour les semaines terminées et gardé
-- sans limite de durée, même quand les news elles-mêmes sont effacées après 90 jours.
-- Un sujet archivé (voir 0013) garde son historique mais n'est plus compté
alter table topics add column if not exists archived_at timestamptz;

create table if not exists weekly_counts (
  week_start date not null,
  dimension text not null check (dimension in ('topic', 'category', 'total')),
  dimension_key text not null,          -- id du sujet, slug du thème, ou 'all'
  label text not null,                  -- nom au moment du calcul
  n int not null default 0,
  -- 'partielle' : la collecte a manqué trop d'heures cette semaine-là, chiffre à prendre avec prudence
  coverage text not null default 'complete' check (coverage in ('complete', 'partielle')),
  computed_at timestamptz not null default now(),
  primary key (week_start, dimension, dimension_key)
);
create index if not exists weekly_counts_key_idx on weekly_counts (dimension, dimension_key, week_start desc);
alter table weekly_counts enable row level security;

-- Recalcule les semaines terminées :
--   - toujours les p_recent dernières (une news peut être notée ou rattachée après coup),
--   - plus celles qui manquent encore, sur 12 semaines, tant que le journal de collecte
--     couvre la semaine (il est gardé 30 jours).
-- Une semaine figée n'est plus recalculée, ce qui garde l'historique après l'effacement des news.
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
    insert into weekly_counts (week_start, dimension, dimension_key, label, n, coverage)
    select w, 'total', 'all', 'Toutes les news', count(*), cov
    from clusters c where c.first_at >= w_from and c.first_at < w_to
    on conflict (week_start, dimension, dimension_key)
      do update set n = excluded.n, label = excluded.label, coverage = excluded.coverage, computed_at = now();

    insert into weekly_counts (week_start, dimension, dimension_key, label, n, coverage)
    select w, 'category', cat.slug, cat.name, count(c.id), cov
    from categories cat
    left join clusters c on c.category = cat.slug and c.first_at >= w_from and c.first_at < w_to
    where cat.active
    group by cat.slug, cat.name
    on conflict (week_start, dimension, dimension_key)
      do update set n = excluded.n, label = excluded.label, coverage = excluded.coverage, computed_at = now();

    insert into weekly_counts (week_start, dimension, dimension_key, label, n, coverage)
    select w, 'topic', t.id::text, t.name, count(c.id), cov
    from topics t
    left join cluster_topics ct on ct.topic_id = t.id
    left join clusters c on c.id = ct.cluster_id and c.first_at >= w_from and c.first_at < w_to
    where t.archived_at is null
    group by t.id, t.name
    on conflict (week_start, dimension, dimension_key)
      do update set n = excluded.n, label = excluded.label, coverage = excluded.coverage, computed_at = now();

    done := done + 1;
  end loop;
  return done;
end;
$$;

-- Un sujet supprimé n'a plus de tendance à montrer
create or replace function _weekly_counts_drop_topic() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from weekly_counts where dimension = 'topic' and dimension_key = old.id::text;
  return old;
end;
$$;
drop trigger if exists topics_weekly_counts_drop on topics;
create trigger topics_weekly_counts_drop after delete on topics
  for each row execute function _weekly_counts_drop_topic();

revoke execute on function refresh_weekly_counts(int) from public, anon, authenticated;
revoke execute on function _weekly_counts_drop_topic() from public, anon, authenticated;
grant execute on function refresh_weekly_counts(int) to service_role;
grant all on weekly_counts to service_role;
revoke all on weekly_counts from anon, authenticated;
