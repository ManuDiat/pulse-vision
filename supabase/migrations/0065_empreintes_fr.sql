-- Pulse Vision : vague 3, empreintes de sens calculées sur le texte FRANÇAIS des news (validé par Emmanuel le 01/12).
-- Aucun coût IA : le texte français (title_fr, summary_fr) est déjà écrit par la notation ; l'empreinte reste calculée
-- gratuitement dans GitHub Actions (job « embed », même modèle multilingual-e5-small, même préfixe « query: »).
--
-- Constat : une même news en deux langues obtient 0,82 à 0,92 de similarité (texte d'origine), sous le seuil de 0,93 ;
-- ses doublons entre langues sont ratés (ex. suite bureautique d'Amazon : 5908/6414/7031, essai d'Amodei : 6362/6420/7442).
--
-- Choix : on REMPLACE le texte de l'empreinte par le texte français dès qu'il existe (option B), dans la même table et
-- sous le même nom de modèle, plutôt qu'une seconde colonne (option A) : aucun consommateur ne change (regroupement,
-- liens de sens, événements, questions, goûts), l'index HNSW ne double pas (place du plan gratuit), et l'espace de sens
-- est le même (un texte d'origine et un texte français se comparent comme aujourd'hui deux langues).
--
-- Interrupteur : app_config.embedding_text = 'source' (défaut, comportement d'avant) ou 'fr'. Rien ne change tant
-- qu'on ne bascule pas. Après bascule, le job embed recalcule de lui-même les news notées (3 000 par passage au plus),
-- et une news nouvelle est calculée deux fois : sur son texte d'origine à la collecte (doublons et signaux précoces
-- avant notation), puis une seule fois encore quand la notation pose title_fr. Revenir à 'source' recalcule à l'inverse.
--   update app_config set value = 'fr' where key = 'embedding_text';
--
-- Les seuils (0,93 regroupement, 0,94 liens de sens, 0,93/0,95 événements) ne changent pas ici : ils seront recalibrés
-- après la mesure (collector/embed/mesure.ts, workflow « Mesure des empreintes FR »), dans une migration à part.

insert into app_config (key, value) values ('embedding_text', 'source') on conflict (key) do nothing;

-- Texte dont l'empreinte est tirée : 'src' (titre et extrait d'origine) ou 'fr' (titre et résumé français).
-- Les empreintes existantes sont toutes 'src'. Constante par défaut : ajout instantané (catalogue seul).
alter table cluster_embeddings add column if not exists text_kind text not null default 'src';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cluster_embeddings_text_kind_check') then
    alter table cluster_embeddings add constraint cluster_embeddings_text_kind_check check (text_kind in ('src', 'fr'));
  end if;
end $$;

-- Mode demandé (lu à chaque appel : une bascule prend effet au passage suivant du job)
create or replace function embedding_text_mode()
returns text
language sql
stable
set search_path = public
as $$
  select case when (select value from app_config where key = 'embedding_text') = 'fr' then 'fr' else 'src' end
$$;

-- Genre de texte attendu pour une news : 'fr' si le mode le demande et que la notation a posé un titre français
create or replace function _embedding_kind(p_title_fr text)
returns text
language sql
stable
set search_path = public
as $$
  select case when nullif(btrim(p_title_fr), '') is not null and embedding_text_mode() = 'fr' then 'fr' else 'src' end
$$;

-- Texte d'une news pour son empreinte. Mode 'src' : inchangé (0045). Mode 'fr', news notée : titre français et début
-- du résumé français, même forme et même longueur (titre — 400 caractères, 600 au plus).
create or replace function _embedding_text(p_cluster bigint)
returns text
language sql
stable
set search_path = public
as $$
  select case when _embedding_kind(c.title_fr) = 'fr' then
    left(btrim(c.title_fr) || coalesce(' — ' || nullif(left(c.summary_fr, 400), ''), ''), 600)
  else (
    select left(
      coalesce(nullif(c.title_full, ''), c.title)
        || coalesce(' — ' || nullif(left(a.excerpt, 400), ''), ''),
      600)
    from (select 1) one
    left join lateral (
      select ar.excerpt from articles ar where ar.cluster_id = c.id and ar.excerpt is not null
      order by ar.id limit 1
    ) a on true
  ) end
  from clusters c
  where c.id = p_cluster
$$;

-- Même contrat qu'en 0045, avec une condition de plus pour les candidates : le genre de texte attendu a changé
-- (bascule de l'interrupteur dans un sens ou dans l'autre). Le recalcul quand la traduction arrive était déjà
-- couvert (scored_at > created_at, puis texte changé).
create or replace function embedding_todo(p_model text, p_limit int default 500, p_days int default 30)
returns table (id bigint, txt text, src_hash text)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_mode text := embedding_text_mode();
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
    and (e.cluster_id is null or e.model <> p_model or c.scored_at > e.created_at
         or e.text_kind <> case when v_mode = 'fr' and nullif(btrim(c.title_fr), '') is not null then 'fr' else 'src' end)
  order by c.first_seen_at desc, c.id desc
  limit least(greatest(p_limit, 1), 2000)
  ) k;
  -- Texte inchangé et même modèle : rien à recalculer (le genre est remis d'aplomb au passage)
  update cluster_embeddings e set created_at = now(), text_kind = case when v_mode = 'fr' and nullif(btrim(c.title_fr), '') is not null then 'fr' else 'src' end
  from _emb_todo t, clusters c
  where e.cluster_id = t.id and c.id = t.id and e.model = p_model and t.old_hash = md5(t.txt);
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

-- Même contrat qu'en 0045 ; enregistre aussi le genre de texte qui a servi
create or replace function embedding_save(p_model text, p_items jsonb)
returns int
language plpgsql
set search_path = public, extensions
as $$
declare
  n int;
begin
  insert into cluster_embeddings (cluster_id, embedding, model, src_hash, created_at, text_kind)
  select (i->>'id')::bigint, (i->>'embedding')::halfvec(384), p_model, i->>'src_hash', now(), _embedding_kind(c.title_fr)
  from jsonb_array_elements(p_items) i
  join clusters c on c.id = (i->>'id')::bigint
  -- Une news effacée entre-temps, ou dont le texte a changé depuis la lecture (titre corrigé, traduction arrivée,
  -- interrupteur basculé), est ignorée : elle reviendra au passage suivant avec son nouveau texte
  where md5(_embedding_text(c.id)) = i->>'src_hash'
  on conflict (cluster_id) do update
    set embedding = excluded.embedding, model = excluded.model, src_hash = excluded.src_hash, created_at = now(),
        text_kind = excluded.text_kind;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Réservées à la clé secrète
revoke all on function embedding_text_mode() from public, anon, authenticated;
revoke all on function _embedding_kind(text) from public, anon, authenticated;
revoke all on function _embedding_text(bigint) from public, anon, authenticated;
revoke all on function embedding_todo(text, int, int) from public, anon, authenticated;
revoke all on function embedding_save(text, jsonb) from public, anon, authenticated;
grant execute on function embedding_text_mode() to service_role;
grant execute on function _embedding_kind(text) to service_role;
grant execute on function _embedding_text(bigint) to service_role;
grant execute on function embedding_todo(text, int, int) to service_role;
grant execute on function embedding_save(text, jsonb) to service_role;
