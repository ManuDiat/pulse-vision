-- Pulse Vision : usage des vues (2026-11-28).
-- Emmanuel veut toutes les vues proposées, puis supprimer celles qui ne servent pas.
-- Chaque ouverture d'une vue est comptée ici (une ligne par jour et par vue), lue dans Réglages.
-- Écrit et lu par le site avec la clé service_role uniquement.

create table if not exists public.view_usage (
  view text not null check (view ~ '^[a-z0-9-]{1,40}$'),
  day date not null default (now() at time zone 'Asia/Dubai')::date,
  opens int not null default 0,
  last_at timestamptz not null default now(),
  primary key (view, day)
);
alter table public.view_usage enable row level security;
revoke all on public.view_usage from public, anon, authenticated;

-- Le site appelle cette fonction avec service_role, qui a déjà les droits sur la table :
-- pas besoin de SECURITY DEFINER. Noms qualifiés et search_path vide (revue Codex).
grant select, insert, update on public.view_usage to service_role;

create or replace function public.view_usage_hit(p_view text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.view_usage (view, opens) values (p_view, 1)
  on conflict (view, day) do update set opens = public.view_usage.opens + 1, last_at = now();
$$;
revoke execute on function public.view_usage_hit(text) from public, anon, authenticated;
grant execute on function public.view_usage_hit(text) to service_role;
