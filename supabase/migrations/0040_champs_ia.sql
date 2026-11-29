-- Pulse Vision : champs IA supplémentaires pour de futures vues (2026-11-29).
-- Validés par Emmanuel après la mesure du 2026-11-29 (paquets 1a, 1b, 1c et 2). Ils servent à des vues
-- (acteurs, lieux, échéances, argent, produits, fil d'un dossier), jamais à la note.
--
-- clusters.ai_extra : écrit par la notation (docs/tache-notation.md, étape 2), un objet aux clés
--   actors, places, deadlines (1a, 1b), status, tone, certainty, compass, doc_lang (1b), money, product (1c).
-- dossier_analysis : une analyse par dossier (étape 8 bis) : liens entre épisodes, apport de chaque news,
--   questions ouvertes, promesses, précédents, décisions. Refaite quand le dossier reçoit une news.
-- Écrits par la tâche avec le jeton de notation (SCORER_TOKEN), lus par le site avec service_role.

alter table public.clusters
  add column if not exists ai_extra jsonb check (ai_extra is null or jsonb_typeof(ai_extra) = 'object'),
  add column if not exists ai_extra_at timestamptz;

-- Petits contrôles de type JSON, partagés par les validations ci-dessous
create or replace function public._ai_str(v jsonb, p_max int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(v) = 'string' and length(trim(v #>> '{}')) between 1 and p_max, false)
$$;

create or replace function public._ai_enum(v jsonb, p_vals text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(v) = 'string' and (v #>> '{}') = any(p_vals), false)
$$;

create or replace function public._ai_int(v jsonb, p_lo int, p_hi int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^-?[0-9]{1,6}$'
              then (v #>> '{}')::int between p_lo and p_hi else false end
$$;

-- Absent ou null
create or replace function public._ai_null(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v is null or jsonb_typeof(v) = 'null'
$$;

-- Tableau (ou null) d'au plus p_max éléments
create or replace function public._ai_arr(v jsonb, p_max int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public._ai_null(v) or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) <= p_max)
$$;

-- Éléments d'un tableau (aucun si null)
create or replace function public._ai_elems(v jsonb)
returns setof jsonb
language sql
immutable
set search_path = ''
as $$
  select e from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end) e
$$;

-- Valide l'objet ai_extra d'une news (paquets 1a, 1b, 1c). Lève une exception au premier défaut.
create or replace function public._check_ai_extra(p jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  e jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'ai_extra doit être un objet';
  end if;
  if octet_length(p::text) > 6000 then
    raise exception 'ai_extra trop gros (6000 octets au plus)';
  end if;
  for k in select jsonb_object_keys(p) loop
    if not k = any(array['actors', 'places', 'deadlines', 'status', 'tone', 'certainty', 'compass', 'doc_lang', 'money', 'product']) then
      raise exception 'clé inconnue dans ai_extra : %', left(k, 40);
    end if;
  end loop;

  if not public._ai_arr(p->'actors', 5) then
    raise exception 'actors : tableau de 5 acteurs au plus';
  end if;
  for e in select * from public._ai_elems(p->'actors') loop
    if jsonb_typeof(e) is distinct from 'object' or not public._ai_str(e->'name', 120)
       or not (public._ai_null(e->'type') or public._ai_enum(e->'type', array['org', 'person']))
       or not (public._ai_null(e->'role') or public._ai_str(e->'role', 80)) then
      raise exception 'actors : { name, type: org|person, role } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'places', 3) then
    raise exception 'places : tableau de 3 lieux au plus';
  end if;
  for e in select * from public._ai_elems(p->'places') loop
    if jsonb_typeof(e) is distinct from 'object' or not public._ai_str(e->'name', 120)
       or not (public._ai_null(e->'kind') or public._ai_enum(e->'kind', array['pays', 'ville', 'region']))
       or not (public._ai_null(e->'how') or public._ai_enum(e->'how', array['siege', 'concerne', 'marche'])) then
      raise exception 'places : { name, kind: pays|ville|region, how: siege|concerne|marche } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'deadlines', 10) then
    raise exception 'deadlines : tableau de 10 échéances au plus';
  end if;
  for e in select * from public._ai_elems(p->'deadlines') loop
    if jsonb_typeof(e) is distinct from 'object'
       or jsonb_typeof(e->'date') is distinct from 'string' or (e->>'date') !~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$'
       or not public._ai_str(e->'what', 120) then
      raise exception 'deadlines : { date: AAAA-MM-JJ ou AAAA-MM, what } attendu';
    end if;
  end loop;

  if not (public._ai_null(p->'status') or public._ai_enum(p->'status', array['confirme', 'rapporte', 'rumeur'])) then
    raise exception 'status : confirme, rapporte, rumeur ou null';
  end if;
  if not (public._ai_null(p->'tone') or public._ai_int(p->'tone', -2, 2)) then
    raise exception 'tone : entier de -2 à 2 ou null';
  end if;
  if not (public._ai_null(p->'certainty') or public._ai_int(p->'certainty', 0, 3)) then
    raise exception 'certainty : entier de 0 à 3 ou null';
  end if;
  if not public._ai_null(p->'compass') and (jsonb_typeof(p->'compass') is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p->'compass') x where x not in ('ouvert', 'prudence'))
     or not public._ai_int(p->'compass'->'ouvert', -2, 2) or not public._ai_int(p->'compass'->'prudence', -2, 2)) then
    raise exception 'compass : { ouvert: -2..2, prudence: -2..2 } ou null';
  end if;
  if not public._ai_null(p->'doc_lang')
     and (jsonb_typeof(p->'doc_lang') is distinct from 'string' or (p->>'doc_lang') !~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$') then
    raise exception 'doc_lang : code de langue (en, fr, ja, zh-TW…) ou null';
  end if;

  e := p->'money';
  if not public._ai_null(e) and (jsonb_typeof(e) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(e) x where x not in ('amount_usd', 'paid', 'nature', 'valuation_usd', 'investors'))
     or not (public._ai_null(e->'amount_usd') or (jsonb_typeof(e->'amount_usd') = 'number' and (e->>'amount_usd')::numeric >= 0))
     or not (public._ai_null(e->'valuation_usd') or (jsonb_typeof(e->'valuation_usd') = 'number' and (e->>'valuation_usd')::numeric >= 0))
     or not (public._ai_null(e->'paid') or public._ai_enum(e->'paid', array['promis', 'verse']))
     or not (public._ai_null(e->'nature') or public._ai_enum(e->'nature', array['capital', 'dette', 'subvention', 'contrat', 'rachat']))
     or not public._ai_arr(e->'investors', 20)
     or exists (select 1 from public._ai_elems(e->'investors') x where not public._ai_str(x, 120))) then
    raise exception 'money : { amount_usd, paid: promis|verse, nature: capital|dette|subvention|contrat|rachat, valuation_usd, investors: [noms] } ou null';
  end if;

  e := p->'product';
  if not public._ai_null(e) and (jsonb_typeof(e) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(e) x where x not in ('name', 'channels', 'retired', 'price', 'benchmarks'))
     or not public._ai_str(e->'name', 120)
     or not public._ai_arr(e->'channels', 10)
     or exists (select 1 from public._ai_elems(e->'channels') x where not public._ai_str(x, 40))
     or not public._ai_arr(e->'retired', 10)
     or exists (select 1 from public._ai_elems(e->'retired') x where not public._ai_str(x, 120))
     or not (public._ai_null(e->'price') or public._ai_str(e->'price', 120))
     or not public._ai_arr(e->'benchmarks', 10)
     or exists (select 1 from public._ai_elems(e->'benchmarks') x
                where jsonb_typeof(x) is distinct from 'object' or not public._ai_str(x->'name', 120)
                   or coalesce(jsonb_typeof(x->'score'), '') not in ('number', 'string'))) then
    raise exception 'product : { name, channels: [..], retired: [..], price: texte ou null, benchmarks: [{ name, score }] } ou null';
  end if;
end;
$$;

-- Champs des paquets 1a, 1b, 1c d'un lot, envoyés par apply.ts juste avant scoring_apply (qui ne change pas),
-- comme les traductions anglaises : seules les news de ce lot encore non notées sont acceptées.
-- Une news refusée par scoring_apply garde ces champs ; ils sont réécrits quand elle est notée à nouveau.
-- p_items : [{ "id": <id>, "ai_extra": { … } }]. Renvoie { saved, rejected }.
create or replace function public.scoring_apply_extra(p_token text, p_batch uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_ok int := 0;
  v_rows int;
  v_rejected jsonb := '[]'::jsonb;
begin
  perform public._check_scorer(p_token);
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'les champs supplémentaires doivent être un tableau JSON';
  end if;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'id') is distinct from 'number'
         or (r->>'id') !~ '^[0-9]{1,18}$' then
        raise exception 'id manquant ou non entier';
      end if;
      perform public._check_ai_extra(r->'ai_extra');
      update public.clusters set ai_extra = r->'ai_extra', ai_extra_at = now()
      where id = (r->>'id')::bigint and score_batch = p_batch and scored_at is null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'id % absent de ce lot ou déjà noté', r->>'id';
      end if;
      v_ok := v_ok + 1;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('saved', v_ok, 'rejected', v_rejected);
end;
$$;
revoke execute on function public.scoring_apply_extra(text, uuid, jsonb) from public, authenticated;
grant execute on function public.scoring_apply_extra(text, uuid, jsonb) to anon;

-- Analyse d'un dossier (paquet 2), refaite quand il reçoit une news.
-- news_ids : les news du dossier au moment de l'analyse (triées), pour savoir s'il a changé depuis.
create table if not exists public.dossier_analysis (
  dossier_id bigint primary key references public.dossiers(id) on delete cascade,
  analysis jsonb not null check (jsonb_typeof(analysis) = 'object'),
  news_ids bigint[] not null,
  analyzed_at timestamptz not null default now()
);
alter table public.dossier_analysis enable row level security;
revoke all on public.dossier_analysis from public, anon, authenticated;
grant select on public.dossier_analysis to service_role;

-- Valide une analyse de dossier ; p_ids : les news du dossier, seules citables dans links et contribution.
create or replace function public._check_dossier_analysis(p jsonb, p_ids bigint[])
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  e jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'l''analyse doit être un objet';
  end if;
  if octet_length(p::text) > 12000 then
    raise exception 'analyse trop grosse (12000 octets au plus)';
  end if;
  for k in select jsonb_object_keys(p) loop
    if not k = any(array['links', 'contribution', 'open_questions', 'promises', 'precedents', 'decisions']) then
      raise exception 'clé inconnue dans l''analyse : %', left(k, 40);
    end if;
  end loop;

  if not public._ai_arr(p->'links', 30) then
    raise exception 'links : tableau de 30 liens au plus';
  end if;
  for e in select * from public._ai_elems(p->'links') loop
    if jsonb_typeof(e) is distinct from 'object'
       or jsonb_typeof(e->'from') is distinct from 'number' or (e->>'from') !~ '^[0-9]{1,18}$'
       or jsonb_typeof(e->'to') is distinct from 'number' or (e->>'to') !~ '^[0-9]{1,18}$'
       or not public._ai_enum(e->'relation', array['reponse', 'suite', 'decision', 'contredit', 'precise']) then
      raise exception 'links : { from, to, relation: reponse|suite|decision|contredit|precise } attendu';
    end if;
    if not ((e->>'from')::bigint = any(p_ids)) or not ((e->>'to')::bigint = any(p_ids)) or e->'from' = e->'to' then
      raise exception 'links : % → % ne relie pas deux news distinctes du dossier', e->>'from', e->>'to';
    end if;
  end loop;

  if not public._ai_arr(p->'contribution', 30) then
    raise exception 'contribution : tableau de 30 éléments au plus';
  end if;
  for e in select * from public._ai_elems(p->'contribution') loop
    if jsonb_typeof(e) is distinct from 'object'
       or jsonb_typeof(e->'id') is distinct from 'number' or (e->>'id') !~ '^[0-9]{1,18}$'
       or not public._ai_str(e->'new', 200) then
      raise exception 'contribution : { id, new } attendu';
    end if;
    if not ((e->>'id')::bigint = any(p_ids)) then
      raise exception 'contribution : la news % n''est pas dans le dossier', e->>'id';
    end if;
  end loop;

  if not public._ai_arr(p->'open_questions', 3)
     or exists (select 1 from public._ai_elems(p->'open_questions') x where not public._ai_str(x, 200)) then
    raise exception 'open_questions : 3 questions au plus (textes)';
  end if;

  if not public._ai_arr(p->'promises', 10) then
    raise exception 'promises : tableau de 10 éléments au plus';
  end if;
  for e in select * from public._ai_elems(p->'promises') loop
    if jsonb_typeof(e) is distinct from 'object' or not public._ai_str(e->'what', 200)
       or not (public._ai_null(e->'due') or (jsonb_typeof(e->'due') = 'string' and (e->>'due') ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$'))
       or not public._ai_enum(e->'state', array['en_attente', 'tenue', 'echue']) then
      raise exception 'promises : { what, due: AAAA-MM-JJ ou null, state: en_attente|tenue|echue } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'precedents', 2) then
    raise exception 'precedents : 2 précédents au plus';
  end if;
  for e in select * from public._ai_elems(p->'precedents') loop
    if jsonb_typeof(e) is distinct from 'object' or not public._ai_str(e->'what', 200)
       or not (public._ai_null(e->'date') or (jsonb_typeof(e->'date') = 'string' and (e->>'date') ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$')) then
      raise exception 'precedents : { what, date: AAAA-MM-JJ } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'decisions', 10) then
    raise exception 'decisions : tableau de 10 éléments au plus';
  end if;
  for e in select * from public._ai_elems(p->'decisions') loop
    if jsonb_typeof(e) is distinct from 'object' or not public._ai_str(e->'what', 200)
       or not public._ai_enum(e->'state', array['en_vigueur', 'annulee', 'proposee']) then
      raise exception 'decisions : { what, state: en_vigueur|annulee|proposee } attendu';
    end if;
  end loop;
end;
$$;

revoke execute on function public._ai_str(jsonb, int), public._ai_enum(jsonb, text[]), public._ai_int(jsonb, int, int),
  public._ai_null(jsonb), public._ai_arr(jsonb, int), public._ai_elems(jsonb), public._check_ai_extra(jsonb),
  public._check_dossier_analysis(jsonb, bigint[])
  from public, anon, authenticated;

-- Dossiers à analyser : un épisode dans les 7 derniers jours, au moins 2 news, jamais analysés ou dont
-- les news ont changé depuis (nouvel épisode, fusion). Les plus récents d'abord, 40 au plus.
-- Pour chacun : ses 12 news les plus récentes, de la plus ancienne à la plus récente.
create or replace function public.dossier_analysis_pending(p_token text, p_limit int default 40)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._check_scorer(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'dossier_id', d.id,
             'title_fr', d.title_fr,
             'news', (select jsonb_agg(jsonb_build_object(
                         'id', n.id, 'title_fr', n.title_fr, 'summary_fr', n.summary_fr,
                         'first_at', to_char(n.first_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')) order by n.first_at, n.id)
                      from (select c.id, c.title_fr, c.summary_fr, c.first_at from public.clusters c
                            where c.dossier_id = d.id and c.title_fr is not null
                            order by c.first_at desc, c.id desc limit 12) n)
           ) order by d.last_at desc)
    from (
      select x.id, x.title_fr, x.last_at
      from public.dossiers x
      cross join lateral (select array_agg(c.id order by c.id) as ids from public.clusters c where c.dossier_id = x.id) cur
      left join public.dossier_analysis a on a.dossier_id = x.id
      where x.last_at > now() - interval '7 days'
        and cardinality(cur.ids) >= 2
        and (a.dossier_id is null or a.news_ids is distinct from cur.ids or a.analyzed_at < x.last_at)
      order by x.last_at desc
      limit least(greatest(coalesce(p_limit, 40), 1), 40)
    ) d
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.dossier_analysis_pending(text, int) from public, authenticated;
grant execute on function public.dossier_analysis_pending(text, int) to anon;

-- Enregistre les analyses : p_items = [{ "dossier_id": <id>, "analysis": { links, contribution, … } }].
-- Une analyse remplace la précédente. Renvoie { saved, rejected }.
create or replace function public.dossier_analysis_apply(p_token text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_ok int := 0;
  v_id bigint;
  v_ids bigint[];
  v_rejected jsonb := '[]'::jsonb;
begin
  perform public._check_scorer(p_token);
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'les analyses doivent être un tableau JSON';
  end if;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'dossier_id') is distinct from 'number'
         or (r->>'dossier_id') !~ '^[0-9]{1,18}$' then
        raise exception 'dossier_id manquant ou non entier';
      end if;
      select x.id into v_id from public.dossiers x where x.id = (r->>'dossier_id')::bigint;
      if v_id is null then
        raise exception 'dossier % inconnu', r->>'dossier_id';
      end if;
      select coalesce(array_agg(c.id order by c.id), '{}') into v_ids from public.clusters c where c.dossier_id = v_id;
      perform public._check_dossier_analysis(r->'analysis', v_ids);
      insert into public.dossier_analysis (dossier_id, analysis, news_ids, analyzed_at)
      values (v_id, r->'analysis', v_ids, now())
      on conflict (dossier_id) do update set
        analysis = excluded.analysis, news_ids = excluded.news_ids, analyzed_at = excluded.analyzed_at;
      v_ok := v_ok + 1;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('saved', v_ok, 'rejected', v_rejected);
end;
$$;
revoke execute on function public.dossier_analysis_apply(text, jsonb) from public, authenticated;
grant execute on function public.dossier_analysis_apply(text, jsonb) to anon;
