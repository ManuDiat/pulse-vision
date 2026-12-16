-- Regroupement (16/12) : regroup_recent dépassait le délai de 3 s de la clé publique MÊME base au calme
-- (mesure du 16/12 21 h 30 UTC : 3,0 s, dont 2,9 s pour les 400 recherches de voisines HNSW, ~7 ms chacune ;
-- la vitesse de la base varie de 0,7 à 42 ms par recherche selon le moment). Regroupement sauté aux tris des
-- 16 et 17/12 (6 essais en échec à chaque fois).
-- Même remède que xlink (0072) : les voisines par le sens se demandent à part, par lots (50 news par appel
-- dans regroup.ts, 200 au plus côté base). Les règles ne changent pas : mêmes news, même ordre, mêmes 400 au
-- plus, même recherche (30 voisines HNSW, gardées si elles sont dans les 72 h), mêmes seuils.
-- regroup_recent (0068) est GARDÉE telle quelle : un collecteur d'avant ce correctif continue de marcher
-- (relecture Codex). Le nouveau collecteur appelle regroup_todo puis regroup_sem, avec le même instant de
-- référence (as_of) pour que la fenêtre des 72 h soit la même dans tous les appels (news arrivées après as_of
-- exclues des voisines, comme avant). Égalités départagées par id (ordre stable).

-- Ce que regroup_recent renvoyait, sans les voisines, plus 'todo' : les ids à comparer par le sens, dans
-- l'ordre d'avant (jamais examinées puis relectures, les plus récentes d'abord, 400 au plus).
create or replace function regroup_todo(p_token text)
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
      order by first_at desc, id desc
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
      'news', (select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, left(summary_fr, 400), first_at, regroup_checked_at, source_count) order by first_at desc, id desc), '[]'::jsonb) from recent),
      'todo', (select coalesce(jsonb_agg(id order by pos), '[]'::jsonb) from todo),
      'fr_recheck', (select coalesce(jsonb_agg(id order by pos), '[]'::jsonb) from todo where recheck),
      'sem_skipped', (select coalesce(jsonb_agg(w.id), '[]'::jsonb) from waiting w where not w.recheck and w.id not in (select id from todo))
    )
  );
end;
$$;
revoke execute on function regroup_todo(text) from public, authenticated;
grant execute on function regroup_todo(text) to anon;

-- Voisines par le sens d'un lot de news (ids pris dans 'todo' de regroup_todo, p_as_of = son as_of). Même
-- calcul que regroup_recent (0068), limité au lot. Renvoie { sem: {id: [ids]}, sem_fr: {id: [[id, sim]]},
-- done: [ids vraiment comparés] } : un id demandé absent de done (sorti de la fenêtre, empreinte disparue) n'a
-- pas été comparé, le collecteur le garde pour le passage suivant au lieu de le croire examiné.
create or replace function regroup_sem(p_token text, p_ids bigint[], p_as_of timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform public._check_scorer(p_token);
  if p_ids is null or array_ndims(p_ids) > 1 or cardinality(p_ids) > 200 then
    raise exception 'liste d''ids invalide (une dimension, 200 au plus)';
  end if;
  if p_as_of is null or p_as_of > now() + interval '1 minute' or p_as_of < now() - interval '2 hours' then
    raise exception 'as_of invalide';
  end if;
  return (
    with recent as (
      select id from public.clusters
      where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
        and (ai_hidden is null or verdict = 1)
        and first_at > p_as_of - interval '72 hours' and first_at <= p_as_of
      order by first_at desc, id desc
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
      select id, jsonb_agg(cluster_id order by sim desc, cluster_id) as ids
      from near
      where sim >= public.embedding_seuil('regroupe', both_fr)
      group by id
    ),
    sem_fr as (
      select id, jsonb_agg(jsonb_build_array(cluster_id, round(sim::numeric, 3)) order by sim desc, cluster_id) as ids
      from (
        select id, cluster_id, sim, row_number() over (partition by id order by sim desc, cluster_id) as r
        from near where both_fr
      ) k
      where r <= 3 and sim >= public.embedding_seuil('rang_plancher', true)
      group by id
    )
    select jsonb_build_object(
      'sem', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem),
      'sem_fr', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem_fr),
      'done', (select coalesce(jsonb_agg(id), '[]'::jsonb) from todo)
    )
  );
end;
$$;
revoke execute on function regroup_sem(text, bigint[], timestamptz) from public, authenticated;
grant execute on function regroup_sem(text, bigint[], timestamptz) to anon;
