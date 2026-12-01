-- 0064 : signal « Ça monte » (sans IA). Une news monte quand de nouveaux médias distincts la reprennent de plus en plus vite.
-- Pour chaque news (cluster) reprise dans les 2 fenêtres de p_window_h heures avant p_at :
--   new_media  = médias distincts dont la première reprise tombe dans la dernière fenêtre
--   prev_media = médias distincts dont la première reprise tombe dans la fenêtre précédente
-- Un média = mention_publisher (média d'origine si connu) ; hn, reddit, X et dépôts exclus ; une dépêche syndiquée
-- (même titre normalisé chez plusieurs médias) compte une fois, pour le média qui l'a eue en premier (comme 0060).
-- Règle (réglée sur la base réelle, fin nov. 2026 : environ 4 à 9 news par jour) :
--   new_media >= p_min (4), new_media >= p_ratio (2) x max(prev_media, 1), et news vue depuis au moins p_min_age_h (6) h,
--   pour ne pas signaler une news toute neuve qui reçoit ses premières reprises normales.
-- new_x : posts X liés à la news publiés dans la dernière fenêtre (information, pas un critère).
create or replace function news_rising(
  p_at timestamptz default now(), p_window_h int default 3, p_min int default 4, p_ratio real default 2,
  p_min_age_h int default 6
)
returns table (cluster_id bigint, event_id bigint, new_media int, prev_media int, total_media int, new_x int, age_h real)
language sql
stable
set search_path = public
as $$
  with art as (
    select a.cluster_id, coalesce(nullif(a.title_norm, ''), 'a' || a.id) as tn, m.first_seen_at as t,
      mention_publisher(s.kind, s.url, s.id, a.origin_host) as pub
    from mentions m
    join articles a on a.id = m.article_id
    join sources s on s.id = m.source_id
    where s.kind not in ('hn', 'reddit', 'x', 'arxiv', 'hf_papers', 'hf_models', 'github')
      and m.first_seen_at <= p_at
      and a.cluster_id in (
        select a2.cluster_id from mentions m2 join articles a2 on a2.id = m2.article_id
        where m2.first_seen_at > p_at - make_interval(hours => p_window_h) and m2.first_seen_at <= p_at
      )
  ),
  syn as (select distinct on (cluster_id, tn) cluster_id, tn, pub from art order by cluster_id, tn, t, pub),
  pm as (select art.cluster_id, syn.pub, min(art.t) as t from art join syn using (cluster_id, tn) group by 1, 2),
  w as (
    select pm.cluster_id,
      count(*) filter (where pm.t > p_at - make_interval(hours => p_window_h))::int as n3,
      count(*) filter (where pm.t <= p_at - make_interval(hours => p_window_h)
                         and pm.t > p_at - make_interval(hours => 2 * p_window_h))::int as p3,
      count(*)::int as total,
      min(pm.t) as t0
    from pm group by 1
  )
  select k.id, k.event_id, w.n3, w.p3, w.total,
    (select count(*)::int from x_posts x join articles a on a.id = x.article_id
      where a.cluster_id = k.id and x.posted_at > p_at - make_interval(hours => p_window_h) and x.posted_at <= p_at),
    (extract(epoch from p_at - least(w.t0, k.first_seen_at)) / 3600)::real
  from w join clusters k on k.id = w.cluster_id
  where w.n3 >= p_min and w.n3 >= p_ratio * greatest(w.p3, 1)
    and least(w.t0, k.first_seen_at) <= p_at - make_interval(hours => p_min_age_h)
  order by w.n3 desc, w.n3 - w.p3 desc, k.id desc;
$$;

revoke execute on function news_rising(timestamptz, int, int, real, int) from public, anon, authenticated;
grant execute on function news_rising(timestamptz, int, int, real, int) to service_role;
