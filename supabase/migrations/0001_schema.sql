-- Pulse Vision : schéma de la base.
-- À coller en entier dans Supabase > SQL Editor, puis lancer seed.sql.
-- Le script peut être relancé : il ne supprime aucune donnée.

create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────── Tables ─────────────────────────

create table if not exists categories (
  id serial primary key,
  slug text not null unique,
  name text not null,
  description text,
  position int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists sources (
  id serial primary key,
  name text not null,
  kind text not null check (kind in ('rss','arxiv','hn','reddit','github','hf_models','hf_papers')),
  url text not null,
  config jsonb not null default '{}'::jsonb,
  reliability smallint not null default 3 check (reliability between 1 and 5),
  default_category text references categories(slug) on update cascade on delete set null,
  -- true = source généraliste : on ne garde que les items qui parlent d'IA
  needs_ai_filter boolean not null default false,
  active boolean not null default true,
  -- Requêtes conditionnelles (RSS)
  etag text,
  last_modified text,
  -- Suivi de santé
  last_fetched_at timestamptz,
  last_status text check (last_status in ('ok','not_modified','error')),
  last_item_count int,
  last_error text,
  consecutive_errors int not null default 0,
  created_at timestamptz not null default now(),
  unique (kind, url)
);

-- Un « cluster » = une news, qui regroupe tous les articles qui en parlent.
create table if not exists clusters (
  id bigserial primary key,
  title text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  published_at timestamptz,
  source_count int not null default 0,
  popularity smallint not null default 0,     -- 0..100, calculé par refresh_clusters
  -- Remplis par la tâche de notation IA
  category text references categories(slug) on update cascade on delete set null,
  relevance smallint check (relevance between 0 and 100),
  title_fr text,
  summary_fr text,
  ai_reason text,
  scored_at timestamptz,
  score_attempts smallint not null default 0,
  score_batch uuid,
  score_reserved_at timestamptz,
  -- Retour d'Emmanuel : 1 = intéressant, -1 = pas intéressant
  verdict smallint check (verdict in (-1, 1)),
  verdict_at timestamptz
);
create index if not exists clusters_last_seen_idx on clusters (last_seen_at desc);
create index if not exists clusters_unscored_idx on clusters (first_seen_at) where scored_at is null;
create index if not exists clusters_verdict_idx on clusters (verdict_at desc) where verdict is not null;
create index if not exists clusters_batch_idx on clusters (score_batch) where score_batch is not null;

-- Un article = une URL unique (après normalisation).
create table if not exists articles (
  id bigserial primary key,
  cluster_id bigint not null references clusters(id) on delete cascade,
  url text not null check (url ~* '^https?://'),
  url_norm text not null unique,
  title text not null,
  title_norm text not null,
  fuzzy boolean not null default true,        -- false = jamais regroupé par similarité de titre
  excerpt text,
  author text,
  published_at timestamptz,
  first_seen_at timestamptz not null default now()
);
create index if not exists articles_cluster_idx on articles (cluster_id);
create index if not exists articles_first_seen_idx on articles (first_seen_at desc);

-- Une mention = un article vu par une source donnée, avec ses votes et commentaires.
create table if not exists mentions (
  id bigserial primary key,
  article_id bigint not null references articles(id) on delete cascade,
  source_id int not null references sources(id) on delete cascade,
  points int not null default 0 check (points >= 0),
  comments int not null default 0 check (comments >= 0),
  discussion_url text check (discussion_url is null or discussion_url ~* '^https?://'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (article_id, source_id)
);
create index if not exists mentions_source_idx on mentions (source_id);

create table if not exists runs (
  id bigserial primary key,
  kind text not null,                -- collect | score
  status text not null default 'ok', -- ok | partial | error
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb
);
create index if not exists runs_kind_idx on runs (kind, id desc);

create table if not exists login_attempts (
  id bigserial primary key,
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists login_attempts_ip_idx on login_attempts (ip, at desc);

create table if not exists app_config (
  key text primary key,
  value text not null
);

-- Accès : tout passe par la clé secrète côté serveur. RLS activée sans aucune
-- politique, donc la clé publique ne peut lire ou écrire aucune table.
alter table categories enable row level security;
alter table sources enable row level security;
alter table clusters enable row level security;
alter table articles enable row level security;
alter table mentions enable row level security;
alter table runs enable row level security;
alter table login_attempts enable row level security;
alter table app_config enable row level security;

-- ───────────────────────── Collecte ─────────────────────────

-- Insère un lot d'items d'une source, en une seule transaction.
-- Chaque item : {url, url_norm, title, title_norm, fuzzy, excerpt, author,
--   published_at, points, comments, discussion_url, cluster_id (proposé ou null)}
-- Renvoie {added: [{url_norm, cluster_id}], clusters: [ids touchés]}.
create or replace function ingest_batch(p_source_id int, p_items jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  it jsonb;
  v_article_id bigint;
  v_cluster_id bigint;
  v_new boolean;
  v_category text;
  v_added jsonb := '[]'::jsonb;
  v_touched bigint[] := '{}';
begin
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items doit être un tableau JSON';
  end if;
  select default_category into v_category from sources where id = p_source_id;
  if not found then
    raise exception 'source % inconnue', p_source_id;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_new := false;
    select id, cluster_id into v_article_id, v_cluster_id
      from articles where url_norm = it->>'url_norm';

    if v_article_id is null then
      v_cluster_id := nullif(it->>'cluster_id', '')::bigint;
      if v_cluster_id is not null and not exists (select 1 from clusters where id = v_cluster_id) then
        v_cluster_id := null;
      end if;
      if v_cluster_id is null then
        insert into clusters (title, published_at, category)
        values (left(it->>'title', 500), nullif(it->>'published_at', '')::timestamptz, v_category)
        returning id into v_cluster_id;
      end if;
      insert into articles (cluster_id, url, url_norm, title, title_norm, fuzzy, excerpt, author, published_at)
      values (
        v_cluster_id, it->>'url', it->>'url_norm', left(it->>'title', 500), it->>'title_norm',
        coalesce((it->>'fuzzy')::boolean, true), left(it->>'excerpt', 1000), left(it->>'author', 200),
        nullif(it->>'published_at', '')::timestamptz
      )
      returning id into v_article_id;
      v_new := true;
    end if;

    insert into mentions (article_id, source_id, points, comments, discussion_url)
    values (
      v_article_id, p_source_id,
      greatest(0, coalesce((it->>'points')::int, 0)),
      greatest(0, coalesce((it->>'comments')::int, 0)),
      nullif(it->>'discussion_url', '')
    )
    on conflict (article_id, source_id) do update
      set points = excluded.points,
          comments = excluded.comments,
          discussion_url = coalesce(excluded.discussion_url, mentions.discussion_url),
          last_seen_at = now();

    if v_new then
      v_added := v_added || jsonb_build_object('url_norm', it->>'url_norm', 'cluster_id', v_cluster_id);
    end if;
    v_touched := array_append(v_touched, v_cluster_id);
    v_article_id := null;
  end loop;

  return jsonb_build_object(
    'added', v_added,
    'clusters', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from unnest(v_touched) x)
  );
end;
$$;

-- Recalcule nombre de sources, popularité (0..100) et dates des clusters donnés,
-- et supprime ceux qui n'ont plus aucun article.
-- Une « plateforme » = un flux RSS, ou un type d'agrégateur (Hacker News, GitHub, arXiv…) :
-- deux recherches Hacker News qui voient la même news ne comptent qu'une fois.
-- Engagement : log10 des votes et commentaires, pondéré par plateforme (les étoiles
-- GitHub et les likes Hugging Face sont plus faciles à obtenir qu'un vote HN).
create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           case when s.kind = 'rss' then 'rss:' || s.id else s.kind end as platform,
           max(
             (log(1 + m.points) + 0.6 * log(1 + m.comments))
             * case s.kind when 'github' then 0.5 when 'hf_models' then 0.5 when 'hf_papers' then 0.7 else 1 end
           ) as engagement,
           min(a.published_at) as published,
           max(m.last_seen_at) as seen
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), agg as (
    select cluster_id, count(*) as n, sum(engagement) as engagement,
           min(published) as published, max(seen) as seen
    from per_platform group by cluster_id
  )
  update clusters c set
    source_count = agg.n,
    popularity = least(100, round(8 * agg.n + 10 * agg.engagement))::smallint,
    published_at = agg.published,
    last_seen_at = greatest(c.last_seen_at, agg.seen)
  from agg
  where c.id = agg.cluster_id;

  delete from clusters c
  where c.id = any(p_ids)
    and not exists (select 1 from articles a where a.cluster_id = c.id);
$$;

-- Nettoyage : vieilles news (sauf celles notées 👍), journaux et tentatives de connexion.
create or replace function prune(p_days int default 90)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_clusters int;
  v_runs int;
begin
  if p_days < 7 then
    raise exception 'rétention trop courte : % jours', p_days;
  end if;
  delete from clusters
  where last_seen_at < now() - make_interval(days => p_days)
    and verdict is distinct from 1;
  get diagnostics v_clusters = row_count;

  delete from runs where started_at < now() - interval '30 days';
  get diagnostics v_runs = row_count;

  delete from login_attempts where at < now() - interval '1 day';

  return jsonb_build_object('clusters_deleted', v_clusters, 'runs_deleted', v_runs);
end;
$$;

-- Supprime une source et nettoie ce qui en dépend, en une seule transaction.
create or replace function delete_source(p_id int)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_clusters bigint[];
begin
  select coalesce(array_agg(distinct a.cluster_id), '{}') into v_clusters
  from mentions m join articles a on a.id = m.article_id
  where m.source_id = p_id;

  delete from sources where id = p_id;   -- supprime ses mentions (cascade)
  delete from articles a
  where a.cluster_id = any(v_clusters)
    and not exists (select 1 from mentions m where m.article_id = a.id);
  perform refresh_clusters(v_clusters);
end;
$$;

-- ───────────────────────── Notation IA ─────────────────────────
-- La tâche planifiée Claude n'a PAS la clé secrète : elle utilise la clé publique
-- plus un jeton (SCORER_TOKEN) et ne peut appeler que ces deux fonctions.

create or replace function _check_scorer(p_token text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  select value into v_hash from app_config where key = 'scorer_token_sha256';
  if v_hash is null or p_token is null or length(p_token) < 24
     or encode(extensions.digest(p_token, 'sha256'), 'hex') <> v_hash then
    raise exception 'jeton de notation invalide' using errcode = '28000';
  end if;
end;
$$;

-- Réserve un lot de news à noter et renvoie tout le contexte nécessaire.
create or replace function scoring_pending(p_token text, p_limit int default 60)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_items jsonb;
begin
  perform _check_scorer(p_token);
  p_limit := least(greatest(coalesce(p_limit, 60), 1), 100);

  -- Priorité : popularité + ancienneté (une news ne doit pas attendre indéfiniment)
  update clusters set score_batch = v_batch, score_reserved_at = now(), score_attempts = score_attempts + 1
  where id in (
    select id from clusters
    where scored_at is null
      and score_attempts < 3
      and (score_reserved_at is null or score_reserved_at < now() - interval '2 hours')
    order by popularity + least(50, extract(epoch from now() - first_seen_at) / 3600) desc
    limit p_limit
    for update skip locked
  );

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'title', c.title,
      'popularity', c.popularity,
      'source_count', c.source_count,
      'published_at', c.published_at,
      'suggested_category', c.category,
      'articles', (
        select coalesce(jsonb_agg(x), '[]'::jsonb) from (
          select jsonb_build_object(
            'title', a.title, 'url', a.url, 'excerpt', a.excerpt,
            'sources', (
              select jsonb_agg(jsonb_build_object('name', s.name, 'reliability', s.reliability,
                                                  'points', m.points, 'comments', m.comments))
              from mentions m join sources s on s.id = m.source_id where m.article_id = a.id
            )
          ) as x
          from articles a where a.cluster_id = c.id order by a.id limit 5
        ) t
      )
    ) order by c.popularity desc), '[]'::jsonb)
  into v_items
  from clusters c where c.score_batch = v_batch;

  return jsonb_build_object(
    'batch_id', v_batch,
    'generated_at', now(),
    'backlog', (select count(*) from clusters where scored_at is null and score_attempts < 3),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'description', description) order by position), '[]'::jsonb)
                   from categories where active),
    'taste_examples', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'verdict', case when verdict = 1 then 'intéressant' else 'pas intéressant' end,
        'title', coalesce(title_fr, title), 'category', category)), '[]'::jsonb)
      from (select * from clusters where verdict is not null order by verdict_at desc limit 60) f
    ),
    'items', v_items
  );
end;
$$;

-- Enregistre les résultats d'un lot, après validation stricte de chaque entrée.
create or replace function scoring_apply(p_token text, p_batch uuid, p_results jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r jsonb;
  v_id bigint;
  v_rel numeric;
  v_cat text;
  v_ok int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_rows int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_results) <> 'array' then
    raise exception 'les résultats doivent être un tableau JSON';
  end if;

  for r in select * from jsonb_array_elements(p_results) loop
    begin
      if jsonb_typeof(r) <> 'object' or jsonb_typeof(r->'id') <> 'number' then
        raise exception 'id manquant ou non numérique';
      end if;
      v_id := (r->>'id')::bigint;
      if jsonb_typeof(r->'relevance') <> 'number' then
        raise exception 'relevance doit être un nombre';
      end if;
      v_rel := (r->>'relevance')::numeric;
      if v_rel < 0 or v_rel > 100 then
        raise exception 'relevance hors de 0..100';
      end if;
      if jsonb_typeof(r->'title_fr') <> 'string' or length(trim(r->>'title_fr')) = 0 or length(r->>'title_fr') > 300 then
        raise exception 'title_fr invalide';
      end if;
      if jsonb_typeof(r->'summary_fr') <> 'string' or length(trim(r->>'summary_fr')) = 0 or length(r->>'summary_fr') > 2000 then
        raise exception 'summary_fr invalide';
      end if;
      if r ? 'reason' and jsonb_typeof(r->'reason') not in ('string', 'null') then
        raise exception 'reason invalide';
      end if;
      v_cat := null;
      if jsonb_typeof(r->'category') = 'string' then
        select slug into v_cat from categories where slug = r->>'category' and active;
        if v_cat is null then
          raise exception 'catégorie inconnue : %', r->>'category';
        end if;
      elsif r ? 'category' and jsonb_typeof(r->'category') <> 'null' then
        raise exception 'category invalide';
      end if;

      update clusters set
        relevance = round(v_rel)::smallint,
        category = v_cat,
        title_fr = trim(r->>'title_fr'),
        summary_fr = trim(r->>'summary_fr'),
        ai_reason = left(r->>'reason', 500),
        scored_at = now(),
        score_batch = null,
        score_reserved_at = null
      where id = v_id and score_batch = p_batch and scored_at is null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'id % absent de ce lot ou déjà noté', v_id;
      end if;
      v_ok := v_ok + 1;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
    end;
  end loop;

  insert into runs (kind, status, finished_at, summary)
  values ('score', case when jsonb_array_length(v_rejected) = 0 then 'ok' else 'partial' end, now(),
          jsonb_build_object('batch', p_batch, 'scored', v_ok, 'rejected', v_rejected));

  return jsonb_build_object('scored', v_ok, 'rejected', v_rejected,
    'remaining_in_batch', (select count(*) from clusters where score_batch = p_batch and scored_at is null));
end;
$$;

-- ───────────────────────── Droits ─────────────────────────
-- Supabase donne par défaut le droit d'exécuter les fonctions à la clé publique :
-- on le retire partout, sauf pour les deux fonctions de notation.
revoke execute on function ingest_batch(int, jsonb) from public, anon, authenticated;
revoke execute on function refresh_clusters(bigint[]) from public, anon, authenticated;
revoke execute on function prune(int) from public, anon, authenticated;
revoke execute on function delete_source(int) from public, anon, authenticated;
revoke execute on function _check_scorer(text) from public, anon, authenticated;
revoke execute on function scoring_pending(text, int) from public, authenticated;
revoke execute on function scoring_apply(text, uuid, jsonb) from public, authenticated;
grant execute on function scoring_pending(text, int) to anon;
grant execute on function scoring_apply(text, uuid, jsonb) to anon;

-- Les nouveaux projets Supabase ne donnent plus forcément les droits par défaut :
-- on les accorde explicitement à la clé secrète (service_role), et à elle seule.
grant usage on schema public to service_role, anon;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function ingest_batch(int, jsonb) to service_role;
grant execute on function refresh_clusters(bigint[]) to service_role;
grant execute on function prune(int) to service_role;
grant execute on function delete_source(int) to service_role;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
