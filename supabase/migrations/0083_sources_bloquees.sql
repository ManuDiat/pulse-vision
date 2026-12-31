-- Politico Europe (403 depuis le 23/12) et Leiphone (403 depuis le 24/12) refusent la collecte : passage par Google
-- News, comme HPCwire et Tech Funding News (0080). Le filtre IA de ces deux sources reste actif.
-- The Robot Report et Nature répondent de nouveau en direct (28 et 29/12) : inchangés. METR : voir collector/lib/http.ts.

update sources s
set name = v.name, url = v.url, etag = null, last_modified = null, last_error = null, last_status = null, consecutive_errors = 0
from (values
  ('https://www.politico.eu/section/technology/feed/', 'Politico Europe (via Google News)', 'https://news.google.com/rss/search?q=site%3Apolitico.eu+AI+when%3A7d&hl=en-US&gl=US&ceid=US:en'),
  ('https://www.leiphone.com/feed', '雷锋网 Leiphone (via Google News)', 'https://news.google.com/rss/search?q=site%3Aleiphone.com+when%3A7d&hl=zh-CN&gl=CN&ceid=CN:zh-Hans')
) as v (old_url, name, url)
where s.url = v.old_url
  and not exists (select 1 from sources o where o.url = v.url);
