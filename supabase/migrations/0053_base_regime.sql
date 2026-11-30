-- Pulse Vision : base au régime, 1re partie (2026-11-30, audit).
-- La recherche « dans le texte complet » des Archives stockait un index de mots par article :
-- 19 Mo de colonne + 20 Mo d'index GIN (35 % de la base), index jamais utilisé depuis le 19/11.
-- Elle est remplacée par une recherche calculée à la volée sur les 30 derniers jours : rien de stocké.

-- Chaque mot (2 caractères ou plus, 6 mots au plus) doit apparaître dans le texte, en début ou milieu de mot
-- (« robot » trouve aussi « robotique »). Mesuré le 30/11 : 0,35 s pour 7 000 articles (de l'ordre de 3 s à 30 jours pleins).
-- En cas d'erreur, la page Archives garde les résultats sur les titres et résumés.
create or replace function search_body_clusters(p_query text, p_limit int default 1000)
returns setof bigint
language sql stable
security definer
set search_path = public
as $$
  with words as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
    from regexp_split_to_table(lower(trim(coalesce(p_query, ''))), '[^[:alnum:]]+') as w
    where length(w) >= 2
    limit 6
  )
  select distinct a.cluster_id from articles a
  where length(trim(coalesce(p_query, ''))) between 2 and 80
    and exists (select 1 from words)
    and a.first_seen_at > now() - interval '30 days'
    and a.content is not null
    and not exists (select 1 from words where a.content not ilike words.pat)
  limit least(greatest(coalesce(p_limit, 1000), 1), 2000)
$$;
revoke execute on function search_body_clusters(text, int) from public, anon, authenticated;
grant execute on function search_body_clusters(text, int) to service_role;

-- Verrou court : si une collecte tient la table, la migration échoue proprement et sera relancée.
set lock_timeout = '10s';
drop index if exists articles_search_body_idx;
alter table articles drop column if exists search_body;
reset lock_timeout;

-- Purge : mêmes règles qu'en 0043, plus les tables qui n'avaient aucune limite.
-- Clics de navigation (goûts implicites) 180 jours, relevés de notation 180 jours,
-- posts X jamais rattachés à un article 90 jours.
create or replace function prune(p_days integer default 90)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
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

  -- Données des vues : photos du classement 35 jours, suites de fil et relevés X 30 jours, compteurs des flux 90 jours
  delete from rank_snapshots where at < now() - interval '35 days';
  delete from source_days where day < (now() - interval '90 days')::date;
  delete from x_thread_parts where posted_at < now() - interval '30 days';
  delete from x_post_snapshots where at < now() - interval '30 days';

  -- Tables sans limite jusqu'ici
  delete from interactions where at < now() - interval '180 days';
  delete from scoring_runs where started_at < now() - interval '180 days';
  delete from x_posts where article_id is null and posted_at < now() - interval '90 days';

  return jsonb_build_object('clusters_deleted', v_clusters, 'runs_deleted', v_runs);
end;
$function$;
