-- Pulse Vision : notation par événement, ÉTAPE 1 (validée par Emmanuel le 30/11, architecture proposée par Codex).
-- Additive et sans changement d'affichage : rien ici n'est lu par le site.
--
-- Un cluster (« news ») regroupe déjà les articles d'une même info. L'événement regroupe au-dessus les
-- quasi-doublons de clusters qui décrivent LE MÊME FAIT (deux news pour une seule annonce, souvent deux langues ou
-- deux reprises à quelques heures d'écart), pour qu'une même info porte une seule note.
--
-- 1. events : l'unité de notation. Profil fixe I = ampleur/4 et F = fit/3 (initialisé à partir des notes Claude déjà
--    payées des news du même fait), avec version et motif ; t_fait = première date connue du fait.
-- 2. clusters.event_id : la news pointe vers son événement (null : news pas encore notée, post X seul, ou trop vieille).
-- 3. event_milestones : jalons datés d'un même événement (annonce puis disponibilité…) ; rempli à l'étape 2.
-- 4. event_candidates : paires de news ambiguës (mêmes acteurs, fait incertain), laissées séparées et listées pour un
--    arbitrage ultérieur par la tâche Claude (étape 2). Aucun appel IA ici.
-- 5. event_rank_shadow + event_rank_meta : rang miroir R calculé sans IA, publié atomiquement (une seule fonction,
--    donc une seule transaction) avec son instant de calcul et la version de la formule. Seul le dernier calcul est
--    gardé (top 100), avec un résumé de comparaison à l'ancien rang au même instant.
--
-- Alimentation : collector/ai/events.ts (un seul appel à events_run), lancé après chaque collecte par le workflow
-- .github/workflows/events.yml.
-- Place en base (mesurée sur PostgreSQL 16 avec 27 000 lignes) : ~160 octets par événement, index compris ; environ
-- 900 news notées par jour (hors posts X seuls) et 30 jours gardés, soit ~27 000 événements ≈ 4,3 Mo. S'y ajoutent
-- clusters.event_id (8 octets par news, ≈ 1 Mo à 90 jours) et son index partiel (≈ 0,6 Mo), event_candidates
-- (quelques centaines de lignes, < 0,1 Mo), event_rank_shadow (100 lignes) et event_rank_meta (1 ligne) :
-- moins de 6 Mo au total, sans croissance au-delà de 30 jours.
--
-- Accès : clé secrète seulement. RLS sans politique, droits retirés à anon et authenticated, droits explicites à
-- service_role (les droits par défaut ne lui donnent rien).

create table if not exists events (
  id bigserial primary key,
  -- News représentative : la plus reprise (source_count), puis la mieux notée en fiabilité, puis la première notée
  cluster_id bigint references clusters(id) on delete set null,
  -- I = ampleur/4, ampleur = portée + conséquence (0 à 4) ; null tant qu'aucune news du fait n'a d'ampleur
  impact real check (impact between 0 and 1),
  -- F = fit/3 (profile_fit, 0 à 3)
  fit real check (fit between 0 and 1),
  profile_version smallint not null default 1,
  -- init : tiré des notes Claude des news du fait (suit leurs corrections) ; revision : révisé sur fait nouveau (étape 2)
  profile_source text not null default 'init' check (profile_source in ('init', 'revision')),
  profile_reason text check (length(profile_reason) <= 300),
  -- Notes des news du même fait trop écartées (fit ou ampleur d'au moins 2 points) : signalé, à arbitrer
  profile_conflict boolean not null default false,
  profile_at timestamptz not null default now(),
  -- t_fait : première date connue du fait (min first_at des news) ; sert à la fraîcheur C, pas à la purge
  fact_at timestamptz not null,
  -- Gelé : une paire de ses news est désormais contradictoire (ou refusée par arbitrage) ; plus aucune fusion,
  -- signalé dans event_candidates pour l'arbitrage de l'étape 2
  frozen_at timestamptz,
  frozen_reason text check (length(frozen_reason) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists events_fact_at on events (fact_at);
-- Une news supprimée (nettoyage, fusion de news) remet cluster_id à null : sans index, chaque suppression lirait toute la table
create index if not exists events_cluster on events (cluster_id);

-- Verrou d'ALTER TABLE laissé tel quel : colonne nullable sans défaut, ajout instantané (catalogue seul), et l'index
-- partiel ne porte que sur quelques milliers de lignes au plus.
alter table clusters add column if not exists event_id bigint references events(id) on delete set null;
create index if not exists clusters_event on clusters (event_id) where event_id is not null;

create table if not exists event_milestones (
  event_id bigint not null references events(id) on delete cascade,
  at timestamptz not null,
  kind text not null check (kind in ('annonce', 'disponibilite', 'chiffre', 'decision', 'autre')),
  cluster_id bigint references clusters(id) on delete set null,
  note text check (length(note) <= 200),
  primary key (event_id, at, kind)
);

create table if not exists event_candidates (
  a bigint not null references clusters(id) on delete cascade,
  b bigint not null references clusters(id) on delete cascade,
  similarity real not null,
  reason text not null check (length(reason) <= 120),
  found_at timestamptz not null default now(),
  -- Étape 2 : réponse de la tâche Claude (même fait → fusion ; suite → jalon ; distinct)
  decided text check (decided in ('meme_fait', 'suite', 'distinct')),
  decided_at timestamptz,
  primary key (a, b),
  check (a < b)
);
create index if not exists event_candidates_b on event_candidates (b);

-- Dernier calcul seulement (top 100) ; event_rank_meta dit quand et avec quelle formule
create table if not exists event_rank_shadow (
  event_id bigint primary key references events(id) on delete cascade,
  rank smallint not null,
  r real not null,
  i real not null,
  p real not null,
  d real not null,
  c real not null,
  origins smallint not null,
  cluster_id bigint
);
create table if not exists event_rank_meta (
  id boolean primary key default true check (id),
  computed_at timestamptz not null,
  formula_version text not null,
  params jsonb not null,
  -- Résumé de comparaison à l'ancien rang (rank_snapshots au même instant) : numérateurs et dénominateurs
  summary jsonb,
  published_at timestamptz not null default now()
);

alter table events enable row level security;
alter table event_milestones enable row level security;
alter table event_candidates enable row level security;
alter table event_rank_shadow enable row level security;
alter table event_rank_meta enable row level security;
revoke all on events, event_milestones, event_candidates, event_rank_shadow, event_rank_meta from public, anon, authenticated;
revoke all on sequence events_id_seq from public, anon, authenticated;
grant select, insert, update, delete on events, event_milestones, event_candidates, event_rank_shadow, event_rank_meta to service_role;
grant usage, select on sequence events_id_seq to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Évaluation de paires de news données (mêmes règles pour les candidats, le contrôle des groupes et le gel) :
--   non_evaluee : une des deux news n'a pas d'empreinte (ou pas le même modèle) : rien n'est décidé, jamais fusionné.
--   contradiction : avis opposés d'Emmanuel, dossiers différents, modèles différents (GPT-5 / GPT-6), nombres
--              différents (dates du 28 et du 29, 2 et 3, 2027 et 2030) : jamais dans un même événement.
--   fusion   : même fait sûr. Empreinte >= 0,95, au plus 36 h d'écart, les deux notées et titrées en français, mêmes
--              acteurs (noms propres : Jaccard >= 0,5), même action (racines des mots du titre : Jaccard >= 0,25),
--              même polarité (une négation dans un seul des deux titres renvoie en « ambigu »), ni post X seul, ni dépôt.
--   ambigu   : au moins un acteur commun et au plus 96 h d'écart, sans contradiction, mais fait incertain (ou suite
--              possible) : laissé séparé, listé pour l'arbitrage de l'étape 2.
--   distinct : sujet voisin seulement.
-- Lecture seule.
create or replace function event_pair_eval(p_a bigint[], p_b bigint[])
returns table (a bigint, b bigint, similarity real, decision text, reason text)
language sql
stable
set search_path = public, extensions
as $$
  with p as (
    select distinct least(x.a, x.b) as a, greatest(x.a, x.b) as b from unnest(p_a, p_b) as x(a, b)
    where x.a is not null and x.b is not null and x.a <> x.b
  ),
  ps as (
    select p.a, p.b, (1 - (ea.embedding <=> eb.embedding))::real as s
    from p
    left join cluster_embeddings ea on ea.cluster_id = p.a
    left join cluster_embeddings eb on eb.cluster_id = p.b and eb.model = ea.model
  ),
  -- Mots des titres français : nom propre = majuscule hors début de titre, majuscule interne (OpenAI) ou chiffre
  tok as (
    select c.id, t.ord, t.m[1] as w,
      (t.m[1] ~ '[0-9]' or t.m[1] ~ '^.+[[:upper:]]' or (t.m[1] ~ '^[[:upper:]]' and t.ord > 1)) as named,
      t.m[1] ~ '[[:alpha:]]' and t.m[1] ~ '[0-9]' as model,
      t.m[1] ~ '^[0-9]+([.,][0-9]+)?$' as num
    from clusters c
    cross join lateral regexp_matches(coalesce(c.title_fr, ''), '[[:alnum:]][[:alnum:].+_-]*[[:alnum:]+]|[[:alnum:]]', 'g') with ordinality t(m, ord)
    where c.id in (select ps.a from ps union select ps.b from ps)
  ),
  tk as (select id, ord, named, model, num, translate(lower(w), 'àâäéèêëîïôöùûüçœ', 'aaaeeeeiioouuuco') as u from tok),
  stop as (
    select unnest(string_to_array(
      'le la les un une des du de en au aux et ou a apres avant selon dans pour sur avec chez ce cette ces son sa ses leur leurs '
      'qui que quoi comment pourquoi quand plus moins tres pas ne est sont the an of in on for to and how why what ia ai via par '
      'vers entre sans sous lors face contre deja encore aussi tout tous toute toutes nouveau nouvelle nouveaux nouvelles fait '
      'faire etre avoir peut doit', ' ')) as w
  ),
  nm as (
    select id,
      array_agg(distinct u) filter (where not num) as n,
      array_agg(distinct u) filter (where model) as m
    from tk where named and u not in (select w from stop) and length(u) >= 2 group by id
  ),
  -- Nombres seuls, pris avant tout filtre de longueur : « 2 » et « 3 » se contredisent
  nums as (select id, array_agg(distinct u) as nb from tk where num group by id),
  -- Négation (ne, n', pas, sans, not, no, jamais, aucun, ni, refuse, dément, nie, rejette…)
  neg as (
    select distinct id from tk
    where u in ('ne', 'n', 'pas', 'sans', 'not', 'no', 'never', 'jamais', 'aucun', 'aucune', 'ni', 'nie', 'nient', 'dement',
                'dementi', 'demente', 'rejette', 'rejettent', 'denies', 'refuses', 'rejects')
       or u like 'refus%'
  ),
  fw as (select id, u from tk where ord = 1 and not named and u not in (select w from stop) and length(u) >= 2),
  st as (select id, array_agg(distinct left(u, 5)) as s from tk where not named and length(u) >= 4 and u not in (select w from stop) group by id),
  f as (
    select ps.a, ps.b, ps.s,
      abs(extract(epoch from ca.first_at - cb.first_at)) / 3600 as dh,
      ca.title_fr is not null and cb.title_fr is not null as both_fr,
      ca.profile_fit is not null and cb.profile_fit is not null as both_scored,
      coalesce(ca.kind = 'depot' or cb.kind = 'depot', false) as depot,
      ca.x_only is true or cb.x_only is true as xonly,
      ca.verdict is not null and cb.verdict is not null and ca.verdict <> cb.verdict as verdict_clash,
      ca.dossier_id is not null and cb.dossier_id is not null and ca.dossier_id <> cb.dossier_id as dossier_clash,
      (exists (select 1 from neg where neg.id = ps.a)) <> (exists (select 1 from neg where neg.id = ps.b)) as neg_mismatch,
      -- Premier mot du titre : compté comme nom propre seulement s'il figure aussi dans l'autre titre
      array(select distinct x from unnest(coalesce(na.n, '{}') || coalesce((select array_agg(fa.u) from fw fa where fa.id = ps.a and exists (select 1 from tk where tk.id = ps.b and tk.u = fa.u)), '{}')) x) as nna,
      array(select distinct x from unnest(coalesce(nb.n, '{}') || coalesce((select array_agg(fb.u) from fw fb where fb.id = ps.b and exists (select 1 from tk where tk.id = ps.a and tk.u = fb.u)), '{}')) x) as nnb,
      coalesce(na.m, '{}') as ma, coalesce(nb.m, '{}') as mb,
      coalesce(ua.nb, '{}') as numa, coalesce(ub.nb, '{}') as numb,
      coalesce(sa.s, '{}') as sta, coalesce(sb.s, '{}') as stb
    from ps
    join clusters ca on ca.id = ps.a join clusters cb on cb.id = ps.b
    left join nm na on na.id = ps.a left join nm nb on nb.id = ps.b
    left join nums ua on ua.id = ps.a left join nums ub on ub.id = ps.b
    left join st sa on sa.id = ps.a left join st sb on sb.id = ps.b
  ),
  g as (
    select f.*,
      (select count(*) from unnest(nna) x where x = any (nnb)) as shared,
      cardinality(array(select unnest(nna) union select unnest(nnb))) as nunion,
      cardinality(ma) > 0 and cardinality(mb) > 0 and not (ma && mb) as model_clash,
      exists (select 1 from unnest(numa) x where x <> all (numb)) and exists (select 1 from unnest(numb) x where x <> all (numa)) as num_clash,
      (select count(*) from unnest(sta) x where x = any (stb))::real / greatest(1, cardinality(array(select unnest(sta) union select unnest(stb)))) as jst
    from f
  ),
  h as (
    select g.*,
      s >= 0.95 and dh <= 36 and both_fr and both_scored and not depot and not xonly and shared >= 1
        and shared::real / greatest(nunion, 1) >= 0.5 and jst >= 0.25 as sure
    from g
  )
  select h.a, h.b, h.s,
    case
      when s is null then 'non_evaluee'
      when verdict_clash or dossier_clash or model_clash or num_clash then 'contradiction'
      when sure and not neg_mismatch then 'fusion'
      when dh <= 96 and shared >= 1 then 'ambigu'
      else 'distinct'
    end,
    case
      when s is null then 'empreinte manquante'
      when verdict_clash then 'avis opposés'
      when dossier_clash then 'dossiers différents'
      when model_clash then 'modèles différents'
      when num_clash then 'nombres différents'
      when sure and neg_mismatch then 'négation dans un seul titre'
      when sure then 'même fait'
      when dh > 96 or shared = 0 then 'sujet voisin'
      when not both_scored or not both_fr then 'pas encore notée'
      when depot then 'dépôts proches'
      when xonly then 'post X seul'
      when dh > 36 then 'suite possible (' || round(dh) || ' h d''écart)'
      when s < 0.95 then 'mêmes acteurs, empreinte ' || to_char(s, 'FM0.000')
      else 'mêmes acteurs, action incertaine'
    end
  from h;
$$;

-- Candidats au rattachement : news de la fenêtre et leurs p_k plus proches voisines par l'empreinte (>= p_min ; la
-- recherche passe par l'index HNSW cluster_embeddings_hnsw : mesuré le 30/11 en production, 2,5 s pour 2 100 news
-- sur 3 jours), plus les liens de sens ; posts X seuls exclus (rattachés par xlink). Lecture seule.
create or replace function event_pair_candidates(p_since timestamptz default now() - interval '3 days', p_min real default 0.93, p_k int default 10)
returns table (a bigint, b bigint, similarity real, decision text, reason text, event_a bigint, event_b bigint)
language sql
stable
set search_path = public, extensions
as $$
  with recent as (
    select e.cluster_id, e.embedding, e.model
    from cluster_embeddings e join clusters c on c.id = e.cluster_id
    where c.first_at >= p_since and c.x_only is not true
  ),
  p0 as (
    select least(r.cluster_id, n.cluster_id) as a, greatest(r.cluster_id, n.cluster_id) as b
    from recent r
    cross join lateral (
      -- Forme « order by distance à la valeur de la ligne extérieure, limit » : l'index HNSW sert (Index Scan using
      -- cluster_embeddings_hnsw dans le plan)
      select e2.cluster_id, (1 - (e2.embedding <=> r.embedding))::real as sim
      from cluster_embeddings e2
      where e2.cluster_id <> r.cluster_id and e2.model = r.model
      order by e2.embedding <=> r.embedding
      limit least(greatest(coalesce(p_k, 10), 1), 50)
    ) n
    where n.sim >= p_min
    union
    select l.a, l.b from semantic_links l
    where exists (select 1 from clusters c where c.id in (l.a, l.b) and c.first_at >= p_since)
  ),
  p as (
    select p0.a, p0.b from p0
    join clusters ca on ca.id = p0.a join clusters cb on cb.id = p0.b
    where ca.x_only is not true and cb.x_only is not true
  )
  select v.a, v.b, v.similarity, v.decision, v.reason, ca.event_id, cb.event_id
  from event_pair_eval(array(select p.a from p order by p.a, p.b), array(select p.b from p order by p.a, p.b)) v
  join clusters ca on ca.id = v.a join clusters cb on cb.id = v.b;
$$;

-- Résumé lisible en un seul appel (essai de collector/ai/events.ts, controle comparer) : décomptes par décision et
-- par motif, et jusqu'à p_max paires « fusion » et « ambigu ». Lecture seule.
create or replace function event_pair_summary(p_since timestamptz default now() - interval '3 days', p_max int default 200)
returns jsonb
language sql
stable
set search_path = public
as $$
  with c as (select * from event_pair_candidates(p_since)),
  d as (select decision, count(*) as n from c group by 1),
  r as (select decision || ' : ' || regexp_replace(reason, ' \(.*$|, empreinte .*$', '') as k, count(*) as n from c group by 1)
  select jsonb_build_object(
    'paires', (select count(*) from c),
    'decisions', coalesce((select jsonb_object_agg(decision, n) from d), '{}'),
    'motifs', coalesce((select jsonb_object_agg(k, n) from r), '{}'),
    'exemples', coalesce((select jsonb_agg(jsonb_build_object('a', a, 'b', b, 's', round(similarity::numeric, 3), 'decision', decision, 'motif', reason))
                 from (select * from c where decision in ('fusion', 'ambigu') order by decision desc, similarity desc limit greatest(p_max, 0)) x), '[]'));
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Rattachement et rang miroir, en une transaction et sous le verrou consultatif « événements » :
--   1. un événement pour chaque news notée de la fenêtre (hors post X seul), et pour les news notées d'une paire
--      « fusion », qui n'en a pas ;
--   2. gel : un événement dont une paire de news est désormais contradictoire (ou refusée par arbitrage) est gelé
--      et la paire listée ;
--   3. fusions, par similarité décroissante. Avant de réunir deux événements, TOUTES les paires de leurs news
--      (anciennes comprises) sont évaluées en base (event_pair_eval) : il faut « fusion » pour chacune, aucune paire
--      refusée dans event_candidates (distinct, suite) et aucun événement gelé. Sinon, pas de fusion : la paire part
--      en event_candidates pour arbitrage ;
--   4. profil (I, F, t_fait, représentative) des événements touchés ou dont une news a été (re)notée depuis,
--      tant que le profil vient des notes (profile_source = 'init') ;
--   5. ménage : événements sans news ; événements dont aucune news n'a bougé depuis p_keep_days (last_seen_at) ;
--      fact_at n'est pas touché (il sert à la fraîcheur C) ;
--   6. paires ambiguës de la fenêtre remplacées (les réponses déjà données restent) ;
--   7. rang miroir publié (event_rank_publish), si p_publish.
create or replace function events_run(p_since timestamptz default now() - interval '3 days', p_keep_days int default 30,
  p_params jsonb default '{}', p_publish boolean default true)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_created int := 0;
  v_merged int := 0;
  v_refused int := 0;
  v_frozen int := 0;
  v_profiled int := 0;
  v_orphans int := 0;
  v_purged int := 0;
  v_amb int := 0;
  v_touched bigint[] := '{}';
  v_cand jsonb;
  v_ambiguous jsonb := '[]';
  v_rank jsonb := null;
  r record;
  v_ea bigint;
  v_eb bigint;
  v_ma bigint[];
  v_mb bigint[];
  v_bad text;
  v_target bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('pulse-vision:events', 0));

  v_cand := coalesce((select jsonb_agg(to_jsonb(c) order by c.similarity desc nulls last, c.a, c.b) from event_pair_candidates(p_since) c), '[]');

  -- 1. Événements d'une news
  with todo as (
    select c.id, c.first_at from clusters c
    where c.event_id is null and c.profile_fit is not null and c.x_only is not true
      and (c.first_at >= p_since
           or c.id in (select (x->>'a')::bigint from jsonb_array_elements(v_cand) x where x->>'decision' = 'fusion'
                       union select (x->>'b')::bigint from jsonb_array_elements(v_cand) x where x->>'decision' = 'fusion'))
    order by c.id
    for update
  ),
  ins as (insert into events (cluster_id, fact_at) select id, first_at from todo returning id, cluster_id)
  update clusters c set event_id = ins.id from ins where c.id = ins.cluster_id;
  get diagnostics v_created = row_count;
  select coalesce(array_agg(e.id), '{}') into v_touched from events e where e.fit is null;

  -- 2. Gel des événements devenus contradictoires
  with multi as (select event_id from clusters where event_id is not null group by 1 having count(*) >= 2),
  mem as (select k.event_id, k.id from clusters k join multi using (event_id)),
  pr as (select m1.event_id, m1.id as a, m2.id as b from mem m1 join mem m2 on m2.event_id = m1.event_id and m1.id < m2.id),
  ev as (select * from event_pair_eval(array(select pr.a from pr), array(select pr.b from pr))),
  bad as (
    select pr.event_id, pr.a, pr.b, coalesce(ev.similarity, 0) as s, ev.reason
    from pr join ev on ev.a = pr.a and ev.b = pr.b where ev.decision = 'contradiction'
    union all
    select pr.event_id, pr.a, pr.b, ec.similarity, 'arbitrage : ' || ec.decided
    from pr join event_candidates ec on ec.a = pr.a and ec.b = pr.b where ec.decided in ('distinct', 'suite')
  ),
  fz as (
    update events e set frozen_at = now(), frozen_reason = left('paire ' || bad1.a || '/' || bad1.b || ' : ' || bad1.reason, 200)
    from (select distinct on (event_id) * from bad order by event_id, a, b) bad1
    where e.id = bad1.event_id and e.frozen_at is null
    returning e.id
  ),
  sig as (
    insert into event_candidates (a, b, similarity, reason)
    select distinct on (a, b) a, b, s, left('événement gelé : ' || reason, 120) from bad order by a, b, reason
    on conflict (a, b) do update set reason = excluded.reason where event_candidates.decided is null
    returning 1
  )
  select (select count(*) from fz) + 0 * (select count(*) from sig) into v_frozen;

  -- 3. Fusions contrôlées sur toutes les paires des deux événements
  for r in
    select * from jsonb_to_recordset(v_cand) as x(a bigint, b bigint, similarity real, decision text, reason text)
    where x.decision = 'fusion' order by x.similarity desc, x.a, x.b
  loop
    select event_id into v_ea from clusters where id = r.a;
    select event_id into v_eb from clusters where id = r.b;
    if v_ea is null or v_eb is null or v_ea = v_eb then
      continue;
    end if;
    v_bad := null;
    if exists (select 1 from events where id in (v_ea, v_eb) and frozen_at is not null) then
      v_bad := 'événement gelé';
    end if;
    if v_bad is null then
      select array_agg(id) into v_ma from clusters where event_id = v_ea;
      select array_agg(id) into v_mb from clusters where event_id = v_eb;
      select 'refusée par arbitrage (' || ec.a || '/' || ec.b || ')' into v_bad
      from unnest(v_ma) x cross join unnest(v_mb) y
      join event_candidates ec on ec.a = least(x, y) and ec.b = greatest(x, y)
      where ec.decided in ('distinct', 'suite') limit 1;
    end if;
    if v_bad is null then
      -- Toutes les paires des deux événements, anciennes comprises ; une paire absente du résultat (news disparue
      -- entre-temps) compte comme non évaluée
      with cross_pairs as (select x as a, y as b from unnest(v_ma) x cross join unnest(v_mb) y),
      ev as (select * from event_pair_eval(array(select a from cross_pairs), array(select b from cross_pairs)))
      select case
               when count(*) < cardinality(v_ma) * cardinality(v_mb) then 'paire non évaluée'
               else (array_agg(ev.decision || ' (' || ev.a || '/' || ev.b || ' : ' || ev.reason || ')'
                       order by case ev.decision when 'contradiction' then 0 when 'non_evaluee' then 1 else 2 end, ev.a, ev.b)
                     filter (where ev.decision <> 'fusion'))[1]
             end
      into v_bad from ev;
    end if;
    if v_bad is not null then
      v_refused := v_refused + 1;
      v_ambiguous := v_ambiguous || jsonb_build_object('a', r.a, 'b', r.b, 's', r.similarity, 'reason', left('même fait, mais groupe : ' || v_bad, 120));
      continue;
    end if;
    v_target := least(v_ea, v_eb);
    update clusters set event_id = v_target where event_id = greatest(v_ea, v_eb);
    insert into event_milestones (event_id, at, kind, cluster_id, note)
      select v_target, at, kind, cluster_id, note from event_milestones where event_id = greatest(v_ea, v_eb)
      on conflict do nothing;
    delete from events where id = greatest(v_ea, v_eb);
    v_merged := v_merged + 1;
    v_touched := v_touched || v_target;
  end loop;

  -- 4. Profils. 1 news : sa note ; 2 news : la plus fiable (plus reprise) ; 3 et plus : la médiane.
  --    Conflit : fit ou ampleur écartés d'au moins 2 points entre news du même fait.
  with ev as (
    select e.id from events e
    where e.profile_source = 'init'
      and (e.id = any (v_touched)
           or exists (select 1 from clusters k where k.event_id = e.id and greatest(k.scored_at, k.magnitude_at) > e.profile_at))
  ),
  m as (
    select k.event_id, k.id, k.profile_fit as fit, k.first_at,
      case when k.scope is not null and k.consequence is not null then k.scope + k.consequence end as amp,
      row_number() over (partition by k.event_id order by k.source_count desc, k.press_reliability desc nulls last, k.scored_at nulls last, k.id) as rk
    from clusters k join ev on ev.id = k.event_id
    where k.profile_fit is not null
  ),
  agg as (
    select event_id, count(*) as n, min(first_at) as fact_at,
      max(id) filter (where rk = 1) as rep,
      max(fit) filter (where rk = 1) as rep_fit,
      max(amp) filter (where rk = 1) as rep_amp,
      percentile_disc(0.5) within group (order by fit) as med_fit,
      percentile_disc(0.5) within group (order by amp) as med_amp,
      min(fit) as fit_min, max(fit) as fit_max, min(amp) as amp_min, max(amp) as amp_max
    from m group by event_id
  ),
  v as (
    select event_id, rep, fact_at,
      (case when n >= 3 then med_fit else rep_fit end)::real / 3 as f,
      (case when n >= 3 then med_amp else coalesce(rep_amp, med_amp) end)::real / 4 as i,
      (fit_max - fit_min >= 2 or coalesce(amp_max - amp_min, 0) >= 2) as conflict,
      left(case when n >= 3 then 'médiane de ' || n || ' notes'
                when n = 2 then 'news ' || rep || ', la plus reprise des 2'
                else 'note de la news ' || rep end
        || case when fit_max - fit_min >= 2 then ' ; conflit fit ' || fit_min || '-' || fit_max else '' end
        || case when amp_max - amp_min >= 2 then ' ; conflit ampleur ' || amp_min || '-' || amp_max else '' end, 300) as reason
    from agg
  )
  update events e set
    cluster_id = v.rep, fact_at = v.fact_at, fit = v.f, impact = v.i, profile_conflict = v.conflict, profile_reason = v.reason,
    profile_version = e.profile_version + case when e.fit is not null and (e.fit, e.impact) is distinct from (v.f, v.i) then 1 else 0 end,
    profile_at = now()
  from v where v.event_id = e.id;
  get diagnostics v_profiled = row_count;

  -- 5. Ménage : sans news, puis sans activité de ses news depuis p_keep_days (fact_at reste la date du fait)
  delete from events e where not exists (select 1 from clusters k where k.event_id = e.id);
  get diagnostics v_orphans = row_count;
  delete from events e
  where e.created_at < now() - make_interval(days => greatest(p_keep_days, 7))
    and not exists (select 1 from clusters k where k.event_id = e.id
                    and k.last_seen_at >= now() - make_interval(days => greatest(p_keep_days, 7)));
  get diagnostics v_purged = row_count;

  -- 6. Paires ambiguës de la fenêtre : remplacées par la liste du jour (les réponses données restent)
  v_ambiguous := v_ambiguous || coalesce((
    select jsonb_agg(jsonb_build_object('a', x.a, 'b', x.b, 's', x.similarity, 'reason', x.reason))
    from jsonb_to_recordset(v_cand) as x(a bigint, b bigint, similarity real, decision text, reason text)
    join clusters ca on ca.id = x.a join clusters cb on cb.id = x.b
    where x.decision = 'ambigu' and ca.event_id is distinct from cb.event_id), '[]');
  delete from event_candidates ec
  where ec.decided is null
    and (ec.found_at < now() - interval '14 days'
         or (ec.reason not like 'événement gelé%'
             and exists (select 1 from clusters c where c.id in (ec.a, ec.b) and c.first_at >= p_since)));
  insert into event_candidates (a, b, similarity, reason)
  select distinct on (least(x.a, x.b), greatest(x.a, x.b)) least(x.a, x.b), greatest(x.a, x.b), coalesce(x.s, 0), left(x.reason, 120)
  from jsonb_to_recordset(v_ambiguous) as x(a bigint, b bigint, s real, reason text)
  where x.a <> x.b
    and exists (select 1 from clusters c where c.id = x.a) and exists (select 1 from clusters c where c.id = x.b)
  order by least(x.a, x.b), greatest(x.a, x.b), x.reason like 'même fait%' desc
  on conflict (a, b) do update set similarity = excluded.similarity, reason = excluded.reason
    where event_candidates.decided is null;
  get diagnostics v_amb = row_count;
  -- Une paire désormais dans le même événement n'est plus ambiguë (sauf signalement de gel)
  delete from event_candidates ec using clusters ca, clusters cb
  where ca.id = ec.a and cb.id = ec.b and ec.decided is null and ec.reason not like 'événement gelé%'
    and ca.event_id is not null and ca.event_id = cb.event_id;

  -- 7. Rang miroir, dans la même transaction
  if p_publish then
    v_rank := event_rank_publish(null, p_params);
  end if;

  return jsonb_build_object('paires', jsonb_array_length(v_cand), 'crees', v_created, 'fusions', v_merged,
    'fusions_refusees', v_refused, 'geles', v_frozen, 'profils', v_profiled, 'orphelins', v_orphans,
    'purges', v_purged, 'ambigus', v_amb, 'rang', v_rank);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Rang miroir R (sans IA), à l'instant p_at, pour les événements dont une news est dans la fenêtre du Briefing sur 24 h
-- (mêmes filtres que collector/lib/ranks.ts : notée, pas un post X seul, pas un dépôt, pas masquée).
--   C = 2^(-(t - t_fait)/hC)                              fraîcheur du fait
--   D = x/(k + x), x = Σ_j 2^(-(t - t_j)/hD)             reprises indépendantes : j = une origine (média d'origine,
--        mention_publisher ; hn, reddit et X exclus ; dépôts comptés une fois), t_j sa première reprise ; une dépêche
--        syndiquée (même titre normalisé chez plusieurs médias) compte une fois, pour le média qui l'a eue en premier
--   P = (1 - ρ)F + ρG, ρ = 0 à l'étape 1 (G, le goût appris, viendra plus tard)
--   R = 100 (wI·I + wP·P + wD·D + wC·C), avec wI >= wD + wC
-- Défauts (formule R-v1) : hC = 12 h (comme la fraîcheur du Briefing sur 24 h), hD = 24 h, k = 3 (trois origines
-- fraîches donnent D = 0,5), wI = 0,35, wP = 0,35, wD = 0,15, wC = 0,15. Une ampleur inconnue compte 0 (comme Monde).
create or replace function event_rank_preview(p_at timestamptz default now(), p_params jsonb default '{}')
returns table (event_id bigint, rank int, r real, i real, p real, d real, c real, origins int, cluster_id bigint)
language sql
stable
set search_path = public
as $$
  with prm as (
    select coalesce((p_params->>'hC')::float8, 12) as hc, coalesce((p_params->>'hD')::float8, 24) as hd,
      coalesce((p_params->>'k')::float8, 3) as k, coalesce((p_params->>'rho')::float8, 0) as rho,
      coalesce((p_params->>'wI')::float8, 0.35) as wi, coalesce((p_params->>'wP')::float8, 0.35) as wp,
      coalesce((p_params->>'wD')::float8, 0.15) as wd, coalesce((p_params->>'wC')::float8, 0.15) as wc
  ),
  win as (
    select distinct k.event_id from clusters k
    -- Rien de postérieur à l'instant comparé : ni news parue, ni vue, ni notée après p_at
    where k.event_id is not null and k.first_at >= p_at - interval '24 hours' and k.first_at <= p_at
      and k.first_seen_at <= p_at and k.scored_at <= p_at
      and k.source_count > 0 and k.x_only is not true
      and (k.kind is null or k.kind <> 'depot')
      and (k.verdict = 1 or (k.verdict is null and k.ai_hidden is null))
  ),
  art as (
    select k.event_id, coalesce(nullif(a.title_norm, ''), 'a' || a.id) as tn, m.first_seen_at as t,
      case when s.kind in ('arxiv', 'hf_papers', 'hf_models', 'github') then 'depot'
           else mention_publisher(s.kind, s.url, s.id, a.origin_host) end as pub
    from win join clusters k on k.event_id = win.event_id
    join articles a on a.cluster_id = k.id
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where s.kind not in ('hn', 'reddit', 'x') and m.first_seen_at <= p_at
  ),
  syn as (select distinct on (event_id, tn) event_id, tn, pub from art order by event_id, tn, t, pub),
  orig as (select art.event_id, syn.pub, min(art.t) as t from art join syn using (event_id, tn) group by 1, 2),
  x as (
    select o.event_id, count(*)::int as n, sum(power(2, -greatest(0, extract(epoch from p_at - o.t) / 3600) / prm.hd)) as x
    from orig o, prm group by o.event_id
  ),
  sc as (
    select e.id as event_id, e.cluster_id,
      coalesce(e.impact, 0)::float8 as i,
      ((1 - prm.rho) * coalesce(e.fit, 0))::float8 as p,
      coalesce(x.x / (prm.k + x.x), 0) as d,
      power(2, -greatest(0, extract(epoch from p_at - e.fact_at) / 3600) / prm.hc) as c,
      coalesce(x.n, 0) as n, prm.wi, prm.wp, prm.wd, prm.wc
    from win join events e on e.id = win.event_id left join x on x.event_id = e.id, prm
  )
  select event_id, (row_number() over (order by r desc, event_id desc))::int, r::real, i::real, p::real, d::real, c::real, n, cluster_id
  from (select sc.*, 100 * (wi * i + wp * p + wd * d + wc * c) as r from sc) z
  order by 2;
$$;

-- Publication atomique du rang miroir (une seule transaction) : top p_top, instant, version et résumé de comparaison
-- avec l'ancien rang au même instant (rank_snapshots, ramené aux événements : première occurrence de chacun).
-- p_at null : instant de la dernière photo du classement de moins de 90 min (collect.ts), sinon maintenant.
create or replace function event_rank_publish(p_at timestamptz default null, p_params jsonb default '{}', p_version text default 'R-v1', p_top int default 100)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_at timestamptz;
  v_snap boolean;
  v_summary jsonb;
  v_n int;
begin
  -- Même verrou que events_run (réentrant dans la même transaction) : deux publications ne se croisent pas, et
  -- l'instant v_at est choisi sous le verrou
  perform pg_advisory_xact_lock(hashtextextended('pulse-vision:events', 0));
  if (coalesce((p_params->>'wI')::float8, 0.35)) < coalesce((p_params->>'wD')::float8, 0.15) + coalesce((p_params->>'wC')::float8, 0.15) then
    raise exception 'poids invalides : il faut wI >= wD + wC';
  end if;
  v_at := coalesce(p_at, (select max(at) from rank_snapshots where at >= now() - interval '90 minutes'), now());
  v_snap := exists (select 1 from rank_snapshots where at = v_at);
  -- Remplacement du dernier calcul : suppression puis insertion dans la même transaction (les lecteurs voient l'un
  -- ou l'autre, jamais un mélange)
  delete from event_rank_shadow;
  with pv as (select * from event_rank_preview(v_at, p_params)),
  ins as (
    insert into event_rank_shadow (event_id, rank, r, i, p, d, c, origins, cluster_id)
    select pv.event_id, pv.rank, pv.r, pv.i, pv.p, pv.d, pv.c, least(pv.origins, 32767), pv.cluster_id
    from pv where pv.rank <= least(greatest(p_top, 50), 1000)
    returning 1
  )
  select (select count(*) from pv) + 0 * (select count(*) from ins) into v_n;

  with old as (
    select k.event_id, min(rs.rank) as rk from rank_snapshots rs join clusters k on k.id = rs.cluster_id
    where rs.at = v_at and k.event_id is not null group by k.event_id
  ),
  old_rank as (select event_id, row_number() over (order by rk) as rk from old),
  cmp as (
    select
      (select count(*) from old_rank o join event_rank_shadow n on n.event_id = o.event_id where o.rk <= 20 and n.rank <= 20) as t20,
      (select least(20, count(*)) from old_rank) as d20,
      (select count(*) from old_rank o join event_rank_shadow n on n.event_id = o.event_id where o.rk <= 50 and n.rank <= 50) as t50,
      (select least(50, count(*)) from old_rank) as d50,
      (select count(*) from rank_snapshots where at = v_at) as old_rows,
      (select count(*) from old_rank) as old_events
  )
  select jsonb_build_object(
    'ancien_rang', case when v_snap then 'rank_snapshots' else 'absent' end,
    'evenements_classes', v_n,
    'recouvrement_top20', jsonb_build_array(t20, d20),
    'recouvrement_top50', jsonb_build_array(t50, d50),
    'ancien_top50_news_evenements', jsonb_build_array(old_events, old_rows)
  ) into v_summary from cmp;

  insert into event_rank_meta (id, computed_at, formula_version, params, summary, published_at)
    values (true, v_at, p_version, p_params, v_summary, now())
    on conflict (id) do update set computed_at = excluded.computed_at, formula_version = excluded.formula_version,
      params = excluded.params, summary = excluded.summary, published_at = excluded.published_at;
  return v_summary || jsonb_build_object('calcule_a', v_at);
end;
$$;

-- Fonctions : EXECUTE retiré à PUBLIC, anon et authenticated (Supabase le leur donne par défaut), donné à service_role
revoke execute on function event_pair_eval(bigint[], bigint[]) from public, anon, authenticated;
revoke execute on function event_pair_candidates(timestamptz, real, int) from public, anon, authenticated;
revoke execute on function event_pair_summary(timestamptz, int) from public, anon, authenticated;
revoke execute on function events_run(timestamptz, int, jsonb, boolean) from public, anon, authenticated;
revoke execute on function event_rank_preview(timestamptz, jsonb) from public, anon, authenticated;
revoke execute on function event_rank_publish(timestamptz, jsonb, text, int) from public, anon, authenticated;
grant execute on function event_pair_eval(bigint[], bigint[]) to service_role;
grant execute on function event_pair_candidates(timestamptz, real, int) to service_role;
grant execute on function event_pair_summary(timestamptz, int) to service_role;
grant execute on function events_run(timestamptz, int, jsonb, boolean) to service_role;
grant execute on function event_rank_preview(timestamptz, jsonb) to service_role;
grant execute on function event_rank_publish(timestamptz, jsonb, text, int) to service_role;
