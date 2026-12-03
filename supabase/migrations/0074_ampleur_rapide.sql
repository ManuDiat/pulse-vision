-- Tri : magnitude_pending dépassait le délai de 3 s de la base (03/12 à 09:07, 13:06, 17:06 et 21:06 UTC).
-- La jointure à la vue cluster_editors recalculait les rédactions de TOUTES les news (16 000 articles, ~2,6 s)
-- pour n'en garder que 150. Le calcul est désormais fait news par news (index articles_cluster_idx) : ~30 ms,
-- résultat identique (vérifié sur les 150 news en attente le 03/12 : 0 écart).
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
      'kind', c.kind, 'category', c.category, 'editors', coalesce(e.editors, 0), 'sources', e.sources
    ) order by c.first_at desc)
    from (
      select * from clusters
      where scope is null and scored_at is not null and not x_only and title_fr is not null
        and source_count > 0 and (ai_hidden is null or verdict = 1)
        and first_at > now() - interval '72 hours'
      order by first_at desc
      limit least(greatest(p_limit, 1), 300)
    ) c
    cross join lateral (
      -- Même calcul que la vue cluster_editors (0034), limité à cette news
      select count(distinct case when s.kind = any (array['arxiv', 'hf_papers', 'hf_models', 'github']) then 'depot'
                                 else mention_publisher(s.kind, s.url, s.id, a.origin_host) end)
               filter (where s.kind <> all (array['hn', 'reddit', 'x']))::int as editors,
             array_agg(distinct s.name) filter (where s.kind <> 'x') as sources
      from articles a
      join mentions m on m.article_id = a.id
      join sources s on s.id = m.source_id
      where a.cluster_id = c.id
    ) e
  ), '[]'::jsonb);
end;
$$;
revoke execute on function magnitude_pending(text, int) from public, authenticated;
grant execute on function magnitude_pending(text, int) to anon;
