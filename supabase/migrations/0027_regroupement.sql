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
