-- Pulse Vision : suivi de la consommation de la notation (2026-11-29).
-- Emmanuel veut voir ce que coûte chaque passage de la tâche de notation : news traitées par étape,
-- durée, taille des entrées et des sorties, jetons réellement consommés (lus dans le journal de la session).
-- Une ligne par passage (ou par mesure de test, label différent). Écrit par la tâche avec le jeton de
-- notation (SCORER_TOKEN, comme les autres fonctions de notation), lu par le site avec service_role.

create table if not exists public.scoring_runs (
  id bigint generated always as identity primary key,
  session text not null check (session ~ '^[A-Za-z0-9_-]{8,80}$'),
  label text not null default 'notation' check (label ~ '^[a-z0-9-]{1,40}$'),
  started_at timestamptz not null,
  finished_at timestamptz not null,
  model text check (model is null or model ~ '^[a-z0-9.-]{1,60}$'),
  turns int not null default 0 check (turns >= 0),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  cache_write_tokens bigint not null default 0 check (cache_write_tokens >= 0),
  cache_read_tokens bigint not null default 0 check (cache_read_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  -- Équivalent en dollars au tarif public de l'API : la tâche tourne sur l'abonnement, ce chiffre sert
  -- d'unité stable pour comparer les passages, pas de facture.
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  -- false : tarif inconnu pour un modèle ou journal lu en partie, le coût est un minimum
  cost_complete boolean not null default true,
  -- Par étape : { "notation": { "items": 45, "done": 42, "in_kb": 180, "out_kb": 35, "lots": 1 }, ... }
  -- items = éléments préparés pour l'IA, done = éléments renvoyés et acceptés
  steps jsonb not null default '{}'::jsonb check (jsonb_typeof(steps) = 'object'),
  recorded_at timestamptz not null default now(),
  -- Un passage = une session de la tâche ; une mesure de test porte un autre label et ne remplace jamais un passage
  unique (session, label),
  check (finished_at >= started_at and finished_at - started_at < interval '1 day')
);
create index if not exists scoring_runs_started on public.scoring_runs (started_at desc);
alter table public.scoring_runs enable row level security;
revoke all on public.scoring_runs from public, anon, authenticated;
grant select on public.scoring_runs to service_role;

-- Appelée en fin de passage (npm run usage -- record). Rappeler avec la même session et le même label remplace la ligne
-- (le journal est cumulatif : le dernier relevé est le plus complet). Un relevé sans jeton n'est jamais envoyé.
create or replace function public.scoring_log_run(p_token text, p_run jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  st record;
  k text;
begin
  perform public._check_scorer(p_token);
  if jsonb_typeof(p_run) is distinct from 'object' then
    raise exception 'le relevé doit être un objet JSON';
  end if;
  if octet_length(p_run::text) > 20000 then
    raise exception 'relevé trop gros';
  end if;
  if jsonb_typeof(coalesce(p_run->'steps', '{}'::jsonb)) is distinct from 'object' then
    raise exception 'steps doit être un objet';
  end if;
  -- Chaque étape : un objet dont les compteurs sont des entiers de 0 à 1 000 000
  for st in select * from jsonb_each(coalesce(p_run->'steps', '{}'::jsonb)) loop
    if st.key !~ '^[a-z0-9_-]{1,30}$' or jsonb_typeof(st.value) is distinct from 'object' then
      raise exception 'étape % invalide', left(st.key, 30);
    end if;
    foreach k in array array['items', 'done', 'in_kb', 'out_kb', 'lots'] loop
      if st.value ? k and (jsonb_typeof(st.value->k) is distinct from 'number'
          or (st.value->>k) !~ '^[0-9]{1,7}$' or (st.value->>k)::bigint > 1000000) then
        raise exception 'étape % : % doit être un entier de 0 à 1 000 000', st.key, k;
      end if;
    end loop;
  end loop;
  insert into public.scoring_runs (session, label, started_at, finished_at, model, turns,
    input_tokens, cache_write_tokens, cache_read_tokens, output_tokens, cost_usd, cost_complete, steps)
  values (
    p_run->>'session',
    coalesce(p_run->>'label', 'notation'),
    (p_run->>'started_at')::timestamptz,
    (p_run->>'finished_at')::timestamptz,
    p_run->>'model',
    coalesce((p_run->>'turns')::int, 0),
    coalesce((p_run->>'input_tokens')::bigint, 0),
    coalesce((p_run->>'cache_write_tokens')::bigint, 0),
    coalesce((p_run->>'cache_read_tokens')::bigint, 0),
    coalesce((p_run->>'output_tokens')::bigint, 0),
    coalesce((p_run->>'cost_usd')::numeric, 0),
    coalesce((p_run->>'cost_complete')::boolean, true),
    coalesce(p_run->'steps', '{}'::jsonb)
  )
  on conflict (session, label) do update set
    started_at = excluded.started_at, finished_at = excluded.finished_at,
    model = excluded.model, turns = excluded.turns, input_tokens = excluded.input_tokens,
    cache_write_tokens = excluded.cache_write_tokens, cache_read_tokens = excluded.cache_read_tokens,
    output_tokens = excluded.output_tokens, cost_usd = excluded.cost_usd, cost_complete = excluded.cost_complete,
    steps = excluded.steps, recorded_at = now();
end;
$$;
revoke execute on function public.scoring_log_run(text, jsonb) from public, authenticated;
grant execute on function public.scoring_log_run(text, jsonb) to anon;
