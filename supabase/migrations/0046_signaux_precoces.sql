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

-- Nom d'un émetteur sans texte dans un autre alphabet (règle du site : jamais de texte d'origine non traduit).
-- Site : la partie latine du nom (« 雷锋网 Leiphone » devient « Leiphone »), sinon son domaine. Compte X : son @identifiant.
create or replace function _signal_label(p_name text, p_kind text, p_url text, p_host text, p_id int)
returns text
language sql
immutable
set search_path = public
as $$
  with x as (
    select btrim(regexp_replace(regexp_replace(p_name, '[^\x01-\u024F\u2000-\u206F]+', ' ', 'g'), '\s+', ' ', 'g')) as latin
  )
  select case
    when p_name !~ '[^\x01-\u024F\u2000-\u206F]' then p_name
    when p_kind = 'x' and p_url ~ '^[A-Za-z0-9_]{1,15}$' then 'X · @' || p_url
    when p_kind = 'x' then 'X · compte ' || p_id
    when p_kind <> 'x' and latin ~ '[A-Za-z]{4}' then latin
    else coalesce(nullif(regexp_replace(lower(p_host), '^www\.', ''), ''), 'site ' || p_id)
  end
  from x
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
         -- Nom affiché : le vrai média pour Google News, sinon le nom de la source (jamais dans un autre alphabet)
         min(_signal_label(coalesce(nullif(a.origin_name, ''), s.name), s.kind, s.url, coalesce(nullif(a.origin_host, ''), substring(s.url from '^https?://([^/:?#]+)')), s.id)),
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
  -- Apparitions des rédactions, rangées sous chaque news de leur groupe élargi : la news elle-même et
  -- celles que les liens de sens lui rattachent
  create temporary table if not exists _sig_press (cluster_id bigint, emitter text, label text, t timestamptz) on commit drop;
  truncate _sig_press;
  insert into _sig_press
    select e.cluster_id, e.emitter, e.label, e.t from _sig_ev e where e.is_press
    union all
    select l.a, e.emitter, e.label, e.t from semantic_links l join _sig_ev e on e.cluster_id = l.b and e.is_press
    union all
    select l.b, e.emitter, e.label, e.t from semantic_links l join _sig_ev e on e.cluster_id = l.a and e.is_press;
  analyze _sig_ev;
  analyze _sig_press;

  delete from source_track;
  insert into source_track (emitter, source_id, label, tracked, confirmed, lead_hours)
  select x.emitter, min(x.source_id), min(x.label),
         count(*) filter (where not x.behind and (x.first_pick is not null or x.t < now() - interval '48 hours')),
         count(*) filter (where not x.behind and x.first_pick is not null),
         (percentile_cont(0.5) within group (order by extract(epoch from x.first_pick - x.t) / 3600)
            filter (where not x.behind and x.first_pick is not null))::real
  from (
    -- Pour chaque apparition : une autre rédaction l'avait-elle déjà ? quand arrive la première reprise (72 h) ?
    select e.cluster_id, e.emitter, e.source_id, e.label, e.t,
           coalesce(bool_or(p.t < e.t), false) as behind,
           min(p.t) filter (where p.t >= e.t and p.t <= e.t + interval '72 hours') as first_pick
    from _sig_ev e
    -- Le même média par un deuxième flux (même nom) ne compte pas comme une reprise
    left join _sig_press p on p.cluster_id = e.cluster_id and p.emitter <> e.emitter and p.label <> e.label
    group by e.cluster_id, e.emitter, e.source_id, e.label, e.t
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
  with ev as materialized (select * from _signal_events(4)),
  press as materialized (
    select e.cluster_id, e.emitter, e.label, e.t from ev e where e.is_press
    union all
    select l.a, e.emitter, e.label, e.t from semantic_links l join ev e on e.cluster_id = l.b and e.is_press
    union all
    select l.b, e.emitter, e.label, e.t from semantic_links l join ev e on e.cluster_id = l.a and e.is_press
  ),
  recent as (
    select e.cluster_id, e.emitter, e.label, e.t
    from ev e
    where e.t >= now() - make_interval(hours => least(greatest(p_hours, 1), 72))
  ),
  judged as (
    select r.cluster_id, r.emitter, r.t,
           coalesce(bool_or(p.t < r.t), false) as behind,
           count(distinct p.emitter) filter (where p.t >= r.t)::int as picked
    from recent r
    left join press p on p.cluster_id = r.cluster_id and p.emitter <> r.emitter and p.label <> r.label
    group by r.cluster_id, r.emitter, r.t
  )
  select j.cluster_id, j.emitter, s.source_id, s.label, j.t, s.tracked, s.confirmed, s.lead_hours, j.picked
  from judged j
  join source_track s on s.emitter = j.emitter
  where not j.behind and s.tracked >= p_min_tracked
  order by j.t desc
  limit 500
$$;

-- Réservées à la clé secrète
revoke all on function semantic_links_add(bigint[], real) from public, anon, authenticated;
revoke all on function semantic_links_purge() from public, anon, authenticated;
revoke all on function signal_emitter(text, text, integer, text) from public, anon, authenticated;
revoke all on function _signal_label(text, text, text, text, int) from public, anon, authenticated;
revoke all on function _signal_events(int) from public, anon, authenticated;
revoke all on function source_track_refresh() from public, anon, authenticated;
revoke all on function early_signals(int, int) from public, anon, authenticated;
grant execute on function semantic_links_add(bigint[], real) to service_role;
grant execute on function semantic_links_purge() to service_role;
grant execute on function signal_emitter(text, text, integer, text) to service_role;
grant execute on function _signal_label(text, text, text, text, int) to service_role;
grant execute on function _signal_events(int) to service_role;
grant execute on function source_track_refresh() to service_role;
grant execute on function early_signals(int, int) to service_role;
grant all on semantic_links to service_role;
grant all on source_track to service_role;

-- Premier remplissage des liens pour les empreintes déjà calculées (même seuil que collector/embed/embed.ts),
-- puis premier bilan ; ensuite, le job « embed » s'en charge à chaque collecte
select semantic_links_add(array_agg(cluster_id), 0.94) from cluster_embeddings;
select source_track_refresh();
