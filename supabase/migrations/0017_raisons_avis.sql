-- Pulse Vision : raison facultative de « Pas pour moi » (2026-11-27).
-- gout : pas mon goût (seule raison qui apprend les goûts) ; hors_sujet : ni IA ni robotique
-- (corrige le classement) ; pub : pub ou bon plan ; doublon ; pas_nouveau : pas de nouveauté.
-- Sans raison, la news est seulement écartée.
alter table clusters add column if not exists verdict_reason text;
alter table clusters drop constraint if exists clusters_verdict_reason_values_chk;
alter table clusters add constraint clusters_verdict_reason_values_chk
  check (verdict_reason in ('gout', 'hors_sujet', 'pub', 'doublon', 'pas_nouveau'));
-- Une raison n'a de sens qu'avec « Pas pour moi » (« is not distinct from » : un verdict vide est refusé aussi)
alter table clusters drop constraint if exists clusters_verdict_reason_chk;
alter table clusters add constraint clusters_verdict_reason_chk
  check (verdict_reason is null or verdict is not distinct from -1);

-- Avis et raison en une seule écriture, la bascule calculée par la base (pas de lecture puis écriture)
create or replace function set_feedback(p_id bigint, p_verdict smallint)
returns table (verdict smallint, verdict_reason text)
language sql
security definer
set search_path = public
as $$
  update clusters c set
    verdict = case when c.verdict is not distinct from p_verdict then null else p_verdict end,
    verdict_at = case when c.verdict is not distinct from p_verdict then null else now() end,
    verdict_reason = null
  where c.id = p_id and p_verdict in (-1, 1)
  returning c.verdict, c.verdict_reason;
$$;

create or replace function set_feedback_reason(p_id bigint, p_reason text)
returns table (verdict smallint, verdict_reason text)
language sql
security definer
set search_path = public
as $$
  update clusters c set
    verdict_reason = case when c.verdict_reason is not distinct from p_reason then null else p_reason end
  where c.id = p_id and c.verdict = -1
  returning c.verdict, c.verdict_reason;
$$;
revoke execute on function set_feedback(bigint, smallint) from public, anon, authenticated;
revoke execute on function set_feedback_reason(bigint, text) from public, anon, authenticated;
grant execute on function set_feedback(bigint, smallint) to service_role;
grant execute on function set_feedback_reason(bigint, text) to service_role;

-- Notation : mêmes données que 0016, avec les goûts filtrés et les corrections à part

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
