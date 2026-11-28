-- Pulse Vision : ampleur des news (2026-11-28).
-- L'ampleur dit si une news compte pour le monde de l'IA (majeure, notable, mineure), indépendamment
-- de la pertinence pour Emmanuel. L'IA donne deux notes de 0 à 2 dans une passe à part de la notation
-- (docs/tache-notation.md, étape 7) : la portée (scope) et la conséquence (consequence).
-- Le site y ajoute la confirmation par des rédactions indépendantes (vue cluster_editors), calculée
-- à la lecture, pour qu'une news reprise partout monte sans nouvel appel à l'IA.

alter table clusters
  add column if not exists scope smallint check (scope between 0 and 2),
  add column if not exists consequence smallint check (consequence between 0 and 2),
  add column if not exists magnitude_at timestamptz;

create index if not exists clusters_magnitude_todo on clusters (first_at desc)
  where scope is null and scored_at is not null and not x_only;

-- Rédactions indépendantes par news : sans les discussions (Hacker News, Reddit) ni X, et tous les dépôts
-- (arXiv, papiers et modèles Hugging Face, GitHub) comptés pour une seule source.
create or replace view cluster_editors with (security_invoker = true) as
select a.cluster_id,
       count(distinct case when s.kind in ('arxiv', 'hf_papers', 'hf_models', 'github') then 'depot'
                           else source_publisher(s.kind, s.url, s.id) end)::int as editors
from articles a
join mentions m on m.article_id = a.id
join sources s on s.id = m.source_id
where s.kind not in ('hn', 'reddit', 'x')
group by a.cluster_id;
revoke all on cluster_editors from public, anon, authenticated;
grant select on cluster_editors to service_role;

-- News notées des 72 dernières heures qui n'ont pas encore d'ampleur, les plus récentes d'abord.
create or replace function magnitude_pending(p_token text, p_limit int default 150)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _check_scorer(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'title_fr', c.title_fr, 'summary_fr', left(c.summary_fr, 500), 'why_fr', c.why_fr,
      'kind', c.kind, 'category', c.category, 'editors', coalesce(e.editors, 0),
      'sources', (select array_agg(distinct s.name) from articles a join mentions m on m.article_id = a.id
                  join sources s on s.id = m.source_id where a.cluster_id = c.id and s.kind <> 'x')
    ) order by c.first_at desc)
    from (
      select * from clusters
      where scope is null and scored_at is not null and not x_only and title_fr is not null
        and source_count > 0 and (ai_hidden is null or verdict = 1)
        and first_at > now() - interval '72 hours'
      order by first_at desc
      limit least(greatest(p_limit, 1), 300)
    ) c
    left join cluster_editors e on e.cluster_id = c.id
  ), '[]'::jsonb);
end;
$$;
revoke execute on function magnitude_pending(text, int) from public, authenticated;
grant execute on function magnitude_pending(text, int) to anon;

-- Enregistre les notes : [{ "id", "scope", "consequence" }]. Les entrées mal formées sont renvoyées.
create or replace function magnitude_apply(p_token text, p_results jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  v_rejected jsonb := '[]'::jsonb;
  v_n int := 0;
  v_one int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_results) <> 'array' then
    raise exception 'les résultats doivent être un tableau JSON';
  end if;
  for r in select * from jsonb_array_elements(p_results) loop
    -- Champs absents ou de mauvais type : jsonb_typeof renvoie null, d'où is distinct from
    if jsonb_typeof(r) is distinct from 'object'
       or jsonb_typeof(r->'id') is distinct from 'number' or (r->>'id') !~ '^[0-9]{1,18}$'
       or (r->>'scope') is distinct from '0' and (r->>'scope') is distinct from '1' and (r->>'scope') is distinct from '2'
       or (r->>'consequence') is distinct from '0' and (r->>'consequence') is distinct from '1' and (r->>'consequence') is distinct from '2'
       or jsonb_typeof(r->'scope') is distinct from 'number' or jsonb_typeof(r->'consequence') is distinct from 'number' then
      v_rejected := v_rejected || jsonb_build_object('item', r, 'error', 'id, scope et consequence (0, 1 ou 2) attendus');
      continue;
    end if;
    update clusters set scope = (r->>'scope')::smallint, consequence = (r->>'consequence')::smallint, magnitude_at = now()
    -- Mêmes conditions que magnitude_pending : on n'écrase jamais une note déjà donnée
    where id = (r->>'id')::bigint and scope is null and scored_at is not null and not x_only
      and first_at > now() - interval '72 hours';
    get diagnostics v_one = row_count;
    if v_one = 0 then
      v_rejected := v_rejected || jsonb_build_object('item', r, 'error', 'news inconnue, déjà évaluée, trop ancienne ou post X seul');
    end if;
    v_n := v_n + v_one;
  end loop;
  return jsonb_build_object('saved', v_n, 'rejected', v_rejected);
end;
$$;
revoke execute on function magnitude_apply(text, jsonb) from public, authenticated;
grant execute on function magnitude_apply(text, jsonb) to anon;
