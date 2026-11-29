-- Pulse Vision : socle 13, empreintes de sens (2026-11-29, validé par Emmanuel).
-- Chaque news reçoit une empreinte de 384 nombres calculée par un modèle open source multilingue
-- (intfloat/multilingual-e5-small) dans GitHub Actions, gratuitement : aucun appel IA payant.
-- Deux news proches par le sens ont des empreintes proches, quelle que soit leur langue.
-- Sert ensuite aux doublons, aux questions permanentes (14), à la vraie nouveauté (15) et aux signaux précoces (18).
-- Place : demi-précision (halfvec, 768 octets) et 30 jours gardés, environ 70 Mo index compris sur les 500 du plan gratuit.

create extension if not exists vector with schema extensions;

create table if not exists cluster_embeddings (
  cluster_id bigint primary key references clusters (id) on delete cascade,
  embedding extensions.halfvec(384) not null,
  -- Modèle utilisé : un changement de modèle se repère et se recalcule
  model text not null,
  -- md5 du texte qui a servi (voir _embedding_text) : un titre corrigé fait recalculer l'empreinte
  src_hash text not null,
  created_at timestamptz not null default now()
);

-- Recherche des plus proches voisins par le sens (distance cosinus)
create index if not exists cluster_embeddings_hnsw
  on cluster_embeddings using hnsw (embedding extensions.halfvec_cosine_ops);

alter table cluster_embeddings enable row level security;
-- Aucune politique : seule la clé secrète (GitHub Actions, site côté serveur) y accède.
revoke all on cluster_embeddings from anon, authenticated;

-- Texte d'une news pour son empreinte : titre (complet s'il a été reconstitué) et début de l'extrait
-- du premier article. Langue d'origine : le modèle est multilingue.
create or replace function _embedding_text(p_cluster bigint)
returns text
language sql
stable
set search_path = public
as $$
  select left(
    coalesce(nullif(c.title_full, ''), c.title)
      || coalesce(' — ' || nullif(left(a.excerpt, 400), ''), ''),
    600)
  from clusters c
  left join lateral (
    select ar.excerpt from articles ar where ar.cluster_id = c.id and ar.excerpt is not null
    order by ar.id limit 1
  ) a on true
  where c.id = p_cluster
$$;

-- News à traiter : sans empreinte, d'un autre modèle, ou notées après le calcul (le titre a pu être
-- reconstitué) et dont le texte a changé, sur les p_days derniers jours. Le texte n'est calculé que pour
-- p_limit candidates au plus, les plus récentes d'abord (borne le temps de chaque appel). Une empreinte dont
-- le texte n'a pas changé est marquée vue et renvoyée avec txt null : la page suivante avance d'autant.
-- Plus aucune ligne renvoyée = plus rien à faire.
create or replace function embedding_todo(p_model text, p_limit int default 500, p_days int default 30)
returns table (id bigint, txt text, src_hash text)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
begin
  create temporary table if not exists _emb_todo (id bigint, first_seen_at timestamptz, old_hash text, txt text) on commit drop;
  truncate _emb_todo;
  insert into _emb_todo
  select k.id, k.first_seen_at, k.src_hash, _embedding_text(k.id)
  from (
  select c.id, c.first_seen_at, e.src_hash
  from clusters c
  left join cluster_embeddings e on e.cluster_id = c.id
  where c.first_seen_at >= now() - make_interval(days => least(greatest(p_days, 1), 30))
    and c.source_count > 0
    and (e.cluster_id is null or e.model <> p_model or c.scored_at > e.created_at)
  order by c.first_seen_at desc, c.id desc
  limit least(greatest(p_limit, 1), 2000)
  ) k;
  -- Texte inchangé et même modèle : rien à recalculer
  update cluster_embeddings e set created_at = now()
  from _emb_todo t
  where e.cluster_id = t.id and e.model = p_model and t.old_hash = md5(t.txt);
  return query
    select t.id,
           case when t.old_hash is not null and t.old_hash = md5(t.txt) and e.model = p_model then null else t.txt end,
           md5(t.txt)
    from _emb_todo t
    left join cluster_embeddings e on e.cluster_id = t.id
    where t.txt is not null
    order by t.first_seen_at desc, t.id desc;
end;
$$;

-- Enregistre un lot d'empreintes : [{ "id", "embedding": "[0.1,…]", "src_hash" }]
create or replace function embedding_save(p_model text, p_items jsonb)
returns int
language plpgsql
set search_path = public, extensions
as $$
declare
  n int;
begin
  insert into cluster_embeddings (cluster_id, embedding, model, src_hash, created_at)
  select (i->>'id')::bigint, (i->>'embedding')::halfvec(384), p_model, i->>'src_hash', now()
  from jsonb_array_elements(p_items) i
  -- Une news effacée entre-temps, ou dont le texte a changé depuis la lecture (titre corrigé), est ignorée :
  -- elle reviendra au passage suivant avec son nouveau texte
  where md5(_embedding_text((i->>'id')::bigint)) = i->>'src_hash'
  on conflict (cluster_id) do update
    set embedding = excluded.embedding, model = excluded.model, src_hash = excluded.src_hash, created_at = now();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Les empreintes de plus de 30 jours sont effacées (la news, elle, reste jusqu'à 90 jours)
create or replace function embedding_purge(p_days int default 30)
returns int
language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  delete from cluster_embeddings e
  using clusters c
  where c.id = e.cluster_id and c.first_seen_at < now() - make_interval(days => greatest(p_days, 30));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Les k news les plus proches par le sens d'une news donnée (similarité de 0 à 1), hors elle-même
create or replace function similar_clusters(p_cluster bigint, p_k int default 10)
returns table (cluster_id bigint, similarity real)
language sql
stable
set search_path = public, extensions
as $$
  -- Forme « order by distance à une constante » pour que l'index HNSW serve
  -- Même modèle seulement : deux modèles n'ont pas le même espace de sens
  with q as (select embedding, model from cluster_embeddings where cluster_id = p_cluster)
  select e.cluster_id, (1 - (e.embedding <=> (select embedding from q)))::real
  from cluster_embeddings e
  where e.cluster_id <> p_cluster and e.model = (select model from q)
  order by e.embedding <=> (select embedding from q)
  limit least(greatest(p_k, 1), 50)
$$;

-- Réservées à la clé secrète
revoke all on function _embedding_text(bigint) from public, anon, authenticated;
revoke all on function embedding_todo(text, int, int) from public, anon, authenticated;
revoke all on function embedding_save(text, jsonb) from public, anon, authenticated;
revoke all on function embedding_purge(int) from public, anon, authenticated;
revoke all on function similar_clusters(bigint, int) from public, anon, authenticated;
grant execute on function _embedding_text(bigint) to service_role;
grant execute on function embedding_todo(text, int, int) to service_role;
grant execute on function embedding_save(text, jsonb) to service_role;
grant execute on function embedding_purge(int) to service_role;
grant execute on function similar_clusters(bigint, int) to service_role;
grant all on cluster_embeddings to service_role;
