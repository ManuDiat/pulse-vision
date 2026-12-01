-- Sommaire des versions longues (« Réserve », choix d'Emmanuel le 1/12/2026) : 3 ou 4 intertitres par version longue.
-- long_fr reste un texte simple (aucune vue existante ne change) ; les intertitres sont à part dans long_heads :
-- [{ "at": n° du paragraphe (0 = premier) qu'ouvre l'intertitre, "t": intertitre }]. Seules les nouvelles versions en ont.
alter table public.clusters add column if not exists long_heads jsonb;

create or replace function public.long_apply(p_token text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_written int := 0;
  v_skipped int := 0;
  v_item jsonb;
  v_text text;
  v_heads jsonb;
  v_head jsonb;
begin
  perform public._check_scorer(p_token);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 40 then
    raise exception 'p_items : tableau de 40 éléments au plus attendu';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(jsonb_typeof(v_item -> 'id'), '') <> 'number' then
      raise exception 'id manquant';
    end if;
    if not (v_item ? 'text') or jsonb_typeof(v_item -> 'text') not in ('string', 'null') then
      raise exception 'texte de la news % : chaîne ou null explicite attendu', v_item ->> 'id';
    end if;
    v_text := nullif(btrim(v_item ->> 'text'), '');
    if v_text is not null and length(v_text) not between 600 and 6000 then
      raise exception 'texte de la news % : 600 à 6000 caractères attendus', v_item ->> 'id';
    end if;
    -- Intertitres facultatifs : 6 au plus, chacun { at: entier ≥ 0, t: 1 à 90 caractères }
    v_heads := v_item -> 'heads';
    if v_heads is not null and jsonb_typeof(v_heads) = 'null' then v_heads := null; end if;
    if v_heads is not null then
      if jsonb_typeof(v_heads) <> 'array' or jsonb_array_length(v_heads) > 6 then
        raise exception 'intertitres de la news % : tableau de 6 éléments au plus attendu', v_item ->> 'id';
      end if;
      for v_head in select * from jsonb_array_elements(v_heads) loop
        if jsonb_typeof(v_head) <> 'object' or coalesce(jsonb_typeof(v_head -> 'at'), '') <> 'number'
          or (v_head ->> 'at')::numeric < 0 or (v_head ->> 'at')::numeric <> floor((v_head ->> 'at')::numeric)
          or coalesce(jsonb_typeof(v_head -> 't'), '') <> 'string' or length(btrim(v_head ->> 't')) not between 1 and 90 then
          raise exception 'intertitre invalide pour la news %', v_item ->> 'id';
        end if;
      end loop;
      if v_text is null or jsonb_array_length(v_heads) = 0 then v_heads := null; end if;
    end if;
    update public.clusters c set long_fr = v_text, long_heads = v_heads, long_at = now()
    where c.id = (v_item ->> 'id')::bigint and c.long_at is null and c.long_fr is null
      and c.first_at > now() - interval '72 hours' and public._long_eligible(c);
    if found then
      if v_text is null then v_skipped := v_skipped + 1; else v_written := v_written + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('written', v_written, 'skipped', v_skipped);
end;
$$;
revoke execute on function public.long_apply(text, jsonb) from public, authenticated;
grant execute on function public.long_apply(text, jsonb) to anon;
