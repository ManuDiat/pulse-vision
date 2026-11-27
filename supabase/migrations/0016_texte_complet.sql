-- Pulse Vision : texte complet des articles (2026-11-27).
-- Le texte vient du flux quand il le donne en entier, sinon de la page de l'article (extraction
-- du contenu principal). Il sert à la notation et aux résumés, et à la recherche des Archives.
-- Durée de vie : celle de la news (90 jours), pour toujours si elle est « Intéressant » ou date clé,
-- puisque le nettoyage garde déjà ces news avec leurs articles.
alter table articles add column if not exists content text check (length(content) <= 20000);
alter table articles add column if not exists content_source text check (content_source in ('flux', 'page'));
-- null = pas encore tenté ; ok ; vide (rien d'exploitable) ; erreur ; ignore (vidéo, PDF, dépôt…)
alter table articles add column if not exists content_status text check (content_status in ('ok', 'vide', 'erreur', 'ignore'));
alter table articles add column if not exists content_at timestamptz;
create index if not exists articles_content_todo_idx on articles (first_seen_at desc) where content_status is null;

-- Index de recherche du texte complet, au niveau de la news (tous ses articles).
-- Configuration « simple » : sans racinisation, valable pour le français comme pour l'anglais.
alter table clusters add column if not exists search_body tsvector;
create index if not exists clusters_search_body_idx on clusters using gin (search_body);

create or replace function _refresh_search_body() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update clusters c
  set search_body = (
    select to_tsvector('simple', left(string_agg(a.content, ' ' order by a.id), 30000))
    from articles a where a.cluster_id = c.id and a.content is not null)
  where c.id = new.cluster_id;
  return null;
end;
$$;
drop trigger if exists articles_search_body on articles;
create trigger articles_search_body after insert or update of content, cluster_id on articles
  for each row when (new.content is not null) execute function _refresh_search_body();
revoke execute on function _refresh_search_body() from public, anon, authenticated;

-- La notation reçoit aussi le début du texte complet de chaque article.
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
            -- Texte complet raccourci (4000 caractères pour le premier article, 800 pour les reprises)
            -- pour garder des lots d'une taille raisonnable
            'content', left(a.content, case when a.id = (select min(a2.id) from articles a2 where a2.cluster_id = c.id) then 4000 else 800 end),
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
    'taste_examples', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'verdict', case when verdict = 1 then 'intéressant' else 'pas intéressant' end,
        'title', coalesce(title_fr, title), 'category', category)), '[]'::jsonb)
      from (select * from clusters where verdict is not null order by verdict_at desc limit 60) f
    ),
    'items', v_items
  );
end;
$$;

revoke execute on function scoring_pending(text, int) from public, authenticated;
grant execute on function scoring_pending(text, int) to anon;
