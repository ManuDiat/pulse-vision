-- Pulse Vision : champs IA supplémentaires pour de futures vues (2026-11-29).
-- Validés par Emmanuel après la mesure du 2026-11-29 (paquets 1a, 1b, 1c et 2). Ils servent à des vues
-- (acteurs, lieux, échéances, argent, produits, fil d'un dossier), jamais à la note.
--
-- clusters.ai_extra : écrit par la notation (docs/tache-notation.md, étape 2), un objet aux clés
--   actors, places, deadlines (1a, 1b), status, tone, certainty, compass, doc_lang (1b), money, product (1c).
-- dossier_analysis : une analyse par dossier (étape 8 bis) : liens entre épisodes, apport de chaque news,
--   questions ouvertes, promesses, précédents, décisions. Refaite quand les news du dossier changent.
-- Écrits par la tâche avec le jeton de notation (SCORER_TOKEN), lus par le site avec service_role.

alter table public.clusters
  add column if not exists ai_extra jsonb check (ai_extra is null or jsonb_typeof(ai_extra) = 'object'),
  add column if not exists ai_extra_at timestamptz;
-- clusters n'est lisible que par service_role (vérifié le 2026-11-29) ; ceinture et bretelles pour ces colonnes
revoke all (ai_extra, ai_extra_at) on public.clusters from public, anon, authenticated;

-- Petits contrôles de type JSON, partagés par les validations ci-dessous. En plpgsql (pas en SQL inline) :
-- les tests se font dans l'ordre, une conversion n'est jamais tentée sur une valeur non vérifiée.

-- Texte d'au plus p_max caractères, avec au moins un caractère non blanc
create or replace function public._ai_str(v jsonb, p_max int)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(v) is distinct from 'string' then return false; end if;
  return length(v #>> '{}') <= p_max and (v #>> '{}') ~ '[^[:space:]]';
end;
$$;

create or replace function public._ai_enum(v jsonb, p_vals text[])
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  return jsonb_typeof(v) = 'string' and (v #>> '{}') = any(p_vals);
end;
$$;

create or replace function public._ai_int(v jsonb, p_lo int, p_hi int)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(v) is distinct from 'number' or (v #>> '{}') !~ '^-?[0-9]{1,6}$' then return false; end if;
  return (v #>> '{}')::int between p_lo and p_hi;
end;
$$;

-- Absent ou null
create or replace function public._ai_null(v jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  return v is null or jsonb_typeof(v) = 'null';
end;
$$;

-- Date réelle du calendrier : AAAA-MM-JJ, ou aussi AAAA-MM si p_month (années 1900 à 2100)
create or replace function public._ai_date(v jsonb, p_month boolean)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  s text;
  y int;
  m int;
begin
  if jsonb_typeof(v) is distinct from 'string' then return false; end if;
  s := v #>> '{}';
  if s !~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$' or (length(s) = 7 and not p_month) then return false; end if;
  y := substr(s, 1, 4)::int;
  m := substr(s, 6, 2)::int;
  if y not between 1900 and 2100 or m not between 1 and 12 then return false; end if;
  if length(s) = 7 then return true; end if;
  return substr(s, 9, 2)::int between 1 and extract(day from make_date(y, m, 1) + interval '1 month' - interval '1 day')::int;
end;
$$;

-- Objet dont toutes les clés sont dans la liste
create or replace function public._ai_obj(v jsonb, p_keys text[])
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(v) is distinct from 'object' then return false; end if;
  return not exists (select 1 from jsonb_object_keys(v) k where not k = any(p_keys));
end;
$$;

-- Tableau (ou null) d'au plus p_max éléments
create or replace function public._ai_arr(v jsonb, p_max int)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  return public._ai_null(v) or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) <= p_max);
end;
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
    if not public._ai_obj(e, array['name', 'type', 'role']) or not public._ai_str(e->'name', 120)
       or not (public._ai_null(e->'type') or public._ai_enum(e->'type', array['org', 'person']))
       or not (public._ai_null(e->'role') or public._ai_str(e->'role', 80)) then
      raise exception 'actors : { name, type: org|person, role } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'places', 3) then
    raise exception 'places : tableau de 3 lieux au plus';
  end if;
  for e in select * from public._ai_elems(p->'places') loop
    if not public._ai_obj(e, array['name', 'kind', 'how']) or not public._ai_str(e->'name', 120)
       or not (public._ai_null(e->'kind') or public._ai_enum(e->'kind', array['pays', 'ville', 'region']))
       or not (public._ai_null(e->'how') or public._ai_enum(e->'how', array['siege', 'concerne', 'marche'])) then
      raise exception 'places : { name, kind: pays|ville|region, how: siege|concerne|marche } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'deadlines', 10) then
    raise exception 'deadlines : tableau de 10 échéances au plus';
  end if;
  for e in select * from public._ai_elems(p->'deadlines') loop
    if not public._ai_obj(e, array['date', 'what']) or not public._ai_date(e->'date', true) or not public._ai_str(e->'what', 120) then
      raise exception 'deadlines : { date: AAAA-MM-JJ ou AAAA-MM (date réelle), what } attendu';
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
  if not public._ai_null(p->'compass') and (not public._ai_obj(p->'compass', array['ouvert', 'prudence'])
     or not public._ai_int(p->'compass'->'ouvert', -2, 2) or not public._ai_int(p->'compass'->'prudence', -2, 2)) then
    raise exception 'compass : { ouvert: -2..2, prudence: -2..2 } ou null';
  end if;
  if not public._ai_null(p->'doc_lang')
     and (jsonb_typeof(p->'doc_lang') is distinct from 'string' or (p->>'doc_lang') !~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$') then
    raise exception 'doc_lang : code de langue (en, fr, ja, zh-TW…) ou null';
  end if;

  e := p->'money';
  if not public._ai_null(e) and (not public._ai_obj(e, array['amount_usd', 'paid', 'nature', 'valuation_usd', 'investors'])
     or not (public._ai_null(e->'amount_usd') or (jsonb_typeof(e->'amount_usd') = 'number' and (e->>'amount_usd')::numeric >= 0))
     or not (public._ai_null(e->'valuation_usd') or (jsonb_typeof(e->'valuation_usd') = 'number' and (e->>'valuation_usd')::numeric >= 0))
     or not (public._ai_null(e->'paid') or public._ai_enum(e->'paid', array['promis', 'verse']))
     or not (public._ai_null(e->'nature') or public._ai_enum(e->'nature', array['capital', 'dette', 'subvention', 'contrat', 'rachat']))
     or not public._ai_arr(e->'investors', 20)
     or exists (select 1 from public._ai_elems(e->'investors') x where not public._ai_str(x, 120))) then
    raise exception 'money : { amount_usd, paid: promis|verse, nature: capital|dette|subvention|contrat|rachat, valuation_usd, investors: [noms] } ou null';
  end if;

  e := p->'product';
  if not public._ai_null(e) and (not public._ai_obj(e, array['name', 'channels', 'retired', 'price', 'benchmarks'])
     or not public._ai_str(e->'name', 120)
     or not public._ai_arr(e->'channels', 10)
     or exists (select 1 from public._ai_elems(e->'channels') x where not public._ai_str(x, 40))
     or not public._ai_arr(e->'retired', 10)
     or exists (select 1 from public._ai_elems(e->'retired') x where not public._ai_str(x, 120))
     or not (public._ai_null(e->'price') or public._ai_str(e->'price', 120))
     or not public._ai_arr(e->'benchmarks', 10)
     or exists (select 1 from public._ai_elems(e->'benchmarks') x
                where not public._ai_obj(x, array['name', 'score']) or not public._ai_str(x->'name', 120)
                   or not (jsonb_typeof(x->'score') = 'number' or public._ai_str(x->'score', 40)))) then
    raise exception 'product : { name, channels: [..], retired: [..], price: texte ou null, benchmarks: [{ name, score }] } ou null';
  end if;
end;
$$;

-- Champs des paquets 1a, 1b, 1c d'un lot, envoyés par apply.ts juste avant scoring_apply (qui ne change pas),
-- comme les traductions anglaises : seules les news de ce lot encore non notées sont acceptées
-- (scoring_apply remet score_batch à null en notant, et une nouvelle réservation change le lot).
-- Une news refusée par scoring_apply garde ces champs ; ils sont réécrits quand elle est notée à nouveau.
-- p_items : [{ "id": <id>, "ai_extra": { … } }], 200 au plus. Un id en double est refusé partout.
-- Renvoie { saved, rejected (20 au plus), rejected_count }.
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
  v_dups text[];
  v_nrej int := 0;
  v_rejected jsonb := '[]'::jsonb;
begin
  perform public._check_scorer(p_token);
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'les champs supplémentaires doivent être un tableau JSON';
  end if;
  if jsonb_array_length(p_items) > 200 or octet_length(p_items::text) > 1500000 then
    raise exception 'trop d''éléments (200 au plus, 1,5 Mo au plus)';
  end if;
  select coalesce(array_agg(i), '{}') into v_dups
  from (select e->>'id' as i from jsonb_array_elements(p_items) e
        where jsonb_typeof(e) = 'object' and e ? 'id' group by 1 having count(*) > 1) d;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'id') is distinct from 'number'
         or (r->>'id') !~ '^[0-9]{1,18}$' then
        raise exception 'id manquant ou non entier';
      end if;
      if (r->>'id') = any(v_dups) then
        raise exception 'id % en double dans l''envoi', r->>'id';
      end if;
      perform public._check_ai_extra(r->'ai_extra');
      -- Valeur identique : ai_extra_at reste tel quel
      update public.clusters set
        ai_extra_at = case when ai_extra is distinct from r->'ai_extra' then now() else ai_extra_at end,
        ai_extra = r->'ai_extra'
      where id = (r->>'id')::bigint and score_batch = p_batch and scored_at is null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'id % absent de ce lot ou déjà noté', r->>'id';
      end if;
      v_ok := v_ok + 1;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_nrej := v_nrej + 1;
      if v_nrej <= 20 then
        v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
      end if;
    end;
  end loop;
  return jsonb_build_object('saved', v_ok, 'rejected', v_rejected, 'rejected_count', v_nrej);
end;
$$;
revoke execute on function public.scoring_apply_extra(text, uuid, jsonb) from public, authenticated;
grant execute on function public.scoring_apply_extra(text, uuid, jsonb) to anon;

-- Analyse d'un dossier (paquet 2), refaite quand ses news changent.
-- news_ids : ses news (avec titre français) au moment de l'analyse, triées, pour savoir s'il a changé depuis.
create table if not exists public.dossier_analysis (
  dossier_id bigint primary key references public.dossiers(id) on delete cascade,
  analysis jsonb not null check (jsonb_typeof(analysis) = 'object'),
  news_ids bigint[] not null,
  analyzed_at timestamptz not null default now()
);
alter table public.dossier_analysis enable row level security;
revoke all on public.dossier_analysis from public, anon, authenticated;
grant select on public.dossier_analysis to service_role;

-- News d'un dossier prises en compte : celles qui ont un titre français
create or replace function public._dossier_news_ids(p_dossier bigint)
returns bigint[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(c.id order by c.id), '{}') from public.clusters c
  where c.dossier_id = p_dossier and c.title_fr is not null
$$;

-- Version d'un dossier : change dès que ses news changent (nouvel épisode, fusion, news retirée)
create or replace function public._dossier_version(p_ids bigint[])
returns text
language sql
immutable
set search_path = ''
as $$
  select md5(array_to_string(p_ids, ','))
$$;

-- News transmises à l'IA : les 12 plus récentes, de la plus ancienne à la plus récente
create or replace function public._dossier_shown(p_dossier bigint)
returns table (id bigint, title_fr text, summary_fr text, first_at timestamptz, pos int)
language sql
stable
set search_path = ''
as $$
  select n.id, n.title_fr, n.summary_fr, n.first_at, (row_number() over (order by n.first_at, n.id))::int
  from (select c.id, c.title_fr, c.summary_fr, c.first_at from public.clusters c
        where c.dossier_id = p_dossier and c.title_fr is not null
        order by c.first_at desc, c.id desc limit 12) n
$$;

-- Valide une analyse de dossier contre ses news transmises (ids dans l'ordre de prepare).
-- contribution couvre chaque news une fois ; un lien va d'une news vers une news antérieure, un seul lien par news.
create or replace function public._check_dossier_analysis(p jsonb, p_shown bigint[])
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  e jsonb;
  v_from bigint[] := '{}';
  v_contrib bigint[] := '{}';
  v_a int;
  v_b int;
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

  if not public._ai_arr(p->'links', 12) then
    raise exception 'links : tableau de 12 liens au plus';
  end if;
  for e in select * from public._ai_elems(p->'links') loop
    if not public._ai_obj(e, array['from', 'to', 'relation'])
       or jsonb_typeof(e->'from') is distinct from 'number' or (e->>'from') !~ '^[0-9]{1,18}$'
       or jsonb_typeof(e->'to') is distinct from 'number' or (e->>'to') !~ '^[0-9]{1,18}$'
       or not public._ai_enum(e->'relation', array['reponse', 'suite', 'decision', 'contredit', 'precise']) then
      raise exception 'links : { from, to, relation: reponse|suite|decision|contredit|precise } attendu';
    end if;
    v_a := array_position(p_shown, (e->>'from')::bigint);
    v_b := array_position(p_shown, (e->>'to')::bigint);
    if v_a is null or v_b is null or v_b >= v_a then
      raise exception 'links : % → % doit relier une news du dossier à une news antérieure', e->>'from', e->>'to';
    end if;
    if (e->>'from')::bigint = any(v_from) then
      raise exception 'links : la news % a plusieurs liens', e->>'from';
    end if;
    v_from := v_from || (e->>'from')::bigint;
  end loop;

  if jsonb_typeof(p->'contribution') is distinct from 'array' then
    raise exception 'contribution : tableau attendu, une entrée par news du dossier';
  end if;
  for e in select * from public._ai_elems(p->'contribution') loop
    if not public._ai_obj(e, array['id', 'new'])
       or jsonb_typeof(e->'id') is distinct from 'number' or (e->>'id') !~ '^[0-9]{1,18}$'
       or not public._ai_str(e->'new', 200) then
      raise exception 'contribution : { id, new } attendu';
    end if;
    if not ((e->>'id')::bigint = any(p_shown)) then
      raise exception 'contribution : la news % n''est pas dans le dossier', e->>'id';
    end if;
    if (e->>'id')::bigint = any(v_contrib) then
      raise exception 'contribution : la news % apparaît deux fois', e->>'id';
    end if;
    v_contrib := v_contrib || (e->>'id')::bigint;
  end loop;
  if cardinality(v_contrib) <> cardinality(p_shown) then
    raise exception 'contribution : une entrée attendue pour chacune des % news du dossier', cardinality(p_shown);
  end if;

  if not public._ai_arr(p->'open_questions', 3)
     or exists (select 1 from public._ai_elems(p->'open_questions') x where not public._ai_str(x, 200)) then
    raise exception 'open_questions : 3 questions au plus (textes)';
  end if;

  if not public._ai_arr(p->'promises', 10) then
    raise exception 'promises : tableau de 10 éléments au plus';
  end if;
  for e in select * from public._ai_elems(p->'promises') loop
    if not public._ai_obj(e, array['what', 'due', 'state']) or not public._ai_str(e->'what', 200)
       or not (public._ai_null(e->'due') or public._ai_date(e->'due', false))
       or not public._ai_enum(e->'state', array['en_attente', 'tenue', 'echue']) then
      raise exception 'promises : { what, due: AAAA-MM-JJ (date réelle) ou null, state: en_attente|tenue|echue } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'precedents', 2) then
    raise exception 'precedents : 2 précédents au plus';
  end if;
  for e in select * from public._ai_elems(p->'precedents') loop
    if not public._ai_obj(e, array['what', 'date']) or not public._ai_str(e->'what', 200) or not public._ai_date(e->'date', true) then
      raise exception 'precedents : { what, date: AAAA-MM-JJ ou AAAA-MM (date réelle) } attendu';
    end if;
  end loop;

  if not public._ai_arr(p->'decisions', 10) then
    raise exception 'decisions : tableau de 10 éléments au plus';
  end if;
  for e in select * from public._ai_elems(p->'decisions') loop
    if not public._ai_obj(e, array['what', 'state']) or not public._ai_str(e->'what', 200)
       or not public._ai_enum(e->'state', array['en_vigueur', 'annulee', 'proposee']) then
      raise exception 'decisions : { what, state: en_vigueur|annulee|proposee } attendu';
    end if;
  end loop;
end;
$$;

revoke execute on function public._ai_str(jsonb, int), public._ai_enum(jsonb, text[]), public._ai_int(jsonb, int, int),
  public._ai_null(jsonb), public._ai_date(jsonb, boolean), public._ai_obj(jsonb, text[]), public._ai_arr(jsonb, int),
  public._ai_elems(jsonb), public._check_ai_extra(jsonb), public._dossier_news_ids(bigint), public._dossier_version(bigint[]),
  public._dossier_shown(bigint), public._check_dossier_analysis(jsonb, bigint[])
  from public, anon, authenticated;

-- Dossiers à analyser : un épisode dans les 7 derniers jours, au moins 2 news avec titre français, jamais analysés
-- ou dont les news ont changé depuis (nouvel épisode, fusion). Les plus récents d'abord, 40 au plus.
-- Pour chacun : sa version (à renvoyer telle quelle) et ses 12 news les plus récentes, de la plus ancienne à la plus récente.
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
             'version', public._dossier_version(d.ids),
             'news', (select jsonb_agg(jsonb_build_object(
                         'id', n.id, 'title_fr', n.title_fr, 'summary_fr', n.summary_fr,
                         'first_at', to_char(n.first_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')) order by n.pos)
                      from public._dossier_shown(d.id) n)
           ) order by d.last_at desc)
    from (
      select x.id, x.title_fr, x.last_at, cur.ids
      from public.dossiers x
      cross join lateral (select public._dossier_news_ids(x.id) as ids) cur
      left join public.dossier_analysis a on a.dossier_id = x.id
      where x.last_at > now() - interval '7 days'
        and cardinality(cur.ids) >= 2
        and (a.dossier_id is null or a.news_ids is distinct from cur.ids)
      order by x.last_at desc
      limit least(greatest(coalesce(p_limit, 40), 1), 40)
    ) d
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.dossier_analysis_pending(text, int) from public, authenticated;
grant execute on function public.dossier_analysis_pending(text, int) to anon;

-- Enregistre les analyses : p_items = [{ "dossier_id", "version", "analysis": { links, contribution, … } }], 60 au plus.
-- Refusée si le dossier a changé depuis la préparation (il reste à analyser). Une analyse remplace la précédente ;
-- identique (mêmes news, même contenu), elle ne change pas analyzed_at. Renvoie { saved, rejected (20 au plus), rejected_count }.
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
  v_shown bigint[];
  v_dups text[];
  v_nrej int := 0;
  v_rejected jsonb := '[]'::jsonb;
begin
  perform public._check_scorer(p_token);
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'les analyses doivent être un tableau JSON';
  end if;
  if jsonb_array_length(p_items) > 60 or octet_length(p_items::text) > 800000 then
    raise exception 'trop d''analyses (60 au plus, 800 ko au plus)';
  end if;
  select coalesce(array_agg(i), '{}') into v_dups
  from (select e->>'dossier_id' as i from jsonb_array_elements(p_items) e
        where jsonb_typeof(e) = 'object' and e ? 'dossier_id' group by 1 having count(*) > 1) d;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'dossier_id') is distinct from 'number'
         or (r->>'dossier_id') !~ '^[0-9]{1,18}$' then
        raise exception 'dossier_id manquant ou non entier';
      end if;
      if (r->>'dossier_id') = any(v_dups) then
        raise exception 'dossier % en double dans l''envoi', r->>'dossier_id';
      end if;
      v_id := null;
      select x.id into v_id from public.dossiers x where x.id = (r->>'dossier_id')::bigint for update;
      if v_id is null then
        raise exception 'dossier % inconnu', r->>'dossier_id';
      end if;
      v_ids := public._dossier_news_ids(v_id);
      if jsonb_typeof(r->'version') is distinct from 'string' or r->>'version' <> public._dossier_version(v_ids) then
        raise exception 'dossier % changé depuis la préparation : il sera reproposé', v_id;
      end if;
      select coalesce(array_agg(s.id order by s.pos), '{}') into v_shown from public._dossier_shown(v_id) s;
      perform public._check_dossier_analysis(r->'analysis', v_shown);
      insert into public.dossier_analysis as a (dossier_id, analysis, news_ids, analyzed_at)
      values (v_id, r->'analysis', v_ids, now())
      on conflict (dossier_id) do update set
        analyzed_at = case when a.analysis is distinct from excluded.analysis or a.news_ids is distinct from excluded.news_ids
                           then excluded.analyzed_at else a.analyzed_at end,
        analysis = excluded.analysis,
        news_ids = excluded.news_ids;
      v_ok := v_ok + 1;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_nrej := v_nrej + 1;
      if v_nrej <= 20 then
        v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
      end if;
    end;
  end loop;
  return jsonb_build_object('saved', v_ok, 'rejected', v_rejected, 'rejected_count', v_nrej);
end;
$$;
revoke execute on function public.dossier_analysis_apply(text, jsonb) from public, authenticated;
grant execute on function public.dossier_analysis_apply(text, jsonb) to anon;
