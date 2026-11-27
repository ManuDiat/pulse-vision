-- Pulse Vision : schéma de la base (à coller dans Supabase > SQL Editor)

create table if not exists categories (
  id serial primary key,
  slug text not null unique,
  name text not null,
  description text,
  position int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists sources (
  id serial primary key,
  name text not null,
  -- rss | arxiv | hn | reddit | github | hf_models | hf_papers
  kind text not null check (kind in ('rss','arxiv','hn','reddit','github','hf_models','hf_papers')),
  url text not null,
  config jsonb not null default '{}'::jsonb,
  reliability smallint not null default 3 check (reliability between 1 and 5),
  default_category text references categories(slug) on update cascade on delete set null,
  -- true = source généraliste : on ne garde que les items qui parlent d'IA
  needs_ai_filter boolean not null default false,
  active boolean not null default true,
  last_fetched_at timestamptz,
  last_item_count int,
  last_error text,
  created_at timestamptz not null default now(),
  unique (kind, url)
);

-- Un « cluster » = une news, regroupant tous les articles qui en parlent.
create table if not exists clusters (
  id bigserial primary key,
  title text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  published_at timestamptz,
  source_count int not null default 1,
  popularity smallint not null default 0,      -- 0..100, calculé par le collecteur
  -- Champs remplis par la tâche de notation IA
  category text references categories(slug) on update cascade on delete set null,
  relevance smallint check (relevance between 0 and 100),
  title_fr text,
  summary_fr text,
  ai_reason text,
  scored_at timestamptz
);
create index if not exists clusters_last_seen_idx on clusters (last_seen_at desc);
create index if not exists clusters_unscored_idx on clusters (first_seen_at) where scored_at is null;

create table if not exists articles (
  id bigserial primary key,
  source_id int not null references sources(id) on delete cascade,
  cluster_id bigint not null references clusters(id) on delete cascade,
  url text not null,
  url_norm text not null unique,
  title text not null,
  title_norm text not null,
  excerpt text,
  author text,
  discussion_url text,
  points int not null default 0,
  comments int not null default 0,
  published_at timestamptz,
  fetched_at timestamptz not null default now()
);
create index if not exists articles_cluster_idx on articles (cluster_id);
create index if not exists articles_fetched_idx on articles (fetched_at desc);

create table if not exists feedback (
  cluster_id bigint primary key references clusters(id) on delete cascade,
  verdict smallint not null check (verdict in (-1, 1)),  -- 1 = intéressant, -1 = pas intéressant
  created_at timestamptz not null default now()
);

create table if not exists runs (
  id bigserial primary key,
  kind text not null,               -- collect | score
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb
);

-- Tout passe par la clé « service_role » côté serveur : on active RLS sans
-- aucune politique, ce qui bloque totalement la clé publique « anon ».
alter table categories enable row level security;
alter table sources enable row level security;
alter table clusters enable row level security;
alter table articles enable row level security;
alter table feedback enable row level security;
alter table runs enable row level security;
