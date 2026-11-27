-- Pulse Vision : notation plus rapide (2026-11-27).
-- Les posts X seuls (x_only, 0023) ont un traitement léger : note, nature, regroupement et titre
-- français, sans résumé (le site affiche le texte du post). La justification « reason » reste
-- facultative et n'est plus demandée.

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
      and (score_reserved_at is null or score_reserved_at < now() - interval '2 hours')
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
        relevance = round(v_rel)::smallint,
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
