-- Suite de 0084 : _taste_base relisait encore en entier clusters et cluster_embeddings (~17 000 pages) pour trouver les
-- quelques dizaines de news aimées, rejetées, lues ou passées. Rapide quand ces pages sont en mémoire (0,1 s), mais
-- encore 7 s mesurées quand elles n'y sont pas. Mêmes règles et mêmes groupes, lus par les index. Droits inchangés.

create or replace function public._taste_base()
returns table (
  model text, np int, nn int, ni int, ns int,
  cp extensions.vector, cn extensions.vector, ci extensions.vector, cs extensions.vector, cr extensions.vector,
  w_imp float8, w_skip float8, k_ref float8, min_pos int, min_votes int
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with m as (select public._taste_model() as model),
  recent as (
    select i.cluster_id, bool_or(public._taste_pos_kind(i.kind, i.mode)) as pos, bool_or(i.kind = 'skip') as skip
    from interactions i
    where i.at > now() - interval '90 days' and (public._taste_pos_kind(i.kind, i.mode) or i.kind = 'skip')
    group by i.cluster_id
  ),
  -- Les news qui portent un signal d'abord (ids seuls, par les index), leur empreinte ensuite : quelques dizaines de
  -- lignes au lieu des deux tables entières
  sig_ids as materialized (
    select c.id, case when c.verdict = 1 then 1 else -1 end as s
    from clusters c
    where c.verdict is not null
      and (c.verdict = 1 or (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout')))
    union all
    select c.id, case when r.pos then 0 else 2 end
    from recent r
    join clusters c on c.id = r.cluster_id
    where c.verdict is null and (r.pos or r.skip)
  ),
  sig as (
    select x.s, e.embedding::extensions.vector as v
    from sig_ids x
    join cluster_embeddings e on e.cluster_id = x.id and e.model = (select model from m)
  ),
  -- Les 300 news de référence d'abord (ids seuls), leur empreinte ensuite
  pick as materialized (
    select c.id
    from clusters c
    join cluster_embeddings e on e.cluster_id = c.id and e.model = (select model from m)
    where not c.x_only and c.verdict is null and c.scored_at is not null
    order by c.first_seen_at desc
    limit 300
  ),
  ref as (
    select e.embedding::extensions.vector as v
    from pick join cluster_embeddings e on e.cluster_id = pick.id and e.model = (select model from m)
  )
  select (select model from m),
         (select count(*) from sig where s = 1)::int,
         (select count(*) from sig where s = -1)::int,
         (select count(*) from sig where s = 0)::int,
         (select count(*) from sig where s = 2)::int,
         (select extensions.avg(v) from sig where s = 1),
         (select extensions.avg(v) from sig where s = -1),
         (select extensions.avg(v) from sig where s = 0),
         (select extensions.avg(v) from sig where s = 2),
         (select extensions.avg(v) from ref),
         0.5::float8, 0.25::float8, 3::float8, 3, 5
$$;
