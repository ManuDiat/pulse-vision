-- Rattachement des posts X : même avec 0071, xlink_recent restait près des 3 s du rôle anon (voisines HNSW de
-- ~440 posts + ~4 000 news dans une seule requête) et dépassait parfois. Les voisines françaises sortent donc
-- de xlink_recent et se demandent par lots de 100 posts au plus (xlink_sem_fr, ≈ 0,1 s par lot) ; xlink.ts
-- assemble. xlink_recent revient au coût d'avant 0068.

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

create or replace function xlink_sem_fr(p_token text, p_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform _check_scorer(p_token);
  if coalesce(array_length(p_ids, 1), 0) > 200 then
    raise exception 'au plus 200 posts par appel';
  end if;
  return (
    with xs as (
      select id, first_at from clusters where id = any(p_ids) and x_only
    ),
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
    select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem_fr
  );
end;
$$;
revoke execute on function xlink_sem_fr(text, bigint[]) from public, authenticated;
grant execute on function xlink_sem_fr(text, bigint[]) to anon;
