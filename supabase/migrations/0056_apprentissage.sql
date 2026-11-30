-- Pulse Vision : le site apprend vraiment d'Emmanuel (2026-11-30, validé : « ok met en place ça » ; relu par Codex).
--
-- 1. Nouveau signal de navigation « dwell » : une carte dépliée (ou sa version longue) restée au moins
--    20 secondes à l'écran, en bonne partie visible, page visible. C'est une lecture, pas un simple clic.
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
-- Le côté négatif est toujours mélangé à 3 « news ordinaires » (le centre des 300 news notées les plus
-- récentes) : tant qu'il y a peu de rejets, il reste stable.
-- La différence brute est centrée et réduite sur ces 300 news ordinaires : 0 = news ordinaire,
-- ±1 = 2,5 écarts types ou plus. Rien n'est renvoyé avant 5 votes dont 3 « Plus comme ça ».
-- Toutes les fonctions lisent les mêmes signaux, centres et pondérations (_taste_base) et le même modèle
-- d'empreintes (_taste_model) : la fiabilité affichée mesure exactement la note utilisée.

alter table public.interactions drop constraint if exists interactions_kind_check;
alter table public.interactions add constraint interactions_kind_check
  check (kind in ('impression', 'open_source', 'open_long_fr', 'expand', 'date_cle', 'lang_toggle', 'dwell'));

insert into public.app_config (key, value) values ('taste_embed', 'off') on conflict (key) do nothing;
-- Modèle d'empreintes dont on lit les notes de goût (celui de collector/embed/embed.ts) : deux modèles n'ont
-- pas le même espace de sens. Changer de modèle = changer cette valeur une fois les empreintes recalculées.
insert into public.app_config (key, value) values ('taste_model', 'Xenova/multilingual-e5-small') on conflict (key) do nothing;

-- Les signaux implicites se lisent par type d'événement
create index if not exists interactions_kind_at on public.interactions (kind, at) where kind <> 'impression';

-- Modèle actif : celui réglé dans app_config, sinon le plus fréquent des empreintes des 7 derniers jours
create or replace function public._taste_model()
returns text
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select coalesce(
    (select value from app_config where key = 'taste_model'),
    (select model from cluster_embeddings where created_at > now() - interval '7 days'
     group by model order by count(*) desc limit 1)
  )
$$;

-- Socle commun : effectifs, centres des groupes (les empreintes sont de norme 1 : la ressemblance moyenne
-- à un groupe est le produit scalaire avec son centre) et pondérations
create or replace function public._taste_base()
returns table (
  model text, np int, nn int, ni int,
  cp extensions.vector, cn extensions.vector, ci extensions.vector, cr extensions.vector,
  w_imp float8, k_ref float8, min_pos int, min_votes int
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with m as (select public._taste_model() as model),
  sig as (
    select case when c.verdict = 1 then 1 when c.verdict = -1 then -1 else 0 end as s,
           e.embedding::extensions.vector as v
    from clusters c
    join cluster_embeddings e on e.cluster_id = c.id and e.model = (select model from m)
    where c.verdict = 1
       or (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout'))
       or (c.verdict is null and exists (
             select 1 from interactions i
             where i.cluster_id = c.id and i.kind in ('open_source', 'open_long_fr', 'dwell')
               and i.at > now() - interval '90 days'))
  ),
  ref as (
    select e.embedding::extensions.vector as v
    from cluster_embeddings e
    join clusters c on c.id = e.cluster_id
    where e.model = (select model from m) and not c.x_only and c.verdict is null and c.scored_at is not null
    order by c.first_seen_at desc
    limit 300
  )
  select (select model from m),
         (select count(*) from sig where s = 1)::int,
         (select count(*) from sig where s = -1)::int,
         (select count(*) from sig where s = 0)::int,
         (select extensions.avg(v) from sig where s = 1),
         (select extensions.avg(v) from sig where s = -1),
         (select extensions.avg(v) from sig where s = 0),
         (select extensions.avg(v) from ref),
         0.5::float8, 3::float8, 3, 5
$$;

create or replace function public.taste_scores(p_ids bigint[])
returns table (cluster_id bigint, taste real)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with b as (select * from public._taste_base()),
  ref as (
    select e.embedding::extensions.vector as v
    from cluster_embeddings e
    join clusters c on c.id = e.cluster_id
    where e.model = (select model from b) and not c.x_only and c.verdict is null and c.scored_at is not null
    order by c.first_seen_at desc
    limit 300
  ),
  pts as (
    select e.cluster_id as id, e.embedding::extensions.vector as v, true as target
    from cluster_embeddings e
    where e.cluster_id = any (p_ids) and e.model = (select model from b)
    union all
    select null, v, false from ref
  ),
  raw as (
    -- Ressemblance aux aimées (implicites à demi-poids) moins ressemblance aux rejetées mêlées aux news ordinaires
    select p.id, p.target,
           (b.np * -(p.v operator(extensions.<#>) b.cp)
             + b.w_imp * b.ni * coalesce(-(p.v operator(extensions.<#>) b.ci), 0))
             / nullif(b.np + b.w_imp * b.ni, 0)
           - (b.nn * coalesce(-(p.v operator(extensions.<#>) b.cn), 0)
             + b.k_ref * -(p.v operator(extensions.<#>) b.cr)) / (b.nn + b.k_ref) as r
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
revoke execute on function public._taste_model() from public, anon, authenticated;
revoke execute on function public._taste_base() from public, anon, authenticated;
revoke execute on function public.taste_scores(bigint[]) from public, anon, authenticated;
grant execute on function public._taste_model() to service_role;
grant execute on function public._taste_base() to service_role;
grant execute on function public.taste_scores(bigint[]) to service_role;

-- Pour Réglages > Apprentissage : effectifs, interrupteur, aperçu (5 news récentes sans vote les plus proches
-- et les 5 plus éloignées) et fiabilité par validation croisée. Pour chaque paire (aimée, rejetée pour le goût),
-- on retire les DEUX news des signaux, on note les deux avec exactement la formule de production (mêmes
-- centres, signaux implicites et pondérations), et on compte la part de paires où l'aimée a la meilleure note
-- (0,5 = hasard, 1 = parfait). Une paire dont une note manque (trop peu de votes sans elles) ne compte pas.
create or replace function public.taste_embed_report()
returns jsonb
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with b as (select * from public._taste_base()),
  voted as (
    select c.id, c.verdict, (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout')) as neg,
           e.embedding::extensions.vector as v
    from clusters c
    join cluster_embeddings e on e.cluster_id = c.id and e.model = (select model from b)
    where c.verdict = 1 or (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout'))
  ),
  -- Sommes des produits scalaires avec chaque groupe (n × produit avec le centre)
  dots as (
    select x.id, x.verdict, x.neg, x.v,
           b.np * coalesce(-(x.v operator(extensions.<#>) b.cp), 0) as sp,
           b.ni * coalesce(-(x.v operator(extensions.<#>) b.ci), 0) as si,
           b.nn * coalesce(-(x.v operator(extensions.<#>) b.cn), 0) as sn,
           -(x.v operator(extensions.<#>) b.cr) as dr
    from voted x cross join b
  ),
  pairs as (
    select p.id as pid, n.id as nid,
           -(p.v operator(extensions.<#>) n.v) as pn,
           -(p.v operator(extensions.<#>) p.v) as pp,
           -(n.v operator(extensions.<#>) n.v) as nnself,
           p.sp as p_sp, p.si as p_si, p.sn as p_sn, p.dr as p_dr,
           n.sp as n_sp, n.si as n_si, n.sn as n_sn, n.dr as n_dr
    from dots p join dots n on p.verdict = 1 and n.neg
  ),
  -- Sans la paire : une aimée et une rejetée de moins
  loo as (
    select q.pid, q.nid,
           case when b.np - 1 >= b.min_pos and (b.np - 1) + (b.nn - 1) >= b.min_votes then
             ((q.p_sp - q.pp) + b.w_imp * q.p_si) / nullif((b.np - 1) + b.w_imp * b.ni, 0)
             - ((q.p_sn - q.pn) + b.k_ref * q.p_dr) / ((b.nn - 1) + b.k_ref) end as rp,
           case when b.np - 1 >= b.min_pos and (b.np - 1) + (b.nn - 1) >= b.min_votes then
             ((q.n_sp - q.pn) + b.w_imp * q.n_si) / nullif((b.np - 1) + b.w_imp * b.ni, 0)
             - ((q.n_sn - q.nnself) + b.k_ref * q.n_dr) / ((b.nn - 1) + b.k_ref) end as rn
    from pairs q cross join b
  ),
  valid as (select * from loo where rp is not null and rn is not null),
  recent as (
    select c.id, coalesce(nullif(c.title_fr, ''), c.title) as title, c.first_seen_at
    from clusters c
    where c.first_seen_at > now() - interval '48 hours' and c.verdict is null and not c.x_only
      and c.scored_at is not null and c.source_count > 0
  ),
  scored as (
    select r.id, r.title, r.first_seen_at, t.taste
    from public.taste_scores(array(select id from recent)) t
    join recent r on r.id = t.cluster_id
  )
  select jsonb_build_object(
    'active', coalesce((select value = 'on' from app_config where key = 'taste_embed'), false),
    'model', (select model from b),
    'liked', (select np from b),
    'rejected_taste', (select nn from b),
    'implicit', (select ni from b),
    'rejected_other', (select count(*) from clusters where verdict = -1 and verdict_reason is not null and verdict_reason <> 'gout'),
    'ready', (select np >= min_pos and np + nn >= min_votes from b),
    'pairs', (select count(*) from valid),
    'separation', (select round(avg(case when rp > rn then 1.0 when rp = rn then 0.5 else 0 end), 2) from valid),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'taste', taste) order by taste desc), '[]'::jsonb)
            from (select * from scored order by taste desc, first_seen_at desc limit 5) x),
    'bottom', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'taste', taste) order by taste), '[]'::jsonb)
               from (select * from scored order by taste, first_seen_at desc limit 5) x)
  )
$$;
revoke execute on function public.taste_embed_report() from public, anon, authenticated;
grant execute on function public.taste_embed_report() to service_role;
