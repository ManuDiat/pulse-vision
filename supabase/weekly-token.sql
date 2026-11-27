-- Crée (ou remplace) le jeton de la tâche du bilan de la semaine (distinct du jeton de notation).
-- 1. Invente une longue chaîne aléatoire (au moins 32 caractères, lettres et chiffres).
-- 2. Remplace COLLE_TON_JETON_ICI par cette chaîne, puis exécute ce script dans Supabase > SQL Editor.
-- 3. Mets la même chaîne dans la variable WEEKLY_TOKEN de l'environnement cloud (à côté de SCORER_TOKEN).
insert into app_config (key, value)
values ('weekly_token_sha256', encode(extensions.digest('COLLE_TON_JETON_ICI', 'sha256'), 'hex'))
on conflict (key) do update set value = excluded.value;
