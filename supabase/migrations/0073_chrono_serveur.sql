-- Chrono des pages, 2e passe (vitesse du site, 01/12) : temps passé côté serveur pour préparer chaque page.
-- kind « server » : mesuré par le site lui-même (src/lib/server-chrono.ts), pas par le navigateur.
-- cold : premier passage d'une instance Vercel (démarrage à froid) ; steps : durée de chaque étape, en ms.
alter table public.page_timings drop constraint if exists page_timings_kind_check;
alter table public.page_timings add constraint page_timings_kind_check check (kind in ('load', 'nav', 'server'));
alter table public.page_timings add column if not exists cold boolean;
alter table public.page_timings add column if not exists steps jsonb;
