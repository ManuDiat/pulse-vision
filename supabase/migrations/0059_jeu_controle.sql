-- Pulse Vision : vague 1, jeu de contrôle daté (validé par Emmanuel avec Codex, 2026-11-30).
-- Préalable à tout réglage automatique (pré-tri par voisines, renotation, calibration) : mesurer honnêtement
-- la notation (fit 0-3) et le rattachement des posts X, avant et après chaque changement.
--
-- 1. control_items : les exemples du jeu. Chacun est d'un côté, « reglage » ou « test », fixé par la date de
--    son groupe d'événement : deux reprises de la même annonce (quasi-doublons d'empreinte, liens de sens)
--    sont toujours du même côté. Un exemple non encore étiqueté a expected null (candidat à annoter).
-- 2. control_results : chaque mesure, avec son numérateur et son dénominateur (jamais un pourcentage seul).
--
-- Accès : clé secrète seulement (script collector/scripts/controle.ts). RLS sans politique, droits retirés à
-- anon et authenticated, droits explicites à service_role (les droits par défaut ne lui donnent rien).

create table if not exists control_items (
  id bigserial primary key,
  -- notation : une news et le vote attendu ; xlink : une paire post X / news
  kind text not null check (kind in ('notation', 'xlink')),
  -- La news (pour xlink : la news candidate). Pas de clé étrangère : une news fusionnée disparaît,
  -- on la retrouve par article_id (le premier article de la news suit les fusions).
  cluster_id bigint not null,
  article_id bigint,
  -- xlink seulement : le post X
  tweet_id text check (tweet_id ~ '^[0-9]{1,25}$'),
  -- notation : 1 (intéressant) ou -1 (pas son goût) ; xlink : 1 (même événement) ou 0 (pas le même) ;
  -- null : candidat pas encore étiqueté
  expected smallint,
  side text not null check (side in ('reglage', 'test')),
  -- Groupe d'événement : composante connexe des quasi-doublons (empreinte >= 0,93), des liens de sens et
  -- des paires du jeu ; nommé par le plus petit id de news du groupe (ex. « g2376 »)
  event_group text not null,
  -- vote (clusters.verdict), annotation (paire ou news étiquetée par Emmanuel), consigne (bon rattachement
  -- connu, donné à la construction du jeu)
  label_source text check (label_source in ('vote', 'annotation', 'consigne')),
  label_at timestamptz,
  -- Date du groupe d'événement (première collecte d'un de ses membres) : c'est elle qui fixe le côté
  item_at timestamptz not null,
  -- Piège visé pour X (meme_modele, hors_ia, sans_lien, deja_rattache…) ou remarque libre
  note text,
  jeu_version text not null default 'jeu-v1',
  created_at timestamptz not null default now(),
  check ((kind = 'notation' and tweet_id is null and (expected is null or expected in (-1, 1)))
      or (kind = 'xlink' and tweet_id is not null and (expected is null or expected in (0, 1)))),
  check ((expected is null) = (label_source is null))
);
create unique index if not exists control_items_unique on control_items (kind, cluster_id, coalesce(tweet_id, ''));
create index if not exists control_items_side on control_items (kind, side);

create table if not exists control_results (
  id bigserial primary key,
  -- Un passage du script (npm run controle -- mesurer --enregistrer) : toutes ses mesures partagent run_id
  run_id uuid not null,
  run_at timestamptz not null default now(),
  -- Version de la méthode mesurée (ex. « notation-2026-11-30 », « xlink-mots-v1 ») et du jeu
  method_version text not null,
  jeu_version text not null,
  side text not null default 'test' check (side in ('reglage', 'test')),
  metric text not null,
  numerator int not null check (numerator >= 0),
  denominator int not null check (denominator >= 0 and numerator <= denominator),
  details jsonb,
  unique (run_id, side, metric)
);
create index if not exists control_results_metric on control_results (metric, run_at desc);

alter table control_items enable row level security;
alter table control_results enable row level security;
revoke all on control_items, control_results from public, anon, authenticated;
revoke all on sequence control_items_id_seq, control_results_id_seq from public, anon, authenticated;
grant select, insert, update, delete on control_items, control_results to service_role;
grant usage, select on sequence control_items_id_seq, control_results_id_seq to service_role;

-- Paires de news quasi-doublons par le sens : pour chaque empreinte récente, ses p_k plus proches voisines
-- (même modèle) de similarité >= p_min. Sert aux groupes d'événement et à la mesure de stabilité.
-- Lecture seule ; la recherche passe par l'index hnsw (0045).
create or replace function control_near_pairs(p_min real default 0.93, p_since timestamptz default now() - interval '30 days', p_k int default 10)
returns table (a bigint, b bigint, similarity real)
language sql
stable
set search_path = public, extensions
as $$
  select least(e.cluster_id, n.cluster_id), greatest(e.cluster_id, n.cluster_id), max(n.sim)::real
  from cluster_embeddings e
  cross join lateral (
    select e2.cluster_id, 1 - (e2.embedding <=> e.embedding) as sim
    from cluster_embeddings e2
    where e2.cluster_id <> e.cluster_id and e2.model = e.model
    order by e2.embedding <=> e.embedding
    limit least(greatest(coalesce(p_k, 10), 1), 50)
  ) n
  where e.created_at >= p_since and n.sim >= p_min
  group by 1, 2;
$$;
revoke all on function control_near_pairs(real, timestamptz, int) from public, anon, authenticated;
grant execute on function control_near_pairs(real, timestamptz, int) to service_role;
