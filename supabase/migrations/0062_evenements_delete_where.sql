-- event_rank_publish : la RPC appelée par PostgREST passe par pg_safeupdate, qui refuse un DELETE sans WHERE
-- (échec du workflow Événements le 01/12 à 00:26 UTC). Même fonction que 0060, avec « where true ».
create or replace function event_rank_publish(p_at timestamptz default null, p_params jsonb default '{}', p_version text default 'R-v1', p_top int default 100)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_at timestamptz;
  v_snap boolean;
  v_summary jsonb;
  v_n int;
begin
  -- Même verrou que events_run (réentrant dans la même transaction) : deux publications ne se croisent pas, et
  -- l'instant v_at est choisi sous le verrou
  perform pg_advisory_xact_lock(hashtextextended('pulse-vision:events', 0));
  if (coalesce((p_params->>'wI')::float8, 0.35)) < coalesce((p_params->>'wD')::float8, 0.15) + coalesce((p_params->>'wC')::float8, 0.15) then
    raise exception 'poids invalides : il faut wI >= wD + wC';
  end if;
  v_at := coalesce(p_at, (select max(at) from rank_snapshots where at >= now() - interval '90 minutes'), now());
  v_snap := exists (select 1 from rank_snapshots where at = v_at);
  -- Remplacement du dernier calcul : suppression puis insertion dans la même transaction (les lecteurs voient l'un
  -- ou l'autre, jamais un mélange)
  delete from event_rank_shadow where true;
  with pv as (select * from event_rank_preview(v_at, p_params)),
  ins as (
    insert into event_rank_shadow (event_id, rank, r, i, p, d, c, origins, cluster_id)
    select pv.event_id, pv.rank, pv.r, pv.i, pv.p, pv.d, pv.c, least(pv.origins, 32767), pv.cluster_id
    from pv where pv.rank <= least(greatest(p_top, 50), 1000)
    returning 1
  )
  select (select count(*) from pv) + 0 * (select count(*) from ins) into v_n;

  with old as (
    select k.event_id, min(rs.rank) as rk from rank_snapshots rs join clusters k on k.id = rs.cluster_id
    where rs.at = v_at and k.event_id is not null group by k.event_id
  ),
  old_rank as (select event_id, row_number() over (order by rk) as rk from old),
  cmp as (
    select
      (select count(*) from old_rank o join event_rank_shadow n on n.event_id = o.event_id where o.rk <= 20 and n.rank <= 20) as t20,
      (select least(20, count(*)) from old_rank) as d20,
      (select count(*) from old_rank o join event_rank_shadow n on n.event_id = o.event_id where o.rk <= 50 and n.rank <= 50) as t50,
      (select least(50, count(*)) from old_rank) as d50,
      (select count(*) from rank_snapshots where at = v_at) as old_rows,
      (select count(*) from old_rank) as old_events
  )
  select jsonb_build_object(
    'ancien_rang', case when v_snap then 'rank_snapshots' else 'absent' end,
    'evenements_classes', v_n,
    'recouvrement_top20', jsonb_build_array(t20, d20),
    'recouvrement_top50', jsonb_build_array(t50, d50),
    'ancien_top50_news_evenements', jsonb_build_array(old_events, old_rows)
  ) into v_summary from cmp;

  insert into event_rank_meta (id, computed_at, formula_version, params, summary, published_at)
    values (true, v_at, p_version, p_params, v_summary, now())
    on conflict (id) do update set computed_at = excluded.computed_at, formula_version = excluded.formula_version,
      params = excluded.params, summary = excluded.summary, published_at = excluded.published_at;
  return v_summary || jsonb_build_object('calcule_a', v_at);
end;
$$;
