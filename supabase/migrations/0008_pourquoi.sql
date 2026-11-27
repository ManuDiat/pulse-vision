-- Pulse Vision : ligne « Pourquoi ça compte » (2026-11-27).
-- La notation peut fournir why_fr, une phrase en français sur l'impact de la news,
-- affichée dans le Briefing. Champ facultatif pour ne pas casser une tâche plus ancienne.

alter table clusters add column if not exists why_fr text;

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
      if jsonb_typeof(r->'summary_fr') <> 'string' or length(trim(r->>'summary_fr')) = 0 or length(r->>'summary_fr') > 2000 then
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

      update clusters set
        relevance = round(v_rel)::smallint,
        category = v_cat,
        title_fr = trim(r->>'title_fr'),
        summary_fr = trim(r->>'summary_fr'),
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
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
    end;
  end loop;

  insert into runs (kind, status, finished_at, summary)
  values ('score', case when jsonb_array_length(v_rejected) = 0 then 'ok' else 'partial' end, now(),
          jsonb_build_object('batch', p_batch, 'scored', v_ok, 'rejected', v_rejected));

  return jsonb_build_object('scored', v_ok, 'rejected', v_rejected,
    'remaining_in_batch', (select count(*) from clusters where score_batch = p_batch and scored_at is null));
end;
$$;

revoke execute on function scoring_apply(text, uuid, jsonb) from public, authenticated;
grant execute on function scoring_apply(text, uuid, jsonb) to anon;
