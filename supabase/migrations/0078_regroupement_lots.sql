-- Regroupement (16/12) : regroup_recent dépassait le délai de 3 s de la clé publique MÊME base au calme
-- (mesure du 16/12 21 h 30 UTC : 3,0 s, dont 2,9 s pour les 400 recherches de voisines HNSW, ~7 ms chacune).
-- Regroupement sauté aux tris des 16 et 17/12 (6 essais en échec à chaque fois).
-- Même remède que xlink (0072) : les voisines par le sens sortent de regroup_recent et se demandent à part,
-- par lots (regroup_sem, 100 news par appel dans regroup.ts) ; regroup.ts assemble.
-- Les règles ne changent pas : mêmes news, même ordre, mêmes 400 au plus, même recherche (30 voisines HNSW,
-- gardées si elles sont dans les 72 h), mêmes seuils. regroup_recent renvoie en plus 'todo' (les ids à comparer
-- par le sens, dans l'ordre d'avant) et ne renvoie plus 'sem' ni 'sem_fr'.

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
      select r.id, r.first_at, r.regroup_checked_at is not null as recheck
      from recent r join public.cluster_embeddings me on me.cluster_id = r.id
      where r.regroup_checked_at is null
         or (me.text_kind = 'fr' and me.created_at > r.regroup_checked_at)
    ),
    todo as (
      -- Jamais examinées puis relectures, les plus récentes d'abord, 400 au plus : la passe en examine moins que ça
      select id, recheck, row_number() over (order by recheck, first_at desc, id) as pos
      from waiting order by recheck, first_at desc, id limit 400
    )
    select jsonb_build_object(
      'as_of', now(),
      'news', (select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, left(summary_fr, 400), first_at, regroup_checked_at, source_count)), '[]'::jsonb) from recent),
      'todo', (select coalesce(jsonb_agg(id order by pos), '[]'::jsonb) from todo),
      'fr_recheck', (select coalesce(jsonb_agg(id order by pos), '[]'::jsonb) from todo where recheck),
      'sem_skipped', (select coalesce(jsonb_agg(w.id), '[]'::jsonb) from waiting w where not w.recheck and w.id not in (select id from todo))
    )
  );
end;
$$;
revoke execute on function regroup_recent(text) from public, authenticated;
grant execute on function regroup_recent(text) to anon;

-- Voisines par le sens d'un lot de news (ids pris dans 'todo' de regroup_recent). Même calcul que l'ancien
-- regroup_recent (0068), limité au lot. Renvoie { sem: {id: [ids]}, sem_fr: {id: [[id, sim]]} }.
create or replace function regroup_sem(p_token text, p_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform public._check_scorer(p_token);
  if coalesce(array_length(p_ids, 1), 0) > 200 then
    raise exception 'au plus 200 news par appel';
  end if;
  return (
    with recent as (
      select id from public.clusters
      where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
        and (ai_hidden is null or verdict = 1)
        and first_at > now() - interval '72 hours'
      order by first_at desc
      limit 5000
    ),
    todo as (
      select me.cluster_id as id, me.embedding, me.model, me.text_kind
      from public.cluster_embeddings me
      where me.cluster_id = any(p_ids) and me.cluster_id in (select id from recent)
    ),
    near as materialized (
      select t.id, n.cluster_id, n.sim, t.text_kind = 'fr' and n.text_kind = 'fr' as both_fr
      from todo t
      cross join lateral (
        -- Forme « order by distance » pour que l'index HNSW serve ; marge : des voisines hors des 72 h ou masquées
        -- sont écartées ensuite
        select e.cluster_id, 1 - (e.embedding <=> t.embedding) as sim, e.text_kind
        from public.cluster_embeddings e
        where e.cluster_id <> t.id and e.model = t.model
        order by e.embedding <=> t.embedding
        limit 30
      ) n
      where n.cluster_id in (select id from recent)
    ),
    sem as (
      select id, jsonb_agg(cluster_id order by sim desc) as ids
      from near
      where sim >= public.embedding_seuil('regroupe', both_fr)
      group by id
    ),
    sem_fr as (
      select id, jsonb_agg(jsonb_build_array(cluster_id, round(sim::numeric, 3)) order by sim desc) as ids
      from (
        select id, cluster_id, sim, row_number() over (partition by id order by sim desc, cluster_id) as r
        from near where both_fr
      ) k
      where r <= 3 and sim >= public.embedding_seuil('rang_plancher', true)
      group by id
    )
    select jsonb_build_object(
      'sem', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem),
      'sem_fr', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem_fr)
    )
  );
end;
$$;
revoke execute on function regroup_sem(text, bigint[]) from public, authenticated;
grant execute on function regroup_sem(text, bigint[]) to anon;
