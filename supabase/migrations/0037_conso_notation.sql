-- Pulse Vision : suivi de la consommation de la notation (2026-11-29).
-- Emmanuel veut voir ce que coûte chaque passage de la tâche de notation : news traitées par étape,
-- durée, taille des entrées et des sorties, jetons réellement consommés (lus dans le journal de la session).
-- Une ligne par passage (ou par mesure de test, label différent). Écrit par la tâche avec le jeton de
-- notation (SCORER_TOKEN, comme les autres fonctions de notation), lu par le site avec service_role.

create table if not exists public.scoring_runs (
  id bigint generated always as identity primary key,
  session text not null unique check (session ~ '^[A-Za-z0-9_-]{8,80}$'),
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
  -- Par étape : { "notation": { "items": 42, "in_kb": 180, "out_kb": 35, "lots": 1 }, ... }
  steps jsonb not null default '{}'::jsonb check (jsonb_typeof(steps) = 'object'),
  recorded_at timestamptz not null default now()
);
create index if not exists scoring_runs_started on public.scoring_runs (started_at desc);
alter table public.scoring_runs enable row level security;
revoke all on public.scoring_runs from public, anon, authenticated;
grant select on public.scoring_runs to service_role;

-- Appelée en fin de passage (npm run usage -- record). Rappeler avec la même session remplace la ligne.
create or replace function public.scoring_log_run(p_token text, p_run jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_run) is distinct from 'object' then
    raise exception 'le relevé doit être un objet JSON';
  end if;
  if pg_column_size(p_run) > 20000 then
    raise exception 'relevé trop gros';
  end if;
  insert into public.scoring_runs (session, label, started_at, finished_at, model, turns,
    input_tokens, cache_write_tokens, cache_read_tokens, output_tokens, cost_usd, steps)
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
    coalesce(p_run->'steps', '{}'::jsonb)
  )
  on conflict (session) do update set
    label = excluded.label, started_at = excluded.started_at, finished_at = excluded.finished_at,
    model = excluded.model, turns = excluded.turns, input_tokens = excluded.input_tokens,
    cache_write_tokens = excluded.cache_write_tokens, cache_read_tokens = excluded.cache_read_tokens,
    output_tokens = excluded.output_tokens, cost_usd = excluded.cost_usd, steps = excluded.steps,
    recorded_at = now();
end;
$$;
revoke execute on function public.scoring_log_run(text, jsonb) from public, authenticated;
grant execute on function public.scoring_log_run(text, jsonb) to anon;
