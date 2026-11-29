-- Pulse Vision : idée 18, signaux précoces (validée par Emmanuel le 2026-11-29, maquette 18).
-- Aucun appel IA : tout se calcule dans la base, à chaque passage du job « embed » de la collecte.
-- 1. Liens de sens : deux news de groupes différents mais très proches par leur empreinte (socle 13, 0045),
--    publiées à moins de 72 h d'écart. Ils relient un post X ou un article isolé aux reprises qui arrivent
--    plus tard dans un autre groupe, même dans une autre langue.
-- 2. Bilan de chaque émetteur (un compte X, un site) sur 30 jours : sur les news où il était en avance sur
--    toutes les rédactions, la part reprise ensuite par au moins une autre rédaction en 72 h, et l'avance médiane.
-- 3. Signaux du moment : les news récentes où un émetteur a parlé avant toutes les rédactions, avec son bilan.

-- 1. Liens de sens (a < b)
create table if not exists semantic_links (
  a bigint not null references clusters (id) on delete cascade,
  b bigint not null references clusters (id) on delete cascade,
  similarity real not null,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index if not exists semantic_links_b on semantic_links (b);
alter table semantic_links enable row level security;
revoke all on semantic_links from anon, authenticated;

-- Ajoute les liens des news données vers leurs plus proches voisines (même modèle, seuil p_min, 72 h d'écart au plus)
create or replace function semantic_links_add(p_ids bigint[], p_min real)
returns int
language plpgsql
set search_path = public, extensions
as $$
declare
  n int;
begin
  insert into semantic_links (a, b, similarity)
  select least(q.id, s.cluster_id), greatest(q.id, s.cluster_id), max(s.similarity)
  from unnest(p_ids) as q(id)
  cross join lateral similar_clusters(q.id, 10) s
  join clusters c1 on c1.id = q.id
  join clusters c2 on c2.id = s.cluster_id
  where s.similarity >= p_min
    and abs(extract(epoch from (coalesce(c1.first_at, c1.first_seen_at) - coalesce(c2.first_at, c2.first_seen_at)))) <= 72 * 3600
  group by 1, 2
  on conflict (a, b) do update set similarity = excluded.similarity;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Les liens suivent la durée de vie des empreintes (30 jours)
create or replace function semantic_links_purge()
returns int
language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  delete from semantic_links l
  where not exists (select 1 from cluster_embeddings e where e.cluster_id = l.a)
     or not exists (select 1 from cluster_embeddings e where e.cluster_id = l.b);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Émetteur d'une mention : un compte X par compte, sinon le média (celui d'origine pour Google News)
create or replace function signal_emitter(p_kind text, p_url text, p_id integer, p_origin_host text)
returns text
language sql
immutable
set search_path = public
as $$
  select case when p_kind = 'x' then 'x:' || p_id else mention_publisher(p_kind, p_url, p_id, p_origin_host) end
$$;

-- Apparitions : une ligne par (news, émetteur) avec sa première heure. L'heure de publication sert si elle est
-- plausible (au plus 72 h avant le repérage) ; sinon l'heure de repérage. Seuls les émetteurs « rédaction »
-- (site: ou rss:) comptent comme reprise.
create or replace function _signal_events(p_days int)
returns table (cluster_id bigint, emitter text, source_id int, label text, is_press boolean, t timestamptz)
language sql
stable
set search_path = public
as $$
  select a.cluster_id,
         signal_emitter(s.kind, s.url, s.id, a.origin_host),
         min(s.id),
         -- Nom affiché : le vrai média pour Google News, sinon le nom de la source
         min(coalesce(nullif(a.origin_name, ''), s.name)),
         bool_or(s.kind = 'rss'),
         min(case when a.published_at between a.first_seen_at - interval '72 hours' and a.first_seen_at + interval '1 hour'
                  then a.published_at else a.first_seen_at end)
  from mentions m
  join articles a on a.id = m.article_id
  join sources s on s.id = m.source_id
  where a.first_seen_at >= now() - make_interval(days => p_days)
    and a.cluster_id is not null
  group by 1, 2
$$;

-- 2. Bilan des émetteurs
create table if not exists source_track (
  emitter text primary key,
  source_id int references sources (id) on delete set null,
  label text not null,
  -- News où il était en avance sur toutes les rédactions, assez anciennes pour être jugées (48 h) ou déjà reprises
  tracked int not null,
  -- Parmi elles, reprises ensuite par au moins une autre rédaction en 72 h
  confirmed int not null,
  -- Avance médiane sur la première reprise, en heures (news reprises seulement)
  lead_hours real,
  updated_at timestamptz not null default now()
);
alter table source_track enable row level security;
revoke all on source_track from anon, authenticated;

create or replace function source_track_refresh()
returns int
language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  create temporary table if not exists _sig_ev (cluster_id bigint, emitter text, source_id int, label text, is_press boolean, t timestamptz) on commit drop;
  truncate _sig_ev;
  insert into _sig_ev select * from _signal_events(30);
  create index on _sig_ev (cluster_id);
  analyze _sig_ev;
  -- Groupe élargi : la news et celles que les liens de sens lui rattachent
  create temporary table if not exists _sig_grp (cluster_id bigint, other bigint) on commit drop;
  truncate _sig_grp;
  insert into _sig_grp
    select distinct e.cluster_id, e.cluster_id from _sig_ev e
    union select l.a, l.b from semantic_links l
    union select l.b, l.a from semantic_links l;
  create index on _sig_grp (cluster_id);
  analyze _sig_grp;

  delete from source_track;
  insert into source_track (emitter, source_id, label, tracked, confirmed, lead_hours)
  select x.emitter, min(x.source_id), min(x.label),
         count(*) filter (where x.ahead and (x.picked or x.t < now() - interval '48 hours')),
         count(*) filter (where x.ahead and x.picked),
         (percentile_cont(0.5) within group (order by extract(epoch from x.first_pick - x.t) / 3600)
            filter (where x.ahead and x.picked))::real
  from (
    select e.emitter, e.source_id, e.label, e.t,
           not exists (select 1 from _sig_grp g join _sig_ev r on r.cluster_id = g.other
                       where g.cluster_id = e.cluster_id and r.is_press and r.emitter <> e.emitter and r.t < e.t) as ahead,
           p.first_pick is not null as picked,
           p.first_pick
    from _sig_ev e
    left join lateral (
      select min(r.t) as first_pick
      from _sig_grp g join _sig_ev r on r.cluster_id = g.other
      where g.cluster_id = e.cluster_id and r.is_press and r.emitter <> e.emitter
        and r.t >= e.t and r.t <= e.t + interval '72 hours'
    ) p on true
  ) x
  group by x.emitter;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 3. Signaux du moment : news apparues depuis p_hours où un émetteur au bilan connu a parlé avant toutes les
-- rédactions. picked = rédactions qui ont repris depuis (news et liens de sens). Le site choisit quoi montrer.
create or replace function early_signals(p_hours int default 24, p_min_tracked int default 5)
returns table (cluster_id bigint, emitter text, source_id int, label text, t timestamptz, tracked int, confirmed int, lead_hours real, picked int)
language sql
stable
set search_path = public
as $$
  with ev as (select * from _signal_events(4)),
  grp as (
    select distinct e.cluster_id, e.cluster_id as other from ev e
    union select l.a, l.b from semantic_links l
    union select l.b, l.a from semantic_links l
  )
  select e.cluster_id, e.emitter, s.source_id, s.label, e.t, s.tracked, s.confirmed, s.lead_hours,
         (select count(distinct r.emitter)::int from grp g join ev r on r.cluster_id = g.other
          where g.cluster_id = e.cluster_id and r.is_press and r.emitter <> e.emitter and r.t >= e.t)
  from ev e
  join source_track s on s.emitter = e.emitter
  where e.t >= now() - make_interval(hours => least(greatest(p_hours, 1), 72))
    and s.tracked >= p_min_tracked
    and not exists (select 1 from grp g join ev r on r.cluster_id = g.other
                    where g.cluster_id = e.cluster_id and r.is_press and r.emitter <> e.emitter and r.t < e.t)
  order by e.t desc
  limit 500
$$;

-- Réservées à la clé secrète
revoke all on function semantic_links_add(bigint[], real) from public, anon, authenticated;
revoke all on function semantic_links_purge() from public, anon, authenticated;
revoke all on function signal_emitter(text, text, integer, text) from public, anon, authenticated;
revoke all on function _signal_events(int) from public, anon, authenticated;
revoke all on function source_track_refresh() from public, anon, authenticated;
revoke all on function early_signals(int, int) from public, anon, authenticated;
grant execute on function semantic_links_add(bigint[], real) to service_role;
grant execute on function semantic_links_purge() to service_role;
grant execute on function signal_emitter(text, text, integer, text) to service_role;
grant execute on function _signal_events(int) to service_role;
grant execute on function source_track_refresh() to service_role;
grant execute on function early_signals(int, int) to service_role;
grant all on semantic_links to service_role;
grant all on source_track to service_role;
