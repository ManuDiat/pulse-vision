-- Pulse Vision : textes d'articles qui ne sont que les menus du site (1er décembre).
-- Sur certaines pages (mur payant, page de garde), l'extraction a gardé la navigation au lieu de l'article.
-- La collecte filtre désormais ces textes (src/lib/article-quality.ts) ; ici, les textes déjà enregistrés :
-- même règle (moins de 400 caractères de vraies phrases, ou moins de 40 % du texte), écritures latines seulement.
-- Le texte est retiré (il ne sert ni à la notation, ni à la recherche) et l'article passe en « vide » :
-- la carte n'offre plus de texte à lire ici, l'extrait et le lien vers la source restent.
with lines as (
  select a.id, x.p, coalesce(array_length(regexp_split_to_array(trim(x.p), '\s+'), 1), 0) as w
  from articles a, regexp_split_to_table(a.content, '\n') as x(p)
  where a.content_status = 'ok' and a.content_source = 'page'
    and a.content !~ '[Ͱ-ϿЀ-ӿ֐-ۿ฀-๿぀-ヿ㐀-鿿가-힯]'
    and trim(x.p) <> ''
),
score as (
  select id, sum(length(p)) as total,
    sum(case when w >= 12 or (w >= 6 and p ~ '[.!?:;»"”'')]\s*$') then length(p) else 0 end) as prose
  from lines group by id
)
update articles a set content = null, content_status = 'vide'
from score s
where a.id = s.id and (s.prose < 400 or s.prose::float / s.total < 0.4);
