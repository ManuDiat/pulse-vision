-- Pulse Vision : notes et temps passé sur les vues (2026-11-29, validé par Emmanuel).
-- 1. En haut de chaque vue : « Utile », « Bof » ou « À retirer », plus une note libre facultative.
--    Chaque avis est une nouvelle ligne : le dernier fait foi, les précédents restent en historique.
-- 2. view_usage (0032) compte déjà les ouvertures et la dernière visite ; on y ajoute le temps passé
--    (secondes où la vue était à l'écran, onglet visible et Emmanuel actif).
-- Écrit et lu par le site avec la clé service_role uniquement : aucun droit pour anon ni authenticated
-- (la clé anon est publique, utilisée par la notation avec SCORER_TOKEN, et n'a rien à faire ici).

create table if not exists public.view_ratings (
  id bigint generated always as identity primary key,
  view text not null check (view ~ '^[a-z0-9-]{1,40}$'),
  rating text not null check (rating in ('utile', 'bof', 'retirer')),
  note text check (note is null or char_length(note) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists view_ratings_view_at on public.view_ratings (view, created_at desc, id desc);
alter table public.view_ratings enable row level security;
revoke all on public.view_ratings from public, anon, authenticated;
-- Leçon de 0037 : une table fermée doit être rendue au rôle du site dans la même migration
grant select, insert on public.view_ratings to service_role;
revoke all on sequence public.view_ratings_id_seq from public, anon, authenticated;
grant usage, select on sequence public.view_ratings_id_seq to service_role;

-- Dernier avis de chaque vue (le plus récent fait foi)
create or replace view public.view_ratings_current
with (security_invoker = true) as
  select distinct on (view) view, rating, note, created_at
  from public.view_ratings
  order by view, created_at desc, id desc;
revoke all on public.view_ratings_current from public, anon, authenticated;
grant select on public.view_ratings_current to service_role;

alter table public.view_usage add column if not exists seconds int not null default 0;

-- Ajoute du temps passé au jour en cours (Dubaï), sans compter d'ouverture ni toucher à last_at
-- (réservé aux ouvertures : il sert au tri « Vues récemment », relecture Codex).
-- Un envoi est plafonné à 30 minutes pour qu'un onglet oublié ne fausse pas tout.
create or replace function public.view_usage_time(p_view text, p_seconds int)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.view_usage (view, opens, seconds)
  values (p_view, 0, least(greatest(p_seconds, 0), 1800))
  on conflict (view, day) do update
    set seconds = public.view_usage.seconds + least(greatest(p_seconds, 0), 1800);
$$;
revoke execute on function public.view_usage_time(text, int) from public, anon, authenticated;
grant execute on function public.view_usage_time(text, int) to service_role;

-- Totaux par vue, calculés en base : lire view_usage ligne à ligne dépasserait vite la limite
-- de 1 000 lignes par requête de l'API (environ 285 vues x chaque jour).
-- Ouvertures : depuis le début et sur 30 jours (jours de Dubaï, aujourd'hui compris) ;
-- dernière visite : dernière ouverture ; temps passé : depuis le début.
create or replace view public.view_usage_totals
with (security_invoker = true) as
  select
    view,
    coalesce(sum(opens), 0)::int as opens,
    coalesce(sum(opens) filter (where day > (now() at time zone 'Asia/Dubai')::date - 30), 0)::int as opens30,
    (count(*) filter (where opens > 0 and day > (now() at time zone 'Asia/Dubai')::date - 30))::int as days30,
    coalesce(sum(seconds), 0)::int as seconds,
    max(last_at) filter (where opens > 0) as last_open_at
  from public.view_usage
  group by view;
revoke all on public.view_usage_totals from public, anon, authenticated;
grant select on public.view_usage_totals to service_role;
