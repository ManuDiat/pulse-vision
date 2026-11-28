-- Rattachement des posts X seuls aux news : passe faite après la notation, sur les titres français
-- écrits par l'IA (bien plus comparables que le texte brut d'un post et le titre d'un article).
-- Le script propose au plus 5 news proches par post X seul, l'IA dit laquelle raconte le même
-- événement précis, et la base n'accepte une fusion que vers une des news proposées.
-- Le post X rejoint la news (jamais l'inverse) : la news garde sa note, son titre et gagne une source.

alter table clusters
  add column if not exists x_link_candidates bigint[] not null default '{}',
  add column if not exists x_link_checked_at timestamptz,
  -- Instant de la lecture qui a produit les candidates : à l'application, le post est marqué examiné
  -- jusqu'à cet instant seulement (une news notée entre-temps sera comparée au passage suivant)
  add column if not exists x_link_as_of timestamptz;

-- Posts X seuls notés des 48 dernières heures, et news notées des 5 derniers jours (48 h + 72 h de fenêtre).
-- Le script ne compare un post qu'aux news notées depuis son dernier examen : rien n'est revu deux fois.
create or replace function xlink_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _check_scorer(p_token);
  return jsonb_build_object(
    'as_of', now(),
    'x', (
      select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, x_link_checked_at)), '[]'::jsonb)
      from (
        select id, title, title_fr, first_at, x_link_checked_at from clusters
        where x_only and scored_at is not null and title_fr is not null
          and ai_hidden is null and verdict is null
          and first_at > now() - interval '48 hours'
        order by first_at desc
        limit 2000
      ) x
    ),
    'news', (
      select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, source_count, scored_at)), '[]'::jsonb)
      from (
        select id, title, title_fr, first_at, source_count, scored_at from clusters
        where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
          and first_at > now() - interval '5 days'
        order by first_at desc
        limit 20000
      ) n
    )
  );
end;
$$;
revoke execute on function xlink_recent(text) from public, authenticated;
grant execute on function xlink_recent(text) to anon;

-- Enregistre les candidates : { "id_post": [ids de news…] }, 5 au plus. Une liste vide marque le post
-- comme examiné (aucune news proche pour l'instant).
create or replace function xlink_set_candidates(p_token text, p_cands jsonb, p_as_of timestamptz)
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
    x_link_candidates = coalesce((
      select array_agg(o.id) from (
        select (x)::bigint as id from jsonb_array_elements_text(p_cands->(c.id::text)) x
        where x ~ '^[0-9]{1,18}$' limit 5
      ) k join clusters o on o.id = k.id
      where o.id <> c.id and not o.x_only and o.scored_at is not null
    ), '{}'),
    x_link_as_of = least(p_as_of, now()),
    x_link_checked_at = case when jsonb_array_length(p_cands->(c.id::text)) = 0 then least(p_as_of, now()) else c.x_link_checked_at end
  where c.x_only and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function xlink_set_candidates(text, jsonb, timestamptz) from public, authenticated;
grant execute on function xlink_set_candidates(text, jsonb, timestamptz) to anon;

-- Décisions de l'IA : { "id_post": id_news | null }. Chaque post cité est marqué examiné ; une fusion
-- n'est acceptée que vers une news proposée à ce post. Verrou de 3 s au plus par ligne : en cas de
-- conflit avec la collecte, le post reste à part (il sera revu si une nouvelle news proche arrive).
create or replace function xlink_apply(p_token text, p_pairs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_src bigint;
  v_dst bigint;
  v_cands bigint[];
  v_as_of timestamptz;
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
      -- 3 s au plus pour chaque verrou de ligne (post, news, fusion) : sinon le post reste à part
      set local lock_timeout = '3s';
      if v_key !~ '^[0-9]{1,18}$' then raise exception 'id invalide'; end if;
      v_src := v_key::bigint;
      v_dst := null;
      if jsonb_typeof(p_pairs->v_key) = 'number' then
        v_dst := (p_pairs->>v_key)::bigint;
      elsif jsonb_typeof(p_pairs->v_key) <> 'null' then
        raise exception 'décision invalide';
      end if;
      select x_link_candidates, x_link_as_of into v_cands, v_as_of from clusters where id = v_src and x_only for update;
      if not found then raise exception 'post absent ou déjà rattaché'; end if;
      update clusters set x_link_checked_at = coalesce(v_as_of, now()), x_link_candidates = '{}' where id = v_src;
      if v_dst is null then
        v_none := v_none + 1;
      elsif not (v_dst = any(v_cands)) then
        raise exception 'news non proposée';
      else
        if _merge_cluster(v_src, v_dst) then
          v_merged := v_merged + 1;
        else
          raise exception 'fusion refusée';
        end if;
      end if;
    exception when others then
      v_refused := v_refused || jsonb_build_array(jsonb_build_object('post', v_key, 'news', v_dst, 'raison', sqlerrm));
    end;
  end loop;
  set local lock_timeout = 0;
  if v_merged > 0 then
    perform refresh_x_stats(5);
  end if;
  insert into runs (kind, status, finished_at, summary)
  values ('xlink', 'ok', now(), jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused));
  return jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused);
end;
$$;
revoke execute on function xlink_apply(text, jsonb) from public, authenticated;
grant execute on function xlink_apply(text, jsonb) to anon;
