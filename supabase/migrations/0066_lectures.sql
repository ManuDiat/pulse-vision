-- Carte adaptative du labo, encart Mémoire (choix d'Emmanuel le 1/12/2026) : ce que la carte montrait quand
-- Emmanuel l'a ouverte au cran Contexte ou Lecture. Une ligne par news (la dernière lecture), sans IA.
-- Sert à dire « ce qui a changé depuis ta lecture » : phrases ajoutées au résumé, nouveaux médias, version longue.
create table if not exists public.cluster_reads (
  cluster_id bigint primary key references public.clusters(id) on delete cascade,
  read_at timestamptz not null default now(),
  lang text not null check (lang in ('vo', 'fr')),
  summary text,
  why text,
  long_hash text,
  sources text[] not null default '{}',
  popularity smallint not null default 0
);

alter table public.cluster_reads enable row level security;
revoke all on public.cluster_reads from anon, authenticated;
grant select, insert, update, delete on public.cluster_reads to service_role;
