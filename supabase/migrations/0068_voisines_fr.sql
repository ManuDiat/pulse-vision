-- Pulse Vision : vague 3, suite. Bascule des empreintes de sens sur le texte FRANÇAIS (interrupteur de 0065),
-- voisines françaises « par rang » proposées à l'IA, et seuils fixes recalés (validé par Emmanuel le 01/12).
--
-- Mesure du 01/12 sur 7 jours (collector/embed/mesure.ts) :
--  - en français, la jumelle d'un vrai doublon entre langues est parmi les 5 voisines les plus proches pour 11 paires
--    sur 14 (2 sur 14 avec le texte d'origine), mais toutes restent sous 0,93 (0,933 au mieux) : on propose donc les
--    voisines PAR RANG (les 3 plus proches admissibles), avec un plancher de 0,88 (le hasard ne dépasse 0,880 que
--    dans 2 % des cas ; à ce plancher, 79 % des vraies paires françaises passent). Coût : au plus 3 candidates de
--    plus par élément, jugées par Haiku comme les autres (environ 0,1 à 0,2 $ par jour).
--  - seuils équivalents (même volume de paires voisines) : 0,93 → 0,937, 0,94 → 0,945, 0,95 → 0,951. Les liens de sens
--    (créés SANS IA) prennent 0,951 et non 0,945 : au-dessus de 0,94 en français apparaissent des paires « même sujet,
--    pas même événement ».
--
-- Règle des seuils : une seule table, embedding_seuil(usage, deux_fr). Le seuil français ne s'applique qu'à une
-- paire dont les DEUX empreintes sont françaises (cluster_embeddings.text_kind = 'fr') ; sinon c'est l'ancien seuil.
-- Ainsi les seuils suivent le texte réellement comparé, pas seulement l'interrupteur :
--  - repasser à 'source' redonne les anciens seuils au fur et à mesure que le job embed recalcule les empreintes ;
--  - pendant la transition (empreintes d'origine et françaises mélangées, ~3 000 recalculées par passage du job),
--    une paire mixte garde l'ancien seuil ; ses similarités sont plus basses (deux textes, souvent deux langues),
--    donc elle passe moins souvent, jamais plus : la transition ne crée pas de faux liens ;
--  - les voisines par rang ne sont proposées qu'entre deux empreintes françaises : rien n'est proposé tant que
--    l'interrupteur est à 'source', et une empreinte pas encore recalculée n'en reçoit ni n'en donne.
-- Sans second argument (null), le seuil suit l'interrupteur (embedding_text_mode, 0065).
--
-- Aucun changement de format pour l'IA : les voisines s'ajoutent aux « candidates » existantes (mêmes champs).
-- Plafonds : xlink et regroup gardent leurs 5 candidates par les mots (et par le sens >= seuil pour regroup), plus
-- 3 voisines françaises au plus, soit 8 ; regroup_set_candidates et xlink_set_candidates acceptent donc 8 ids.

-- ---------------------------------------------------------------------------------------------------------------
-- Seuils des empreintes. p_fr : les deux empreintes comparées sont françaises (null : suivre l'interrupteur).
create or replace function embedding_seuil(p_usage text, p_fr boolean default null)
returns real
language plpgsql
stable
set search_path = public
as $$
declare
  v_fr boolean := coalesce(p_fr, embedding_text_mode() = 'fr');
  v real;
begin
  v := case p_usage
    -- Regroupement : voisines par le sens proposées à l'IA (0050)
    when 'regroupe' then case when v_fr then 0.937 else 0.93 end
    -- Liens de sens, créés sans IA (0046) : strict
    when 'lien' then case when v_fr then 0.951 else 0.94 end
    -- Événements : candidates (0060) et rapprochement « même fait sûr » sans IA
    when 'evenement' then case when v_fr then 0.937 else 0.93 end
    when 'evenement_sur' then case when v_fr then 0.951 else 0.95 end
    -- Jeu de contrôle : quasi-doublons (0059)
    when 'controle' then case when v_fr then 0.937 else 0.93 end
    -- Plancher des voisines françaises par rang (seulement entre deux empreintes françaises)
    when 'rang_plancher' then 0.88
  end;
  if v is null then
    raise exception 'seuil d''empreinte inconnu : %', p_usage;
  end if;
  return v;
end;
$$;
revoke all on function embedding_seuil(text, boolean) from public, anon, authenticated;
grant execute on function embedding_seuil(text, boolean) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Liens de sens (0046) : p_min null = seuil de chaque paire selon son texte ; un nombre force un seuil unique
-- (essais, EMBED_LINK_MIN). Même contrat sinon.
create or replace function semantic_links_link(p_min real, p_limit int default 500)
returns int
language plpgsql
set search_path = public, extensions
as $$
declare
  ids bigint[];
begin
  select array_agg(cluster_id) into ids
  from (
    select cluster_id from cluster_embeddings
    where linked_at is null or linked_at < created_at
    order by created_at desc
    limit least(greatest(p_limit, 1), 2000)
  ) t;
  if ids is null then
    return 0;
  end if;
  delete from semantic_links where a = any (ids) or b = any (ids);
  -- 20 voisins : des voisins hors de la fenêtre de 72 h ne doivent pas évincer une reprise admissible
  insert into semantic_links (a, b, similarity)
  select least(q.id, s.cluster_id), greatest(q.id, s.cluster_id), max(s.similarity)
  from unnest(ids) as q(id)
  cross join lateral similar_clusters(q.id, 20) s
  join clusters c1 on c1.id = q.id
  join clusters c2 on c2.id = s.cluster_id
  join cluster_embeddings e1 on e1.cluster_id = q.id
  join cluster_embeddings e2 on e2.cluster_id = s.cluster_id
  where s.similarity >= coalesce(p_min, embedding_seuil('lien', e1.text_kind = 'fr' and e2.text_kind = 'fr'))
    and abs(extract(epoch from (coalesce(c1.first_at, c1.first_seen_at) - coalesce(c2.first_at, c2.first_seen_at)))) <= 72 * 3600
  group by 1, 2
  on conflict (a, b) do update set similarity = excluded.similarity, created_at = now();
  update cluster_embeddings set linked_at = now() where cluster_id = any (ids);
  return cardinality(ids);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Jeu de contrôle (0059) : p_min null (nouveau défaut) = seuil de chaque paire selon son texte (0,93 / 0,937).
create or replace function control_near_pairs(p_min real default null, p_since timestamptz default now() - interval '30 days', p_k int default 10)
returns table (a bigint, b bigint, similarity real)
language sql
stable
set search_path = public, extensions
as $$
  select least(e.cluster_id, n.cluster_id), greatest(e.cluster_id, n.cluster_id), max(n.sim)::real
  from cluster_embeddings e
  cross join lateral (
    select e2.cluster_id, 1 - (e2.embedding <=> e.embedding) as sim, e2.text_kind
    from cluster_embeddings e2
    where e2.cluster_id <> e.cluster_id and e2.model = e.model
    order by e2.embedding <=> e.embedding
    limit least(greatest(coalesce(p_k, 10), 1), 50)
  ) n
  where e.created_at >= p_since
    and n.sim >= coalesce(p_min, embedding_seuil('controle', e.text_kind = 'fr' and n.text_kind = 'fr'))
  group by 1, 2;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Événements (0060) : candidates p_min null (nouveau défaut) = 0,93 / 0,937 selon le texte de la paire ; le
-- rapprochement « même fait sûr » d'event_pair_eval passe de 0,95 fixe à 0,95 / 0,951. Le reste est inchangé.
create or replace function event_pair_candidates(p_since timestamptz default now() - interval '3 days', p_min real default null, p_k int default 10)
returns table (a bigint, b bigint, similarity real, decision text, reason text, event_a bigint, event_b bigint)
language sql
stable
set search_path = public, extensions
as $$
  with recent as (
    select e.cluster_id, e.embedding, e.model, e.text_kind
    from cluster_embeddings e join clusters c on c.id = e.cluster_id
    where c.first_at >= p_since and c.x_only is not true
  ),
  p0 as (
    select least(r.cluster_id, n.cluster_id) as a, greatest(r.cluster_id, n.cluster_id) as b
    from recent r
    cross join lateral (
      -- Forme « order by distance à la valeur de la ligne extérieure, limit » : l'index HNSW sert
      select e2.cluster_id, (1 - (e2.embedding <=> r.embedding))::real as sim, e2.text_kind
      from cluster_embeddings e2
      where e2.cluster_id <> r.cluster_id and e2.model = r.model
      order by e2.embedding <=> r.embedding
      limit least(greatest(coalesce(p_k, 10), 1), 50)
    ) n
    where n.sim >= coalesce(p_min, embedding_seuil('evenement', r.text_kind = 'fr' and n.text_kind = 'fr'))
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

-- Même fonction qu'en 0060, seuil « même fait sûr » selon le texte des deux empreintes (s_min)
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
    select p.a, p.b, (1 - (ea.embedding <=> eb.embedding))::real as s,
      -- Seuil « même fait sûr » selon le texte des deux empreintes (0,95 d'origine, 0,951 en français)
      embedding_seuil('evenement_sur', ea.text_kind = 'fr' and eb.text_kind = 'fr') as s_min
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
    select ps.a, ps.b, ps.s, ps.s_min,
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
      s >= s_min and dh <= 36 and both_fr and both_scored and not depot and not xonly and shared >= 1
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
      when s < s_min then 'mêmes acteurs, empreinte ' || to_char(s, 'FM0.000')
      else 'mêmes acteurs, action incertaine'
    end
  from h;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Regroupement (0050) : même contrat, plus
--   « sem » : voisines par le sens au seuil de chaque paire (0,93, ou 0,937 entre deux empreintes françaises) ;
--   « sem_fr » : { "id": [[id voisine, similarité], …] }, les 3 voisines admissibles les plus proches (même fenêtre
--     que « news ») quand les DEUX empreintes sont françaises, similarité >= 0,88, de la plus proche à la moins proche ;
--   « fr_recheck » : news déjà examinées dont l'empreinte française est arrivée APRÈS l'examen. C'est le cas courant :
--     la passe de rattrapage suit la notation de près, et l'empreinte française n'est calculée qu'au passage suivant
--     du job embed (collect.yml, toutes les heures). Le script les relit une fois avec leurs seules voisines
--     françaises ; ensuite regroup_checked_at dépasse la date de l'empreinte et elles ne reviennent plus.
-- Les news jamais examinées passent d'abord (400 au plus avec les relectures, les autres attendent).
-- Une seule recherche HNSW par news à examiner (30 voisines, sous ef_search = 40) sert aux deux listes.
create or replace function regroup_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform public._check_scorer(p_token);
  return (
    with recent as (
      select id, title, title_fr, summary_fr, first_at, regroup_checked_at, source_count from public.clusters
      where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
        and (ai_hidden is null or verdict = 1)
        and first_at > now() - interval '72 hours'
      order by first_at desc
      limit 5000
    ),
    waiting as (
      select r.id, r.first_at, me.embedding, me.model, me.text_kind, r.regroup_checked_at is not null as recheck
      from recent r join public.cluster_embeddings me on me.cluster_id = r.id
      where r.regroup_checked_at is null
         or (me.text_kind = 'fr' and me.created_at > r.regroup_checked_at)
    ),
    todo as (
      -- Jamais examinées puis relectures, les plus récentes d'abord, 400 au plus : la passe en examine moins que ça
      select id, embedding, model, text_kind, recheck from waiting order by recheck, first_at desc limit 400
    ),
    near as materialized (
      select t.id, n.cluster_id, n.sim, t.text_kind = 'fr' and n.text_kind = 'fr' as both_fr,
        row_number() over (partition by t.id order by n.sim desc, n.cluster_id) as rk
      from todo t
      cross join lateral (
        -- Forme « order by distance » pour que l'index HNSW serve ; marge : des voisines hors des 72 h ou masquées
        -- sont écartées ensuite
        select e.cluster_id, 1 - (e.embedding <=> t.embedding) as sim, e.text_kind
        from public.cluster_embeddings e
        where e.cluster_id <> t.id and e.model = t.model
        order by e.embedding <=> t.embedding
        limit 30
      ) n
      where n.cluster_id in (select id from recent)
    ),
    sem as (
      select id, jsonb_agg(cluster_id order by sim desc) as ids
      from near
      where sim >= public.embedding_seuil('regroupe', both_fr)
      group by id
    ),
    sem_fr as (
      select id, jsonb_agg(jsonb_build_array(cluster_id, round(sim::numeric, 3)) order by sim desc) as ids
      from (
        select id, cluster_id, sim, row_number() over (partition by id order by sim desc, cluster_id) as r
        from near where both_fr
      ) k
      where r <= 3 and sim >= public.embedding_seuil('rang_plancher', true)
      group by id
    )
    select jsonb_build_object(
      'as_of', now(),
      'news', (select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, left(summary_fr, 400), first_at, regroup_checked_at, source_count)), '[]'::jsonb) from recent),
      'sem', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem),
      'sem_fr', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem_fr),
      'fr_recheck', (select coalesce(jsonb_agg(id), '[]'::jsonb) from todo where recheck),
      'sem_skipped', (select coalesce(jsonb_agg(w.id), '[]'::jsonb) from waiting w where not w.recheck and w.id not in (select id from todo))
    )
  );
end;
$$;

-- Même contrat qu'en 0027, 8 candidates au plus (5 par les mots et le sens, 3 voisines françaises)
create or replace function regroup_set_candidates(p_token text, p_cands jsonb, p_as_of timestamptz)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_cands) <> 'object' then
    raise exception 'les candidates doivent être un objet JSON';
  end if;
  update clusters c set
    regroup_candidates = coalesce((
      select array_agg(o.id) from (
        select (x)::bigint as id from jsonb_array_elements_text(p_cands->(c.id::text)) x
        where x ~ '^[0-9]{1,18}$' limit 8
      ) k join clusters o on o.id = k.id
      where o.id <> c.id and not o.x_only and o.scored_at is not null
    ), '{}'),
    regroup_as_of = least(p_as_of, now()),
    regroup_checked_at = case when jsonb_array_length(p_cands->(c.id::text)) = 0 then least(p_as_of, now()) else c.regroup_checked_at end
  where not c.x_only and c.scored_at is not null and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Rattachement des posts X seuls (0026) : même contrat, plus « sem_fr » : { "id_post": [[id news, similarité], …] },
-- les 3 news admissibles les plus proches du post par l'empreinte (news notées, titrées en français, hors posts X
-- seuls, parues de 72 h avant à 48 h après le post), quand les DEUX empreintes sont françaises, similarité >= 0,88.
-- Le script ne garde que celles notées depuis le dernier examen du post, comme pour les mots, sauf pour les posts de
-- « fr_new » : leur empreinte française est arrivée depuis leur dernier examen (le post est examiné juste après sa
-- notation, avant le passage du job embed), toutes leurs voisines françaises sont donc nouvelles pour eux.
create or replace function xlink_recent(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform _check_scorer(p_token);
  return (
    with xs as (
      select id, title, title_fr, first_at, x_link_checked_at from clusters
      where x_only and scored_at is not null and title_fr is not null
        and ai_hidden is null and verdict is null
        and first_at > now() - interval '48 hours'
      order by first_at desc
      limit 2000
    ),
    near as (
      select x.id, n.cluster_id, n.sim,
        row_number() over (partition by x.id order by n.sim desc, n.cluster_id) as r
      from xs x
      join cluster_embeddings me on me.cluster_id = x.id and me.text_kind = 'fr'
      cross join lateral (
        -- Forme « order by distance » pour que l'index HNSW serve ; marge pour les voisines écartées ensuite
        -- (autres posts X, news hors fenêtre ou pas encore recalculées)
        select e.cluster_id, 1 - (e.embedding <=> me.embedding) as sim, e.text_kind
        from cluster_embeddings e
        where e.cluster_id <> x.id and e.model = me.model
        order by e.embedding <=> me.embedding
        limit 30
      ) n
      join clusters c on c.id = n.cluster_id
      where n.text_kind = 'fr'
        and not c.x_only and c.source_count > 0 and c.scored_at is not null and c.title_fr is not null
        and c.first_at >= x.first_at - interval '72 hours' and c.first_at <= x.first_at + interval '48 hours'
    ),
    sem_fr as (
      select id, jsonb_agg(jsonb_build_array(cluster_id, round(sim::numeric, 3)) order by sim desc) as ids
      from near
      where r <= 3 and sim >= embedding_seuil('rang_plancher', true)
      group by id
    )
    select jsonb_build_object(
      'as_of', now(),
      'x', (select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, x_link_checked_at) order by first_at desc), '[]'::jsonb) from xs),
      'news', (
        select coalesce(jsonb_agg(jsonb_build_array(id, title, title_fr, first_at, source_count, scored_at)), '[]'::jsonb)
        from (
          select id, title, title_fr, first_at, source_count, scored_at from clusters
          where not x_only and source_count > 0 and scored_at is not null and title_fr is not null
            and first_at > now() - interval '5 days'
          order by first_at desc
          limit 20000
        ) n
      ),
      'sem_fr', (select coalesce(jsonb_object_agg(id::text, ids), '{}'::jsonb) from sem_fr),
      'fr_new', (
        select coalesce(jsonb_agg(x.id), '[]'::jsonb) from xs x join cluster_embeddings me on me.cluster_id = x.id
        where me.text_kind = 'fr' and me.created_at > coalesce(x.x_link_checked_at, '-infinity')
      )
    )
  );
end;
$$;

-- Même contrat qu'en 0026, 8 candidates au plus (5 par les mots, 3 voisines françaises)
create or replace function xlink_set_candidates(p_token text, p_cands jsonb, p_as_of timestamptz)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n int;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_cands) <> 'object' then
    raise exception 'les candidates doivent être un objet JSON';
  end if;
  update clusters c set
    x_link_candidates = coalesce((
      select array_agg(o.id) from (
        select (x)::bigint as id from jsonb_array_elements_text(p_cands->(c.id::text)) x
        where x ~ '^[0-9]{1,18}$' limit 8
      ) k join clusters o on o.id = k.id
      where o.id <> c.id and not o.x_only and o.scored_at is not null
    ), '{}'),
    x_link_as_of = least(p_as_of, now()),
    x_link_checked_at = case when jsonb_array_length(p_cands->(c.id::text)) = 0 then least(p_as_of, now()) else c.x_link_checked_at end
  where c.x_only and p_cands ? c.id::text and jsonb_typeof(p_cands->(c.id::text)) = 'array';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Droits inchangés (create or replace les garde) ; rappelés pour les fonctions à jeton et celles de la clé secrète
revoke execute on function regroup_recent(text) from public, authenticated;
grant execute on function regroup_recent(text) to anon;
revoke execute on function regroup_set_candidates(text, jsonb, timestamptz) from public, authenticated;
grant execute on function regroup_set_candidates(text, jsonb, timestamptz) to anon;
revoke execute on function xlink_recent(text) from public, authenticated;
grant execute on function xlink_recent(text) to anon;
revoke execute on function xlink_set_candidates(text, jsonb, timestamptz) from public, authenticated;
grant execute on function xlink_set_candidates(text, jsonb, timestamptz) to anon;
revoke all on function semantic_links_link(real, int) from public, anon, authenticated;
grant execute on function semantic_links_link(real, int) to service_role;
revoke all on function control_near_pairs(real, timestamptz, int) from public, anon, authenticated;
grant execute on function control_near_pairs(real, timestamptz, int) to service_role;
revoke execute on function event_pair_eval(bigint[], bigint[]) from public, anon, authenticated;
revoke execute on function event_pair_candidates(timestamptz, real, int) from public, anon, authenticated;
grant execute on function event_pair_eval(bigint[], bigint[]) to service_role;
grant execute on function event_pair_candidates(timestamptz, real, int) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Bascule. Le job embed (collect.yml) recalcule ensuite de lui-même les news notées des 30 derniers jours, les plus
-- récentes d'abord, 3 000 au plus par passage (~5 900 le 01/12 : deux passages). Pendant ce temps, les paires mixtes
-- gardent les anciens seuils et ne reçoivent pas de voisines par rang (voir en tête). Effet ponctuel : les news des
-- 72 dernières heures déjà examinées par le regroupement (~2 100 le 01/12) sont relues une fois par leurs voisines
-- françaises (fr_recheck), au rythme de 150 news à départager au plus par passage.
update app_config set value = 'fr' where key = 'embedding_text';
