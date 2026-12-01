-- Pulse Vision : pertinence plus fine, sans aucun coût d'IA (2026-12-01, validé par Emmanuel : « oui vas-y »).
--
-- 1. Les gestes du tri rapide deviennent des exemples de goût :
--      « Lire »  (expand, mode quadrant=lire) = une lecture, comme une news ouverte (côté aimé, demi-poids) ;
--      « Passer » (nouveau type d'événement skip) = un léger « moins » (côté rejeté, quart de poids) ;
--      « Moins comme ça » = un vote −1 sans raison, déjà compté comme rejet pour le goût.
-- 2. La note de goût par empreintes de sens (migration 0056) compte désormais dans l'ordre (taste_embed = 'on').
--    Sa fiabilité mesurée le 1/12 : 87 % des paires (aimée, rejetée) bien rangées.
-- 3. Le bonus par thème (migration 0036) passe en automatique (taste_bonus = 'auto') : il s'active tout seul
--    dès 200 gestes sur 90 jours (votes, ouvertures, lectures, gestes du tri).
-- 4. Mesure de prédiction semaine par semaine (taste_weekly) pour Réglages > Apprentissage.

alter table public.interactions drop constraint if exists interactions_kind_check;
alter table public.interactions add constraint interactions_kind_check
  check (kind in ('impression', 'open_source', 'open_long_fr', 'expand', 'date_cle', 'lang_toggle', 'dwell', 'skip'));

update public.app_config set value = 'on' where key = 'taste_embed';
update public.app_config set value = 'auto' where key = 'taste_bonus' and value = 'off';

-- Signal positif implicite : article ou version longue ouverts, lecture de 20 s, « Lire » du tri rapide
create or replace function public._taste_pos_kind(p_kind text, p_mode text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_kind in ('open_source', 'open_long_fr', 'dwell') or (p_kind = 'expand' and p_mode = 'quadrant=lire')
$$;

-- Socle commun (remplace celui de 0056) : un quatrième groupe, les news passées au tri rapide sans autre signal
drop function if exists public._taste_base();
create function public._taste_base()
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

-- Même rapport que 0056, avec le groupe « passées » dans la formule et dans les effectifs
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
  dots as (
    select x.id, x.verdict, x.neg, x.v,
           b.np * coalesce(-(x.v operator(extensions.<#>) b.cp), 0) as sp,
           b.ni * coalesce(-(x.v operator(extensions.<#>) b.ci), 0) as si,
           b.nn * coalesce(-(x.v operator(extensions.<#>) b.cn), 0) as sn,
           b.ns * coalesce(-(x.v operator(extensions.<#>) b.cs), 0) as ss,
           -(x.v operator(extensions.<#>) b.cr) as dr
    from voted x cross join b
  ),
  pairs as (
    select p.id as pid, n.id as nid,
           -(p.v operator(extensions.<#>) n.v) as pn,
           -(p.v operator(extensions.<#>) p.v) as pp,
           -(n.v operator(extensions.<#>) n.v) as nnself,
           p.sp as p_sp, p.si as p_si, p.sn as p_sn, p.ss as p_ss, p.dr as p_dr,
           n.sp as n_sp, n.si as n_si, n.sn as n_sn, n.ss as n_ss, n.dr as n_dr
    from dots p join dots n on p.verdict = 1 and n.neg
  ),
  loo as (
    select q.pid, q.nid,
           case when b.np - 1 >= b.min_pos and (b.np - 1) + (b.nn - 1) >= b.min_votes then
             ((q.p_sp - q.pp) + b.w_imp * q.p_si) / nullif((b.np - 1) + b.w_imp * b.ni, 0)
             - ((q.p_sn - q.pn) + b.w_skip * q.p_ss + b.k_ref * q.p_dr) / ((b.nn - 1) + b.w_skip * b.ns + b.k_ref) end as rp,
           case when b.np - 1 >= b.min_pos and (b.np - 1) + (b.nn - 1) >= b.min_votes then
             ((q.n_sp - q.pn) + b.w_imp * q.n_si) / nullif((b.np - 1) + b.w_imp * b.ni, 0)
             - ((q.n_sn - q.nnself) + b.w_skip * q.n_ss + b.k_ref * q.n_dr) / ((b.nn - 1) + b.w_skip * b.ns + b.k_ref) end as rn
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
    'skipped', (select ns from b),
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

-- Affinité par thème (remplace 0036) : « Lire » du tri et les lectures de 20 s comptent comme ouvertures,
-- « Passer » comme une présentation sans ouverture, « Moins comme ça » sans raison comme un rejet pour le goût
create or replace function public.taste_affinity()
returns table (category text, seen numeric, opened numeric, expected numeric, bonus int)
language sql
stable
security invoker
set search_path = ''
as $$
  with obs as (
    select i.cluster_id, i.kind, i.mode, i.rank, i.category, i.at
    from public.interactions i
    where i.at > now() - interval '90 days'
      and (i.kind in ('impression', 'open_source', 'open_long_fr', 'date_cle', 'dwell', 'skip')
           or (i.kind = 'expand' and i.mode = 'quadrant=lire'))
  ),
  votes as (
    select c.id as cluster_id, c.category, c.verdict, c.verdict_at as at
    from public.clusters c
    where (c.verdict = 1 or (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout')))
      and c.verdict_at > now() - interval '90 days'
  ),
  exposed as (
    select distinct on (cluster_id) cluster_id, rank, category, at
    from (
      select cluster_id, rank, category, at from obs
      union all
      select cluster_id, null, category, at from votes
    ) x
    order by cluster_id, at
  ),
  hits as (
    select cluster_id from obs where kind not in ('impression', 'skip')
    union
    select cluster_id from votes where verdict = 1
  ),
  x as (
    select e.cluster_id, e.category, public._rank_bucket(e.rank) as b,
           power(0.5, extract(epoch from now() - e.at) / (30 * 86400.0)) as wt,
           (h.cluster_id is not null and not exists (select 1 from votes v where v.cluster_id = e.cluster_id and v.verdict = -1)) as hit
    from exposed e left join hits h on h.cluster_id = e.cluster_id
  ),
  base as (
    select b, (coalesce(sum(wt) filter (where hit), 0) + 1) / (sum(wt) + 10) as rate from x group by b
  ),
  per as (
    select x.category, sum(x.wt) as seen, coalesce(sum(x.wt) filter (where x.hit), 0) as opened,
           coalesce(sum(x.wt * base.rate), 0) as expected
    from x join base on base.b = x.b
    where x.category is not null
    group by x.category
  )
  select category, round(seen, 1), round(opened, 1), round(expected, 1),
         coalesce(greatest(-5, least(10, round(8 * log(2, ((opened + 5) / (expected + 5))::numeric)))), 0)::int
  from per
  order by seen desc
$$;

-- Gestes sur 90 jours : votes, ouvertures, lectures, dates clés, cartes dépliées et gestes du tri
create or replace function public.taste_gestures()
returns int
language sql
stable
security invoker
set search_path = ''
as $$
  select ((select count(*) from public.interactions
           where at > now() - interval '90 days' and kind in ('open_source', 'open_long_fr', 'date_cle', 'dwell', 'expand', 'skip'))
        + (select count(*) from public.clusters where verdict is not null and verdict_at > now() - interval '90 days'))::int
$$;

-- Bonus en mode automatique : les lignes de taste_affinity seulement à partir de 200 gestes
create or replace function public.taste_bonus_auto()
returns table (category text, seen numeric, opened numeric, expected numeric, bonus int)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.* from public.taste_affinity() a where public.taste_gestures() >= 200
$$;

-- Mesure de prédiction par semaine (lundi, heure de Dubaï), sur 8 semaines. Pour chaque semaine : les news
-- aimées ou lues (+) et celles rejetées ou passées (−) ; un vote pèse plus qu'un geste, une news aux signaux
-- contraires ne compte pas. On compare la note « Toi » de l'IA, posée avant le geste : part des paires (+, −)
-- où la news + avait la meilleure note (0,5 = hasard, 1 = parfait).
create or replace function public.taste_weekly()
returns table (week date, pos int, neg int, pairs int, toi real)
language sql
stable
security invoker
set search_path = ''
as $$
  with g as (
    select c.id, (date_trunc('week', c.verdict_at at time zone 'Asia/Dubai'))::date as w, 3 * c.verdict as s
    from public.clusters c
    where c.verdict_at > now() - interval '56 days'
      and (c.verdict = 1 or (c.verdict = -1 and (c.verdict_reason is null or c.verdict_reason = 'gout')))
    union all
    select i.cluster_id, (date_trunc('week', i.at at time zone 'Asia/Dubai'))::date, case when i.kind = 'skip' then -1 else 1 end
    from public.interactions i
    where i.at > now() - interval '56 days' and (public._taste_pos_kind(i.kind, i.mode) or i.kind = 'skip')
  ),
  per as (
    select g.w, g.id, sign(sum(g.s)) as s, c.relevance as rel
    from g join public.clusters c on c.id = g.id
    where c.relevance is not null
    group by g.w, g.id, c.relevance
    having sign(sum(g.s)) <> 0
  )
  select w,
         count(*) filter (where s > 0)::int,
         count(*) filter (where s < 0)::int,
         (count(*) filter (where s > 0) * count(*) filter (where s < 0))::int,
         (select round(avg(case when p.rel > n.rel then 1.0 when p.rel = n.rel then 0.5 else 0 end), 2)::real
          from per p join per n on p.w = n.w and p.s > 0 and n.s < 0 where p.w = per.w)
  from per
  group by w
  order by w desc
$$;

revoke execute on function public._taste_pos_kind(text, text) from public, anon, authenticated;
revoke execute on function public._taste_base() from public, anon, authenticated;
revoke execute on function public.taste_scores(bigint[]) from public, anon, authenticated;
revoke execute on function public.taste_embed_report() from public, anon, authenticated;
revoke execute on function public.taste_affinity() from public, anon, authenticated;
revoke execute on function public.taste_gestures() from public, anon, authenticated;
revoke execute on function public.taste_bonus_auto() from public, anon, authenticated;
revoke execute on function public.taste_weekly() from public, anon, authenticated;
grant execute on function public._taste_pos_kind(text, text) to service_role;
grant execute on function public._taste_base() to service_role;
grant execute on function public.taste_scores(bigint[]) to service_role;
grant execute on function public.taste_embed_report() to service_role;
grant execute on function public.taste_affinity() to service_role;
grant execute on function public.taste_gestures() to service_role;
grant execute on function public.taste_bonus_auto() to service_role;
grant execute on function public.taste_weekly() to service_role;
