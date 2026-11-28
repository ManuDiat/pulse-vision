-- Scores v2 (validés par Emmanuel le 2026-11-28, après revue Codex).
-- Popularité : vraies reprises par des rédactions indépendantes (un papier, sa fiche Hugging Face et son
-- dépôt GitHub = une seule origine) + engagement X, Hacker News, Reddit. La fiabilité de la source n'y
-- entre plus. P = 75·E/(E+2) + 25·q/(1+q), E = reprises, q = reposts X/50 + points HN/100 + Reddit/100.
-- Pertinence : l'IA donne fit (lien avec le profil, 0-3) et value (ce que ça apporte, 0-3) ;
-- pertinence = 100 · fit/3 · (0,6 + 0,4 · value/3). L'ancienne note reste dans relevance_v1 pour comparer.

alter table clusters
  add column if not exists pickups smallint not null default 0,
  add column if not exists profile_fit smallint check (profile_fit between 0 and 3),
  add column if not exists reading_value smallint check (reading_value between 0 and 3),
  add column if not exists relevance_v1 smallint check (relevance_v1 between 0 and 100),
  -- Fiabilité de la meilleure rédaction (hors Hacker News, Reddit, X) : une source unique peu fiable compte moins
  add column if not exists press_reliability smallint;

-- L'ancienne note de chaque news, pour la comparaison des premiers jours
update clusters set relevance_v1 = relevance where relevance_v1 is null and relevance is not null;

create index if not exists clusters_refit_todo on clusters (first_at desc)
  where profile_fit is null and scored_at is not null;

create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           case when s.kind = 'x' then 'x:' || s.id else source_publisher(s.kind, s.url, s.id) end as platform,
           -- Dépôts (arXiv, Hugging Face, GitHub) : une seule origine pour la reprise
           bool_or(s.kind in ('arxiv', 'hf_papers', 'hf_models', 'github')) as is_depot,
           max(case when s.kind = 'hn' then greatest(coalesce(m.points, 0), 0) else 0 end) as hn_points,
           max(case when s.kind = 'reddit' then greatest(coalesce(m.points, 0), 0) else 0 end) as rd_points,
           min(a.published_at) as published,
           max(least(now(), coalesce(a.published_at, a.first_seen_at))) as latest,
           max(m.last_seen_at) as seen,
           bool_and(s.kind in ('hn', 'reddit', 'x')) as discussion_only,
           max(s.reliability) filter (where s.kind not in ('hn', 'reddit', 'x')) as press_rel
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), xr as (
    select a.cluster_id, sum(xp.reposts) as reposts
    from articles a join x_posts xp on xp.article_id = a.id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id
  ), agg as (
    select p.cluster_id, count(*) as n,
           count(distinct case when not p.discussion_only then (case when p.is_depot then 'depot' else p.platform end) end) as editors,
           sum(p.hn_points) as hn, sum(p.rd_points) as rd,
           min(p.published) as published, max(p.latest) as latest, max(p.seen) as seen,
           max(p.press_rel) as press_rel
    from per_platform p group by p.cluster_id
  ), score as (
    select agg.*,
           greatest(agg.editors - 1, 0) as e,
           coalesce(xr.reposts, 0) / 50.0 + agg.hn / 100.0 + agg.rd / 100.0 as q
    from agg left join xr on xr.cluster_id = agg.cluster_id
  )
  update clusters c set
    source_count = score.n,
    pickups = least(score.e, 32767)::smallint,
    press_reliability = score.press_rel,
    popularity = least(100, round(75.0 * score.e / (score.e + 2) + 25.0 * score.q / (1 + score.q)))::smallint,
    published_at = score.published,
    latest_at = coalesce(score.latest, c.first_seen_at),
    last_seen_at = greatest(c.last_seen_at, score.seen)
  from score
  where c.id = score.cluster_id;

  delete from clusters c
  where c.id = any(p_ids)
    and not exists (select 1 from articles a where a.cluster_id = c.id);
$$;
revoke execute on function refresh_clusters(bigint[]) from public, anon, authenticated;
grant execute on function refresh_clusters(bigint[]) to service_role;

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
  v_fit int;
  v_val int;
  v_new int;
  v_cat text;
  v_ok int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_rows int;
  v_kind text;
  v_hidden text;
  v_same bigint;
  v_merged int := 0;
  v_merge_refused jsonb := '[]'::jsonb;
  v_pairs jsonb := '{}'::jsonb;
  v_key text;
  v_steps int;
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
      -- Pertinence v2 : deux sous-notes ancrées (fit = lien avec le profil, value = ce que ça apporte),
      -- combinées ici. relevance (ancien barème) reste acceptée et gardée pour comparaison.
      v_fit := null; v_val := null; v_new := null; v_rel := null;
      if r ? 'fit' or r ? 'value' then
        -- Les deux sous-notes ensemble (une clé absente donnerait NULL et passerait le test)
        if coalesce(jsonb_typeof(r->'fit'), '') <> 'number' or coalesce(jsonb_typeof(r->'value'), '') <> 'number'
           or coalesce(r->>'fit', '') !~ '^[0-3]$' or coalesce(r->>'value', '') !~ '^[0-3]$' then
          raise exception 'fit et value doivent être des entiers de 0 à 3';
        end if;
        v_fit := (r->>'fit')::int;
        v_val := (r->>'value')::int;
        v_new := round(100.0 * v_fit / 3 * (0.6 + 0.4 * v_val / 3.0))::int;
      end if;
      if r ? 'relevance' and jsonb_typeof(r->'relevance') <> 'null' then
        if jsonb_typeof(r->'relevance') <> 'number' then
          raise exception 'relevance doit être un nombre';
        end if;
        v_rel := (r->>'relevance')::numeric;
        if v_rel < 0 or v_rel > 100 then
          raise exception 'relevance hors de 0..100';
        end if;
      elsif v_new is null then
        raise exception 'fit et value manquants';
      end if;
      if jsonb_typeof(r->'title_fr') <> 'string' or length(trim(r->>'title_fr')) = 0 or length(r->>'title_fr') > 300 then
        raise exception 'title_fr invalide';
      end if;
      -- Résumé facultatif pour un post X seul (traitement léger)
      if coalesce(jsonb_typeof(r->'summary_fr'), 'null') = 'null'
         and exists (select 1 from clusters where id = (r->>'id')::bigint and x_only) then
        null;
      elsif jsonb_typeof(r->'summary_fr') <> 'string' or length(trim(r->>'summary_fr')) = 0 or length(r->>'summary_fr') > 2000 then
        raise exception 'summary_fr invalide';
      end if;
      if r ? 'why_fr' and jsonb_typeof(r->'why_fr') <> 'null'
         and (jsonb_typeof(r->'why_fr') <> 'string' or length(r->>'why_fr') > 400) then
        raise exception 'why_fr invalide';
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

      v_kind := null;
      if r ? 'kind' and jsonb_typeof(r->'kind') <> 'null' then
        if jsonb_typeof(r->'kind') <> 'string'
           or r->>'kind' not in ('annonce', 'etude', 'outil', 'depot', 'opinion', 'tutoriel', 'autre') then
          raise exception 'kind invalide';
        end if;
        v_kind := r->>'kind';
      end if;
      v_hidden := null;
      if r ? 'hide' and jsonb_typeof(r->'hide') <> 'null' then
        if jsonb_typeof(r->'hide') <> 'string' or r->>'hide' not in ('promo', 'spam', 'vide') then
          raise exception 'hide invalide';
        end if;
        v_hidden := r->>'hide';
      end if;
      v_same := null;
      if r ? 'same_event_as' and jsonb_typeof(r->'same_event_as') <> 'null' then
        if jsonb_typeof(r->'same_event_as') <> 'number' then
          raise exception 'same_event_as invalide';
        end if;
        v_same := (r->>'same_event_as')::bigint;
      end if;

      update clusters set
        kind = v_kind,
        ai_hidden = v_hidden,
        relevance = coalesce(v_new, round(v_rel))::smallint,
        relevance_v1 = round(v_rel)::smallint,
        profile_fit = v_fit,
        reading_value = v_val,
        category = v_cat,
        title_fr = trim(r->>'title_fr'),
        summary_fr = nullif(trim(r->>'summary_fr'), ''),
        why_fr = nullif(trim(r->>'why_fr'), ''),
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
      if v_same is not null then
        if v_same = any(coalesce((select score_candidates from clusters where id = v_id), '{}')) then
          v_pairs := v_pairs || jsonb_build_object(v_id::text, v_same);
        else
          v_merge_refused := v_merge_refused || jsonb_build_array(jsonb_build_array(v_id, v_same));
        end if;
      end if;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
    end;
  end loop;

  -- Fusions, une fois tout le lot noté. Une chaîne A → B → C va directement vers C ; un cycle est
  -- abandonné. Chaque fusion attend un verrou 3 s au plus : en cas de conflit avec la collecte,
  -- elle est laissée de côté (la news reste notée, à part).
  for v_key in select jsonb_object_keys(v_pairs) loop
    v_id := v_key::bigint;
    v_same := (v_pairs->>v_key)::bigint;
    v_steps := 0;
    while v_pairs ? v_same::text and v_steps < 10 loop
      v_same := (v_pairs->>v_same::text)::bigint;
      v_steps := v_steps + 1;
    end loop;
    begin
      if v_same = v_id or v_steps >= 10 then
        raise exception 'cycle';
      end if;
      set local lock_timeout = '3s';
      if _merge_cluster(v_id, v_same) then
        v_merged := v_merged + 1;
      else
        v_merge_refused := v_merge_refused || jsonb_build_array(jsonb_build_array(v_id, v_same));
      end if;
    exception when others then
      v_merge_refused := v_merge_refused || jsonb_build_array(jsonb_build_array(v_id, v_same));
    end;
  end loop;
  set local lock_timeout = 0;

  insert into runs (kind, status, finished_at, summary)
  values ('score', case when jsonb_array_length(v_rejected) = 0 then 'ok' else 'partial' end, now(),
          jsonb_build_object('batch', p_batch, 'scored', v_ok, 'merged', v_merged, 'merge_refused', v_merge_refused, 'rejected', v_rejected));

  return jsonb_build_object('scored', v_ok, 'merged', v_merged, 'merge_refused', v_merge_refused, 'rejected', v_rejected,
    'remaining_in_batch', (select count(*) from clusters where score_batch = p_batch and scored_at is null));
end;
$$;

revoke execute on function scoring_apply(text, uuid, jsonb) from public, authenticated;
grant execute on function scoring_apply(text, uuid, jsonb) to anon;

-- Même scoring_pending que 0027, avec les sujets suivis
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

  -- Priorité : les sujets les plus frais d'abord ; au-delà de 72 h, ils ne s'affichent plus
  -- dans le fil, inutile de les noter
  update clusters set score_batch = v_batch, score_reserved_at = now(), score_attempts = score_attempts + 1
  where id in (
    select id from clusters
    where scored_at is null
      and score_attempts < 3
      -- Réservation expirée au bout de 50 min (un passage s'arrête à 45 min) : un lot refusé revient
      -- au passage suivant, au lieu d'attendre 2 h et d'en manquer deux (vu le 2026-11-28)
      and (score_reserved_at is null or score_reserved_at < now() - interval '50 minutes')
      and latest_at > now() - interval '72 hours'
    order by latest_at desc, popularity desc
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
      -- Post X seul : traitement léger (pas de résumé), le site montre le texte du post
      'light', c.x_only,
      'articles', (
        select coalesce(jsonb_agg(x), '[]'::jsonb) from (
          select jsonb_build_object(
            'title', a.title, 'url', a.url, 'excerpt', a.excerpt,
            -- Texte complet raccourci pour garder des lots d'une taille raisonnable : 3000 caractères
            -- pour le premier article qui a un texte, 600 pour les autres
            'content', left(a.content, case when a.id = (select a2.id from articles a2 where a2.cluster_id = c.id and a2.content is not null
                                                        order by a2.id limit 1) then 3000 else 600 end),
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

  -- Les candidates au regroupement sont calculées ensuite par le script (scoring_recent puis
  -- scoring_set_candidates) : faites ici, elles faisaient dépasser le délai de la base
  update clusters set score_candidates = '{}' where score_batch = v_batch;

  return jsonb_build_object(
    'batch_id', v_batch,
    'generated_at', now(),
    'backlog', (select count(*) from clusters where scored_at is null and score_attempts < 3
                and latest_at > now() - interval '72 hours'),
    -- Sujets suivis par Emmanuel : une news qui en parle a au moins fit = 2
    'followed_topics', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'terms', terms) order by position, name), '[]'::jsonb)
                        from topics where archived_at is null),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'description', description) order by position), '[]'::jsonb)
                   from categories where active),
    -- Goûts : « Intéressant » et « Pas mon goût » seulement. Un refus sans raison, ou pour une
    -- autre raison, ne dit rien des goûts d'Emmanuel.
    'taste_examples', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'verdict', case when verdict = 1 then 'intéressant' else 'pas mon goût' end,
        'title', coalesce(title_fr, title), 'category', category)), '[]'::jsonb)
      from (select * from clusters
            where verdict = 1 or (verdict = -1 and verdict_reason = 'gout')
            order by verdict_at desc limit 60) f
    ),
    -- Corrections éditoriales : ce qu'Emmanuel a jugé hors sujet, publicitaire ou sans nouveauté.
    -- Elles servent au classement et à la note, pas au portrait de ses goûts.
    'editorial_examples', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'reason', case verdict_reason when 'hors_sujet' then 'hors sujet (ni IA ni robotique)'
                                      when 'pub' then 'pub ou bon plan'
                                      else 'pas de nouveauté' end,
        'title', coalesce(title_fr, title), 'category', category)), '[]'::jsonb)
      from (select * from clusters
            where verdict = -1 and verdict_reason in ('hors_sujet', 'pub', 'pas_nouveau')
            order by verdict_at desc limit 30) f
    ),
    'items', v_items
  );
end;
$$;

revoke execute on function scoring_pending(text, int) from public, authenticated;
grant execute on function scoring_pending(text, int) to anon;

-- Passe légère : les news notées avant la v2 reçoivent fit et value (titre et résumé seulement)
create or replace function refit_pending(p_token text, p_limit int default 200)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _check_scorer(p_token);
  return jsonb_build_object(
    'followed_topics', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'terms', terms) order by position, name), '[]'::jsonb)
                        from topics where archived_at is null),
    -- Ses avis, comme pour la notation : ils priment sur le profil
    'taste_examples', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'verdict', case when verdict = 1 then 'intéressant' else 'pas mon goût' end,
        'title', coalesce(title_fr, title), 'category', category)), '[]'::jsonb)
      from (select * from clusters
            where verdict = 1 or (verdict = -1 and verdict_reason = 'gout')
            order by verdict_at desc limit 60) f
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title_fr', coalesce(c.title_fr, c.title),
               'summary_fr', left(c.summary_fr, 400), 'why_fr', c.why_fr, 'kind', c.kind, 'category', c.category,
               -- Seul « pas mon goût » dit quelque chose de ses goûts (pas « pub » ni « pas de nouveauté »)
               'verdict', case when c.verdict = 1 then 'intéressant' when c.verdict = -1 and c.verdict_reason = 'gout' then 'pas mon goût' end) order by c.latest_at desc)
      from (select * from clusters
            where profile_fit is null and scored_at is not null and latest_at > now() - interval '72 hours'
            order by latest_at desc limit least(greatest(coalesce(p_limit, 200), 1), 300)) c
    ), '[]'::jsonb),
    'remaining', (select count(*) from clusters where profile_fit is null and scored_at is not null
                  and latest_at > now() - interval '72 hours')
  );
end;
$$;
revoke execute on function refit_pending(text, int) from public, authenticated;
grant execute on function refit_pending(text, int) to anon;

-- Enregistre [{ "id", "fit", "value" }] : pertinence recalculée, l'ancienne gardée dans relevance_v1
create or replace function refit_apply(p_token text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  v_ok int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_fit int;
  v_val int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'les notes doivent être un tableau JSON';
  end if;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      if coalesce(jsonb_typeof(r->'id'), '') <> 'number' or coalesce(jsonb_typeof(r->'fit'), '') <> 'number'
         or coalesce(jsonb_typeof(r->'value'), '') <> 'number'
         or coalesce(r->>'fit', '') !~ '^[0-3]$' or coalesce(r->>'value', '') !~ '^[0-3]$' then
        raise exception 'id, fit (0-3) et value (0-3) attendus';
      end if;
      v_fit := (r->>'fit')::int;
      v_val := (r->>'value')::int;
      update clusters set
        relevance_v1 = coalesce(relevance_v1, relevance),
        profile_fit = v_fit,
        reading_value = v_val,
        relevance = round(100.0 * v_fit / 3 * (0.6 + 0.4 * v_val / 3.0))::smallint
      -- Jamais par-dessus une news déjà notée avec le nouveau barème
      where id = (r->>'id')::bigint and scored_at is not null and profile_fit is null;
      if not found then raise exception 'news absente, non notée ou déjà renotée'; end if;
      v_ok := v_ok + 1;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('updated', v_ok, 'rejected', v_rejected);
end;
$$;
revoke execute on function refit_apply(text, jsonb) from public, authenticated;
grant execute on function refit_apply(text, jsonb) to anon;

-- Nouvelle popularité pour les news encore affichées
select refresh_clusters(array(select id from clusters where latest_at > now() - interval '7 days'));
