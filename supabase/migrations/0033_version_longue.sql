-- Pulse Vision : version longue en français (2026-11-28).
-- Emmanuel veut pouvoir lire une news sur le site sans ouvrir la source (le lien reste là).
-- La notation rédige, pour les news qui ont du poids, un texte de 300 à 500 mots à partir du
-- texte complet de l'article (réécrit, jamais recopié). Réservé aux news qui comptent pour
-- limiter le coût de la notation et la place en base (≈ 3 Ko par texte).

alter table public.clusters add column if not exists long_fr text check (long_fr is null or length(long_fr) between 600 and 6000);
-- Tentative faite (avec ou sans texte) : la news ne repasse pas à chaque passage
alter table public.clusters add column if not exists long_at timestamptz;

-- News qui méritent une version longue : poids pour le monde ou pour Emmanuel, pas de post X ni de dépôt
create or replace function public._long_eligible(c public.clusters)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not c.x_only
    and c.kind is distinct from 'depot'
    and c.scored_at is not null
    and (c.verdict is null or c.verdict = 1)
    and (
      c.verdict = 1
      or coalesce(c.relevance, 0) >= 58
      or c.consequence = 2
      or coalesce((select e.editors from public.cluster_editors e where e.cluster_id = c.id), 0) >= 2
    )
$$;
revoke execute on function public._long_eligible(public.clusters) from public, anon, authenticated;

-- Lot à rédiger : les plus récentes d'abord, avec le texte complet le plus long de la news
create or replace function public.long_pending(p_token text, p_limit int default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._check_scorer(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'title_fr', c.title_fr, 'summary_fr', c.summary_fr,
             'source_title', c.a_title, 'text', left(c.a_content, 9000)) order by c.first_at desc, c.id desc)
    from (
      -- La news n'entre dans le lot que si un article lisible existe (sinon elle masquerait les suivantes)
      select c.*, a.title as a_title, a.content as a_content from public.clusters c
      cross join lateral (
        select a.title, a.content from public.articles a
        where a.cluster_id = c.id and a.content_status = 'ok' and length(a.content) >= 800
        order by length(a.content) desc, a.id limit 1
      ) a
      where c.long_at is null and c.long_fr is null
        and c.first_at > now() - interval '72 hours'
        and public._long_eligible(c)
      order by c.first_at desc, c.id desc
      limit least(greatest(coalesce(p_limit, 20), 1), 40)
    ) c
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.long_pending(text, int) from public, authenticated;
grant execute on function public.long_pending(text, int) to anon;

-- Enregistre les textes : [{ "id": 123, "text": "…" | null }] ; null = rien de lisible à écrire.
-- Seules les news encore à faire et éligibles sont modifiées.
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
    update public.clusters c set long_fr = v_text, long_at = now()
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
