-- Pulse Vision : fiabilité de la notation (paquet 2, 2026-11-30).
--
-- score_attempts était compté dès la réservation d'un lot (scoring_pending). Une tâche de notation coupée
-- (limite de session, panne) ou un lot trop long à traiter « usait » donc une tentative de chaque news du lot
-- sans qu'aucune note n'ait été refusée : après trois passages ratés, des news correctes sortaient de la file
-- pour de bon (scored_at null, score_attempts >= 3).
--
-- Désormais, une tentative n'est comptée que lorsqu'une réservation précédente a expiré sans note : au moment
-- de re-réserver une news, score_reserved_at encore rempli prouve que le lot d'avant n'a pas abouti pour elle
-- (scoring_apply le vide dès qu'une note est acceptée). Un refus de scoring_apply laisse la news dans son lot ;
-- si la tâche ne la corrige pas dans le même passage, la réservation expire et la tentative est comptée au
-- passage suivant. Une news jamais acceptée reste donc bornée : 1 réservation gratuite + 3 comptées.
-- Aucune autre partie de la fonction ne change (reprise à l'identique de la dernière définition, 0031_scores_v2.sql,
-- vérifiée identique à la définition en ligne le 2026-11-30).
-- Pas de fonction de libération de lot : la tâche ne l'appellerait qu'en fin de passage réussi, justement le
-- cas qui ne pose pas problème ; le comptage à l'expiration couvre aussi les passages coupés.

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
  -- Tentative comptée seulement si la réservation précédente a expiré sans note (score_reserved_at encore
  -- rempli) : la simple réservation d'un lot ne la compte plus (migration 0054)
  update clusters set score_batch = v_batch, score_reserved_at = now(),
    score_attempts = score_attempts + case when score_reserved_at is not null then 1 else 0 end
  where id in (
    select id from clusters
    where scored_at is null
      and score_attempts < 3
      -- Réservation expirée au bout de 50 min (un passage s'arrête à 45 min) : un lot refusé revient
      -- au passage suivant, au lieu d'attendre 2 h et d'en manquer deux (vu le 2026-11-28)
      and (score_reserved_at is null or score_reserved_at < now() - interval '50 minutes')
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
      -- Post X seul : traitement léger (pas de résumé), le site montre le texte du post
      'light', c.x_only,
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
    -- Sujets suivis par Emmanuel : une news qui en parle a au moins fit = 2
    'followed_topics', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'terms', terms) order by position, name), '[]'::jsonb)
                        from topics where archived_at is null),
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
