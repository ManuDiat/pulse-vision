-- Vitesse du site : le nombre de rédactions indépendantes (ampleur) est enregistré dans clusters.editors
-- au moment de la collecte, au lieu d'être recalculé par la vue cluster_editors à chaque visite.
-- Même calcul que la vue (0034). La vue reste en place : le site s'en sert encore en secours
-- pour une news dont la colonne est vide (null).

alter table clusters add column if not exists editors smallint;

create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           case when s.kind = 'x' then 'x:' || s.id else mention_publisher(s.kind, s.url, s.id, a.origin_host) end as platform,
           -- Dépôts (arXiv, Hugging Face, GitHub) : une seule origine pour la reprise
           bool_or(s.kind in ('arxiv', 'hf_papers', 'hf_models', 'github')) as is_depot,
           max(case when s.kind = 'hn' then greatest(coalesce(m.points, 0), 0) else 0 end) as hn_points,
           max(case when s.kind = 'reddit' then greatest(coalesce(m.points, 0), 0) else 0 end) as rd_points,
           min(a.published_at) as published,
           max(least(now(), coalesce(a.published_at, a.first_seen_at))) as latest,
           max(m.last_seen_at) as seen,
           bool_and(s.kind in ('hn', 'reddit', 'x')) as discussion_only,
           max(s.reliability) filter (where s.kind not in ('hn', 'reddit', 'x')) as press_rel
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), xr as (
    select a.cluster_id, sum(xp.reposts) as reposts
    from articles a join x_posts xp on xp.article_id = a.id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id
  ), agg as (
    select p.cluster_id, count(*) as n,
           count(distinct case when not p.discussion_only then (case when p.is_depot then 'depot' else p.platform end) end) as editors,
           sum(p.hn_points) as hn, sum(p.rd_points) as rd,
           min(p.published) as published, max(p.latest) as latest, max(p.seen) as seen,
           max(p.press_rel) as press_rel
    from per_platform p group by p.cluster_id
  ), score as (
    select agg.*,
           greatest(agg.editors - 1, 0) as e,
           coalesce(xr.reposts, 0) / 50.0 + agg.hn / 100.0 + agg.rd / 100.0 as q
    from agg left join xr on xr.cluster_id = agg.cluster_id
  ), ed as (
    -- Rédactions indépendantes : exactement le calcul de la vue cluster_editors
    select a.cluster_id,
           count(distinct case when s.kind in ('arxiv', 'hf_papers', 'hf_models', 'github') then 'depot'
                               else mention_publisher(s.kind, s.url, s.id, a.origin_host) end)::int as editors
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids) and s.kind not in ('hn', 'reddit', 'x')
    group by a.cluster_id
  )
  update clusters c set
    source_count = score.n,
    pickups = least(score.e, 32767)::smallint,
    press_reliability = score.press_rel,
    popularity = least(100, round(75.0 * score.e / (score.e + 2) + 25.0 * score.q / (1 + score.q)))::smallint,
    published_at = score.published,
    latest_at = coalesce(score.latest, c.first_seen_at),
    last_seen_at = greatest(c.last_seen_at, score.seen),
    editors = least(coalesce(ed.editors, 0), 32767)::smallint
  from score left join ed on ed.cluster_id = score.cluster_id
  where c.id = score.cluster_id;

  delete from clusters c
  where c.id = any(p_ids)
    and not exists (select 1 from articles a where a.cluster_id = c.id);
$$;
revoke execute on function refresh_clusters(bigint[]) from public, anon, authenticated;
grant execute on function refresh_clusters(bigint[]) to service_role;

-- Remplissage des news déjà là (une seule fois, sans toucher aux autres colonnes)
update clusters c set editors = least(coalesce(e.editors, 0), 32767)::smallint
from clusters k left join cluster_editors e on e.cluster_id = k.id
where c.id = k.id;

-- Chrono des pages (page Statut) : temps de chargement mesuré dans le navigateur d'Emmanuel, sans IA.
-- kind : « load » = ouverture complète de la page (premier affichage du site), « nav » = passage d'une page
-- à l'autre (du clic à l'affichage du contenu). Gardé 14 jours (nettoyé par le site lui-même).
create table if not exists public.page_timings (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  path text not null check (length(path) <= 80),
  detail text check (length(detail) <= 60),
  kind text not null check (kind in ('load', 'nav')),
  ms integer not null check (ms between 0 and 600000)
);
create index if not exists page_timings_at_idx on public.page_timings (at);
alter table public.page_timings enable row level security;
revoke all on public.page_timings from anon, authenticated;
grant select, insert, delete on public.page_timings to service_role;
