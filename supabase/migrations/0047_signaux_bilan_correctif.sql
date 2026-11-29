-- Correctif de 0046 (2026-11-29) : le bilan des émetteurs échouait au premier passage du job « embed »,
-- car l'API de Supabase refuse un DELETE sans WHERE (« DELETE requires a WHERE clause »). Même fonction,
-- avec une condition toujours vraie. Les droits accordés en 0046 restent valables (create or replace).

create or replace function source_track_refresh()
returns int
language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  -- Deux calculs simultanés (deux collectes qui se chevauchent) passent l'un après l'autre
  perform pg_advisory_xact_lock(hashtext('source_track_refresh'));
  create temporary table if not exists _sig_ev (cluster_id bigint, emitter text, source_id int, label text, outlet text, is_press boolean, t timestamptz) on commit drop;
  truncate _sig_ev;
  insert into _sig_ev select * from _signal_events(30);
  -- Apparitions des rédactions, rangées sous chaque news de leur groupe élargi : la news elle-même et
  -- celles que les liens de sens lui rattachent
  create temporary table if not exists _sig_press (cluster_id bigint, emitter text, outlet text, t timestamptz) on commit drop;
  truncate _sig_press;
  insert into _sig_press
    select e.cluster_id, e.emitter, e.outlet, e.t from _sig_ev e where e.is_press
    union all
    select l.a, e.emitter, e.outlet, e.t from semantic_links l join _sig_ev e on e.cluster_id = l.b and e.is_press
    union all
    select l.b, e.emitter, e.outlet, e.t from semantic_links l join _sig_ev e on e.cluster_id = l.a and e.is_press;
  analyze _sig_ev;
  analyze _sig_press;

  -- Supabase refuse un DELETE sans WHERE passé par l'API (pg_safeupdate) : condition toujours vraie
  delete from source_track where emitter is not null;
  insert into source_track (emitter, source_id, label, tracked, confirmed, rate, lead_hours)
  select y.emitter, min(y.source_id), min(y.label),
         count(*) filter (where not y.behind),
         count(*) filter (where not y.behind and y.first_pick is not null),
         coalesce((count(*) filter (where not y.behind and y.first_pick is not null))::real
                  / nullif(count(*) filter (where not y.behind), 0), 0),
         (percentile_cont(0.5) within group (order by extract(epoch from y.first_pick - y.t) / 3600)
            filter (where not y.behind and y.first_pick is not null))::real
  from (
    -- Un événement compte une fois par émetteur : si deux news reliées portent la même annonce, on garde
    -- sa première apparition (événement = la news et ses liens de sens, représenté par le plus petit id)
    select distinct on (x.emitter, x.event) x.*
    from (
      -- Pour chaque apparition : une autre rédaction l'avait-elle déjà, ou au même instant ? quand arrive la
      -- première reprise strictement après, dans les 72 h ? Le même média (domaine ou nom) ne compte pas.
      select e.cluster_id, e.emitter, e.source_id, e.label, e.t,
             least(e.cluster_id, (select min(l.b) from semantic_links l where l.a = e.cluster_id),
                                 (select min(l.a) from semantic_links l where l.b = e.cluster_id)) as event,
             coalesce(bool_or(p.t <= e.t), false) as behind,
             min(p.t) filter (where p.t > e.t and p.t <= e.t + interval '72 hours') as first_pick
      from _sig_ev e
      left join _sig_press p on p.cluster_id = e.cluster_id and p.emitter <> e.emitter and p.outlet <> e.outlet
      where e.t < now() - interval '72 hours'
      group by e.cluster_id, e.emitter, e.source_id, e.label, e.t
    ) x
    order by x.emitter, x.event, x.t, x.cluster_id
  ) y
  group by y.emitter;
  get diagnostics n = row_count;
  return n;
end;
$$;
