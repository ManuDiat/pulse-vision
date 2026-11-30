-- Pulse Vision : le site apprend vraiment d'Emmanuel (2026-11-30, validé : « ok met en place ça »).
--
-- 1. Nouveau signal de navigation « dwell » : une carte dépliée (ou sa version longue) restée au moins
--    20 secondes à l'écran, page visible. C'est une lecture, pas un simple clic.
-- 2. Note de goût par empreintes de sens (cluster_embeddings, migration 0045), gratuite et locale :
--    pour chaque news, sa ressemblance moyenne aux news aimées moins sa ressemblance moyenne aux news
--    rejetées pour le goût, ramenée entre −1 et 1. À l'essai : calculée et affichée dans Réglages,
--    sans effet sur l'ordre tant que app_config.taste_embed ne vaut pas 'on'.
--
-- Signaux retenus :
--   aimées     : verdict 1 (« Plus comme ça »), poids 1 ;
--   implicites : news sans vote ouvertes (article, version longue) ou lues 20 s, poids 1/2 ;
--   rejetées   : verdict −1 avec la raison « Pas mon goût », ou sans raison (le geste « Moins comme ça »
--                dit justement « moins de ce genre ») ; les autres raisons (hors sujet, pub, doublon,
--                pas de nouveauté) ne parlent pas du goût et ne comptent pas.
-- Tant qu'il y a peu de rejets, le côté négatif est tiré vers « une news ordinaire » (les 300 news notées
-- les plus récentes) : 3 news ordinaires fictives s'ajoutent toujours aux rejets.
-- La différence brute est centrée et réduite sur ces 300 news ordinaires : 0 = news ordinaire,
-- ±1 = 2,5 écarts types ou plus. Rien n'est renvoyé avant 5 votes dont 3 « Plus comme ça ».

alter table public.interactions drop constraint if exists interactions_kind_check;
alter table public.interactions add constraint interactions_kind_check
  check (kind in ('impression', 'open_source', 'open_long_fr', 'expand', 'date_cle', 'lang_toggle', 'dwell'));

insert into public.app_config (key, value) values ('taste_embed', 'off') on conflict (key) do nothing;

-- Index d'aide : les signaux implicites se lisent par type d'événement
create index if not exists interactions_kind_at on public.interactions (kind, at) where kind <> 'impression';

create or replace function public.taste_scores(p_ids bigint[])
returns table (cluster_id bigint, taste real)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Même modèle seulement : deux modèles n'ont pas le même espace de sens (celui de l'empreinte la plus récente)
  with m as (
    select e.model from public.cluster_embeddings e
    where e.cluster_id = (select max(e2.cluster_id) from public.cluster_embeddings e2)
  ),
  sig as (
    select c.id,
           case when c.verdict = 1 then 1 when c.verdict = -1 then -1 else 0 end as s,
           e.embedding::extensions.vector as v
    from public.clusters c
    join public.cluster_embeddings e on e.cluster_id = c.id and e.model = (select model from m)
    where c.verdict = 1
       or (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout'))
       or (c.verdict is null and exists (
             select 1 from public.interactions i
             where i.cluster_id = c.id and i.kind in ('open_source', 'open_long_fr', 'dwell')
               and i.at > now() - interval '90 days'))
  ),
  cnt as (
    select count(*) filter (where s = 1) as np, count(*) filter (where s = -1) as nn, count(*) filter (where s = 0) as ni
    from sig
  ),
  ref as (
    select e.embedding::extensions.vector as v
    from public.cluster_embeddings e
    join public.clusters c on c.id = e.cluster_id
    where e.model = (select model from m) and not c.x_only and c.verdict is null and c.scored_at is not null
    order by c.first_seen_at desc
    limit 300
  ),
  -- Les empreintes sont de norme 1 : la ressemblance moyenne à un groupe est le produit scalaire avec
  -- son centre (moyenne des empreintes), un seul calcul par news quel que soit le nombre de votes
  cen as (
    select (select avg(v) from sig where s = 1) as cp,
           (select avg(v) from sig where s = -1) as cn,
           (select avg(v) from sig where s = 0) as ci,
           (select avg(v) from ref) as cr
  ),
  pts as (
    select e.cluster_id as id, e.embedding::extensions.vector as v, true as target
    from public.cluster_embeddings e
    where e.cluster_id = any (p_ids) and e.model = (select model from m)
    union all
    select null, v, false from ref
  ),
  raw as (
    select p.id, p.target,
           (cnt.np * -(p.v operator(extensions.<#>) cen.cp)
             + 0.5 * cnt.ni * coalesce(-(p.v operator(extensions.<#>) cen.ci), 0))
             / nullif(cnt.np + 0.5 * cnt.ni, 0)
           - (cnt.nn * coalesce(-(p.v operator(extensions.<#>) cen.cn), 0)
             + 3 * -(p.v operator(extensions.<#>) cen.cr)) / (cnt.nn + 3) as r
    from pts p cross join cnt cross join cen
    where cnt.np >= 3 and cnt.np + cnt.nn >= 5
  ),
  norm as (
    select avg(r) as mu, nullif(stddev_samp(r), 0) as sd from raw where not target
  )
  select raw.id, round(greatest(-1, least(1, (raw.r - norm.mu) / (2.5 * norm.sd)))::numeric, 3)::real
  from raw cross join norm
  where raw.target and norm.sd is not null
$$;
revoke execute on function public.taste_scores(bigint[]) from public, anon, authenticated;
grant execute on function public.taste_scores(bigint[]) to service_role;

-- Pour Réglages > Apprentissage : nombre de signaux, interrupteur, aperçu (5 news récentes les plus proches
-- et les 5 plus éloignées de ses goûts, sans vote) et séparation mesurée par validation croisée :
-- chaque vote est noté avec les autres votes seulement, puis on compte, sur toutes les paires
-- (aimée, rejetée pour le goût), la part où l'aimée a la meilleure note (0,5 = hasard, 1 = parfait).
create or replace function public.taste_embed_report()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with m as (
    select e.model from public.cluster_embeddings e
    where e.cluster_id = (select max(e2.cluster_id) from public.cluster_embeddings e2)
  ),
  voted as (
    select c.id, c.verdict, c.verdict_reason as r,
           (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout')) as neg,
           e.embedding::extensions.vector as v
    from public.clusters c
    join public.cluster_embeddings e on e.cluster_id = c.id and e.model = (select model from m)
    where c.verdict is not null
  ),
  cnt as (
    select count(*) filter (where verdict = 1) as np, count(*) filter (where neg) as nn from voted
  ),
  ref as (
    select e.embedding::extensions.vector as v
    from public.cluster_embeddings e
    join public.clusters c on c.id = e.cluster_id
    where e.model = (select model from m) and not c.x_only and c.verdict is null and c.scored_at is not null
    order by c.first_seen_at desc
    limit 300
  ),
  cen as (
    select (select avg(v) from voted where verdict = 1) as cp,
           (select avg(v) from voted where neg) as cn,
           (select avg(v) from ref) as cr
  ),
  -- Note brute de chaque vote sans lui-même (la moyenne est linéaire : on retire sa part du centre)
  loo as (
    select x.verdict, x.neg,
           (case when x.verdict = 1
                 then (cnt.np * -(x.v operator(extensions.<#>) cen.cp) - -(x.v operator(extensions.<#>) x.v)) / nullif(cnt.np - 1, 0)
                 else -(x.v operator(extensions.<#>) cen.cp) end)
           - (case when x.neg
                   then (cnt.nn * -(x.v operator(extensions.<#>) cen.cn) - -(x.v operator(extensions.<#>) x.v)
                         + 3 * -(x.v operator(extensions.<#>) cen.cr)) / (cnt.nn - 1 + 3)
                   else (cnt.nn * coalesce(-(x.v operator(extensions.<#>) cen.cn), 0)
                         + 3 * -(x.v operator(extensions.<#>) cen.cr)) / (cnt.nn + 3) end) as r_
    from voted x cross join cnt cross join cen
    where cnt.np >= 2
  ),
  recent as (
    select c.id, coalesce(nullif(c.title_fr, ''), c.title) as title, c.first_seen_at
    from public.clusters c
    where c.first_seen_at > now() - interval '48 hours' and c.verdict is null and not c.x_only
      and c.scored_at is not null and c.source_count > 0
  ),
  scored as (
    select r.id, r.title, r.first_seen_at, t.taste
    from public.taste_scores(array(select id from recent)) t
    join recent r on r.id = t.cluster_id
  )
  select jsonb_build_object(
    'active', coalesce((select value = 'on' from public.app_config where key = 'taste_embed'), false),
    'liked', (select count(*) from public.clusters where verdict = 1),
    'rejected_taste', (select count(*) from public.clusters where verdict = -1 and (verdict_reason is null or verdict_reason = 'gout')),
    'rejected_other', (select count(*) from public.clusters where verdict = -1 and verdict_reason is not null and verdict_reason <> 'gout'),
    'implicit', (select count(distinct i.cluster_id) from public.interactions i
                 join public.clusters c on c.id = i.cluster_id and c.verdict is null
                 where i.kind in ('open_source', 'open_long_fr', 'dwell') and i.at > now() - interval '90 days'),
    'ready', (select np >= 3 and np + nn >= 5 from cnt),
    'pairs', (select count(*) from loo p, loo n where p.verdict = 1 and n.neg),
    'separation', (select round(avg(case when p.r_ > n.r_ then 1.0 when p.r_ = n.r_ then 0.5 else 0 end), 2)
                   from loo p, loo n where p.verdict = 1 and n.neg),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'taste', taste) order by taste desc), '[]'::jsonb)
            from (select * from scored order by taste desc, first_seen_at desc limit 5) x),
    'bottom', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'taste', taste) order by taste), '[]'::jsonb)
               from (select * from scored order by taste, first_seen_at desc limit 5) x)
  )
$$;
revoke execute on function public.taste_embed_report() from public, anon, authenticated;
grant execute on function public.taste_embed_report() to service_role;
