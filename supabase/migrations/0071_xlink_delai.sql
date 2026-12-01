-- Rattachement des posts X : xlink_recent (0068) dépassait le délai de 3 s du rôle anon en production
-- (2,9 s mesurées le 01/12, puis « statement timeout ») : l'étape xlink du passage de 13 h UTC a sauté.
-- Même résultat, mêmes droits ; seul le plan change (voisines matérialisées avant la jointure). ≈ 0,5 s.

create or replace function xlink_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform _check_scorer(p_token);
  return (
    with xs as (
      select id, title, title_fr, first_at, x_link_checked_at from clusters
      where x_only and scored_at is not null and title_fr is not null
        and ai_hidden is null and verdict is null
        and first_at > now() - interval '48 hours'
      order by first_at desc
      limit 2000
    ),
    -- Voisines HNSW d'abord, matérialisées (≈ 0,3 s), puis filtrées par la clé primaire. En 0068, la jointure
    -- vers clusters se faisait dans la boucle et relisait ~3 300 news par post : 2,9 s, au-delà des 3 s d'anon.
    raw as materialized (
      select x.id, x.first_at as x_at, n.cluster_id, n.sim
      from xs x
      join cluster_embeddings me on me.cluster_id = x.id and me.text_kind = 'fr'
      cross join lateral (
        select e.cluster_id, 1 - (e.embedding <=> me.embedding) as sim, e.text_kind
        from cluster_embeddings e
        where e.cluster_id <> x.id and e.model = me.model
        order by e.embedding <=> me.embedding
        limit 30
      ) n
      where n.text_kind = 'fr'
    ),
    near as (
      select r.id, r.cluster_id, r.sim,
        row_number() over (partition by r.id order by r.sim desc, r.cluster_id) as r
      from raw r
      join clusters c on c.id = r.cluster_id
      where not c.x_only and c.source_count > 0 and c.scored_at is not null and c.title_fr is not null
        and c.first_at >= r.x_at - interval '72 hours' and c.first_at <= r.x_at + interval '48 hours'
    ),
    sem_fr as (
      select id, jsonb_agg(jsonb_build_array(cluster_id, round(sim::numeric, 3)) order by sim desc) as ids
      from near
      where r <= 3 and sim >= embedding_seuil('rang_plancher', true)
      group by id
    )
    select jsonb_build_object(
      'as_of', now(),
      'x', (select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, x_link_checked_at) order by first_at desc), '[]'::jsonb) from xs),
      'news', (
        select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, source_count, scored_at)), '[]'::jsonb)
        from (
          select id, title, title_fr, first_at, source_count, scored_at from clusters
          where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
            and first_at > now() - interval '5 days'
          order by first_at desc
          limit 20000
        ) n
      ),
      'sem_fr', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem_fr),
      'fr_new', (
        select coalesce(jsonb_agg(x.id), '[]'::jsonb) from xs x join cluster_embeddings me on me.cluster_id = x.id
        where me.text_kind = 'fr' and me.created_at > coalesce(x.x_link_checked_at, '-infinity')
      )
    )
  );
end;
$$;
revoke execute on function xlink_recent(text) from public, authenticated;
grant execute on function xlink_recent(text) to anon;
