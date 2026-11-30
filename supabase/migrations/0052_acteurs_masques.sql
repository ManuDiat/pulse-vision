-- Pulse Vision : acteurs repérés automatiquement que Emmanuel masque (2026-11-30, validé par Emmanuel).
-- La liste des acteurs (OpenAI, Nvidia, UE…) vit dans le code (src/lib/actors.ts) ; cette table ne garde que
-- ceux qu'il a masqués dans Réglages > Sujets. Un acteur masqué disparaît des filtres et de toutes les vues.
-- Lu et écrit par le site avec la clé service_role uniquement.

create table if not exists public.actor_prefs (
  slug text primary key check (slug ~ '^[a-z0-9-]{1,40}$'),
  hidden_at timestamptz not null default now()
);
alter table public.actor_prefs enable row level security;
revoke all on public.actor_prefs from public, anon, authenticated;
-- Leçon de 0037 : une table fermée doit être rendue au rôle du site dans la même migration
grant select, insert, update, delete on public.actor_prefs to service_role;
