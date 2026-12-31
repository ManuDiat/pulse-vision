-- Nettoyage (prune) : une seule news modifiée après son archive bloquait l'effacement de tout son jour jusqu'à
-- l'archive du lendemain (constaté du 28 au 31/12 : ~400 à 900 news effacées par jour, base de 436 à 452 Mo sur 500).
-- 1. archive_manifest.changed_at : la news qui ne correspond plus à son archive est notée et sautée ; les autres news
--    du jour restent effaçables, chacune toujours comparée à son empreinte. archive_commit_day réécrit le manifeste
--    à chaque archive : la note disparaît d'elle-même.
-- 2. Une news encore vue dans un flux depuis moins de 2 jours n'est pas candidate (last_seen_at change à chaque collecte).
-- 3. Délai de 55 s au lieu de 8 (7 collectes sur 23 en délai dépassé le 29/12).
-- 4. Même délai pour les fonctions d'archive : prune tient le verrou d'un jour jusqu'à la fin de sa transaction,
--    l'archive doit pouvoir l'attendre plus de 8 s.
-- Le reste de prune est inchangé (copie de 0075). Va avec embed.ts : empreintes gardées 35 jours au lieu de 30, pour
-- qu'elles ne disparaissent plus entre l'archive (31e jour) et l'effacement.

alter table archive_manifest add column if not exists changed_at timestamptz;

create or replace function prune(p_days integer default 90)
returns jsonb
language plpgsql
set search_path to 'public'
set timezone = 'UTC'
set statement_timeout = '55s'
as $function$
declare
  -- Toutes les clés étrangères qui mènent, directement ou par cascade, à clusters : exactement celles-ci.
  -- Effacées avec la news et archivées : articles, mentions, x_posts, cluster_topics, cluster_embeddings, revisions,
  -- semantic_links, question_hits, cluster_first_rank. Données de travail : question_candidates, rank_snapshots,
  -- x_post_snapshots. Ajoutées le 07/12 (bloquaient tout effacement depuis le 30/11), effacées ou détachées sans
  -- archive : cluster_reads (0066, ce que la carte montrait à la dernière lecture, sans objet une fois la news effacée),
  -- events, event_candidates, event_milestones, event_rank_shadow et clusters.event_id (0060, rang miroir sans effet
  -- sur le site ; un événement perd sa news, ses paires candidates partent avec elle). Une autre liste (table
  -- ajoutée, action changée) : prune refuse d'effacer quoi que ce soit.
  v_expected constant text[] := array[
    'articles(cluster_id)>clusters:c', 'cluster_embeddings(cluster_id)>clusters:c', 'cluster_first_rank(cluster_id)>clusters:c',
    'cluster_reads(cluster_id)>clusters:c',
    'cluster_topics(article_id)>articles:n', 'cluster_topics(cluster_id)>clusters:c',
    'clusters(event_id)>events:n', 'event_candidates(a)>clusters:c', 'event_candidates(b)>clusters:c',
    'event_milestones(cluster_id)>clusters:n', 'event_milestones(event_id)>events:c', 'event_rank_shadow(event_id)>events:c',
    'events(cluster_id)>clusters:n',
    'mentions(article_id)>articles:c',
    'question_candidates(cluster_id)>clusters:c', 'question_hits(cluster_id)>clusters:c', 'rank_snapshots(cluster_id)>clusters:c',
    'revisions(article_id)>articles:c', 'revisions(cluster_id)>clusters:c', 'semantic_links(a)>clusters:c',
    'semantic_links(b)>clusters:c', 'x_post_snapshots(tweet_id)>x_posts:c', 'x_posts(article_id)>articles:c'];
  v_actual text[];
  v_budget int := 200;
  v_deleted int := 0;
  v_kept int := 0;
  v_busy int := 0;
  v_marked date[] := '{}';
  v_texts int;
  v_runs int;
  v_ok boolean;
  d record;
  r record;
begin
  if p_days is null or p_days < 30 then
    raise exception 'rétention invalide : % jours (30 au moins)', p_days;
  end if;

  -- Garde-fou : ce que l'effacement d'une news emporte doit être exactement ce que l'archive couvre
  with recursive dep(rel) as (
    select 'public.clusters'::regclass::oid
    union
    select k.conrelid from pg_constraint k join dep on k.confrelid = dep.rel where k.contype = 'f'
  )
  select coalesce(array_agg(s.x order by s.x collate "C"), '{}') into v_actual
  from (
    select k.conrelid::regclass::text || '(' ||
           (select string_agg(t.attname, ',' order by t.attnum) from pg_attribute t where t.attrelid = k.conrelid and t.attnum = any (k.conkey))
           || ')>' || k.confrelid::regclass::text || ':' || k.confdeltype::text as x
    from pg_constraint k
    where k.contype = 'f' and k.confrelid in (select rel from dep)
  ) s;
  if exists (select unnest(v_actual) except select unnest(v_expected))
     or exists (select unnest(v_expected) except select unnest(v_actual)) then
    raise exception 'prune : les tables liées aux news ont changé, aucun effacement (attendu : %, trouvé : %). Revoir archive_doc, prune et cette liste.',
      v_expected, v_actual;
  end if;

  -- 1. News : jour par jour, sous le verrou du jour (le même que archive_commit_day), pris avant tout autre
  for d in
    select ad.day from archive_days ad
    where exists (select 1 from archive_manifest am where am.day = ad.day and am.changed_at is null)
    order by ad.day
  loop
    exit when v_budget <= 0;
    if not pg_try_advisory_xact_lock(55055, d.day - date '2000-01-01') then
      v_busy := v_busy + 1;
      continue;
    end if;
    -- Sous le verrou, l'archive du jour et son manifeste ne changent plus. Le jour peut attendre une nouvelle archive
    -- (revision > archived_revision) : chaque news est comparée à l'empreinte du fichier en place, seule une news
    -- identique à sa version archivée est effacée.

    for r in
      select c.id, am.fingerprint, am.articles, am.links, am.notable
      from archive_manifest am
      join clusters c on c.id = am.cluster_id
      where am.day = d.day
        -- Déjà constatée différente : elle attend la prochaine archive de son jour
        and am.changed_at is null
        -- Encore vue dans un flux ces deux derniers jours : elle changerait après chaque archive, on attend le calme
        and c.last_seen_at < now() - interval '2 days'
        and (c.first_at < now() - interval '30 days' or c.last_seen_at < now() - make_interval(days => p_days))
        and c.verdict is distinct from 1
        and c.dossier_id is null
        and not exists (select 1 from topic_milestones m where m.source_cluster_key = c.id::text and m.removed_at is null)
        and not exists (select 1 from question_hits h where h.cluster_id = c.id)
      order by c.id
      limit v_budget
      for update of c skip locked
    loop
      v_budget := v_budget - 1;
      -- Verrous sur tout ce que l'archive couvre : plus de modification ni de rattachement (les clés étrangères
      -- bloquent les insertions d'enfants) jusqu'à la fin de la transaction, puis recalcul de l'empreinte
      perform 1 from articles a where a.cluster_id = r.id order by a.id for update;
      perform 1 from mentions m join articles a on a.id = m.article_id where a.cluster_id = r.id order by m.id for update of m;
      perform 1 from x_posts x join articles a on a.id = x.article_id where a.cluster_id = r.id order by x.tweet_id for update of x;
      perform 1 from cluster_topics t where t.cluster_id = r.id order by t.topic_id for update;
      perform 1 from cluster_embeddings e where e.cluster_id = r.id for update;
      perform 1 from revisions v
      where v.cluster_id = r.id or v.article_id in (select a.id from articles a where a.cluster_id = r.id)
      order by v.id for update of v;
      perform 1 from semantic_links l where l.a = r.id or l.b = r.id order by l.a, l.b for update;
      perform 1 from question_hits h where h.cluster_id = r.id order by h.question_id for update;
      perform 1 from cluster_first_rank f where f.cluster_id = r.id for update;

      if md5(archive_doc(r.id)::text) is not distinct from r.fingerprint
         and not exists (
           select 1 from articles a
           where a.cluster_id = r.id and a.content is not null
             and (r.articles ->> a.id::text) is distinct from md5(a.content))
         and not exists (select 1 from unnest(archive_links(r.id)) l where not (md5(l) = any (r.links)))
         and (not r.notable or exists (select 1 from news_memory nm where nm.cluster_id = r.id))
      then
        -- Revérification juste avant l'effacement, news verrouillée : toujours pas aimée, ni dossier, ni source
        -- d'une date clé (clé texte sans clé étrangère), ni retenue pour une question
        select c.verdict is distinct from 1 and c.dossier_id is null into v_ok from clusters c where c.id = r.id;
        if coalesce(v_ok, false)
           and not exists (select 1 from topic_milestones m where m.source_cluster_key = r.id::text and m.removed_at is null)
           and not exists (select 1 from question_hits h where h.cluster_id = r.id) then
          delete from clusters where id = r.id;
          delete from archive_manifest where cluster_id = r.id;
          v_deleted := v_deleted + 1;
        end if;
      else
        update archive_manifest set changed_at = now() where cluster_id = r.id;
        update archive_days set revision = revision + 1 where day = d.day;
        v_marked := v_marked || d.day;
        v_kept := v_kept + 1;
      end if;
    end loop;
  end loop;

  -- 2. Texte complet des news gardées au-delà de 30 jours : vidé seulement si ce texte exact est archivé.
  -- Lot borné, articles verrouillés (ceux déjà pris ailleurs attendent le passage suivant) ; le md5 est
  -- recomparé par l'UPDATE lui-même.
  with picked as (
    select a.id
    from articles a
    join clusters c on c.id = a.cluster_id
    join archive_manifest am on am.cluster_id = a.cluster_id
    where c.first_at < now() - interval '30 days'
      and a.content is not null
      and (am.articles ->> a.id::text) = md5(a.content)
    order by a.id
    limit 500
    for update of a skip locked
  )
  update articles a set content = null
  from picked p, archive_manifest am
  where a.id = p.id
    and am.cluster_id = a.cluster_id
    and a.content is not null
    and (am.articles ->> a.id::text) = md5(a.content);
  get diagnostics v_texts = row_count;

  -- 3. Jours où une news n'est pas (ou plus) dans l'archive : révision suivante, à chaque constat (un export
  -- commencé avant n'acquitte que la révision lue à son départ). Même verrou de jour ; jour occupé : plus tard.
  for d in
    select ad.day from archive_days ad
    where ad.day < (now() at time zone 'UTC')::date - 30 and archive_day_stale(ad.day)
    order by ad.day
  loop
    if not pg_try_advisory_xact_lock(55055, d.day - date '2000-01-01') then
      v_busy := v_busy + 1;
      continue;
    end if;
    update archive_days set revision = revision + 1 where day = d.day and archive_day_stale(d.day);
    if found then
      v_marked := v_marked || d.day;
    end if;
  end loop;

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
                            'days_to_rearchive', (select count(distinct x) from unnest(v_marked) x),
                            'days_busy', v_busy, 'runs_deleted', v_runs);
end;
$function$;

alter function archive_commit_day(date, int, int, text, text, bigint, text, timestamptz, jsonb, bigint[], jsonb, jsonb, jsonb) set statement_timeout = '55s';
alter function archive_attempt_record(date, int, text) set statement_timeout = '55s';
alter function archive_attempt_reject(date, int, text) set statement_timeout = '55s';
