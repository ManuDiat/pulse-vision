-- Pulse Vision : masquer les news qui ne viennent que de sources retirées (2026-11-28).
-- Désactiver une source arrête sa collecte, mais ses news déjà entrées restaient affichées.
-- Une news dont toutes les sources sont inactives est masquée (ai_hidden = 'source_retiree'), jamais supprimée.
-- Le Briefing, le Fil et les Archives masquent déjà toute news où ai_hidden est rempli.
-- Automatique : à chaque retrait ou remise d'une source, ses news sont masquées ou réaffichées.
-- Une news masquée encore non notée sort de la file de notation (score_attempts = 3), et y revient si on la réaffiche.

alter table clusters drop constraint if exists clusters_ai_hidden_chk;
alter table clusters add constraint clusters_ai_hidden_chk
  check (ai_hidden = any (array['promo', 'spam', 'vide', 'source_retiree']));

-- Recalcule le masquage « source retirée » des news citées par ces sources
create or replace function refresh_source_retiree(p_source_ids int[])
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n_hidden int;
  n_shown int;
begin
  with touched as (
    select distinct a.cluster_id as id
    from mentions m join articles a on a.id = m.article_id
    where m.source_id = any(p_source_ids)
  ), state as (
    select t.id, bool_or(s.active) as any_active
    from touched t
    join articles a on a.cluster_id = t.id
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    group by t.id
  ), hide as (
    update clusters c set
      ai_hidden = 'source_retiree',
      score_attempts = case when c.scored_at is null then greatest(c.score_attempts, 3) else c.score_attempts end
    from state
    where c.id = state.id and not state.any_active and c.ai_hidden is null
    returning c.id
  ), show as (
    update clusters c set
      ai_hidden = null,
      score_attempts = case when c.scored_at is null then 0 else c.score_attempts end
    from state
    where c.id = state.id and state.any_active and c.ai_hidden = 'source_retiree'
    returning c.id
  )
  select (select count(*) from hide), (select count(*) from show) into n_hidden, n_shown;
  return n_hidden + n_shown;
end;
$$;
revoke execute on function refresh_source_retiree(int[]) from public, anon, authenticated;
grant execute on function refresh_source_retiree(int[]) to service_role;

create or replace function sources_active_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform refresh_source_retiree(array[new.id]);
  return null;
end;
$$;

drop trigger if exists sources_active_changed on sources;
create trigger sources_active_changed
  after update of active on sources
  for each row when (old.active is distinct from new.active)
  execute function sources_active_changed();

-- Rattrapage : les sources déjà retirées
select refresh_source_retiree(array(select id from sources where not active));
