-- Crée (ou remplace) le jeton de la tâche de notation.
-- 1. Remplace COLLE_TON_JETON_ICI par une longue chaîne aléatoire (au moins 24 caractères).
-- 2. Exécute ce script dans Supabase > SQL Editor.
-- 3. Mets la même chaîne dans la variable SCORER_TOKEN de la tâche planifiée.
insert into app_config (key, value)
values ('scorer_token_sha256', encode(extensions.digest('COLLE_TON_JETON_ICI', 'sha256'), 'hex'))
on conflict (key) do update set value = excluded.value;
