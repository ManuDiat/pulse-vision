-- Pulse Vision : apprendre les goûts d'Emmanuel de sa navigation (2026-11-28, étapes 1 et 2 du plan validé).
--
-- Étape 1 : le site journalise les cartes réellement vues (avec leur place) et ce qu'Emmanuel en fait :
--   article ouvert, version longue en français ouverte, dépliage, date clé, bascule de langue.
-- Étape 2 : affinité par thème, sans IA : parmi les news vues d'un thème, combien il en a ouvert,
--   comparé à ce qu'il ouvre d'habitude à la même place dans la page. Le bonus (±10 points au plus sur
--   « Toi ») reste à l'essai tant que app_config.taste_bonus ne vaut pas 'on'.
--
-- Principes (avis Codex) : une news vue sans clic ne veut pas dire « pas pour moi », elle compte seulement
-- dans le dénominateur ; une news ouverte de plusieurs façons compte une fois ; les dépliages et la bascule
-- de langue sont gardés pour le diagnostic mais ne disent rien des goûts ; seuls les votes restent négatifs.

-- Pas de clé étrangère vers clusters : une fusion de news supprime l'une des deux, et l'historique doit
-- survivre (le thème est recopié au moment de l'événement).
create table if not exists public.interactions (
  id uuid primary key,
  cluster_id bigint not null,
  kind text not null check (kind in ('impression', 'open_source', 'open_long_fr', 'expand', 'date_cle', 'lang_toggle')),
  at timestamptz not null default now(),
  session text not null check (session ~ '^[a-z0-9]{8,40}$'),
  page text not null check (page ~ '^[a-z0-9/_-]{1,60}$'),
  rank int check (rank between 0 and 5000),
  mode text check (length(mode) <= 80),
  category text
);
-- Une carte vue compte une fois par visite, page et présentation (tri, période, thème…)
create unique index if not exists interactions_impression_once
  on public.interactions (session, page, coalesce(mode, ''), cluster_id) where kind = 'impression';
create index if not exists interactions_cluster on public.interactions (cluster_id);
create index if not exists interactions_at on public.interactions (at);
alter table public.interactions enable row level security;
revoke all on public.interactions from public, anon, authenticated;
grant select, insert, delete on public.interactions to service_role;

insert into public.app_config (key, value) values ('taste_bonus', 'off') on conflict (key) do nothing;

-- Enregistre un lot d'événements envoyés par le site (200 au plus). Les doublons sont ignorés.
create or replace function public.interactions_log(p_events jsonb)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n int;
begin
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 200 then
    raise exception 'lot invalide';
  end if;
  insert into public.interactions (id, cluster_id, kind, at, session, page, rank, mode, category)
  select e.id, e.cluster_id, e.kind, now(), e.session, e.page, e.rank, left(e.mode, 80), c.category
  from jsonb_to_recordset(p_events) as e(id uuid, cluster_id bigint, kind text, session text, page text, rank int, mode text)
  join public.clusters c on c.id = e.cluster_id
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.interactions_log(jsonb) from public, anon, authenticated;
grant execute on function public.interactions_log(jsonb) to service_role;

-- Tranche de place dans la page : 1 à 3, 4 à 10, 11 à 30, au-delà, et à part la place inconnue (votes)
create or replace function public._rank_bucket(p_rank int)
returns int
language sql
immutable
set search_path = ''
as $$
  select case when p_rank is null then 5 when p_rank < 3 then 1 when p_rank < 10 then 2 when p_rank < 30 then 3 else 4 end
$$;

-- Affinité par thème sur 90 jours, observations pondérées par une demi-vie de 30 jours.
--   vues      : news distinctes vues (ou votées) dans le thème
--   ouvertes  : parmi elles, celles qu'il a ouvertes, lues en version longue, mises en date clé ou jugées « Intéressant »
--   attendues : ce qu'il aurait ouvert s'il se comportait comme d'habitude à ces places-là
--   bonus     : 8 × log2((ouvertes + 5) / (attendues + 5)), borné entre −5 et +10 (un thème peu ouvert n'est pas
--               un thème rejeté : le malus reste léger) ; le +5 le garde près de zéro tant
--               qu'il y a peu de données, puis il grandit avec elles (pas de seuil brutal)
create or replace function public.taste_affinity()
returns table (category text, seen numeric, opened numeric, expected numeric, bonus int)
language sql
stable
security invoker
set search_path = ''
as $$
  with obs as (
    -- Une présentation : la carte vue, ou une ouverture faite avant la seconde de vue (elle prouve l'exposition)
    select i.cluster_id, i.kind, i.rank, i.category, i.at
    from public.interactions i
    where i.at > now() - interval '90 days'
      and i.kind in ('impression', 'open_source', 'open_long_fr', 'date_cle')
  ),
  votes as (
    select c.id as cluster_id, c.category, c.verdict, c.verdict_at as at
    from public.clusters c
    where (c.verdict = 1 or (c.verdict = -1 and c.verdict_reason = 'gout')) and c.verdict_at > now() - interval '90 days'
  ),
  -- Par news, la première présentation : rang, thème et date viennent de la même observation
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
    select cluster_id from obs where kind <> 'impression'
    union
    select cluster_id from votes where verdict = 1
  ),
  x as (
    select e.cluster_id, e.category, public._rank_bucket(e.rank) as b,
           power(0.5, extract(epoch from now() - e.at) / (30 * 86400.0)) as wt,
           (h.cluster_id is not null and not exists (select 1 from votes v where v.cluster_id = e.cluster_id and v.verdict = -1)) as hit
    from exposed e left join hits h on h.cluster_id = e.cluster_id
  ),
  -- Taux habituel par place, lissé vers 10 % tant qu'il y a peu de vues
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
revoke execute on function public.taste_affinity() from public, anon, authenticated;
grant execute on function public.taste_affinity() to service_role;

-- Suivi sur 14 jours, par jour (heure de Dubaï). Une visite = une session sur une page dans une présentation
-- (tri, période…). « En tête » : une ouverture d'une news montrée parmi les 10 premières de cette visite,
-- avant l'ouverture. top10_visits / visits est l'indicateur à surveiller.
create or replace function public.taste_stats()
returns table (day date, visits int, seen int, opened int, top10_visits int)
language sql
stable
security invoker
set search_path = ''
as $$
  with i as (
    select *, (at at time zone 'Asia/Dubai')::date as d, coalesce(mode, '') as m
    from public.interactions where at > now() - interval '14 days'
  ),
  v as (
    select a.d, a.session, a.page, a.m,
           bool_or(a.kind in ('open_source', 'open_long_fr', 'date_cle') and (
             a.rank < 10 or exists (
               select 1 from i i2 where i2.session = a.session and i2.page = a.page and i2.m = a.m
                 and i2.cluster_id = a.cluster_id and i2.kind = 'impression' and i2.rank < 10 and i2.at <= a.at))) as top_hit
    from i a group by a.d, a.session, a.page, a.m
  )
  select i.d,
         (select count(*) from v where v.d = i.d)::int,
         count(distinct i.cluster_id) filter (where i.kind = 'impression')::int,
         count(distinct i.cluster_id) filter (where i.kind in ('open_source', 'open_long_fr', 'date_cle'))::int,
         (select count(*) from v where v.d = i.d and v.top_hit)::int
  from i group by i.d order by i.d desc
$$;
revoke execute on function public.taste_stats() from public, anon, authenticated;
grant execute on function public.taste_stats() to service_role;

-- Pour le suivi par la tâche planifiée (clé publique + SCORER_TOKEN, jamais service_role) : stats et affinités.
create or replace function public.taste_report(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform _check_scorer(p_token);
  return jsonb_build_object(
    'bonus_active', (select value = 'on' from app_config where key = 'taste_bonus'),
    'days', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.taste_stats() s),
    'affinity', (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from public.taste_affinity() a),
    'kinds', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb)
              from (select kind, count(*) n from interactions where at > now() - interval '7 days' group by kind) k)
  );
end;
$$;
revoke execute on function public.taste_report(text) from public, authenticated;
grant execute on function public.taste_report(text) to anon;
