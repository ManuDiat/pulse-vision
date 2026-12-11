-- Vitesse du regroupement (11/12) : regroup_set_candidates et xlink_set_candidates parcouraient TOUTE la table
-- clusters (20 000 lignes) et testaient chaque id dans le JSON reçu. Base chargée (fin de la collecte X vers la
-- minute 7), ce parcours dépassait le délai de 3 s de la clé publique : regroupement sauté (11/12 9 h 06 UTC).
-- Seul changement : les lignes visées sont d'abord prises par leur id (clé primaire), à partir des clés du JSON.
-- Une clé qui n'est pas un id n'a jamais pu viser une ligne : le résultat est le même, lignes et valeurs comprises.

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
        where x ~ '^[0-9]{1,18}$' limit 8
      ) k join clusters o on o.id = k.id
      where o.id <> c.id and not o.x_only and o.scored_at is not null
    ), '{}'),
    regroup_as_of = least(p_as_of, now()),
    regroup_checked_at = case when jsonb_array_length(p_cands->(c.id::text)) = 0 then least(p_as_of, now()) else c.regroup_checked_at end
  where c.id = any (array(select k::bigint from jsonb_object_keys(p_cands) k where k ~ '^[0-9]{1,18}$'))
    and not c.x_only and c.scored_at is not null and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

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
        where x ~ '^[0-9]{1,18}$' limit 8
      ) k join clusters o on o.id = k.id
      where o.id <> c.id and not o.x_only and o.scored_at is not null
    ), '{}'),
    x_link_as_of = least(p_as_of, now()),
    x_link_checked_at = case when jsonb_array_length(p_cands->(c.id::text)) = 0 then least(p_as_of, now()) else c.x_link_checked_at end
  where c.id = any (array(select k::bigint from jsonb_object_keys(p_cands) k where k ~ '^[0-9]{1,18}$'))
    and c.x_only and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Droits inchangés (create or replace les garde), rappelés
revoke execute on function regroup_set_candidates(text, jsonb, timestamptz) from public, authenticated;
grant execute on function regroup_set_candidates(text, jsonb, timestamptz) to anon;
revoke execute on function xlink_set_candidates(text, jsonb, timestamptz) from public, authenticated;
grant execute on function xlink_set_candidates(text, jsonb, timestamptz) to anon;
