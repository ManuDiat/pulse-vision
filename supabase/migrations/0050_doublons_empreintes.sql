-- Doublons : la passe de rattrapage (npm run regroup) propose aussi les news proches par le SENS,
-- grâce aux empreintes gratuites (cluster_embeddings, migration 0045), en plus des mots partagés.
-- Constat du 30/11 : deux titres comme « Tencent lancera Chatterfly… » et « Tencent lance Chatterfly… »
-- ou des traductions d'une même dépêche n'avaient pas assez de mots rares en commun pour être proposés.
-- L'IA tranche toujours chaque paire : l'empreinte ne fait que proposer (seuil 0,93, 4 voisines au plus,
-- appliqué côté script).
-- Ajoute « sem » : { "id": [ids voisines] } pour les news jamais examinées qui ont une empreinte, et
-- « sem_skipped » : les news avec empreinte laissées hors du lot (400 au plus), que le script garde pour
-- le passage suivant au lieu de les marquer examinées sans recherche par le sens.

create or replace function regroup_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform public._check_scorer(p_token);
  return (
    with recent as (
      select id, title, title_fr, summary_fr, first_at, regroup_checked_at, source_count from public.clusters
      where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
        and (ai_hidden is null or verdict = 1)
        and first_at > now() - interval '72 hours'
      order by first_at desc
      limit 5000
    ),
    waiting as (
      select r.id, r.first_at, me.embedding, me.model from recent r join public.cluster_embeddings me on me.cluster_id = r.id
      where r.regroup_checked_at is null
    ),
    todo as (
      -- Les plus récentes d'abord, 400 au plus : la passe en examine moins que ça par heure
      select id, embedding, model from waiting order by first_at desc limit 400
    ),
    sem as (
      select t.id, jsonb_agg(n.cluster_id order by n.sim desc) as ids
      from todo t
      cross join lateral (
        -- Forme « order by distance » pour que l'index HNSW serve
        select e.cluster_id, 1 - (e.embedding <=> t.embedding) as sim
        from public.cluster_embeddings e
        where e.cluster_id <> t.id and e.model = t.model
        order by e.embedding <=> t.embedding
        -- Marge au-delà des 4 gardées : des voisines hors des 72 h ou masquées sont écartées ensuite
        limit 16
      ) n
      where n.sim >= 0.93 and n.cluster_id in (select id from recent)
      group by t.id
    )
    select jsonb_build_object(
      'as_of', now(),
      'news', (select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, left(summary_fr, 400), first_at, regroup_checked_at, source_count)), '[]'::jsonb) from recent),
      'sem', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem),
      'sem_skipped', (select coalesce(jsonb_agg(w.id), '[]'::jsonb) from waiting w where w.id not in (select id from todo))
    )
  );
end;
$$;
revoke execute on function regroup_recent(text) from public, authenticated;
grant execute on function regroup_recent(text) to anon;
