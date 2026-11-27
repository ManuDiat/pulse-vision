-- Pulse Vision : le bilan du lundi utilise aussi le jeton de notation (choix d'Emmanuel, 2026-11-27).
-- Plus aucun jeton à créer : la tâche du lundi utilise SCORER_TOKEN, déjà présent dans l'environnement.
-- Un jeton dédié (empreinte « weekly_token_sha256 », script supabase/weekly-token.sql) reste accepté
-- s'il est configuré un jour.
create or replace function _check_weekly(p_token text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  if p_token is null or length(p_token) < 24 then
    raise exception 'jeton du bilan invalide' using errcode = '28000';
  end if;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not exists (
    select 1 from app_config
    where key in ('scorer_token_sha256', 'weekly_token_sha256') and value = v_hash
  ) then
    raise exception 'jeton du bilan invalide' using errcode = '28000';
  end if;
end;
$$;

-- L'empreinte provisoire posée par 0014 ne correspond à aucun jeton existant : on la retire.
delete from app_config
where key = 'weekly_token_sha256' and value = 'a4bb2c142f8a12b1057e4afb2c80e9d2e173a1774e9bbc30bb1579388e3b66f5';

revoke execute on function _check_weekly(text) from public, anon, authenticated;
