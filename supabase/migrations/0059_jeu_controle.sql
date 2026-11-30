-- Pulse Vision : vague 1, jeu de contrôle daté (validé par Emmanuel avec Codex, 2026-11-30).
-- Préalable à tout réglage automatique (pré-tri par voisines, renotation, calibration) : mesurer honnêtement
-- la notation (fit 0-3) et le rattachement des posts X, avant et après chaque changement.
--
-- 1. control_items : les exemples du jeu. Chacun est d'un côté, « reglage » ou « test », fixé par la date de
--    son groupe d'événement : deux reprises de la même annonce (quasi-doublons d'empreinte, liens de sens)
--    sont toujours du même côté. Un exemple non encore étiqueté a expected null (candidat à annoter).
-- 2. control_results : chaque mesure, avec son numérateur et son dénominateur (jamais un pourcentage seul).
--
-- 3. Les exemples du jeu v1 y sont versés en fin de migration ; Emmanuel annote ceux sans étiquette dans
--    Réglages > Contrôle (action serveur, label_source « annotation »).
--
-- Accès : clé secrète seulement (script collector/scripts/controle.ts et site côté serveur). RLS sans politique, droits retirés à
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
  -- « Je ne sais pas » d'Emmanuel dans Réglages > Contrôle : l'exemple reste sans étiquette (hors mesures)
  -- mais n'est plus proposé ; une vraie réponse efface cette marque
  unsure_at timestamptz,
  -- Date du groupe d'événement (première collecte d'un de ses membres) : c'est elle qui fixe le côté
  item_at timestamptz not null,
  -- Piège visé pour X (meme_modele, hors_ia, sans_lien, deja_rattache…) ou remarque libre
  note text,
  jeu_version text not null default 'jeu-v1',
  created_at timestamptz not null default now(),
  check ((kind = 'notation' and tweet_id is null and (expected is null or expected in (-1, 1)))
      or (kind = 'xlink' and tweet_id is not null and (expected is null or expected in (0, 1)))),
  check ((expected is null) = (label_source is null)),
  check (unsure_at is null or expected is null)
);
-- Clé naturelle : un exemple par version du jeu, genre, news et post (sert au versement idempotent ci-dessous)
create unique index if not exists control_items_unique on control_items (jeu_version, kind, cluster_id, coalesce(tweet_id, ''));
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

-- 3. Les 84 exemples du jeu v1 (collector/controle/jeu-v1.json), pour que la section Réglages > Contrôle les lise en base.
--    Idempotent : la clé naturelle (version du jeu, genre, news, post) ignore une ligne déjà présente, sans écraser
--    une réponse déjà donnée. Les colonnes « titre » et « post » du fichier ne sont qu'une aide à la lecture.
insert into control_items (kind, cluster_id, article_id, tweet_id, expected, side, event_group, label_source, label_at, item_at, note, jeu_version)
values
  ('notation', 1016, 1021, null, -1, 'test', 'g1016', 'vote', '2026-11-27T15:47:37Z', '2026-11-27T15:24:00Z', null, 'jeu-v1'),
  ('notation', 1055, 1060, null, 1, 'test', 'g1055', 'vote', '2026-11-27T15:48:21Z', '2026-11-27T15:45:00Z', null, 'jeu-v1'),
  ('notation', 1079, 1084, null, -1, 'test', 'g485', 'vote', '2026-11-27T18:43:18Z', '2026-11-27T12:36:00Z', null, 'jeu-v1'),
  ('notation', 1080, 1085, null, -1, 'test', 'g485', 'vote', '2026-11-27T18:43:16Z', '2026-11-27T12:36:00Z', null, 'jeu-v1'),
  ('notation', 1100, 1106, null, -1, 'test', 'g1100', 'vote', '2026-11-27T21:45:03Z', '2026-11-27T20:40:00Z', null, 'jeu-v1'),
  ('notation', 1476, 1503, null, -1, 'test', 'g1476', 'vote', '2026-11-27T23:50:05Z', '2026-11-27T22:11:00Z', null, 'jeu-v1'),
  ('notation', 1487, 1518, null, -1, 'test', 'g1146', 'vote', '2026-11-27T23:49:28Z', '2026-11-27T21:42:00Z', null, 'jeu-v1'),
  ('notation', 3704, 3894, null, -1, 'reglage', 'g3704', 'vote', '2026-11-28T21:10:33Z', '2026-11-28T20:42:00Z', null, 'jeu-v1'),
  ('notation', 4059, 4281, null, 1, 'reglage', 'g4059', 'vote', '2026-11-29T14:12:33Z', '2026-11-29T04:41:00Z', null, 'jeu-v1'),
  ('notation', 4089, 4312, null, 1, 'reglage', 'g4089', 'vote', '2026-11-29T10:58:35Z', '2026-11-29T05:40:00Z', null, 'jeu-v1'),
  ('notation', 4103, 4329, null, 1, 'reglage', 'g4103', 'vote', '2026-11-29T21:51:58Z', '2026-11-29T05:41:00Z', null, 'jeu-v1'),
  ('notation', 4191, 4425, null, 1, 'reglage', 'g4191', 'vote', '2026-11-29T10:55:54Z', '2026-11-29T07:41:00Z', null, 'jeu-v1'),
  ('notation', 4287, 4527, null, 1, 'reglage', 'g4287', 'vote', '2026-11-29T10:56:14Z', '2026-11-29T09:41:00Z', null, 'jeu-v1'),
  ('notation', 4328, 4572, null, 1, 'reglage', 'g4328', 'vote', '2026-11-29T21:51:54Z', '2026-11-29T10:43:00Z', null, 'jeu-v1'),
  ('notation', 4434, 4680, null, 1, 'test', 'g4434', 'vote', '2026-11-29T21:52:22Z', '2026-11-29T12:42:00Z', null, 'jeu-v1'),
  ('notation', 4567, 4738, null, 1, 'test', 'g4567', 'vote', '2026-11-29T21:53:02Z', '2026-11-29T16:40:00Z', null, 'jeu-v1'),
  ('notation', 4619, 4883, null, 1, 'test', 'g4619', 'vote', '2026-11-29T21:52:06Z', '2026-11-29T17:40:00Z', null, 'jeu-v1'),
  ('notation', 4626, 4890, null, 1, 'test', 'g4626', 'vote', '2026-11-29T21:52:08Z', '2026-11-29T17:41:00Z', null, 'jeu-v1'),
  ('notation', 4664, 4931, null, 1, 'test', 'g4664', 'vote', '2026-11-29T21:52:03Z', '2026-11-29T18:40:00Z', null, 'jeu-v1'),
  ('notation', 4709, 4969, null, 1, 'test', 'g4709', 'vote', '2026-11-29T21:52:01Z', '2026-11-29T19:40:00Z', null, 'jeu-v1'),
  ('notation', 4738, 5012, null, 1, 'test', 'g4738', 'vote', '2026-11-29T21:52:00Z', '2026-11-29T20:40:00Z', null, 'jeu-v1'),
  ('notation', 6824, 7256, null, 1, 'reglage', 'g6824', 'vote', '2026-11-30T22:13:01Z', '2026-11-30T19:41:00Z', null, 'jeu-v1'),
  ('notation', 6828, 7205, null, 1, 'reglage', 'g6828', 'vote', '2026-11-30T22:13:04Z', '2026-11-30T19:41:00Z', null, 'jeu-v1'),
  ('notation', 7018, 7476, null, 1, 'reglage', 'g7018', 'vote', '2026-11-30T22:12:46Z', '2026-11-30T21:54:00Z', null, 'jeu-v1'),
  ('notation', 4497, 4746, null, null, 'test', 'g4497', null, null, '2026-11-29T14:41:00Z', 'à étiqueter ; fit IA 1, business', 'jeu-v1'),
  ('notation', 4029, 4251, null, null, 'reglage', 'g4029', null, null, '2026-11-29T03:41:00Z', 'à étiqueter ; fit IA 1, business', 'jeu-v1'),
  ('notation', 4131, 4358, null, null, 'reglage', 'g4131', null, null, '2026-11-29T06:41:00Z', 'à étiqueter ; fit IA 2, business', 'jeu-v1'),
  ('notation', 5088, 5393, null, null, 'test', 'g5088', null, null, '2026-11-30T02:41:00Z', 'à étiqueter ; fit IA 2, business', 'jeu-v1'),
  ('notation', 6067, 6433, null, null, 'reglage', 'g6067', null, null, '2026-11-30T12:42:00Z', 'à étiqueter ; fit IA 1, llm', 'jeu-v1'),
  ('notation', 6231, 6609, null, null, 'reglage', 'g6231', null, null, '2026-11-30T14:40:00Z', 'à étiqueter ; fit IA 2, llm', 'jeu-v1'),
  ('notation', 4389, 3670, null, null, 'reglage', 'g4389', null, null, '2026-11-29T11:41:00Z', 'à étiqueter ; fit IA 2, llm', 'jeu-v1'),
  ('notation', 7024, 7482, null, null, 'reglage', 'g7024', null, null, '2026-11-30T21:54:00Z', 'à étiqueter ; fit IA 1, outils', 'jeu-v1'),
  ('notation', 5103, 5408, null, null, 'test', 'g5103', null, null, '2026-11-30T02:41:00Z', 'à étiqueter ; fit IA 2, outils', 'jeu-v1'),
  ('notation', 2699, 2842, null, null, 'reglage', 'g2699', null, null, '2026-11-28T16:40:00Z', 'à étiqueter ; fit IA 2, outils', 'jeu-v1'),
  ('notation', 4843, 5132, null, null, 'test', 'g4843', null, null, '2026-11-29T22:42:00Z', 'à étiqueter ; fit IA 1, recherche', 'jeu-v1'),
  ('notation', 5797, 6139, null, null, 'test', 'g5797', null, null, '2026-11-30T10:40:00Z', 'à étiqueter ; fit IA 1, recherche', 'jeu-v1'),
  ('notation', 3035, 3185, null, null, 'reglage', 'g3035', null, null, '2026-11-28T17:42:00Z', 'à étiqueter ; fit IA 2, recherche', 'jeu-v1'),
  ('notation', 2569, 2689, null, null, 'test', 'g2569', null, null, '2026-11-28T11:40:00Z', 'à étiqueter ; fit IA 1, regulation', 'jeu-v1'),
  ('notation', 5385, 5702, null, null, 'test', 'g5385', null, null, '2026-11-30T06:42:00Z', 'à étiqueter ; fit IA 1, regulation', 'jeu-v1'),
  ('notation', 1700, 1741, null, null, 'test', 'g1700', null, null, '2026-11-28T02:41:00Z', 'à étiqueter ; fit IA 2, regulation', 'jeu-v1'),
  ('notation', 2670, 2804, null, null, 'reglage', 'g2670', null, null, '2026-11-28T15:40:00Z', 'à étiqueter ; fit IA 2, regulation', 'jeu-v1'),
  ('notation', 3249, 3400, null, null, 'reglage', 'g3249', null, null, '2026-11-28T17:42:00Z', 'à étiqueter ; fit IA 1, robotique', 'jeu-v1'),
  ('notation', 5871, 6222, null, null, 'test', 'g5871', null, null, '2026-11-30T10:41:00Z', 'à étiqueter ; fit IA 2, robotique', 'jeu-v1'),
  ('notation', 3060, 3210, null, null, 'reglage', 'g3060', null, null, '2026-11-28T17:42:00Z', 'à étiqueter ; fit IA 2, robotique', 'jeu-v1'),
  ('xlink', 2376, 2482, '2125781282349076981', 1, 'test', 'g2013', 'consigne', '2026-11-30T22:30:00Z', '2026-11-28T02:46:00Z', 'connu : Opus 5.6', 'jeu-v1'),
  ('xlink', 3192, 3342, '2126741006938939420', 1, 'reglage', 'g3192', 'consigne', '2026-11-30T22:30:00Z', '2026-11-28T17:42:00Z', 'connu : portage GTA 6 sur PC', 'jeu-v1'),
  ('xlink', 5877, 6228, '2127318706271232223', 1, 'reglage', 'g3451', 'consigne', '2026-11-30T22:30:00Z', '2026-11-28T17:55:00Z', 'connu : bannissements Google/Antigravity', 'jeu-v1'),
  ('xlink', 4723, 4996, '2127186815962796328', 1, 'reglage', 'g3451', 'consigne', '2026-11-30T22:30:00Z', '2026-11-28T17:55:00Z', 'connu : bannissements Google/Antigravity', 'jeu-v1'),
  ('xlink', 6368, 6754, '2127022872581288122', 1, 'reglage', 'g3675', 'consigne', '2026-11-30T22:30:00Z', '2026-11-28T19:58:00Z', 'connu : lettre SALP', 'jeu-v1'),
  ('xlink', 6368, 6754, '2126755766631637221', 1, 'reglage', 'g3675', 'consigne', '2026-11-30T22:30:00Z', '2026-11-28T19:58:00Z', 'connu : « Leo boy »', 'jeu-v1'),
  ('xlink', 6368, 6754, '2126753144197747094', 1, 'reglage', 'g3675', 'consigne', '2026-11-30T22:30:00Z', '2026-11-28T19:58:00Z', 'connu : « Leo boy »', 'jeu-v1'),
  ('xlink', 5325, 5638, '2127148881305567318', 1, 'test', 'g723', 'consigne', '2026-11-30T22:30:00Z', '2026-11-27T13:13:00Z', 'connu : GTC Washington', 'jeu-v1'),
  ('xlink', 6607, 7014, '2127448345668993037', null, 'reglage', 'g6607', null, null, '2026-11-30T17:40:00Z', 'empreinte 0,970', 'jeu-v1'),
  ('xlink', 6355, 6741, '2127419650883334352', null, 'reglage', 'g6355', null, null, '2026-11-30T15:40:00Z', 'empreinte 0,957', 'jeu-v1'),
  ('xlink', 5133, 5440, '2127416306068832451', null, 'test', 'g5133', null, null, '2026-11-30T03:40:00Z', 'empreinte 0,951 ; même affaire, autre fait ?', 'jeu-v1'),
  ('xlink', 3792, 3994, '2126858943557517399', null, 'reglage', 'g3792', null, null, '2026-11-28T23:42:00Z', 'empreinte 0,943', 'jeu-v1'),
  ('xlink', 6847, 7285, '2127311925897990528', null, 'test', 'g5767', null, null, '2026-11-30T10:00:00Z', 'commentaire d''anniversaire (ChatGPT a 4 ans)', 'jeu-v1'),
  ('xlink', 2859, 3008, '2126692735348294036', null, 'reglage', 'g2859', null, null, '2026-11-28T17:41:00Z', 'meme_acteur : deux annonces d''Anthropic', 'jeu-v1'),
  ('xlink', 5003, 5303, '2126808576291193182', null, 'reglage', 'g3766', null, null, '2026-11-28T22:55:00Z', 'même affaire (Riemann), autre fait ?', 'jeu-v1'),
  ('xlink', 3191, 3137, '2126262456368738557', null, 'test', 'g1361', null, null, '2026-11-27T21:46:00Z', 'empreinte 0,923', 'jeu-v1'),
  ('xlink', 4723, 4996, '2127252997961113871', null, 'reglage', 'g3451', null, null, '2026-11-28T17:55:00Z', 'même sujet (bannissements), autre fait', 'jeu-v1'),
  ('xlink', 2201, 2288, '2127329361820893349', null, 'test', 'g2201', null, null, '2026-11-28T04:39:00Z', 'empreinte 0,918', 'jeu-v1'),
  ('xlink', 4723, 4996, '2126529577371504703', null, 'reglage', 'g3451', null, null, '2026-11-28T17:55:00Z', 'meme_produit : Antigravity, autre annonce', 'jeu-v1'),
  ('xlink', 5686, 6019, '2126993670377546055', null, 'reglage', 'g4352', null, null, '2026-11-29T11:12:00Z', 'meme_modele : classement vs opinion', 'jeu-v1'),
  ('xlink', 6368, 6754, '2127434269886644326', null, 'reglage', 'g3675', null, null, '2026-11-28T19:58:00Z', 'même lettre, autre prédiction', 'jeu-v1'),
  ('xlink', 5526, 5850, '2126793997733777795', null, 'reglage', 'g3738', null, null, '2026-11-28T21:48:00Z', 'même affaire (RSA), autre fait ?', 'jeu-v1'),
  ('xlink', 170, 170, '2126238130684535288', null, 'test', 'g170', null, null, '2026-11-27T12:35:00Z', 'resume_du_jour : doit rester seul', 'jeu-v1'),
  ('xlink', 5682, 6015, '2126680881981215071', null, 'reglage', 'g3404', null, null, '2026-11-28T17:50:00Z', 'hors_ia / sans_lien', 'jeu-v1'),
  ('xlink', 244, 245, '2126969730548240673', null, 'test', 'g244', null, null, '2026-11-27T12:35:00Z', 'hors_ia / sans_lien (fit 0)', 'jeu-v1'),
  ('xlink', 2376, 2482, '2126381535024615511', null, 'test', 'g2013', null, null, '2026-11-28T02:46:00Z', 'meme_modele : Sonnet 5.6, autre annonce', 'jeu-v1'),
  ('xlink', 2376, 2482, '2126795728093692399', null, 'test', 'g2013', null, null, '2026-11-28T02:46:00Z', 'meme_modele : sortie proche, autre annonce', 'jeu-v1'),
  ('xlink', 2376, 2482, '2125925053971976261', null, 'test', 'g2013', null, null, '2026-11-28T02:46:00Z', 'meme_modele : plaisanterie sur Opus 5.6', 'jeu-v1'),
  ('xlink', 3192, 3342, '2127386972121391235', null, 'reglage', 'g3192', null, null, '2026-11-28T17:42:00Z', 'meme_sujet : GTA VI moddé, autre fait', 'jeu-v1'),
  ('xlink', 3192, 3342, '2125736243585757216', null, 'reglage', 'g3192', null, null, '2026-11-28T17:42:00Z', 'hors_ia : podcast dans GTA 6', 'jeu-v1'),
  ('xlink', 5400, 5657, '2127318706271232223', null, 'reglage', 'g3451', null, null, '2026-11-28T17:55:00Z', 'même post que la paire connue → 5877 : deux news du même événement ?', 'jeu-v1'),
  ('xlink', 4723, 4996, '2127170527399981307', null, 'reglage', 'g3451', null, null, '2026-11-28T17:55:00Z', 'meme_sujet : autre bannissement (Google Pay)', 'jeu-v1'),
  ('xlink', 3719, 3912, '2127094447003603442', null, 'reglage', 'g3719', null, null, '2026-11-28T21:40:00Z', 'même lettre : fuite et réactions', 'jeu-v1'),
  ('xlink', 6368, 6754, '2127394034037526802', null, 'reglage', 'g3675', null, null, '2026-11-28T19:58:00Z', 'même lettre : critique', 'jeu-v1'),
  ('xlink', 5325, 5638, '2127460125287866480', null, 'test', 'g723', null, null, '2026-11-27T13:13:00Z', 'même événement (GTC), autre fait', 'jeu-v1'),
  ('xlink', 5913, 6265, '2127364758781255860', null, 'test', 'g5913', null, null, '2026-11-30T11:41:00Z', 'deja_rattache ; resume_du_jour (devrait rester seul ?)', 'jeu-v1'),
  ('xlink', 3192, 3342, '2126882346448126034', null, 'reglage', 'g3192', null, null, '2026-11-28T17:42:00Z', 'deja_rattache', 'jeu-v1'),
  ('xlink', 4723, 4996, '2127035909086360042', null, 'reglage', 'g3451', null, null, '2026-11-28T17:55:00Z', 'deja_rattache', 'jeu-v1'),
  ('xlink', 1050, 1055, '2125674884261097506', null, 'test', 'g1050', null, null, '2026-11-27T15:44:00Z', 'deja_rattache', 'jeu-v1'),
  ('xlink', 3719, 3912, '2126609077388063056', null, 'reglage', 'g3719', null, null, '2026-11-28T21:40:00Z', 'deja_rattache', 'jeu-v1')
on conflict do nothing;
