-- Pulse Vision : place dans la base et délais des empreintes (accord d'Emmanuel du 22/12/2026).
--
-- 1. Texte complet des articles gardé 7 jours en base au lieu de 30. Un jour (UTC, par articles.first_seen_at) vieux
--    de plus de 7 jours pleins est copié dans le dépôt privé ManuDiat/pulse-vision-archives par
--    collector/archive-texts.ts, relu et vérifié texte par texte, et seulement alors article_texts_commit vide
--    articles.content, à condition que le md5 du texte en base soit toujours celui du fichier vérifié.
--    Rien d'autre n'est touché : titres, extraits, résumés, versions longues, notes et content_status restent.
--    content_status = 'ok' avec content null = texte rangé dans les archives.
--    prune et archive_export_page (0055) acceptent déjà un article sans texte.
-- 2. Délai propre aux fonctions de la collecte qui dépassaient les 8 s de l'API (empreintes de sens, résumé X).
--    Réservées à service_role ; le client de la collecte coupe à 60 s.
-- 3. db_size_bytes compte toutes les bases du serveur, comme le quota de 500 Mo.
-- 4. Sources refusées (403) ou déplacées (404), relayées par Google News.

-- ---------------------------------------------------------------------------------------------------------
-- 1. Textes rangés dans les archives

-- Un fichier par jour et par partie. Volontairement SANS clé étrangère vers articles ou clusters :
-- prune refuse tout effacement si une table liée aux news apparaît (garde-fou de 0055).
create table if not exists article_text_files (
  day date not null,
  part int not null check (part > 0),
  release_tag text not null,
  asset_name text not null,
  bytes bigint not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  texts int not null check (texts > 0),
  cleared int not null,
  verified_at timestamptz not null default now(),
  primary key (day, part)
);
comment on table article_text_files is 'Textes complets d''articles rangés dans pulse-vision-archives (fichiers relus et vérifiés), puis vidés de articles.content';
alter table article_text_files enable row level security;
revoke all on article_text_files from anon, authenticated;
grant select, insert on article_text_files to service_role;

-- Premier jour (UTC) dont les textes restent en base : 7 jours pleins, plus le jour en cours
create or replace function article_texts_cutoff() returns date
language sql stable
set search_path = public
as $$ select (now() at time zone 'UTC')::date - 7 $$;

-- Jours qui ont encore des textes à ranger, avec la prochaine partie libre
create or replace function article_texts_todo(p_limit int default 40)
returns table (day date, texts int, next_part int)
language sql stable
set search_path = public
set statement_timeout = '55s'
as $$
  select d.day, d.texts, coalesce((select max(f.part) from article_text_files f where f.day = d.day), 0) + 1
  from (
    select (a.first_seen_at at time zone 'UTC')::date as day, count(*)::int as texts
    from articles a
    where a.content is not null
      and a.first_seen_at < article_texts_cutoff()::timestamp at time zone 'UTC'
    group by 1
  ) d
  order by d.day
  limit least(greatest(coalesce(p_limit, 40), 1), 100)
$$;

-- Textes d'un jour, page par page (par id)
create or replace function article_texts_page(p_day date, p_after bigint default 0, p_limit int default 200)
returns table (id bigint, cluster_id bigint, url text, title text, content text, md5 text)
language sql stable
set search_path = public
set statement_timeout = '55s'
as $$
  select a.id, a.cluster_id, a.url, a.title, a.content, md5(a.content)
  from articles a
  where a.first_seen_at >= p_day::timestamp at time zone 'UTC'
    and a.first_seen_at < (p_day + 1)::timestamp at time zone 'UTC'
    and p_day < article_texts_cutoff()
    and a.content is not null
    and a.id > p_after
  order by a.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

-- Enregistre un fichier relu et vérifié, puis vide les textes qu'il contient, dans la même transaction.
-- p_items : [{"id": 1, "md5": "…"}]. Un texte changé depuis l'export garde sa valeur (md5 différent).
create or replace function article_texts_commit(
  p_day date, p_part int, p_release_tag text, p_asset_name text, p_bytes bigint, p_sha256 text, p_items jsonb
) returns int
language plpgsql
set search_path = public
set statement_timeout = '55s'
as $$
declare
  v_known text;
  v_texts int;
  v_cleared int;
begin
  if p_day is null or p_day >= article_texts_cutoff() then
    raise exception 'Jour % trop récent : ses textes restent en base', p_day;
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Liste de textes absente';
  end if;
  perform pg_advisory_xact_lock(hashtext('article_texts_commit'));
  select f.sha256 into v_known from article_text_files f where f.day = p_day and f.part = p_part;
  if found then
    -- Déjà enregistré (réponse perdue au premier essai)
    if v_known = p_sha256 then return 0; end if;
    raise exception 'Partie % du % déjà enregistrée avec un autre fichier', p_part, p_day;
  end if;
  select count(distinct (i ->> 'id')::bigint) into v_texts
  from jsonb_array_elements(p_items) i where i ->> 'md5' ~ '^[0-9a-f]{32}$';
  if v_texts = 0 or v_texts <> jsonb_array_length(p_items) then
    raise exception 'Liste de textes vide, en double ou mal formée';
  end if;

  update articles a set content = null
  from (select (i ->> 'id')::bigint as id, i ->> 'md5' as md5 from jsonb_array_elements(p_items) i) t
  where a.id = t.id
    and a.content is not null
    and md5(a.content) = t.md5
    and a.first_seen_at >= p_day::timestamp at time zone 'UTC'
    and a.first_seen_at < (p_day + 1)::timestamp at time zone 'UTC';
  get diagnostics v_cleared = row_count;

  insert into article_text_files (day, part, release_tag, asset_name, bytes, sha256, texts, cleared)
  values (p_day, p_part, p_release_tag, p_asset_name, p_bytes, p_sha256, v_texts, v_cleared);
  return v_cleared;
end;
$$;

revoke execute on function article_texts_cutoff() from public, anon, authenticated;
revoke execute on function article_texts_todo(int) from public, anon, authenticated;
revoke execute on function article_texts_page(date, bigint, int) from public, anon, authenticated;
revoke execute on function article_texts_commit(date, int, text, text, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function article_texts_cutoff() to service_role;
grant execute on function article_texts_todo(int) to service_role;
grant execute on function article_texts_page(date, bigint, int) to service_role;
grant execute on function article_texts_commit(date, int, text, text, bigint, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- 2. Délais (l'API applique le réglage de la fonction à tout l'appel)

alter function embedding_todo(text, int, int) set statement_timeout = '55s';
alter function embedding_purge(int) set statement_timeout = '55s';
alter function embedding_save(text, jsonb) set statement_timeout = '55s';
alter function semantic_links_link(real, int) set statement_timeout = '55s';
alter function semantic_links_purge() set statement_timeout = '55s';
alter function question_candidates_refresh(text, real, int) set statement_timeout = '55s';
alter function refresh_x_stats(int) set statement_timeout = '55s';

-- ---------------------------------------------------------------------------------------------------------
-- 3. Taille réelle, toutes bases comprises (le quota gratuit compte leur somme)

create or replace function db_size_bytes() returns bigint
language sql stable
security definer
set search_path = public
as $$ select sum(pg_database_size(d.oid))::bigint from pg_database d $$;
revoke execute on function db_size_bytes() from public, anon, authenticated;
grant execute on function db_size_bytes() to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- 4. Sources : HPCwire et Tech Funding News refusent les robots (403) ; LAION n'a plus de flux (404)

update sources s
set name = v.name, url = v.url, etag = null, last_modified = null, last_error = null, last_status = null, consecutive_errors = 0
from (values
  ('https://www.hpcwire.com/feed/', 'HPCwire (via Google News)', 'https://news.google.com/rss/search?q=site%3Ahpcwire.com+AI+when%3A7d&hl=en-US&gl=US&ceid=US:en'),
  ('https://techfundingnews.com/feed/', 'Tech Funding News (via Google News)', 'https://news.google.com/rss/search?q=site%3Atechfundingnews.com+AI+when%3A7d&hl=en-US&gl=US&ceid=US:en'),
  ('https://laion.ai/blog/rss.xml', 'LAION (via Google News)', 'https://news.google.com/rss/search?q=site%3Alaion.ai+when%3A7d&hl=en-US&gl=US&ceid=US:en')
) as v (old_url, name, url)
where s.url = v.old_url
  and not exists (select 1 from sources o where o.url = v.url);

notify pgrst, 'reload schema';
