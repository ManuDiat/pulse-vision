-- Pulse Vision : 30 jours complets + mémoire longue + archive froide (décision d'Emmanuel, 2026-11-30).
-- Principe : AUCUNE perte de données possible. Une news n'est effacée que si la version exacte qui est en base
-- est dans une archive vérifiée ; au moindre doute, elle reste (la base grossit, les témoins alertent).
--
-- 1. Archive froide : chaque jour (UTC, par clusters.first_at) de plus de 30 jours est exporté en JSON gzip
--    (archive_export_page) dans une Release du dépôt privé ManuDiat/pulse-vision-archives
--    (collector/archive.ts, workflow archive.yml), retéléchargé, vérifié (SHA-256, effectifs, empreintes),
--    puis enregistré par archive_commit_day : jour vérifié (archive_days) et manifeste par news (archive_manifest).
-- 2. Manifeste : pour chaque news archivée, une empreinte (archive_fingerprint) de ce qui compte dans la news
--    (ses colonnes, ses articles sans le texte, les ids de ses mentions, posts X et sujets) et le md5 du texte
--    complet de chaque article. Calculés dans la même lecture que les données écrites dans le fichier.
-- 3. Mémoire longue : fiche légère par news notable (news_memory) et compteurs par jour (daily_counts_long),
--    calculés par le script à partir du fichier archivé lui-même, gardés sans limite.
-- 4. prune : une news n'est effacée (quel que soit son âge) que si son jour est vérifié, que son empreinte
--    recalculée sous verrou est identique au manifeste, que le texte de chacun de ses articles est celui de
--    l'archive, et que sa fiche existe quand elle est notable. Sinon le jour est marqué « à réarchiver » :
--    le passage suivant produit une nouvelle génération (nouvel asset, l'ancien n'est jamais supprimé).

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
  -- Effectifs par table : clusters, articles, mentions, x_posts, topics, embeddings
  counts jsonb not null,
  -- Instant de la lecture exportée
  archived_at timestamptz not null,
  verified_at timestamptz not null,
  -- Posé par prune quand une news du jour a changé depuis l'archive (ou n'y est pas) : nouvelle génération à faire
  needs_rearchive_at timestamptz
);
alter table archive_days enable row level security;
revoke all on archive_days from anon, authenticated;

-- Manifeste des news archivées encore en base (la ligne part avec la news quand prune l'efface)
create table if not exists archive_manifest (
  cluster_id bigint primary key,
  day date not null,
  generation int not null,
  fingerprint text not null,
  -- {"<article_id>": "<md5 du texte complet>" | null}
  articles jsonb not null,
  notable boolean not null,
  -- Contribution aux compteurs : {"v": visible, "n": notable, "k": [["theme","modeles"], ["acteur","openai"], ...]}
  keys jsonb not null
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

-- Ce qui compte dans une news, sous une forme stable (jsonb ordonné) : ses colonnes (sans les vecteurs de
-- recherche ni les files d'attente techniques ; colonnes nulles retirées pour qu'un ajout de colonne ne change
-- rien), ses articles sans le texte complet (vérifié à part, article par article), les ids de ses mentions,
-- posts X et sujets. Toute différence empêche l'effacement.
create or replace function archive_core(p_cluster bigint)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'c', jsonb_strip_nulls(to_jsonb(c) - array['search_fr', 'search_en', 'score_batch', 'score_reserved_at', 'score_attempts',
          'score_candidates', 'x_link_candidates', 'x_link_checked_at', 'x_link_as_of', 'regroup_candidates',
          'regroup_checked_at', 'regroup_as_of']),
    'a', (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(a) - array['content', 'content_at', 'content_attempts', 'content_status']) order by a.id), '[]'::jsonb)
          from articles a where a.cluster_id = c.id),
    'm', (select coalesce(jsonb_agg(m.id order by m.id), '[]'::jsonb)
          from mentions m join articles a on a.id = m.article_id where a.cluster_id = c.id),
    'x', (select coalesce(jsonb_agg(x.tweet_id order by x.tweet_id), '[]'::jsonb)
          from x_posts x join articles a on a.id = x.article_id where a.cluster_id = c.id),
    't', (select coalesce(jsonb_agg(t.topic_id order by t.topic_id), '[]'::jsonb)
          from cluster_topics t where t.cluster_id = c.id))
  from clusters c where c.id = p_cluster
$$;
create or replace function archive_fingerprint(p_cluster bigint)
returns text
language sql
stable
set search_path = public
as $$
  select md5(archive_core(p_cluster)::text)
$$;
revoke execute on function archive_core(bigint) from public, anon, authenticated;
revoke execute on function archive_fingerprint(bigint) from public, anon, authenticated;
grant execute on function archive_core(bigint) to service_role;
grant execute on function archive_fingerprint(bigint) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Export d'un jour, par pages de news (ids croissants après p_after) : chaque ligne contient la news complète
-- (toutes ses colonnes sauf les tsvector), ses articles avec texte et md5 du texte, leurs mentions (avec la
-- source) et posts X, ses sujets, son empreinte de sens, et son empreinte d'archive. Une seule requête par page :
-- les données et les empreintes viennent du même instantané.
create or replace function archive_export_page(p_day date, p_after bigint default 0, p_limit int default 200)
returns setof jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'cluster', to_jsonb(c) - 'search_fr' - 'search_en',
    'articles', (
      select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object(
          'content_md5', md5(a.content),
          'mentions', (select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('source',
                          (select jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'url', s.url,
                                                     'reliability', s.reliability, 'lang', s.lang)
                           from sources s where s.id = m.source_id)) order by m.id), '[]'::jsonb)
                       from mentions m where m.article_id = a.id),
          'x_posts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.tweet_id), '[]'::jsonb)
                      from x_posts x where x.article_id = a.id)
        ) order by a.id), '[]'::jsonb)
      from articles a where a.cluster_id = c.id),
    'topics', (select coalesce(jsonb_agg(to_jsonb(t) order by t.topic_id), '[]'::jsonb) from cluster_topics t where t.cluster_id = c.id),
    'embedding', (select jsonb_build_object('model', e.model, 'text', e.embedding::text) from cluster_embeddings e where e.cluster_id = c.id),
    'notable', news_notable(c),
    'dossier_title', (select d.title_fr from dossiers d where d.id = c.dossier_id),
    'fingerprint', archive_fingerprint(c.id))
  from clusters c
  where c.first_at >= p_day::timestamp at time zone 'UTC'
    and c.first_at < (p_day + 1)::timestamp at time zone 'UTC'
    and c.id > coalesce(p_after, 0)
  order by c.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;
revoke execute on function archive_export_page(date, bigint, int) from public, anon, authenticated;
grant execute on function archive_export_page(date, bigint, int) to service_role;

-- Jours à archiver : jours de plus de 30 jours qui ont des news et ne sont pas vérifiés, ou marqués « à réarchiver »
create or replace function archive_days_todo(p_limit int default 10)
returns table (day date, next_generation int)
language sql
stable
set search_path = public
as $$
  with days as (
    select distinct (c.first_at at time zone 'UTC')::date as day
    from clusters c
    where c.first_at < ((now() at time zone 'UTC')::date - 30)::timestamp at time zone 'UTC'
  )
  select x.day, coalesce(d.generation, 0) + 1
  from days x left join archive_days d on d.day = x.day
  where d.day is null or d.needs_rearchive_at is not null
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

-- Compteurs par jour archivé, sans limite de durée.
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
-- Enregistre un fichier d'archive relu et vérifié. Sérialisé par jour (verrou consultatif), tout ou rien.
--   - même fichier (SHA-256) déjà vérifié : succès, rien ne change ;
--   - génération inférieure ou égale à celle en place : refus (jamais de retour en arrière) ;
--   - nouvelle génération qui oublie une news du manifeste en place encore en base : refus (export partiel) ;
--   - effectifs déclarés différents du manifeste reçu : refus.
-- p_manifest : [{"id", "fp", "articles": {"<id>": md5|null}, "notable", "keys": {"v","n","k"}}] (tiré du fichier)
-- p_memory   : fiches des news notables, calculées à partir du fichier
-- Les compteurs du jour sont mis à jour par différence : les news déjà comptées (manifeste en place) sont
-- retirées puis recomptées avec leur nouvelle version ; celles déjà effacées de la base restent comptées.
create or replace function archive_commit_day(
  p_day date, p_generation int, p_release_tag text, p_asset_name text, p_bytes bigint, p_sha256 text,
  p_snapshot_at timestamptz, p_counts jsonb, p_manifest jsonb, p_memory jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_old archive_days;
  v_missing int;
  v_articles int;
  v_memory int;
begin
  perform pg_advisory_xact_lock(55055, p_day - date '2000-01-01');

  if p_day > (now() at time zone 'UTC')::date - 31 then
    raise exception 'jour % trop récent pour l''archive (plus de 30 jours requis)', p_day;
  end if;
  if p_snapshot_at is null or p_snapshot_at > now() then
    raise exception 'instant de l''export invalide : %', p_snapshot_at;
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or p_generation is null or p_generation < 1 then
    raise exception 'empreinte SHA-256 ou génération invalide';
  end if;
  if jsonb_typeof(p_manifest) is distinct from 'array' then
    raise exception 'manifeste invalide';
  end if;

  select * into v_old from archive_days where day = p_day for update;
  if found then
    if v_old.sha256 = p_sha256 then
      return jsonb_build_object('day', p_day, 'unchanged', true, 'generation', v_old.generation);
    end if;
    if p_generation <= v_old.generation then
      raise exception 'jour % : génération % déjà dépassée (en place : %)', p_day, p_generation, v_old.generation;
    end if;
  end if;

  -- Effectifs : le manifeste reçu doit compter exactement ce que le fichier déclare
  select coalesce(sum((select count(*) from jsonb_object_keys(e -> 'articles'))), 0) into v_articles
  from jsonb_array_elements(p_manifest) e;
  if jsonb_array_length(p_manifest) is distinct from (p_counts ->> 'clusters')::int
     or v_articles is distinct from (p_counts ->> 'articles')::bigint then
    raise exception 'jour % : le manifeste compte % news / % articles, le fichier % / %', p_day,
      jsonb_array_length(p_manifest), v_articles, p_counts ->> 'clusters', p_counts ->> 'articles';
  end if;

  -- Une nouvelle génération ne peut pas oublier une news archivée encore en base
  select count(*) into v_missing
  from archive_manifest am join clusters c on c.id = am.cluster_id
  where am.day = p_day
    and not exists (select 1 from jsonb_array_elements(p_manifest) e where (e ->> 'id')::bigint = am.cluster_id);
  if v_missing > 0 then
    raise exception 'jour % : export partiel, % news archivées et encore en base n''y sont pas', p_day, v_missing;
  end if;

  -- Compteurs : on retire l'ancienne contribution des news reprises, puis on ajoute la nouvelle
  with old as (
    select k ->> 0 as dimension, k ->> 1 as key,
           -1 as news, case when (am.keys ->> 'n')::boolean then -1 else 0 end as notable
    from archive_manifest am
    cross join lateral jsonb_array_elements(am.keys -> 'k') k
    where (am.keys ->> 'v')::boolean
      and exists (select 1 from jsonb_array_elements(p_manifest) e where (e ->> 'id')::bigint = am.cluster_id)
  ), new as (
    select k ->> 0 as dimension, k ->> 1 as key,
           1 as news, case when (e -> 'keys' ->> 'n')::boolean then 1 else 0 end as notable
    from jsonb_array_elements(p_manifest) e
    cross join lateral jsonb_array_elements(e -> 'keys' -> 'k') k
    where (e -> 'keys' ->> 'v')::boolean
  ), delta as (
    select dimension, key, sum(news)::int as news, sum(notable)::int as notable
    from (select * from old union all select * from new) x
    where dimension in ('theme', 'sujet', 'acteur', 'media') and key is not null and key <> ''
    group by dimension, key
  )
  insert into daily_counts_long (day, dimension, key, news, notable)
  select p_day, dimension, key, news, notable from delta
  on conflict (day, dimension, key) do update
    set news = daily_counts_long.news + excluded.news, notable = daily_counts_long.notable + excluded.notable;
  delete from daily_counts_long where day = p_day and news <= 0 and notable <= 0;

  -- Manifeste
  insert into archive_manifest (cluster_id, day, generation, fingerprint, articles, notable, keys)
  select (e ->> 'id')::bigint, p_day, p_generation, e ->> 'fp', e -> 'articles', (e ->> 'notable')::boolean, e -> 'keys'
  from jsonb_array_elements(p_manifest) e
  on conflict (cluster_id) do update set day = excluded.day, generation = excluded.generation, fingerprint = excluded.fingerprint,
    articles = excluded.articles, notable = excluded.notable, keys = excluded.keys;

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

  insert into archive_days (day, generation, asset_name, release_tag, bytes, sha256, counts, archived_at, verified_at, needs_rearchive_at)
  values (p_day, p_generation, p_asset_name, p_release_tag, p_bytes, p_sha256, p_counts, p_snapshot_at, now(), null)
  on conflict (day) do update set generation = excluded.generation, asset_name = excluded.asset_name,
    release_tag = excluded.release_tag, bytes = excluded.bytes, sha256 = excluded.sha256, counts = excluded.counts,
    archived_at = excluded.archived_at, verified_at = excluded.verified_at,
    -- Une marque posée après l'export reste : la news a encore changé depuis
    needs_rearchive_at = case when archive_days.needs_rearchive_at > p_snapshot_at then archive_days.needs_rearchive_at end;

  return jsonb_build_object('day', p_day, 'unchanged', false, 'generation', p_generation,
                            'clusters', jsonb_array_length(p_manifest), 'articles', v_articles, 'memory', v_memory);
end;
$$;
revoke execute on function archive_commit_day(date, int, text, text, bigint, text, timestamptz, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function archive_commit_day(date, int, text, text, bigint, text, timestamptz, jsonb, jsonb, jsonb) to service_role;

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
-- News par thème et par mois (tendances longues) : compteurs de mémoire longue (news archivées, effacées ou
-- non) + news encore en base absentes du manifeste (jours récents, ou ajoutées après l'archive).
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
-- Purge. Reprise de 0053_base_regime.sql pour tout ce qui n'est pas une news ; pour les news, une seule règle,
-- conditionnée à l'archive (l'ancienne règle des p_days jours sans archive est supprimée).
create or replace function prune(p_days integer default 90)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  v_deleted int := 0;
  v_kept int := 0;
  v_texts int;
  v_marked int;
  v_runs int;
  r record;
begin
  if p_days < 30 then
    raise exception 'rétention trop courte : % jours (30 au moins)', p_days;
  end if;

  -- News de plus de 30 jours (ou sans mention depuis p_days jours) : effacées seulement si leur version exacte
  -- est dans une archive vérifiée. Toujours gardées : aimées (verdict = 1), dossiers, sources d'une date clé.
  for r in
    select c.id, am.day, am.fingerprint, am.articles, am.notable
    from clusters c
    join archive_manifest am on am.cluster_id = c.id
    join archive_days d on d.day = am.day
    where (c.first_at < now() - interval '30 days' or c.last_seen_at < now() - make_interval(days => p_days))
      and c.verdict is distinct from 1
      and c.dossier_id is null
      and not exists (
        select 1 from topic_milestones m
        where m.source_cluster_key = c.id::text and m.removed_at is null
      )
    order by c.id
    for update of c skip locked
  loop
    -- Verrou sur les articles : plus de texte modifié, de mention ou de post X rattaché pendant la vérification
    perform 1 from articles a where a.cluster_id = r.id for update;
    if archive_fingerprint(r.id) is not distinct from r.fingerprint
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
      update archive_days set needs_rearchive_at = coalesce(needs_rearchive_at, now()) where day = r.day;
      v_kept := v_kept + 1;
    end if;
  end loop;

  -- Texte complet des news gardées au-delà de 30 jours : vidé seulement si ce texte exact est archivé
  -- (une modification concurrente est revérifiée par l'UPDATE lui-même)
  update articles a set content = null
  from archive_manifest am, archive_days d, clusters c
  where am.cluster_id = a.cluster_id
    and d.day = am.day
    and c.id = a.cluster_id
    and c.first_at < now() - interval '30 days'
    and a.content is not null
    and (am.articles ->> a.id::text) is not distinct from md5(a.content);
  get diagnostics v_texts = row_count;

  -- Jours vérifiés où une news de plus de 30 jours n'est pas (ou plus) dans l'archive : à réarchiver
  update archive_days d set needs_rearchive_at = now()
  where d.needs_rearchive_at is null
    and d.day < (now() at time zone 'UTC')::date - 30
    and exists (
      select 1 from clusters c
      where c.first_at >= d.day::timestamp at time zone 'UTC'
        and c.first_at < (d.day + 1)::timestamp at time zone 'UTC'
        and (
          -- News effaçable absente du manifeste
          (not exists (select 1 from archive_manifest am where am.cluster_id = c.id)
           and c.verdict is distinct from 1 and c.dossier_id is null
           and not exists (select 1 from topic_milestones m where m.source_cluster_key = c.id::text and m.removed_at is null))
          -- Ou texte complet absent de l'archive (news gardée comprise)
          or exists (
            select 1 from articles a
            left join archive_manifest am on am.cluster_id = a.cluster_id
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
