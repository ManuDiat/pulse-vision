-- Pulse Vision : vues qui demandent de l'historique (2026-11-29). Aucun appel IA, seulement des comptages en lecture.
-- Les news sont effacées après 90 jours : ces fonctions comptent dans la base, côté serveur, pour éviter
-- de charger des dizaines de milliers de lignes dans une page.

-- News visibles, comme dans les vues du site (src/lib/viewdata.ts)
create or replace function _view_visible(c clusters)
returns boolean
language sql
immutable
set search_path = public
as $$
  select c.source_count > 0 and not c.x_only and c.scored_at is not null
     and (c.kind is null or c.kind <> 'depot')
     and (c.verdict = 1 or (c.verdict is null and c.ai_hidden is null))
$$;

-- Nombre de news par jour (heure de Dubaï), par thème et par sujet suivi, sur les p_days derniers jours.
-- Sert à « Courbe de 90 jours » et « Sujets jumeaux ».
create or replace function daily_counts(p_days int default 90)
returns table (day date, dimension text, key text, label text, n int)
language sql
stable
set search_path = public
as $$
  with c as (
    select c.id, c.category, (c.first_at at time zone 'Asia/Dubai')::date as day
    from clusters c
    -- p_days jours locaux, aujourd'hui compris, jamais avant la première collecte (27/11 minuit, heure locale)
    where c.first_at >= greatest(
        timestamptz '2026-11-27 00:00:00+04',
        ((now() at time zone 'Asia/Dubai')::date - (least(greatest(p_days, 1), 120) - 1))::timestamp at time zone 'Asia/Dubai')
      and c.first_at <= now()
      and _view_visible(c)
  )
  select c.day, 'total', 'all', 'Toutes les news', count(*)::int from c group by c.day
  union all
  select c.day, 'category', cat.slug, cat.name, count(*)::int
  from c join categories cat on cat.slug = c.category
  group by c.day, cat.slug, cat.name
  union all
  select c.day, 'topic', t.slug, t.name, count(distinct c.id)::int
  from c join cluster_topics ct on ct.cluster_id = c.id join topics t on t.id = ct.topic_id
  where t.archived_at is null
  group by c.day, t.slug, t.name
$$;

-- Mots des titres français par semaine (lundi, heure de Dubaï) : nombre de news dont le titre emploie le mot.
-- Mots de 5 lettres ou plus, présents dans au moins 3 news sur la période ; le tri des mots vides se fait sur le site.
create or replace function title_word_weeks(p_weeks int default 8)
returns table (week_start date, word text, n int)
language sql
stable
set search_path = public
as $$
  with c as (
    select c.id, date_trunc('week', c.first_at at time zone 'Asia/Dubai')::date as week_start, lower(c.title_fr) as t
    from clusters c
    where c.first_at >= date_trunc('week', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai' - make_interval(weeks => least(greatest(p_weeks, 1), 13) - 1)
      and c.title_fr is not null
      and _view_visible(c)
  ),
  w as (
    select distinct c.week_start, c.id, m[1] as word
    from c, regexp_matches(c.t, '([[:alpha:][:digit:]][[:alpha:][:digit:]-]*[[:alpha:][:digit:]])', 'g') as m
    where length(m[1]) >= 5
  ),
  kept as (
    select word from w group by word having count(*) >= 3
  )
  select w.week_start, w.word, count(*)::int
  from w join kept using (word)
  group by w.week_start, w.word
$$;

-- Habitudes des rédactions : nombre de news par rédaction (même clé que mention_publisher) et par thème,
-- pour les articles entrés dans Pulse entre p_from et p_to. Sert à « Hors habitude ».
create or replace function publisher_theme_counts(p_from timestamptz, p_to timestamptz)
returns table (key text, category text, n int)
language sql
stable
set search_path = public
as $$
  select mention_publisher(s.kind, s.url, s.id, a.origin_host) as key, c.category, count(distinct c.id)::int
  from mentions m
  join sources s on s.id = m.source_id and s.kind = 'rss'
  join articles a on a.id = m.article_id
  join clusters c on c.id = a.cluster_id
  where m.first_seen_at >= p_from and m.first_seen_at < p_to
    and c.category is not null
    and _view_visible(c)
  group by 1, 2
$$;

revoke execute on function _view_visible(clusters) from public, anon, authenticated;
revoke execute on function daily_counts(int) from public, anon, authenticated;
revoke execute on function title_word_weeks(int) from public, anon, authenticated;
revoke execute on function publisher_theme_counts(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function _view_visible(clusters) to service_role;
grant execute on function daily_counts(int) to service_role;
grant execute on function title_word_weeks(int) to service_role;
grant execute on function publisher_theme_counts(timestamptz, timestamptz) to service_role;

-- « Il y a un mois » relit la photo du classement prise il y a un mois : les photos sont gardées 35 jours (au lieu de 30).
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

  -- Données des vues : photos du classement 35 jours, suites de fil et relevés X 30 jours, compteurs des flux 90 jours
  delete from rank_snapshots where at < now() - interval '35 days';
  delete from source_days where day < (now() - interval '90 days')::date;
  delete from x_thread_parts where posted_at < now() - interval '30 days';
  delete from x_post_snapshots where at < now() - interval '30 days';

  return jsonb_build_object('clusters_deleted', v_clusters, 'runs_deleted', v_runs);
end;
$function$;

-- Titres corrigés par les rédactions (vue « Index des rectifications ») : le 29/11, la plupart des relevés montraient
-- deux titres identiques (seule la forme normalisée avait changé) ou un titre Google News coupé à deux longueurs.
-- Forme de comparaison : sans espaces en trop, casse, variantes de tiret ni points de suspension finaux.
create or replace function _title_core(t text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(regexp_replace(regexp_replace(regexp_replace(btrim(coalesce(t, '')),
    '[[:space:]\u00a0\u200b\u200c\u200d\ufeff]+', ' ', 'g'),
    '[\u2010\u2011\u2012\u2013\u2014]', '-', 'g'),
    '\s*(…|\.\.\.)\s*$', ''))
$$;
revoke execute on function _title_core(text) from public, anon, authenticated;
grant execute on function _title_core(text) to service_role;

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
  v_old_core text;
  v_new_core text;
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
        v_old_core := _title_core(v_title);
        v_new_core := _title_core(it->>'title');
        if v_new_core <> v_old_core and left(v_old_core, length(v_new_core)) = v_new_core then
          -- Simple coupe d'un titre tronqué (Google News coupe à des longueurs variables) : on garde le titre le plus long
          update articles set title_norm = it->>'title_norm' where id = v_article_id;
        else
          -- Ne garder que les vraies corrections : ni espaces, casse ou tirets, ni titre complété, ni retour à une version déjà vue
          if v_new_core <> v_old_core and left(v_new_core, length(v_old_core)) <> v_old_core
             and not exists (select 1 from revisions r where r.article_id = v_article_id and _title_core(r.old_value) = v_new_core)
             and (select count(*) from revisions r where r.article_id = v_article_id) < 3 then
            insert into revisions (cluster_id, article_id, field, old_value, new_value)
            values (v_cluster_id, v_article_id, 'article_title', v_title, left(it->>'title', 500));
          end if;
          update articles set title = left(it->>'title', 500), title_norm = it->>'title_norm' where id = v_article_id;
        end if;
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


-- Nettoyage des relevés déjà faits : changements invisibles, titres seulement coupés ou complétés
delete from revisions
where field = 'article_title'
  and (_title_core(old_value) = _title_core(new_value)
       or left(_title_core(old_value), length(_title_core(new_value))) = _title_core(new_value)
       or left(_title_core(new_value), length(_title_core(old_value))) = _title_core(old_value));
