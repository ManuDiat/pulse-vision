-- Pulse Vision : usage des pages du site (2026-12-16, validé par Emmanuel).
-- Chaque page (Briefing, Fil, Réglages, vues…) : nombre de visites, temps actif passé dessus et profondeur
-- de défilement. Sert plus tard à proposer des réglages d'après l'usage réel. Aucune IA.
-- Une ligne par page, précision et jour (Dubaï) : quelques dizaines de lignes par jour, la base ne grossit
-- presque pas (environ 1 à 2 Mo par an), donc pas de purge.
-- Écrit et lu par le site avec la clé service_role uniquement : aucun droit pour anon ni authenticated.

create table if not exists public.page_usage (
  page text not null check (page ~ '^[a-z0-9/_-]{1,60}$'),
  -- Précision : vue ouverte (/vues?v=…), sujet ou thème du Fil, onglet des Réglages… ; '' si aucune
  detail text not null default '' check (detail ~ '^[a-z0-9:_-]{0,60}$'),
  day date not null default (now() at time zone 'Asia/Dubai')::date,
  visits int not null default 0,
  -- Secondes où la page était à l'écran, onglet visible et Emmanuel actif dans la dernière minute
  seconds int not null default 0,
  -- Somme, sur les visites, du point le plus bas atteint (en % de la page) : moyenne = scroll_sum / visits
  scroll_sum int not null default 0,
  -- Visites descendues au moins aux trois quarts de la page
  deep_visits int not null default 0,
  last_at timestamptz not null default now(),
  primary key (page, detail, day)
);
alter table public.page_usage enable row level security;
revoke all on public.page_usage from public, anon, authenticated;
grant select, insert, update on public.page_usage to service_role;

-- Ajoute un envoi du navigateur au jour donné (Dubaï, vérifié par le site : aujourd'hui ou hier).
-- Le navigateur envoie la visite une seule fois par jour (p_visit), puis seulement ce qui a changé depuis
-- le dernier envoi : secondes en plus, pourcentage de défilement en plus.
-- Bornes : 30 minutes et 100 % par envoi, pour qu'un onglet oublié ou un envoi faussé ne pèse pas trop.
-- p_view_time : la page est une vue (/vues?v=…) ; son temps s'ajoute aussi à view_usage (lu dans Réglages),
-- dans la même transaction (relecture Codex : jamais l'un sans l'autre). Comme view_usage_time (0044),
-- aucune ouverture comptée et last_at inchangé.
create or replace function public.page_usage_add(
  p_page text, p_detail text, p_day date, p_visit boolean, p_seconds int, p_scroll int, p_deep boolean, p_view_time boolean
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.page_usage (page, detail, day, visits, seconds, scroll_sum, deep_visits)
  values (
    p_page, coalesce(p_detail, ''), p_day,
    case when p_visit then 1 else 0 end,
    least(greatest(p_seconds, 0), 1800),
    least(greatest(p_scroll, 0), 100),
    case when p_deep then 1 else 0 end
  )
  on conflict (page, detail, day) do update set
    visits = public.page_usage.visits + excluded.visits,
    seconds = public.page_usage.seconds + excluded.seconds,
    scroll_sum = public.page_usage.scroll_sum + excluded.scroll_sum,
    deep_visits = public.page_usage.deep_visits + excluded.deep_visits,
    last_at = now();
  insert into public.view_usage (view, day, opens, seconds)
  select p_detail, p_day, 0, least(greatest(p_seconds, 0), 1800)
  where p_view_time and p_page = 'vues' and p_seconds > 0
  on conflict (view, day) do update
    set seconds = public.view_usage.seconds + excluded.seconds;
$$;
revoke execute on function public.page_usage_add(text, text, date, boolean, int, int, boolean, boolean) from public, anon, authenticated;
grant execute on function public.page_usage_add(text, text, date, boolean, int, int, boolean, boolean) to service_role;

-- Taille de la table, index compris, pour surveiller la base (lue au point hebdo)
create or replace function public.page_usage_size()
returns table (bytes bigint, rows bigint, pairs bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_total_relation_size('public.page_usage'), count(*), count(distinct (page, detail)) from public.page_usage;
$$;
revoke execute on function public.page_usage_size() from public, anon, authenticated;
grant execute on function public.page_usage_size() to service_role;

-- Totaux par page sur 7 et 30 jours (jours de Dubaï, aujourd'hui compris), calculés en base
create or replace view public.page_usage_totals
with (security_invoker = true) as
  select
    page,
    detail,
    coalesce(sum(visits) filter (where day > (now() at time zone 'Asia/Dubai')::date - 7), 0)::int as visits7,
    coalesce(sum(seconds) filter (where day > (now() at time zone 'Asia/Dubai')::date - 7), 0)::int as seconds7,
    coalesce(sum(visits) filter (where day > (now() at time zone 'Asia/Dubai')::date - 30), 0)::int as visits30,
    coalesce(sum(seconds) filter (where day > (now() at time zone 'Asia/Dubai')::date - 30), 0)::int as seconds30,
    (count(*) filter (where visits > 0 and day > (now() at time zone 'Asia/Dubai')::date - 30))::int as days30,
    round(sum(scroll_sum) filter (where day > (now() at time zone 'Asia/Dubai')::date - 30)::numeric
      / nullif(sum(visits) filter (where day > (now() at time zone 'Asia/Dubai')::date - 30), 0))::int as scroll30,
    coalesce(sum(deep_visits) filter (where day > (now() at time zone 'Asia/Dubai')::date - 30), 0)::int as deep30,
    max(last_at) as last_at
  from public.page_usage
  group by page, detail;
revoke all on public.page_usage_totals from public, anon, authenticated;
grant select on public.page_usage_totals to service_role;
