-- Pulse Vision : titre complet des news dont le titre arrive coupé (2026-11-29, idée validée par Emmanuel).
-- Google News tronque parfois un titre en plein mot dans son propre flux. À la notation, l'IA retrouve le titre
-- complet dans la langue d'origine (recherche web si possible, sinon d'après le texte de l'article). Le site
-- l'affiche en VO avec la mention « titre reconstitué » ; sans lui, il coupe proprement au mot entier.

alter table public.clusters add column if not exists title_full text
  check (title_full is null or length(title_full) between 1 and 300);

-- Enregistre [{ "id", "title_full" }] pour des news du lot pas encore notées (comme les traductions anglaises)
create or replace function public.scoring_apply_title(p_token text, p_batch uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_ok int := 0;
  v_rows int;
  v_rejected jsonb := '[]'::jsonb;
begin
  perform public._check_scorer(p_token);
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'les titres doivent être un tableau JSON';
  end if;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'id') is distinct from 'number' then
        raise exception 'id manquant ou non numérique';
      end if;
      if jsonb_typeof(r->'title_full') is distinct from 'string' or length(trim(r->>'title_full')) = 0 or length(r->>'title_full') > 300 then
        raise exception 'title_full invalide';
      end if;
      update public.clusters set title_full = trim(r->>'title_full')
      where id = (r->>'id')::bigint and score_batch = p_batch and scored_at is null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'id % absent de ce lot ou déjà noté', r->>'id';
      end if;
      v_ok := v_ok + 1;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 200), 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('saved', v_ok, 'rejected', v_rejected);
end;
$$;
revoke execute on function public.scoring_apply_title(text, uuid, jsonb) from public, authenticated;
grant execute on function public.scoring_apply_title(text, uuid, jsonb) to anon;
