-- Pulse Vision : 30 jours complets + mémoire longue + archive froide (décision d'Emmanuel, 2026-11-30).
-- Principe : AUCUNE perte de données possible. Une news n'est effacée que si la version exacte qui est en base
-- est dans une archive vérifiée ; au moindre doute, elle reste (la base grossit, les témoins alertent).
--
-- 1. Représentation canonique (archive_doc) : la news, ses articles (sans le texte complet), leurs mentions et
--    posts X, ses sujets, son empreinte de sens, en jsonb ordonné, fuseau UTC. L'export écrit ce texte tel quel
--    dans le fichier et l'empreinte d'archive en est le md5 : le fichier et l'empreinte disent la même chose.
--    Le texte complet de chaque article est à côté, vérifié article par article par son md5.
-- 2. Archive froide : chaque jour (UTC, par clusters.first_at) de plus de 30 jours est exporté
--    (archive_export_page) en JSON gzip dans une Release du dépôt privé ManuDiat/pulse-vision-archives
--    (collector/archive.ts, workflow archive.yml), relu et vérifié, puis enregistré par archive_commit_day :
--    jour vérifié (archive_days), manifeste des news encore en base (archive_manifest), fiches, compteurs.
--    Une nouvelle génération reprend telles quelles, depuis la précédente, les news déjà effacées de la base.
-- 3. Mémoire longue : fiche légère par news notable (news_memory) et compteurs par jour (daily_counts_long),
--    calculés par le script à partir du fichier complet du jour, gardés sans limite.
-- 4. prune (appelée en fin de collecte) : une news n'est effacée, quel que soit son âge, que si son jour est
--    vérifié et à jour, que sa représentation recalculée sous verrou (news, articles, mentions, posts X, sujets,
--    empreinte de sens) a le même md5 que dans l'archive, que chaque texte complet est celui de l'archive et que
--    sa fiche existe quand elle est notable. Sinon la révision du jour augmente : le passage suivant de
--    l'archive produit une nouvelle génération (nouvel asset ; l'ancien n'est jamais supprimé).

-- ---------------------------------------------------------------------------------------------------------
-- Jours archivés et vérifiés (une ligne n'existe que pour un jour vérifié)
create table if not exists archive_days (
  day date primary key,
  -- 1 : jour-YYYY-MM-DD.json.gz, n : jour-YYYY-MM-DD.gn.json.gz (versions précédentes gardées dans la release)
  generation int not null check (generation >= 1),
  asset_name text not null,
  release_tag text not null,
  bytes bigint not null,
  sha256 text not null,
  -- Effectifs par table du fichier
  counts jsonb not null,
  -- Toutes les news du fichier (y compris celles déjà effacées de la base) : une génération suivante doit les garder
  cluster_ids bigint[] not null,
  -- Instant de la lecture exportée
  archived_at timestamptz not null,
  verified_at timestamptz not null,
  -- Révision du jour : prune l'augmente quand une news diverge de l'archive ; archived_revision est celle que
  -- le fichier en place couvre. revision > archived_revision : jour à réarchiver.
  revision int not null default 0,
  archived_revision int not null default 0
);
alter table archive_days enable row level security;
revoke all on archive_days from anon, authenticated;

-- Manifeste des news archivées encore en base (la ligne part avec la news quand prune l'efface)
create table if not exists archive_manifest (
  cluster_id bigint primary key,
  day date not null,
  generation int not null,
  -- md5 de archive_doc(cluster_id)::text au moment de l'export
  fingerprint text not null,
  -- {"<article_id>": "<md5 du texte complet>" | null}
  articles jsonb not null,
  notable boolean not null
);
alter table archive_manifest enable row level security;
revoke all on archive_manifest from anon, authenticated;
create index if not exists archive_manifest_day on archive_manifest (day);

-- ---------------------------------------------------------------------------------------------------------
-- News notable : celle qu'on garde en fiche pour toujours.
-- Seuil mesuré le 2026-11-30 sur 5 447 news (15 au 30/11) : 1 218 notables, soit 22 % (20 à 29 % par jour plein).
--   - aimée par Emmanuel (verdict = 1), toujours ;
--   - sinon, jamais une news masquée par l'IA ni écartée par Emmanuel, et au moins un de :
--     reprise par 2 sources ou plus (12 % à elle seule), rattachée à un dossier,
--     pertinence >= 55 (la moitié haute du palier 50-60), ampleur IA portée + conséquence >= 3 (sur 4).
create or replace function news_notable(c clusters)
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(c.verdict = 1, false)
      or (c.verdict is null and c.ai_hidden is null and coalesce(c.source_count, 0) > 0 and (
            coalesce(c.source_count, 0) >= 2
         or c.dossier_id is not null
         or coalesce(c.relevance, 0) >= 55
         or coalesce(c.scope, 0) + coalesce(c.consequence, 0) >= 3))
$$;
revoke execute on function news_notable(clusters) from public, anon, authenticated;
grant execute on function news_notable(clusters) to service_role;

-- Représentation canonique d'une news, exactement ce que l'archive garde (hors texte complet) :
--   cluster  : toutes ses colonnes sauf les vecteurs de recherche et les files d'attente techniques
--   articles : métadonnées (colonnes listées : à compléter si une colonne est ajoutée à articles), chacun avec
--              ses mentions et ses posts X en lignes complètes (article_id compris)
--   topics   : lignes de cluster_topics ; embedding : ligne de cluster_embeddings (vecteur en texte)
-- Valeurs nulles retirées (jsonb_strip_nulls) : une colonne ajoutée et vide ne change rien. Fuseau UTC fixé.
create or replace function archive_doc(p_cluster bigint)
returns jsonb
language sql
stable
set search_path = public
set timezone = 'UTC'
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'cluster', to_jsonb(c) - array['search_fr', 'search_en', 'score_batch', 'score_reserved_at', 'score_attempts',
          'score_candidates', 'x_link_candidates', 'x_link_checked_at', 'x_link_as_of', 'regroup_candidates',
          'regroup_checked_at', 'regroup_as_of'],
    'articles', (
      select coalesce(jsonb_agg(to_jsonb(am) || jsonb_build_object(
          'mentions', (select coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]'::jsonb) from mentions m where m.article_id = am.id),
          'x_posts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.tweet_id), '[]'::jsonb) from x_posts x where x.article_id = am.id)
        ) order by am.id), '[]'::jsonb)
      from (
        select a.id, a.cluster_id, a.url, a.url_norm, a.title, a.title_norm, a.fuzzy, a.excerpt, a.author, a.published_at,
               a.first_seen_at, a.content_source, a.content_status, a.content_at, a.content_attempts, a.origin_host,
               a.origin_name, a.link_hosts, a.authors
        from articles a where a.cluster_id = c.id
      ) am),
    'topics', (select coalesce(jsonb_agg(to_jsonb(t) order by t.topic_id), '[]'::jsonb) from cluster_topics t where t.cluster_id = c.id),
    'embedding', (select jsonb_build_object('model', e.model, 'src_hash', e.src_hash, 'created_at', e.created_at,
                                            'linked_at', e.linked_at, 'vector', e.embedding::text)
                  from cluster_embeddings e where e.cluster_id = c.id)))
  from clusters c where c.id = p_cluster
$$;
create or replace function archive_fingerprint(p_cluster bigint)
returns text
language sql
stable
set search_path = public
set timezone = 'UTC'
as $$
  select md5(archive_doc(p_cluster)::text)
$$;
revoke execute on function archive_doc(bigint) from public, anon, authenticated;
revoke execute on function archive_fingerprint(bigint) from public, anon, authenticated;
grant execute on function archive_doc(bigint) to service_role;
grant execute on function archive_fingerprint(bigint) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Export d'un jour, par pages de news (ids croissants après p_after ; une page = un instantané) :
-- la représentation canonique en texte, son md5, les textes complets des articles (même requête), et deux
-- informations de lecture non couvertes par l'empreinte (drapeau notable, titre du dossier).
create or replace function archive_export_page(p_day date, p_after bigint default 0, p_limit int default 200)
returns table (id bigint, doc text, fingerprint text, contents jsonb, notable boolean, dossier_title text)
language sql
stable
set search_path = public
set timezone = 'UTC'
as $$
  select c.id, d.doc, md5(d.doc),
         (select coalesce(jsonb_object_agg(a.id::text, a.content), '{}'::jsonb) from articles a where a.cluster_id = c.id),
         news_notable(c),
         (select x.title_fr from dossiers x where x.id = c.dossier_id)
  from clusters c
  cross join lateral (select archive_doc(c.id)::text as doc) d
  where c.first_at >= p_day::timestamp at time zone 'UTC'
    and c.first_at < (p_day + 1)::timestamp at time zone 'UTC'
    and c.id > coalesce(p_after, 0)
  order by c.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;
revoke execute on function archive_export_page(date, bigint, int) from public, anon, authenticated;
grant execute on function archive_export_page(date, bigint, int) to service_role;

-- Jours à archiver : jours de plus de 30 jours qui ont des news et ne sont pas vérifiés, ou dont la révision a
-- avancé depuis l'archive en place. revision : à lire avant l'export, et à rendre à archive_commit_day.
create or replace function archive_days_todo(p_limit int default 10)
returns table (day date, next_generation int, revision int)
language sql
stable
set search_path = public
as $$
  with days as (
    select distinct (c.first_at at time zone 'UTC')::date as day
    from clusters c
    where c.first_at < ((now() at time zone 'UTC')::date - 30)::timestamp at time zone 'UTC'
  )
  select x.day, coalesce(d.generation, 0) + 1, coalesce(d.revision, 0)
  from days x left join archive_days d on d.day = x.day
  where d.day is null or d.revision > d.archived_revision
  order by x.day
  limit least(greatest(coalesce(p_limit, 10), 1), 100)
$$;
revoke execute on function archive_days_todo(int) from public, anon, authenticated;
grant execute on function archive_days_todo(int) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Fiche de mémoire longue : de quoi afficher une carte compacte, sans résumé ni texte
create table if not exists news_memory (
  cluster_id bigint primary key,
  first_at timestamptz not null,
  -- Titre français, sinon titre d'origine
  title text not null,
  title_vo text,
  category text,
  relevance smallint,
  popularity smallint,
  scope smallint,
  consequence smallint,
  source_count int,
  main_url text,
  main_source text,
  -- Médias de la news (10 au plus), sans les posts X
  media text[] not null default '{}',
  topics int[] not null default '{}',
  -- Pas de clé étrangère : un dossier peut disparaître, la fiche reste (son titre est recopié)
  dossier_id bigint,
  dossier_title text,
  verdict smallint,
  archive_day date not null,
  created_at timestamptz not null default now()
);
alter table news_memory enable row level security;
revoke all on news_memory from anon, authenticated;
create index if not exists news_memory_first_at on news_memory (first_at desc);
create index if not exists news_memory_day on news_memory (archive_day);

-- Compteurs par jour archivé, sans limite de durée, recalculés en entier à chaque génération à partir du
-- fichier complet du jour (news déjà effacées comprises).
-- news : news visibles du jour (comme le site : aimées, ou ni masquées ni écartées) ; notable : celles qui ont une fiche.
-- Clés : theme = slug de catégorie, sujet = id du sujet (topics.id), acteur = slug de src/lib/actors.ts,
-- media = nom du média (celui d'origine pour un relais Google News), posts X exclus.
create table if not exists daily_counts_long (
  day date not null,
  dimension text not null check (dimension in ('theme', 'sujet', 'acteur', 'media')),
  key text not null,
  news int not null,
  notable int not null,
  primary key (day, dimension, key)
);
alter table daily_counts_long enable row level security;
revoke all on daily_counts_long from anon, authenticated;
create index if not exists daily_counts_long_dim on daily_counts_long (dimension, day);

-- ---------------------------------------------------------------------------------------------------------
-- Enregistre un fichier d'archive relu et vérifié. Sérialisé par jour (verrou consultatif + ligne), tout ou rien.
--   - même fichier (SHA-256) déjà en place : succès, rien ne change ;
--   - génération <= celle en place, export plus ancien que celui en place, révision en recul : refus ;
--   - une news du fichier en place absente du nouveau, ou une news inconnue (ni archivée, ni en base) : refus ;
--   - effectifs déclarés différents des listes reçues : refus.
-- p_ids      : toutes les news du fichier ; p_manifest : [{"id", "fp", "articles": {"<id>": md5|null}, "notable"}]
-- p_memory   : fiches des news notables ; p_daily : [{"dimension","key","news","notable"}] (compteurs du jour entier)
create or replace function archive_commit_day(
  p_day date, p_generation int, p_revision int, p_release_tag text, p_asset_name text, p_bytes bigint, p_sha256 text,
  p_snapshot_at timestamptz, p_counts jsonb, p_ids bigint[], p_manifest jsonb, p_memory jsonb, p_daily jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_old archive_days;
  v_found boolean;
  v_n int;
  v_memory int;
begin
  perform pg_advisory_xact_lock(55055, p_day - date '2000-01-01');

  if p_day > (now() at time zone 'UTC')::date - 31 then
    raise exception 'jour % trop récent pour l''archive (plus de 30 jours requis)', p_day;
  end if;
  if p_snapshot_at is null or p_snapshot_at > now() then
    raise exception 'instant de l''export invalide : %', p_snapshot_at;
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or p_generation is null or p_generation < 1 or p_revision is null or p_revision < 0 then
    raise exception 'empreinte SHA-256, génération ou révision invalide';
  end if;
  if jsonb_typeof(p_manifest) is distinct from 'array' or jsonb_typeof(p_daily) is distinct from 'array' or p_ids is null then
    raise exception 'manifeste, compteurs ou liste des news invalides';
  end if;

  select * into v_old from archive_days where day = p_day for update;
  v_found := found;
  if v_found then
    if v_old.sha256 = p_sha256 then
      return jsonb_build_object('day', p_day, 'unchanged', true, 'generation', v_old.generation);
    end if;
    if p_generation <= v_old.generation then
      raise exception 'jour % : génération % déjà dépassée (en place : %)', p_day, p_generation, v_old.generation;
    end if;
    if p_snapshot_at < v_old.archived_at then
      raise exception 'jour % : export du % plus ancien que celui en place (%)', p_day, p_snapshot_at, v_old.archived_at;
    end if;
    if p_revision < v_old.archived_revision or p_revision > v_old.revision then
      raise exception 'jour % : révision % hors de [%, %]', p_day, p_revision, v_old.archived_revision, v_old.revision;
    end if;
  elsif p_revision <> 0 then
    raise exception 'jour % : révision % pour un jour jamais archivé', p_day, p_revision;
  end if;

  -- Effectifs : listes reçues cohérentes entre elles et avec le fichier
  if cardinality(p_ids) is distinct from (p_counts ->> 'clusters')::int
     or jsonb_array_length(p_manifest) is distinct from cardinality(p_ids)
     or (select count(distinct x) from unnest(p_ids) x) is distinct from cardinality(p_ids::bigint[])::bigint
     or exists (select 1 from jsonb_array_elements(p_manifest) e where not ((e ->> 'id')::bigint = any (p_ids))) then
    raise exception 'jour % : effectifs incohérents (% news déclarées, % ids, % entrées de manifeste)', p_day,
      p_counts ->> 'clusters', cardinality(p_ids), jsonb_array_length(p_manifest);
  end if;

  -- Dans les deux sens : rien de perdu depuis le fichier en place, rien d'inconnu
  if v_found then
    select count(*) into v_n from unnest(v_old.cluster_ids) x where not (x = any (p_ids));
    if v_n > 0 then
      raise exception 'jour % : % news du fichier en place absentes du nouveau', p_day, v_n;
    end if;
  end if;
  select count(*) into v_n from unnest(p_ids) x
  where not (v_found and x = any (v_old.cluster_ids))
    and not exists (select 1 from clusters c where c.id = x);
  if v_n > 0 then
    raise exception 'jour % : % news du fichier ni archivées ni en base', p_day, v_n;
  end if;

  -- Manifeste : les news du fichier encore en base
  delete from archive_manifest where day = p_day or cluster_id = any (p_ids);
  insert into archive_manifest (cluster_id, day, generation, fingerprint, articles, notable)
  select (e ->> 'id')::bigint, p_day, p_generation, e ->> 'fp', e -> 'articles', (e ->> 'notable')::boolean
  from jsonb_array_elements(p_manifest) e
  where exists (select 1 from clusters c where c.id = (e ->> 'id')::bigint);

  -- Fiches de mémoire longue (une fiche déjà écrite n'est jamais retirée)
  insert into news_memory (cluster_id, first_at, title, title_vo, category, relevance, popularity, scope, consequence,
                           source_count, main_url, main_source, media, topics, dossier_id, dossier_title, verdict, archive_day)
  select (f ->> 'cluster_id')::bigint, (f ->> 'first_at')::timestamptz, f ->> 'title', f ->> 'title_vo', f ->> 'category',
         (f ->> 'relevance')::smallint, (f ->> 'popularity')::smallint, (f ->> 'scope')::smallint, (f ->> 'consequence')::smallint,
         (f ->> 'source_count')::int, f ->> 'main_url', f ->> 'main_source',
         coalesce(array(select jsonb_array_elements_text(f -> 'media')), '{}'),
         coalesce(array(select jsonb_array_elements_text(f -> 'topics')::int), '{}'),
         (f ->> 'dossier_id')::bigint, f ->> 'dossier_title', (f ->> 'verdict')::smallint, p_day
  from jsonb_array_elements(coalesce(p_memory, '[]'::jsonb)) f
  on conflict (cluster_id) do update set
    first_at = excluded.first_at, title = excluded.title, title_vo = excluded.title_vo, category = excluded.category,
    relevance = excluded.relevance, popularity = excluded.popularity, scope = excluded.scope, consequence = excluded.consequence,
    source_count = excluded.source_count, main_url = excluded.main_url, main_source = excluded.main_source, media = excluded.media,
    topics = excluded.topics, dossier_id = excluded.dossier_id, dossier_title = excluded.dossier_title, verdict = excluded.verdict,
    archive_day = excluded.archive_day;
  get diagnostics v_memory = row_count;

  -- Compteurs du jour entier, remplacés
  delete from daily_counts_long where day = p_day;
  insert into daily_counts_long (day, dimension, key, news, notable)
  select p_day, r ->> 'dimension', r ->> 'key', (r ->> 'news')::int, (r ->> 'notable')::int
  from jsonb_array_elements(p_daily) r
  where r ->> 'dimension' in ('theme', 'sujet', 'acteur', 'media') and coalesce(r ->> 'key', '') <> '';

  insert into archive_days (day, generation, asset_name, release_tag, bytes, sha256, counts, cluster_ids, archived_at, verified_at,
                            revision, archived_revision)
  values (p_day, p_generation, p_asset_name, p_release_tag, p_bytes, p_sha256, p_counts, p_ids, p_snapshot_at, now(), p_revision, p_revision)
  on conflict (day) do update set generation = excluded.generation, asset_name = excluded.asset_name,
    release_tag = excluded.release_tag, bytes = excluded.bytes, sha256 = excluded.sha256, counts = excluded.counts,
    cluster_ids = excluded.cluster_ids, archived_at = excluded.archived_at, verified_at = excluded.verified_at,
    -- La révision courante reste (prune a pu l'augmenter pendant l'export) : seule celle couverte est acquittée
    archived_revision = excluded.archived_revision;

  return jsonb_build_object('day', p_day, 'unchanged', false, 'generation', p_generation,
                            'clusters', cardinality(p_ids), 'memory', v_memory);
end;
$$;
revoke execute on function archive_commit_day(date, int, int, text, text, bigint, text, timestamptz, jsonb, bigint[], jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function archive_commit_day(date, int, int, text, text, bigint, text, timestamptz, jsonb, bigint[], jsonb, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Fiches de mémoire longue pour la page Archives : news de plus de 30 jours qui ne sont plus en base
-- (celles encore en base sont déjà dans la liste principale), filtres et recherche dans les titres.
-- Chaque mot (2 caractères ou plus, 6 au plus) doit être dans le titre français ou d'origine.
create or replace function memory_search(
  p_query text default null, p_category text default null, p_topic int default null, p_liked boolean default false,
  p_since timestamptz default null, p_sort text default 'recent', p_limit int default 30, p_offset int default 0)
returns setof news_memory
language sql
stable
set search_path = public
as $$
  with words as (
    select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
    from regexp_split_to_table(lower(trim(coalesce(p_query, ''))), '[^[:alnum:]]+') as w
    where length(w) >= 2
    limit 6
  )
  select m.* from news_memory m
  where m.first_at < now() - interval '30 days'
    and (p_since is null or m.first_at >= p_since)
    and (p_category is null or m.category = p_category)
    and (p_topic is null or m.topics @> array[p_topic])
    and (not coalesce(p_liked, false) or m.verdict = 1)
    and not exists (select 1 from clusters c where c.id = m.cluster_id)
    and not exists (select 1 from words where m.title not ilike words.pat and coalesce(m.title_vo, '') not ilike words.pat)
  order by case when p_sort = 'pertinence' then m.relevance end desc nulls last, m.first_at desc, m.cluster_id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 101)
  offset greatest(coalesce(p_offset, 0), 0)
$$;
revoke execute on function memory_search(text, text, int, boolean, timestamptz, text, int, int) from public, anon, authenticated;
grant execute on function memory_search(text, text, int, boolean, timestamptz, text, int, int) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- News par thème et par mois (tendances longues) : compteurs de mémoire longue (jours archivés, news effacées
-- comprises) + news encore en base absentes du manifeste (jours récents, ou ajoutées après l'archive).
-- covered_days : jours du mois pour lesquels on a des données (0 : mois non couvert, « données indisponibles »).
-- Une ligne par source et par thème : le site additionne ; une ligne category = null porte la couverture d'un mois.
create or replace function theme_months(p_months int default 12)
returns table (month date, category text, news int, covered_days int)
language sql
stable
set search_path = public
as $$
  with lim as (
    select (date_trunc('month', now() at time zone 'UTC') - make_interval(months => greatest(1, least(coalesce(p_months, 12), 36)) - 1))::date as since
  ), recent as (
    select (c.first_at at time zone 'UTC')::date as day, c.category
    from clusters c, lim
    where c.first_at >= lim.since::timestamp at time zone 'UTC'
      and coalesce(c.source_count, 0) > 0
      and (c.verdict = 1 or (c.verdict is null and c.ai_hidden is null))
      and not exists (select 1 from archive_manifest am where am.cluster_id = c.id)
  ), covered as (
    select day from archive_days, lim where day >= lim.since
    union
    select day from recent
  )
  select date_trunc('month', l.day)::date, l.key, sum(l.news)::int, null::int
  from daily_counts_long l, lim
  where l.dimension = 'theme' and l.day >= lim.since
  group by 1, 2
  union all
  select date_trunc('month', r.day)::date, r.category, count(*)::int, null::int
  from recent r where r.category is not null
  group by 1, 2
  union all
  select date_trunc('month', day)::date, null, 0, count(*)::int from covered group by 1
$$;
revoke execute on function theme_months(int) from public, anon, authenticated;
grant execute on function theme_months(int) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Purge, appelée en fin de collecte (collector/collect.ts). Reprise de 0053_base_regime.sql pour tout ce qui
-- n'est pas une news ; pour les news, une seule règle, conditionnée à l'archive (plus aucune suppression sans
-- archive). Par lots de 200 news au plus ; un jour en attente de réarchivage est laissé de côté jusque-là.
create or replace function prune(p_days integer default 90)
returns jsonb
language plpgsql
set search_path to 'public'
set timezone = 'UTC'
as $function$
declare
  v_deleted int := 0;
  v_kept int := 0;
  v_texts int;
  v_marked int;
  v_runs int;
  r record;
begin
  if p_days is null or p_days < 30 then
    raise exception 'rétention invalide : % jours (30 au moins)', p_days;
  end if;

  -- News de plus de 30 jours (ou sans mention depuis p_days jours) dont le jour est archivé et à jour.
  -- Toujours gardées : aimées (verdict = 1), dossiers, sources d'une date clé.
  for r in
    select c.id, am.day, am.fingerprint, am.articles, am.notable
    from clusters c
    join archive_manifest am on am.cluster_id = c.id
    join archive_days d on d.day = am.day
    where (c.first_at < now() - interval '30 days' or c.last_seen_at < now() - make_interval(days => p_days))
      and d.revision = d.archived_revision
      and c.verdict is distinct from 1
      and c.dossier_id is null
      and not exists (
        select 1 from topic_milestones m
        where m.source_cluster_key = c.id::text and m.removed_at is null
      )
    order by c.id
    limit 200
    for update of c skip locked
  loop
    -- Verrous sur tout ce que l'archive couvre : plus de modification ni de rattachement (les clés étrangères
    -- bloquent les insertions d'enfants) jusqu'à la fin de la transaction, puis recalcul de l'empreinte
    perform 1 from articles a where a.cluster_id = r.id order by a.id for update;
    perform 1 from mentions m join articles a on a.id = m.article_id where a.cluster_id = r.id order by m.id for update of m;
    perform 1 from x_posts x join articles a on a.id = x.article_id where a.cluster_id = r.id order by x.tweet_id for update of x;
    perform 1 from cluster_topics t where t.cluster_id = r.id order by t.topic_id for update;
    perform 1 from cluster_embeddings e where e.cluster_id = r.id for update;
    if md5(archive_doc(r.id)::text) is not distinct from r.fingerprint
       and not exists (
         select 1 from articles a
         where a.cluster_id = r.id and a.content is not null
           and (r.articles ->> a.id::text) is distinct from md5(a.content))
       and (not r.notable or exists (select 1 from news_memory nm where nm.cluster_id = r.id))
    then
      delete from clusters where id = r.id;
      delete from archive_manifest where cluster_id = r.id;
      v_deleted := v_deleted + 1;
    else
      update archive_days set revision = revision + 1 where day = r.day;
      v_kept := v_kept + 1;
    end if;
  end loop;

  -- Texte complet des news gardées au-delà de 30 jours : vidé seulement si ce texte exact est archivé
  -- (comparaison du md5 dans le WHERE : une modification concurrente est revérifiée par l'UPDATE lui-même)
  update articles a set content = null
  from archive_manifest am, clusters c
  where am.cluster_id = a.cluster_id
    and c.id = a.cluster_id
    and c.first_at < now() - interval '30 days'
    and a.content is not null
    and (am.articles ->> a.id::text) = md5(a.content);
  get diagnostics v_texts = row_count;

  -- Jours où une news de plus de 30 jours n'est pas (ou plus) dans l'archive : révision suivante, à chaque
  -- constat (un export commencé avant n'acquitte que la révision lue à son départ)
  update archive_days d set revision = d.revision + 1
  where d.day < (now() at time zone 'UTC')::date - 30
    and exists (
      select 1 from clusters c
      where c.first_at >= d.day::timestamp at time zone 'UTC'
        and c.first_at < (d.day + 1)::timestamp at time zone 'UTC'
        and (
          -- News absente du manifeste (gardée ou non : son état courant n'est pas archivé)
          not exists (select 1 from archive_manifest am where am.cluster_id = c.id)
          -- Ou texte complet absent de l'archive
          or exists (
            select 1 from articles a
            join archive_manifest am on am.cluster_id = a.cluster_id
            where a.cluster_id = c.id and a.content is not null
              and (am.articles ->> a.id::text) is distinct from md5(a.content))));
  get diagnostics v_marked = row_count;

  delete from runs where started_at < now() - interval '30 days';
  get diagnostics v_runs = row_count;

  delete from login_attempts where at < now() - interval '1 day';

  -- Données des vues : photos du classement 35 jours, suites de fil et relevés X 30 jours, compteurs des flux 90 jours
  delete from rank_snapshots where at < now() - interval '35 days';
  delete from source_days where day < (now() - interval '90 days')::date;
  delete from x_thread_parts where posted_at < now() - interval '30 days';
  delete from x_post_snapshots where at < now() - interval '30 days';

  -- Tables sans limite jusqu'ici
  delete from interactions where at < now() - interval '180 days';
  delete from scoring_runs where started_at < now() - interval '180 days';
  delete from x_posts where article_id is null and posted_at < now() - interval '90 days';

  return jsonb_build_object('clusters_deleted', v_deleted, 'clusters_kept_changed', v_kept, 'texts_cleared', v_texts,
                            'days_to_rearchive', v_marked, 'runs_deleted', v_runs);
end;
$function$;
revoke execute on function prune(integer) from public, anon, authenticated;
grant execute on function prune(integer) to service_role;
