-- Pulse Vision : idée 14, questions permanentes (validée par Emmanuel le 2026-11-29, maquette 14).
-- Emmanuel écrit une question ; à chaque collecte, le job « embed » calcule son empreinte (socle 13, gratuit) et
-- présélectionne les news récentes les plus proches par le sens. À la notation, l'IA relit ces quelques news
-- (titre et résumé seulement), garde celles qui apportent vraiment quelque chose, écrit en une phrase ce qu'elles
-- apportent, et met à jour l'état de la question (pas de réponse, partielle, répondue) et ce qui reste ouvert.
-- Mesure du 29/11 : les empreintes seules trouvent mal les réponses (beaucoup de news « IA » génériques au-dessus
-- de 0,85) ; elles servent de présélection bornée (QUESTION_DAILY news par question et par 24 h), l'IA tranche.

-- 1. Questions
create table if not exists questions (
  id bigint generated always as identity primary key,
  text text not null check (length(btrim(text)) between 8 and 200),
  created_at timestamptz not null default now(),
  -- Rangée par Emmanuel : n'est plus suivie, reste lisible
  archived_at timestamptz,
  -- État écrit par l'IA de notation
  status text not null default 'ouverte' check (status in ('ouverte', 'partielle', 'repondue')),
  summary text check (length(summary) <= 400),
  open_points text check (length(open_points) <= 300),
  -- Dernière fois qu'une news a fait avancer la question
  progress_at timestamptz,
  -- Empreinte de la question (même modèle que les news)
  embedding extensions.halfvec(384),
  embedding_model text,
  -- md5 du texte qui a servi : une question corrigée fait recalculer l'empreinte et repartir la présélection
  embedding_hash text
);
alter table questions enable row level security;
revoke all on questions from anon, authenticated;

-- 2. News présélectionnées pour une question, en attente du tri par l'IA (judged_at vide)
create table if not exists question_candidates (
  question_id bigint not null references questions (id) on delete cascade,
  cluster_id bigint not null references clusters (id) on delete cascade,
  similarity real not null,
  found_at timestamptz not null default now(),
  judged_at timestamptz,
  primary key (question_id, cluster_id)
);
create index if not exists question_candidates_todo on question_candidates (question_id) where judged_at is null;
alter table question_candidates enable row level security;
revoke all on question_candidates from anon, authenticated;

-- 3. News retenues : ce qu'elles apportent à la question, en une phrase
create table if not exists question_hits (
  question_id bigint not null references questions (id) on delete cascade,
  cluster_id bigint not null references clusters (id) on delete cascade,
  contribution text not null check (length(contribution) between 10 and 300),
  created_at timestamptz not null default now(),
  primary key (question_id, cluster_id)
);
create index if not exists question_hits_recent on question_hits (question_id, created_at desc);
alter table question_hits enable row level security;
revoke all on question_hits from anon, authenticated;

-- Questions dont l'empreinte manque ou ne correspond plus au texte ou au modèle (job « embed », clé secrète)
create or replace function questions_to_embed(p_model text)
returns table (id bigint, txt text, src_hash text)
language sql
stable
set search_path = public
as $$
  select q.id, btrim(q.text), md5(btrim(q.text))
  from questions q
  where q.archived_at is null
    and (q.embedding is null or q.embedding_model is distinct from p_model or q.embedding_hash is distinct from md5(btrim(q.text)))
  order by q.id
  limit 50
$$;

-- Enregistre les empreintes : [{ "id", "embedding": "[…]", "src_hash" }]. Le texte doit être resté le même.
-- Une question dont l'empreinte change repart de zéro pour la présélection en attente (pas pour ses réponses).
create or replace function question_embedding_save(p_model text, p_items jsonb)
returns int
language plpgsql
set search_path = public, extensions
as $$
declare
  n int;
begin
  with saved as (
    update questions q
    set embedding = (i->>'embedding')::halfvec(384), embedding_model = p_model, embedding_hash = i->>'src_hash'
    from jsonb_array_elements(p_items) i
    where q.id = (i->>'id')::bigint and md5(btrim(q.text)) = i->>'src_hash'
    returning q.id
  ), dropped as (
    delete from question_candidates c using saved s where c.question_id = s.id and c.judged_at is null
  )
  select count(*) into n from saved;
  return n;
end;
$$;

-- Présélection : pour chaque question suivie, les news visibles et triées des dernières 24 h les plus proches
-- par le sens (similarité >= p_min), p_daily au plus par question sur 24 h glissantes, les plus proches d'abord.
-- Une news déjà présélectionnée pour la question n'est jamais reproposée. Renvoie le nombre de news ajoutées.
create or replace function question_candidates_refresh(p_model text, p_min real default 0.80, p_daily int default 20)
returns int
language plpgsql
set search_path = public, extensions
as $$
declare
  n int;
begin
  perform pg_advisory_xact_lock(hashtext('question_candidates_refresh'));
  insert into question_candidates (question_id, cluster_id, similarity)
  select x.question_id, x.cluster_id, x.similarity
  from (
    select q.id as question_id, nb.cluster_id, nb.similarity,
           row_number() over (partition by q.id order by nb.similarity desc, nb.cluster_id desc) as rn,
           (select count(*) from question_candidates qc
            where qc.question_id = q.id and qc.found_at > now() - interval '24 hours') as taken
    from questions q
    cross join lateral (
      -- 200 plus proches sur 30 jours par l'index, puis filtrées sur les 24 dernières heures
      select e.cluster_id, (1 - (e.embedding <=> q.embedding))::real as similarity
      from cluster_embeddings e
      where e.model = p_model
      order by e.embedding <=> q.embedding
      limit 200
    ) nb
    join clusters c on c.id = nb.cluster_id
    where q.archived_at is null and q.embedding is not null and q.embedding_model = p_model
      and nb.similarity >= p_min
      and coalesce(c.first_at, c.first_seen_at) > greatest(now() - interval '24 hours', q.created_at - interval '24 hours')
      and c.scored_at is not null and c.ai_hidden is null and c.verdict is distinct from -1 and c.source_count > 0
      and not exists (select 1 from question_candidates qc where qc.question_id = q.id and qc.cluster_id = nb.cluster_id)
  ) x
  where x.rn <= greatest(p_daily - x.taken, 0)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Étape de notation « questions » (clé publique + jeton de notation) : les questions qui ont des news à trier,
-- avec leur état et leurs trois derniers apports, et les news (titre et résumé en français, date, sources).
create or replace function public.questions_pending(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._check_scorer(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', q.id, 'question', q.text, 'status', q.status, 'summary', q.summary, 'open', q.open_points,
             'recent', (select coalesce(jsonb_agg(jsonb_build_object('date', to_char(h.created_at, 'YYYY-MM-DD'), 'apport', h.contribution) order by h.created_at desc), '[]'::jsonb)
                        from (select * from public.question_hits h where h.question_id = q.id order by h.created_at desc limit 3) h),
             'news', (select jsonb_agg(jsonb_build_object(
                                'id', c.id, 'title', coalesce(c.title_fr, c.title), 'summary', left(c.summary_fr, 400),
                                'date', to_char(coalesce(c.first_at, c.first_seen_at), 'YYYY-MM-DD'), 'sources', c.source_count)
                              order by qc.similarity desc)
                      from public.question_candidates qc join public.clusters c on c.id = qc.cluster_id
                      where qc.question_id = q.id and qc.judged_at is null)
           ) order by q.id)
    from public.questions q
    where q.archived_at is null
      and exists (select 1 from public.question_candidates qc where qc.question_id = q.id and qc.judged_at is null)
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.questions_pending(text) from public, authenticated;
grant execute on function public.questions_pending(text) to anon;

-- Enregistre le tri : [{ "id": question, "judged": [news triées], "hits": [{ "id", "apport" }],
--   "status": "ouverte|partielle|repondue" | null, "summary": "…" | null, "open": "…" | null }]
-- judged liste toutes les news lues (retenues ou non) ; seules les news en attente pour cette question comptent.
-- status, summary et open ne changent que si au moins une news est retenue (sinon null, l'état reste).
create or replace function public.questions_apply(p_token text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_hit jsonb;
  v_q bigint;
  v_judged int := 0;
  v_hits int := 0;
  v_new int;
  v_n int;
  v_status text;
begin
  perform public._check_scorer(p_token);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'p_items : tableau de 50 questions au plus attendu';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(jsonb_typeof(v_item -> 'id'), '') <> 'number' then
      raise exception 'id de question manquant';
    end if;
    v_q := (v_item ->> 'id')::bigint;
    if coalesce(jsonb_typeof(v_item -> 'judged'), '') <> 'array' or coalesce(jsonb_typeof(v_item -> 'hits'), '') <> 'array' then
      raise exception 'question % : judged et hits (tableaux) attendus', v_q;
    end if;
    v_status := v_item ->> 'status';
    if v_status is not null and v_status not in ('ouverte', 'partielle', 'repondue') then
      raise exception 'question % : status ouverte, partielle ou repondue attendu', v_q;
    end if;
    v_new := 0;
    for v_hit in select * from jsonb_array_elements(v_item -> 'hits') loop
      if coalesce(jsonb_typeof(v_hit -> 'id'), '') <> 'number' or length(btrim(coalesce(v_hit ->> 'apport', ''))) not between 10 and 300 then
        raise exception 'question % : chaque news retenue a un id et un apport de 10 à 300 caractères', v_q;
      end if;
      -- Seule une news en attente pour cette question peut être retenue
      insert into public.question_hits (question_id, cluster_id, contribution)
      select v_q, qc.cluster_id, btrim(v_hit ->> 'apport')
      from public.question_candidates qc
      where qc.question_id = v_q and qc.cluster_id = (v_hit ->> 'id')::bigint and qc.judged_at is null
      on conflict do nothing;
      if found then v_new := v_new + 1; end if;
    end loop;
    update public.question_candidates qc set judged_at = now()
    where qc.question_id = v_q and qc.judged_at is null
      and qc.cluster_id in (select (j #>> '{}')::bigint from jsonb_array_elements(v_item -> 'judged') j where jsonb_typeof(j) = 'number'
                            union select (h ->> 'id')::bigint from jsonb_array_elements(v_item -> 'hits') h);
    get diagnostics v_n = row_count;
    v_judged := v_judged + v_n;
    if v_new > 0 then
      update public.questions q
      set status = coalesce(v_status, q.status),
          summary = coalesce(left(nullif(btrim(v_item ->> 'summary'), ''), 400), q.summary),
          open_points = case when v_item ? 'open' then left(nullif(btrim(v_item ->> 'open'), ''), 300) else q.open_points end,
          progress_at = now()
      where q.id = v_q and q.archived_at is null;
    end if;
    v_hits := v_hits + v_new;
  end loop;
  return jsonb_build_object('judged', v_judged, 'hits', v_hits);
end;
$$;
revoke execute on function public.questions_apply(text, jsonb) from public, authenticated;
grant execute on function public.questions_apply(text, jsonb) to anon;

-- Réservées à la clé secrète
revoke all on function questions_to_embed(text) from public, anon, authenticated;
revoke all on function question_embedding_save(text, jsonb) from public, anon, authenticated;
revoke all on function question_candidates_refresh(text, real, int) from public, anon, authenticated;
grant execute on function questions_to_embed(text) to service_role;
grant execute on function question_embedding_save(text, jsonb) to service_role;
grant execute on function question_candidates_refresh(text, real, int) to service_role;
grant all on questions, question_candidates, question_hits to service_role;
