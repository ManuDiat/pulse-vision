-- Briefing et Fil lents (31/12) : taste_scores dépassait le délai de 8 s (12 appels sur 12 en échec en une nuit). Le site
-- continuait sans la note de goût, après ~9 s d'attente. Cause : les deux fonctions convertissaient les ~26 000
-- empreintes notées pour n'en garder que 300, et aucune recherche par first_seen_at n'avait d'index.
-- Mêmes règles, mêmes 300 news de référence (les ex æquo de first_seen_at restent départagés librement, comme avant).
-- L'index sert aussi à la lecture des sujets du menu (src/lib/menu-live.ts, 72 h). Droits inchangés (create or replace).

set local lock_timeout = '5s';

create index if not exists clusters_first_seen_idx on public.clusters (first_seen_at desc);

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
  sig as (
    select case when c.verdict = 1 then 1 when c.verdict = -1 then -1 when r.pos then 0 else 2 end as s,
           e.embedding::extensions.vector as v
    from clusters c
    join cluster_embeddings e on e.cluster_id = c.id and e.model = (select model from m)
    left join recent r on r.cluster_id = c.id
    where c.verdict = 1
       or (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout'))
       or (c.verdict is null and (r.pos or r.skip))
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

create or replace function public.taste_scores(p_ids bigint[])
returns table (cluster_id bigint, taste real)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with b as (select * from public._taste_base()),
  -- Les 300 news de référence d'abord (ids seuls), leur empreinte ensuite
  pick as materialized (
    select c.id
    from clusters c
    join cluster_embeddings e on e.cluster_id = c.id and e.model = (select model from b)
    where not c.x_only and c.verdict is null and c.scored_at is not null
    order by c.first_seen_at desc
    limit 300
  ),
  ref as (
    select e.embedding::extensions.vector as v
    from pick join cluster_embeddings e on e.cluster_id = pick.id and e.model = (select model from b)
  ),
  pts as (
    select e.cluster_id as id, e.embedding::extensions.vector as v, true as target
    from cluster_embeddings e
    where e.cluster_id = any (p_ids) and e.model = (select model from b)
    union all
    select null, v, false from ref
  ),
  raw as (
    -- Aimées (lectures à demi-poids) moins rejetées (news passées à quart de poids) mêlées aux news ordinaires
    select p.id, p.target,
           (b.np * -(p.v operator(extensions.<#>) b.cp)
             + b.w_imp * b.ni * coalesce(-(p.v operator(extensions.<#>) b.ci), 0))
             / nullif(b.np + b.w_imp * b.ni, 0)
           - (b.nn * coalesce(-(p.v operator(extensions.<#>) b.cn), 0)
             + b.w_skip * b.ns * coalesce(-(p.v operator(extensions.<#>) b.cs), 0)
             + b.k_ref * -(p.v operator(extensions.<#>) b.cr)) / (b.nn + b.w_skip * b.ns + b.k_ref) as r
    from pts p cross join b
    where b.np >= b.min_pos and b.np + b.nn >= b.min_votes
  ),
  norm as (
    select avg(r) as mu, nullif(stddev_samp(r), 0) as sd from raw where not target
  )
  select raw.id, round(greatest(-1, least(1, (raw.r - norm.mu) / (2.5 * norm.sd)))::numeric, 3)::real
  from raw cross join norm
  where raw.target and raw.r is not null and norm.sd is not null
$$;
