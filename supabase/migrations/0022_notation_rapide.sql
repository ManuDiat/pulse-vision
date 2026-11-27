-- Pulse Vision : la réservation des lots de notation dépassait le délai de la base (2026-11-27).
-- Cause : la recherche des news proches (0018) comparait en SQL chaque titre du lot à toutes les
-- news des 4 derniers jours, devenues bien plus nombreuses avec les posts X.
-- Désormais : scoring_pending réserve seulement le lot ; le script de notation lit les titres
-- récents (scoring_recent), calcule lui-même les candidates, et les enregistre
-- (scoring_set_candidates) pour que scoring_apply n'accepte une fusion que vers l'une d'elles.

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
      and (score_reserved_at is null or score_reserved_at < now() - interval '2 hours')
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

-- Titres des news déjà notées des 4 derniers jours : seules destinations possibles d'une fusion
create or replace function scoring_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform _check_scorer(p_token);
  return (
    select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, source_count)), '[]'::jsonb)
    from (
      select id, title, title_fr, first_at, source_count from clusters
      where first_at > now() - interval '4 days' and source_count > 0 and scored_at is not null
      order by first_at desc
      limit 20000
    ) r
  );
end;
$$;
revoke execute on function scoring_recent(text) from public, authenticated;
grant execute on function scoring_recent(text) to anon;

-- Enregistre les candidates d'un lot : { "id": [ids…] }, 8 au plus par news, destinations déjà notées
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
      where o.id <> c.id and o.scored_at is not null
    ), '{}')
  where c.score_batch = p_batch and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function scoring_set_candidates(text, uuid, jsonb) from public, authenticated;
grant execute on function scoring_set_candidates(text, uuid, jsonb) to anon;
