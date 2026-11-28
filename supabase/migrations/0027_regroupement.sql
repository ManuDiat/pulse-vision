-- Regroupement des doublons, deuxième version.
-- 1. Pendant la notation, le script propose aussi à l'IA des news dont le texte partage un mot rare
--    (ex. « Siren »), pas seulement un titre proche : scoring_recent renvoie donc aussi le résumé.
--    Il peut aussi proposer une news du même lot (encore non notée au moment de la réservation).
-- 2. Passe de rattrapage après la notation : les news notées des 72 dernières heures sont recomparées
--    sur leurs titres français et résumés, une seule fois chacune ; l'IA dit lesquelles racontent le même
--    événement, et la base n'accepte une fusion que vers une news proposée.

alter table clusters
  add column if not exists regroup_candidates bigint[] not null default '{}',
  add column if not exists regroup_checked_at timestamptz,
  add column if not exists regroup_as_of timestamptz;

-- Même liste qu'avant, avec le résumé français (300 caractères) en 6e position
create or replace function scoring_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform _check_scorer(p_token);
  return (
    select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, source_count, left(summary_fr, 300))), '[]'::jsonb)
    from (
      select id, title, title_fr, first_at, source_count, summary_fr from clusters
      where first_at > now() - interval '4 days' and source_count > 0 and scored_at is not null
      order by first_at desc
      limit 20000
    ) r
  );
end;
$$;
revoke execute on function scoring_recent(text) from public, authenticated;
grant execute on function scoring_recent(text) to anon;

-- Candidates d'un lot : news déjà notées, ou news du même lot (notées d'ici la fin du lot ;
-- sinon _merge_cluster refuse la fusion et la passe de rattrapage s'en chargera)
create or replace function scoring_set_candidates(p_token text, p_batch uuid, p_cands jsonb)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_n int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_cands) <> 'object' then
    raise exception 'les candidates doivent être un objet JSON';
  end if;
  update clusters c set score_candidates = coalesce((
      select array_agg(o.id) from (
        select (x)::bigint as id from jsonb_array_elements_text(p_cands->(c.id::text)) x
        where x ~ '^[0-9]{1,18}$' limit 8
      ) k join clusters o on o.id = k.id
      where o.id <> c.id and (o.scored_at is not null or o.score_batch = p_batch)
    ), '{}')
  where c.score_batch = p_batch and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function scoring_set_candidates(text, uuid, jsonb) from public, authenticated;
grant execute on function scoring_set_candidates(text, uuid, jsonb) to anon;

-- News notées des 72 dernières heures (hors posts X seuls, rattachés par xlink), avec leur titre
-- français et leur résumé. regroup_checked_at nul = jamais examinée par la passe de rattrapage.
create or replace function regroup_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _check_scorer(p_token);
  return jsonb_build_object(
    'as_of', now(),
    'news', (
      select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, left(summary_fr, 400), first_at, regroup_checked_at, source_count)), '[]'::jsonb)
      from (
        select id, title, title_fr, summary_fr, first_at, regroup_checked_at, source_count from clusters
        where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
          and (ai_hidden is null or verdict = 1)
          and first_at > now() - interval '72 hours'
        order by first_at desc
        limit 5000
      ) n
    )
  );
end;
$$;
revoke execute on function regroup_recent(text) from public, authenticated;
grant execute on function regroup_recent(text) to anon;

-- Enregistre les candidates : { "id": [ids…] }, 5 au plus. Une liste vide marque la news examinée.
create or replace function regroup_set_candidates(p_token text, p_cands jsonb, p_as_of timestamptz)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_cands) <> 'object' then
    raise exception 'les candidates doivent être un objet JSON';
  end if;
  update clusters c set
    regroup_candidates = coalesce((
      select array_agg(o.id) from (
        select (x)::bigint as id from jsonb_array_elements_text(p_cands->(c.id::text)) x
        where x ~ '^[0-9]{1,18}$' limit 5
      ) k join clusters o on o.id = k.id
      where o.id <> c.id and not o.x_only and o.scored_at is not null
    ), '{}'),
    regroup_as_of = least(p_as_of, now()),
    regroup_checked_at = case when jsonb_array_length(p_cands->(c.id::text)) = 0 then least(p_as_of, now()) else c.regroup_checked_at end
  where not c.x_only and c.scored_at is not null and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function regroup_set_candidates(text, jsonb, timestamptz) from public, authenticated;
grant execute on function regroup_set_candidates(text, jsonb, timestamptz) to anon;

-- Décisions de l'IA : { "id": id_doublon | null }. Une fusion n'est acceptée que vers une news proposée.
-- La base choisit le sens : la news gardée est celle qui porte un avis ou une date clé, sinon celle
-- qui a le plus de sources, sinon la plus ancienne. Verrou de 3 s au plus : sinon la paire est laissée.
create or replace function regroup_apply(p_token text, p_pairs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_id bigint;
  v_other bigint;
  v_cands bigint[];
  v_as_of timestamptz;
  a clusters%rowtype;
  b clusters%rowtype;
  v_keep_a boolean;
  v_merged int := 0;
  v_none int := 0;
  v_refused jsonb := '[]'::jsonb;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_pairs) <> 'object' then
    raise exception 'les décisions doivent être un objet JSON';
  end if;
  for v_key in select jsonb_object_keys(p_pairs) loop
    begin
      set local lock_timeout = '3s';
      v_other := null;
      if v_key !~ '^[0-9]{1,18}$' then raise exception 'id invalide'; end if;
      v_id := v_key::bigint;
      if jsonb_typeof(p_pairs->v_key) = 'number' then
        v_other := (p_pairs->>v_key)::bigint;
      elsif jsonb_typeof(p_pairs->v_key) <> 'null' then
        raise exception 'décision invalide';
      end if;
      select regroup_candidates, regroup_as_of into v_cands, v_as_of from clusters where id = v_id and not x_only for update;
      if not found then raise exception 'news absente ou déjà regroupée'; end if;
      update clusters set regroup_checked_at = coalesce(v_as_of, now()), regroup_candidates = '{}' where id = v_id;
      -- Bloc à part : la news reste marquée examinée même si la fusion est refusée (pas reproposée chaque heure)
      begin
        if v_other is null then
          v_none := v_none + 1;
        elsif not (v_other = any(v_cands)) then
          raise exception 'news non proposée';
        else
          select * into a from clusters where id = v_id;
          select * into b from clusters where id = v_other;
          if b.id is null then raise exception 'doublon déjà regroupé'; end if;
          v_keep_a := case
            when (a.verdict is not null) <> (b.verdict is not null) then a.verdict is not null
            when exists (select 1 from topic_milestones where source_cluster_key = a.id::text)
              <> exists (select 1 from topic_milestones where source_cluster_key = b.id::text)
              then exists (select 1 from topic_milestones where source_cluster_key = a.id::text)
            when a.source_count <> b.source_count then a.source_count > b.source_count
            else a.first_at <= b.first_at
          end;
          if (v_keep_a and _merge_cluster(b.id, a.id)) or (not v_keep_a and _merge_cluster(a.id, b.id)) then
            v_merged := v_merged + 1;
          else
            raise exception 'fusion refusée';
          end if;
        end if;
      exception when others then
        v_refused := v_refused || jsonb_build_array(jsonb_build_object('news', v_key, 'dst', v_other, 'raison', sqlerrm));
      end;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_refused := v_refused || jsonb_build_array(jsonb_build_object('news', v_key, 'dst', v_other, 'raison', sqlerrm));
    end;
  end loop;
  set local lock_timeout = 0;
  if v_merged > 0 then
    perform refresh_x_stats(5);
  end if;
  insert into runs (kind, status, finished_at, summary)
  values ('regroup', 'ok', now(), jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused));
  return jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused);
end;
$$;
revoke execute on function regroup_apply(text, jsonb) from public, authenticated;
grant execute on function regroup_apply(text, jsonb) to anon;

-- 3. Même scoring_pending que 0024, avec une réservation de 50 min au lieu de 2 h.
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
