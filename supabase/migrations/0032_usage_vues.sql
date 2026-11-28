-- Pulse Vision : usage des vues (2026-11-28).
-- Emmanuel veut toutes les vues proposées, puis supprimer celles qui ne servent pas.
-- Chaque ouverture d'une vue est comptée ici (une ligne par jour et par vue), lue dans Réglages.
-- Écrit et lu par le site avec la clé service_role uniquement.

create table if not exists view_usage (
  view text not null check (view ~ '^[a-z0-9-]{1,40}$'),
  day date not null default (now() at time zone 'Asia/Dubai')::date,
  opens int not null default 0,
  last_at timestamptz not null default now(),
  primary key (view, day)
);
alter table view_usage enable row level security;
revoke all on view_usage from public, anon, authenticated;

create or replace function view_usage_hit(p_view text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into view_usage (view, opens) values (p_view, 1)
  on conflict (view, day) do update set opens = view_usage.opens + 1, last_at = now();
$$;
revoke execute on function view_usage_hit(text) from public, anon, authenticated;
grant execute on function view_usage_hit(text) to service_role;
