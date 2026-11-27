-- Pulse Vision : sujets suivis (2026-11-27).
-- Un sujet suivi est créé par Emmanuel dans les Réglages (aucun sujet par défaut).
-- Il est indépendant des thèmes et des autres sujets : une même news peut appartenir
-- à plusieurs sujets (ex. « Anthropic » et « Claude Code »), chacun avec ses propres variantes.
create table if not exists topics (
  id serial primary key,
  slug text not null unique,
  name text not null,
  -- Variantes sûres : un mot suffit (« Claude Code », « claude-code »)
  terms text[] not null default '{}',
  -- Variantes ambiguës : comptées seulement si un mot de contexte apparaît aussi (« Claude » + « Anthropic »)
  ambiguous text[] not null default '{}',
  context text[] not null default '{}',
  -- Exclusions : si l'une apparaît, l'article n'est pas rattaché (« horoscope »)
  excludes text[] not null default '{}',
  position int not null default 100,
  created_at timestamptz not null default now()
);

-- Rattachement d'une news (cluster) à un sujet, avec l'article et la variante qui l'ont déclenché.
create table if not exists cluster_topics (
  cluster_id bigint not null references clusters(id) on delete cascade,
  topic_id int not null references topics(id) on delete cascade,
  article_id bigint references articles(id) on delete set null,
  matched text,
  method text not null default 'variante' check (method in ('variante', 'ia')),
  created_at timestamptz not null default now(),
  primary key (cluster_id, topic_id)
);
create index if not exists cluster_topics_topic_idx on cluster_topics (topic_id, cluster_id);

alter table topics enable row level security;
alter table cluster_topics enable row level security;

-- Expression régulière d'une variante : insensible à la casse, mots entiers,
-- espaces, tirets et soulignés interchangeables (« Claude Code » = « claude-code »).
create or replace function _topic_regex(p_term text) returns text
language sql immutable
as $$
  select '(^|[^[:alnum:]])'
    || regexp_replace(
         regexp_replace(lower(trim(p_term)), '([.^$*+?()\[\]{}|\\])', '\\\1', 'g'),
         '[\s_-]+', '[[:space:]_-]+', 'g')
    || '($|[^[:alnum:]])'
$$;

-- Première variante d'une liste trouvée dans un texte (déjà en minuscules), ou null.
create or replace function _topic_first_match(p_text text, p_terms text[]) returns text
language sql immutable
as $$
  select t from unnest(p_terms) as t
  where length(trim(t)) > 0 and p_text ~ _topic_regex(t)
  limit 1
$$;

-- Recalcule les rattachements par variantes.
-- p_topic : un seul sujet (après création ou modification), sinon tous.
-- p_ids : seulement ces news (après une collecte), sinon celles vues depuis p_days jours.
-- Les rattachements décidés par l'IA (method = 'ia') ne sont jamais effacés ici.
create or replace function refresh_topic_matches(p_topic int default null, p_ids bigint[] default null, p_days int default 14)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  create temporary table _scope on commit drop as
    select c.id from clusters c
    where (p_ids is not null and c.id = any(p_ids))
       or (p_ids is null and c.last_seen_at > now() - make_interval(days => greatest(1, least(p_days, 60))));

  delete from cluster_topics ct
  using _scope s
  where ct.cluster_id = s.id and ct.method = 'variante' and (p_topic is null or ct.topic_id = p_topic);

  with texts as (
    select a.cluster_id, a.id as article_id, lower(a.title || ' ' || coalesce(a.excerpt, '')) as txt
    from articles a join _scope s on s.id = a.cluster_id
  ),
  hits as (
    select x.cluster_id, x.article_id, t.id as topic_id,
           coalesce(
             _topic_first_match(x.txt, t.terms),
             case when _topic_first_match(x.txt, t.context) is not null then _topic_first_match(x.txt, t.ambiguous) end
           ) as matched,
           _topic_first_match(x.txt, t.excludes) as excluded
    from texts x cross join topics t
    where p_topic is null or t.id = p_topic
  )
  insert into cluster_topics (cluster_id, topic_id, article_id, matched, method)
  select distinct on (cluster_id, topic_id) cluster_id, topic_id, article_id, matched, 'variante'
  from hits
  where matched is not null and excluded is null
  order by cluster_id, topic_id, article_id
  on conflict (cluster_id, topic_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function refresh_topic_matches(int, bigint[], int) from public, anon, authenticated;
grant execute on function refresh_topic_matches(int, bigint[], int) to service_role;
grant all on topics, cluster_topics to service_role;
grant all on sequence topics_id_seq to service_role;
revoke all on topics, cluster_topics from anon, authenticated;
