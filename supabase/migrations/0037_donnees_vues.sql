-- Pulse Vision : données gratuites des vues (groupe B, 2026-11-29). Aucune ne passe par l'IA de notation.
--  - publishers : pays et propriétaire de chaque rédaction (clé = mention_publisher), remplie une fois (0038)
--  - sources.official : blog d'un labo, compte X d'une entreprise (source qui fait foi)
--  - articles.link_hosts : sites cités dans le texte de l'article (noms de site seulement, pas les adresses)
--  - articles.authors : auteurs des papiers Hugging Face
--  - source_days : ce que chaque flux publie face à ce qui entre, par jour (trous de collecte)
--  - rank_snapshots / cluster_first_rank : photo du top 50 à chaque collecte, rang à la première apparition
--  - revisions : anciennes versions des titres et résumés (IA et rédactions)
--  - x_posts.text / conversation_id, x_post_snapshots (relevés à âge fixe), x_thread_parts (suites de fil
--    déjà présentes dans ce que la collecte lit : aucune requête de plus vers X)
-- Tout est lu et écrit côté serveur (clé secrète) : RLS activée sans politique, comme le reste de la base.

-- ───────────── Rédactions : pays et propriétaire ─────────────
create table if not exists publishers (
  key text primary key check (key ~ '^(site|rss):'),
  name text,
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  owner text check (owner is null or length(owner) <= 120),
  updated_at timestamptz not null default now()
);
alter table publishers enable row level security;
revoke all on publishers from public, anon, authenticated;

-- ───────────── Source qui fait foi ─────────────
alter table sources add column if not exists official boolean not null default false;

-- ───────────── Articles : sites cités, auteurs ─────────────
alter table articles add column if not exists link_hosts text[];
alter table articles add column if not exists authors text[];

-- ───────────── Trous de collecte : un compteur par flux et par jour ─────────────
create table if not exists source_days (
  source_id int not null references sources(id) on delete cascade,
  day date not null,
  passes int not null default 0,
  not_modified int not null default 0,
  errors int not null default 0,
  -- items lus dans le flux, trop vieux (> 72 h), coupés par la limite de la source, écartés par le filtre IA
  raw int not null default 0,
  too_old int not null default 0,
  over_max int not null default 0,
  ai_filtered int not null default 0,
  known int not null default 0,
  added int not null default 0,
  -- passages où l'article le plus ancien du flux est plus récent que le passage précédent : des articles ont pu filer
  gap_passes int not null default 0,
  max_gap_min int not null default 0,
  primary key (source_id, day)
);
alter table source_days enable row level security;
revoke all on source_days from public, anon, authenticated;

-- p_rows : [{source_id, passes, not_modified, errors, raw, too_old, over_max, ai_filtered, known, added, gap_passes, gap_min}]
create or replace function record_source_days(p_rows jsonb, p_at timestamptz default now())
returns void
language sql
set search_path = public
as $$
  insert into source_days as d (source_id, day, passes, not_modified, errors, raw, too_old, over_max, ai_filtered, known, added, gap_passes, max_gap_min)
  -- Jour UTC du début du passage (un passage commencé avant minuit compte pour la veille)
  select r.source_id, (p_at at time zone 'UTC')::date,
         coalesce(sum(r.passes), 0), coalesce(sum(r.not_modified), 0), coalesce(sum(r.errors), 0), coalesce(sum(r.raw), 0), coalesce(sum(r.too_old), 0), coalesce(sum(r.over_max), 0),
         coalesce(sum(r.ai_filtered), 0), coalesce(sum(r.known), 0), coalesce(sum(r.added), 0), coalesce(sum(r.gap_passes), 0), coalesce(max(r.gap_min), 0)
  from jsonb_to_recordset(p_rows) as r(source_id int, passes int, not_modified int, errors int, raw int, too_old int, over_max int,
                                       ai_filtered int, known int, added int, gap_passes int, gap_min int)
  where exists (select 1 from sources s where s.id = r.source_id)
  group by r.source_id
  on conflict (source_id, day) do update set
    passes = d.passes + excluded.passes,
    not_modified = d.not_modified + excluded.not_modified,
    errors = d.errors + excluded.errors,
    raw = d.raw + excluded.raw,
    too_old = d.too_old + excluded.too_old,
    over_max = d.over_max + excluded.over_max,
    ai_filtered = d.ai_filtered + excluded.ai_filtered,
    known = d.known + excluded.known,
    added = d.added + excluded.added,
    gap_passes = d.gap_passes + excluded.gap_passes,
    max_gap_min = greatest(d.max_gap_min, excluded.max_gap_min)
$$;
revoke execute on function record_source_days(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function record_source_days(jsonb, timestamptz) to service_role;
grant select, insert, update on source_days to service_role;

-- ───────────── Photos du classement ─────────────
-- Top 50 du Briefing (24 h) à chaque collecte, calculé par la collecte avec les mêmes formules que le site
create table if not exists rank_snapshots (
  at timestamptz not null,
  cluster_id bigint not null references clusters(id) on delete cascade,
  rank smallint not null check (rank between 1 and 1000),
  priority real not null,
  primary key (at, cluster_id)
);
create index if not exists rank_snapshots_cluster_idx on rank_snapshots (cluster_id, at);
alter table rank_snapshots enable row level security;
revoke all on rank_snapshots from public, anon, authenticated;

-- Rang de chaque news la première fois qu'elle est classée (notée), sur combien de news
create table if not exists cluster_first_rank (
  cluster_id bigint primary key references clusters(id) on delete cascade,
  rank int not null check (rank >= 1),
  total int not null check (total >= 1),
  at timestamptz not null default now()
);
alter table cluster_first_rank enable row level security;
revoke all on cluster_first_rank from public, anon, authenticated;

-- ───────────── Historique des titres et résumés ─────────────
create table if not exists revisions (
  id bigserial primary key,
  cluster_id bigint not null references clusters(id) on delete cascade,
  article_id bigint references articles(id) on delete cascade,
  field text not null check (field in ('title_fr', 'summary_fr', 'title_en', 'summary_en', 'article_title')),
  old_value text not null,
  new_value text not null,
  at timestamptz not null default now()
);
create index if not exists revisions_cluster_idx on revisions (cluster_id, at desc);
create index if not exists revisions_at_idx on revisions (at desc);
-- Suppression en cascade des articles (nettoyage à 90 jours) et compte des versions par article
create index if not exists revisions_article_idx on revisions (article_id) where article_id is not null;
alter table revisions enable row level security;
revoke all on revisions from public, anon, authenticated;

-- Garde l'ancienne version d'un titre ou résumé de l'IA quand il change (5 versions au plus par champ et par news)
create or replace function keep_cluster_revisions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  f text;
  o text;
  n text;
begin
  foreach f in array array['title_fr', 'summary_fr', 'title_en', 'summary_en'] loop
    o := to_jsonb(old)->>f;
    n := to_jsonb(new)->>f;
    if o is not null and n is not null and btrim(o) <> '' and o is distinct from n
       and (select count(*) from revisions r where r.cluster_id = new.id and r.field = f) < 5 then
      -- Un archivage raté ne doit jamais annuler la mise à jour de la news
      begin
        insert into revisions (cluster_id, field, old_value, new_value) values (new.id, f, left(o, 4000), left(n, 4000));
      exception when others then
        raise warning 'version non gardée pour la news % (%) : %', new.id, f, sqlerrm;
      end;
    end if;
  end loop;
  return new;
end;
$$;
revoke execute on function keep_cluster_revisions() from public, anon, authenticated;
drop trigger if exists clusters_keep_revisions on clusters;
create trigger clusters_keep_revisions
  after update of title_fr, summary_fr, title_en, summary_en on clusters
  for each row
  when (old.title_fr is distinct from new.title_fr or old.summary_fr is distinct from new.summary_fr
        or old.title_en is distinct from new.title_en or old.summary_en is distinct from new.summary_en)
  execute function keep_cluster_revisions();

-- ───────────── X : texte, relevés à âge fixe, suites de fil ─────────────
alter table x_posts add column if not exists text text check (text is null or length(text) <= 4000);
alter table x_posts add column if not exists conversation_id text check (conversation_id is null or conversation_id ~ '^[0-9]{1,25}$');

-- Un relevé par post et par âge (1, 3, 6, 12, 24, 48, 72 h) : le dernier relevé fait avant cet âge
create table if not exists x_post_snapshots (
  tweet_id text not null references x_posts(tweet_id) on delete cascade,
  age_h smallint not null check (age_h in (1, 3, 6, 12, 24, 48, 72)),
  age_min int not null check (age_min >= 0),
  views bigint check (views >= 0),
  likes int not null default 0,
  reposts int not null default 0,
  quotes int not null default 0,
  replies int not null default 0,
  at timestamptz not null default now(),
  primary key (tweet_id, age_h)
);
alter table x_post_snapshots enable row level security;
revoke all on x_post_snapshots from public, anon, authenticated;

-- Suites de fil (un compte qui se répond à lui-même), vues dans les pages déjà lues
create table if not exists x_thread_parts (
  tweet_id text primary key check (tweet_id ~ '^[0-9]{1,25}$'),
  conversation_id text not null check (conversation_id ~ '^[0-9]{1,25}$'),
  parent_id text check (parent_id is null or parent_id ~ '^[0-9]{1,25}$'),
  source_id int not null references sources(id) on delete cascade,
  posted_at timestamptz not null,
  text text check (text is null or length(text) <= 4000),
  views bigint check (views >= 0),
  likes int not null default 0,
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists x_thread_parts_conv_idx on x_thread_parts (conversation_id, posted_at);
alter table x_thread_parts enable row level security;
revoke all on x_thread_parts from public, anon, authenticated;

-- ───────────── Collecte : auteurs des papiers, titres corrigés par les rédactions ─────────────
create or replace function ingest_batch(p_source_id integer, p_items jsonb)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  it jsonb;
  v_article_id bigint;
  v_cluster_id bigint;
  v_title text;
  v_title_norm text;
  v_first_seen timestamptz;
  v_new boolean;
  v_category text;
  v_kind text;
  v_authors text[];
  v_added jsonb := '[]'::jsonb;
  v_touched bigint[] := '{}';
begin
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items doit être un tableau JSON';
  end if;
  select default_category, kind into v_category, v_kind from sources where id = p_source_id;
  if not found then
    raise exception 'source % inconnue', p_source_id;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_new := false;
    v_authors := case when jsonb_typeof(it->'authors') = 'array'
                      then (select array_agg(left(a, 120)) from (select jsonb_array_elements_text(it->'authors') a limit 20) x where btrim(a) <> '')
                      else null end;
    select id, cluster_id, title, title_norm, first_seen_at into v_article_id, v_cluster_id, v_title, v_title_norm, v_first_seen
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
      insert into articles (cluster_id, url, url_norm, title, title_norm, fuzzy, excerpt, author, published_at, origin_host, origin_name, authors)
      values (
        v_cluster_id, it->>'url', it->>'url_norm', left(it->>'title', 500), it->>'title_norm',
        coalesce((it->>'fuzzy')::boolean, true), left(it->>'excerpt', 1000), left(it->>'author', 200),
        nullif(it->>'published_at', '')::timestamptz,
        left(nullif(regexp_replace(lower(it->>'origin_host'), '^www\.', ''), ''), 200), left(nullif(it->>'origin_name', ''), 200),
        v_authors
      )
      returning id into v_article_id;
      v_new := true;
    else
      if nullif(it->>'origin_host', '') is not null then
        -- Article d'agrégateur déjà connu : on note son vrai média s'il manquait
        update articles set origin_host = left(regexp_replace(lower(it->>'origin_host'), '^www\.', ''), 200), origin_name = left(nullif(it->>'origin_name', ''), 200)
        where id = v_article_id and origin_host is null;
      end if;
      if v_authors is not null then
        update articles set authors = v_authors where id = v_article_id and authors is null;
      end if;
      -- Titre corrigé par la rédaction (flux RSS seulement, article de moins de 72 h) : le titre suit toujours le flux,
      -- l'ancien est gardé (3 versions au plus par article)
      if v_kind = 'rss' and coalesce((it->>'fuzzy')::boolean, true)
         and nullif(it->>'title_norm', '') is not null and it->>'title_norm' <> v_title_norm
         and v_first_seen > now() - interval '72 hours'
         -- le flux qui a apporté l'article (deux flux d'un même site peuvent donner deux titres)
         and (select m.source_id from mentions m where m.article_id = v_article_id order by m.first_seen_at, m.id limit 1) = p_source_id then
        if (select count(*) from revisions r where r.article_id = v_article_id) < 3 then
          insert into revisions (cluster_id, article_id, field, old_value, new_value)
          values (v_cluster_id, v_article_id, 'article_title', v_title, left(it->>'title', 500));
        end if;
        update articles set title = left(it->>'title', 500), title_norm = it->>'title_norm' where id = v_article_id;
      end if;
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
$function$;

-- ───────────── Nettoyage : les nouvelles tables ont leur propre durée ─────────────
create or replace function prune(p_days integer default 90)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  v_clusters int;
  v_runs int;
begin
  if p_days < 7 then
    raise exception 'rétention trop courte : % jours', p_days;
  end if;
  delete from clusters c
  where c.last_seen_at < now() - make_interval(days => p_days)
    and c.verdict is distinct from 1
    and not exists (
      select 1 from topic_milestones m
      where m.source_cluster_key = c.id::text and m.removed_at is null
    );
  get diagnostics v_clusters = row_count;

  delete from runs where started_at < now() - interval '30 days';
  get diagnostics v_runs = row_count;

  delete from login_attempts where at < now() - interval '1 day';

  -- Données des vues : photos du classement, suites de fil et relevés X 30 jours, compteurs des flux 90 jours
  delete from rank_snapshots where at < now() - interval '30 days';
  delete from source_days where day < (now() - interval '90 days')::date;
  delete from x_thread_parts where posted_at < now() - interval '30 days';
  delete from x_post_snapshots where at < now() - interval '30 days';

  return jsonb_build_object('clusters_deleted', v_clusters, 'runs_deleted', v_runs);
end;
$function$;
