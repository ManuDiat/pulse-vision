-- Pulse Vision : 30 jours complets + mémoire longue + archive froide (décision d'Emmanuel, 2026-11-30).
--
-- 1. Archive froide : chaque jour (UTC, par clusters.first_at) de plus de 30 jours est exporté en JSON gzip
--    dans une Release du dépôt privé ManuDiat/pulse-vision-archives (collector/archive.ts, workflow archive.yml),
--    puis retéléchargé et recompté. Seul un jour vérifié entre dans archive_days.
-- 2. Mémoire longue : une fiche légère par news notable (news_memory) et des compteurs par jour
--    (daily_counts_long), gardés sans limite, remplis au moment où le jour est vérifié (archive_commit_day).
-- 3. prune : au-delà de 30 jours, une news n'est effacée que si son jour est archivé et vérifié (et sa fiche
--    écrite quand elle est notable) ; le texte complet des articles n'est vidé qu'à la même condition.
--    L'ancienne règle des p_days (90) jours reste telle quelle.

-- ---------------------------------------------------------------------------------------------------------
-- Jours archivés et vérifiés
create table if not exists archive_days (
  day date primary key,
  asset_name text not null,
  release_tag text not null,
  bytes bigint not null,
  clusters int not null,
  articles int not null,
  -- Instant de la photo exportée : ce qui a été ajouté ou revu après n'est pas dans l'archive
  archived_at timestamptz not null,
  verified_at timestamptz
);
alter table archive_days enable row level security;
revoke all on archive_days from anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- News notable : celle qu'on garde en fiche pour toujours.
-- Seuil mesuré le 2026-11-30 sur 5 447 news (15 au 30/11) : 1 218 notables, soit 22 % (20 à 29 % par jour plein).
--   - aimée par Emmanuel (verdict = 1), toujours ;
--   - sinon, jamais une news masquée par l'IA ni écartée par Emmanuel, et au moins un de :
--     reprise par 2 sources ou plus (12 % à elle seule), rattachée à un dossier,
--     pertinence >= 55 (la moitié haute du palier 50-60, où se range la notation « dans tes goûts »),
--     ampleur IA portée + conséquence >= 3 (sur 4).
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
-- Export d'un jour pour l'archive : toutes les colonnes des news sauf les vecteurs de recherche (tsvector),
-- celles présentes à l'instant de la photo. Lu par pages (ordre stable par id).
create or replace function archive_export_clusters(p_day date, p_snapshot_at timestamptz)
returns setof jsonb
language sql
stable
set search_path = public
as $$
  select to_jsonb(c) - 'search_fr' - 'search_en'
  from clusters c
  where c.first_at >= p_day::timestamp at time zone 'UTC'
    and c.first_at < (p_day + 1)::timestamp at time zone 'UTC'
    and c.first_seen_at <= p_snapshot_at
  order by c.id
$$;
revoke execute on function archive_export_clusters(date, timestamptz) from public, anon, authenticated;
grant execute on function archive_export_clusters(date, timestamptz) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Enregistre un jour dont l'archive a été téléversée puis relue : recompte en base (même photo que l'export),
-- refuse si les nombres diffèrent, écrit les fiches et les compteurs, puis marque le jour vérifié. Tout ou rien.
-- p_actors : {"<cluster_id>": ["openai", "google"], ...}, calculé par le script avec src/lib/actors.ts.
create or replace function archive_commit_day(
  p_day date, p_release_tag text, p_asset_name text, p_bytes bigint,
  p_clusters int, p_articles int, p_snapshot_at timestamptz, p_actors jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_from timestamptz := p_day::timestamp at time zone 'UTC';
  v_to timestamptz := (p_day + 1)::timestamp at time zone 'UTC';
  v_clusters int;
  v_articles int;
  v_memory int;
begin
  if p_day > (now() at time zone 'UTC')::date - 31 then
    raise exception 'jour % trop récent pour l''archive (plus de 30 jours requis)', p_day;
  end if;
  if p_snapshot_at is null or p_snapshot_at > now() then
    raise exception 'photo de l''export invalide : %', p_snapshot_at;
  end if;

  select count(*) into v_clusters from clusters c
  where c.first_at >= v_from and c.first_at < v_to and c.first_seen_at <= p_snapshot_at;
  select count(*) into v_articles from articles a join clusters c on c.id = a.cluster_id
  where c.first_at >= v_from and c.first_at < v_to and c.first_seen_at <= p_snapshot_at and a.first_seen_at <= p_snapshot_at;
  if v_clusters <> p_clusters or v_articles <> p_articles then
    raise exception 'jour % : l''archive compte % news / % articles, la base % / %', p_day, p_clusters, p_articles, v_clusters, v_articles;
  end if;

  -- Fiches des news notables du jour
  delete from news_memory where archive_day = p_day;
  insert into news_memory (cluster_id, first_at, title, title_vo, category, relevance, popularity, scope, consequence,
                           source_count, main_url, main_source, media, topics, dossier_id, dossier_title, verdict, archive_day)
  select c.id, c.first_at, coalesce(nullif(c.title_fr, ''), c.title), coalesce(nullif(c.title_full, ''), c.title),
         c.category, c.relevance, c.popularity, c.scope, c.consequence, c.source_count,
         main.url, main.outlet, coalesce(med.names, '{}'), coalesce(tp.ids, '{}'), c.dossier_id, d.title_fr, c.verdict, p_day
  from clusters c
  left join dossiers d on d.id = c.dossier_id
  -- Article principal : comme la carte du site, la rédaction la plus fiable (pas un post X sauf news X seule)
  left join lateral (
    select a.url,
           case when s.kind = 'rss' and a.origin_host is not null then coalesce(nullif(a.origin_name, ''), s.name) else s.name end as outlet
    from articles a join mentions m on m.article_id = a.id join sources s on s.id = m.source_id
    where a.cluster_id = c.id
    order by case when s.kind = 'x' and not coalesce(c.x_only, false) then 1 else 0 end, s.reliability desc, a.id
    limit 1
  ) main on true
  left join lateral (
    select (array_agg(o.outlet order by o.outlet))[1:10] as names from (
      select distinct case when s.kind = 'rss' and a.origin_host is not null then coalesce(nullif(a.origin_name, ''), s.name) else s.name end as outlet
      from articles a join mentions m on m.article_id = a.id join sources s on s.id = m.source_id
      where a.cluster_id = c.id and s.kind <> 'x'
    ) o
  ) med on true
  left join lateral (select array_agg(ct.topic_id order by ct.topic_id) as ids from cluster_topics ct where ct.cluster_id = c.id) tp on true
  where c.first_at >= v_from and c.first_at < v_to and c.first_seen_at <= p_snapshot_at
    and news_notable(c)
  on conflict (cluster_id) do update set
    first_at = excluded.first_at, title = excluded.title, title_vo = excluded.title_vo, category = excluded.category,
    relevance = excluded.relevance, popularity = excluded.popularity, scope = excluded.scope, consequence = excluded.consequence,
    source_count = excluded.source_count, main_url = excluded.main_url, main_source = excluded.main_source, media = excluded.media,
    topics = excluded.topics, dossier_id = excluded.dossier_id, dossier_title = excluded.dossier_title, verdict = excluded.verdict,
    archive_day = excluded.archive_day;
  get diagnostics v_memory = row_count;

  -- Compteurs du jour
  delete from daily_counts_long where day = p_day;
  with v as (
    select c.id, c.category, news_notable(c) as notable from clusters c
    where c.first_at >= v_from and c.first_at < v_to and c.first_seen_at <= p_snapshot_at
      and coalesce(c.source_count, 0) > 0 and (c.verdict = 1 or (c.verdict is null and c.ai_hidden is null))
  ), keys as (
    select 'theme' as dimension, v.category as key, v.id, v.notable from v where v.category is not null
    union all
    select distinct 'sujet', ct.topic_id::text, v.id, v.notable from v join cluster_topics ct on ct.cluster_id = v.id
    union all
    select distinct 'acteur', act.slug, v.id, v.notable
    from v cross join lateral jsonb_array_elements_text(coalesce(p_actors -> v.id::text, '[]'::jsonb)) as act(slug)
    union all
    select distinct 'media',
           case when s.kind = 'rss' and a.origin_host is not null then coalesce(nullif(a.origin_name, ''), s.name) else s.name end,
           v.id, v.notable
    from v join articles a on a.cluster_id = v.id join mentions m on m.article_id = a.id join sources s on s.id = m.source_id
    where s.kind <> 'x'
  )
  insert into daily_counts_long (day, dimension, key, news, notable)
  select p_day, dimension, key, count(distinct id), count(distinct id) filter (where notable)
  from keys where key is not null group by dimension, key;

  insert into archive_days (day, asset_name, release_tag, bytes, clusters, articles, archived_at, verified_at)
  values (p_day, p_asset_name, p_release_tag, p_bytes, p_clusters, p_articles, p_snapshot_at, now())
  on conflict (day) do update set asset_name = excluded.asset_name, release_tag = excluded.release_tag, bytes = excluded.bytes,
    clusters = excluded.clusters, articles = excluded.articles, archived_at = excluded.archived_at, verified_at = excluded.verified_at;

  return jsonb_build_object('day', p_day, 'clusters', v_clusters, 'articles', v_articles, 'memory', v_memory);
end;
$$;
revoke execute on function archive_commit_day(date, text, text, bigint, int, int, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function archive_commit_day(date, text, text, bigint, int, int, timestamptz, jsonb) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- News par thème et par mois (tendances longues) : compteurs gardés pour les jours archivés,
-- comptage direct dans clusters pour les autres. Une ligne par source : le site additionne.
create or replace function theme_months(p_months int default 12)
returns table (month date, category text, news int)
language sql
stable
set search_path = public
as $$
  with lim as (
    select (date_trunc('month', now() at time zone 'UTC') - make_interval(months => greatest(1, least(coalesce(p_months, 12), 36)) - 1))::date as since
  )
  select date_trunc('month', l.day)::date, l.key, sum(l.news)::int
  from daily_counts_long l, lim
  where l.dimension = 'theme' and l.day >= lim.since
  group by 1, 2
  union all
  select date_trunc('month', c.first_at at time zone 'UTC')::date, c.category, count(*)::int
  from clusters c, lim
  where c.first_at >= lim.since::timestamp at time zone 'UTC'
    and c.category is not null and coalesce(c.source_count, 0) > 0
    and (c.verdict = 1 or (c.verdict is null and c.ai_hidden is null))
    and not exists (
      select 1 from archive_days d
      where d.verified_at is not null and d.day = (c.first_at at time zone 'UTC')::date
    )
  group by 1, 2
$$;
revoke execute on function theme_months(int) from public, anon, authenticated;
grant execute on function theme_months(int) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Purge : reprise à l'identique de 0053_base_regime.sql, plus la règle des 30 jours conditionnée à l'archive.
create or replace function prune(p_days integer default 90)
returns jsonb
language plpgsql
set search_path to 'public'
as $function$
declare
  v_clusters int;
  v_archived int;
  v_texts int;
  v_runs int;
begin
  if p_days < 7 then
    raise exception 'rétention trop courte : % jours', p_days;
  end if;
  -- Ancienne règle, inchangée : au-delà de p_days jours sans nouvelle mention
  delete from clusters c
  where c.last_seen_at < now() - make_interval(days => p_days)
    and c.verdict is distinct from 1
    and not exists (
      select 1 from topic_milestones m
      where m.source_cluster_key = c.id::text and m.removed_at is null
    );
  get diagnostics v_clusters = row_count;

  -- Règle des 30 jours (first_at) : seulement si le jour est archivé et vérifié, que la news n'a pas bougé
  -- depuis la photo de l'archive, et que sa fiche de mémoire longue existe quand elle est notable.
  -- Toujours gardées : aimées (verdict = 1), rattachées à un dossier, sources d'une date clé.
  delete from clusters c
  using archive_days d
  where d.verified_at is not null
    and c.first_at >= d.day::timestamp at time zone 'UTC'
    and c.first_at < (d.day + 1)::timestamp at time zone 'UTC'
    and c.first_at < now() - interval '30 days'
    and c.first_seen_at <= d.archived_at
    and c.last_seen_at <= d.archived_at
    and c.verdict is distinct from 1
    and c.dossier_id is null
    and not exists (
      select 1 from topic_milestones m
      where m.source_cluster_key = c.id::text and m.removed_at is null
    )
    and (not news_notable(c) or exists (select 1 from news_memory nm where nm.cluster_id = c.id));
  get diagnostics v_archived = row_count;

  -- Texte complet des news gardées au-delà de 30 jours : vidé seulement s'il est dans une archive vérifiée
  update articles a set content = null
  from clusters c, archive_days d
  where a.cluster_id = c.id
    and a.content is not null
    and d.verified_at is not null
    and c.first_at >= d.day::timestamp at time zone 'UTC'
    and c.first_at < (d.day + 1)::timestamp at time zone 'UTC'
    and c.first_at < now() - interval '30 days'
    and c.first_seen_at <= d.archived_at
    and a.first_seen_at <= d.archived_at;
  get diagnostics v_texts = row_count;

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

  return jsonb_build_object('clusters_deleted', v_clusters, 'archived_deleted', v_archived, 'texts_cleared', v_texts,
                            'runs_deleted', v_runs);
end;
$function$;
