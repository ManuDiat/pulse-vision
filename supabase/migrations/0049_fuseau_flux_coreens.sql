-- Pulse Vision : dates des médias coréens décalées de 9 h (2026-11-30).
-- Leurs flux (AI타임스, The AI, 로봇신문, 인공지능신문) datent à l'heure de Séoul sans fuseau :
-- la collecte les lisait comme de l'heure UTC, d'où des news « publiées » à 22 h quand il est 18 h.
-- La collecte corrige désormais (collector/lib/fetchers.ts, feedDate) ; ici, on remet d'aplomb
-- les articles des 8 derniers jours, et la date des sujets qui la tenaient de ces articles.
with fixed as (
  select distinct a.id, a.cluster_id, a.published_at as old_at, a.published_at - interval '9 hours' as new_at
  from articles a
  join mentions m on m.article_id = a.id
  where m.source_id in (425, 439, 490, 492)
    and a.published_at is not null
    and a.first_seen_at > now() - interval '8 days'
),
art as (
  update articles a set published_at = f.new_at from fixed f where a.id = f.id returning a.id
)
update clusters c
set published_at = least(
  (select min(f.new_at) from fixed f where f.cluster_id = c.id),
  (select min(o.published_at) from articles o where o.cluster_id = c.id and o.id not in (select id from fixed))
)
where exists (select 1 from fixed f where f.cluster_id = c.id and f.old_at = c.published_at);
