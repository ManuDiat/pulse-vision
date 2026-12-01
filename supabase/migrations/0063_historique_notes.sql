-- Historique des notes : chaque fois qu'une note déjà posée change (relevance, ampleur, conséquence, fit,
-- valeur de lecture, nature, thème, masquage IA), l'ancienne et la nouvelle valeur sont gardées avec un motif.
-- La première notation (ancienne note vide) n'est pas enregistrée. Aucun coût IA : un simple déclencheur.
-- Motif : le réglage de session pulse.motif s'il est posé (set_config('pulse.motif', '...', true)),
-- sinon déduit des horodatages qui changent dans la même mise à jour.
-- Pas de clé étrangère vers clusters : la purge (prune) ne doit pas être bloquée ni cascader ici.

create table if not exists score_history (
  id bigint generated always as identity primary key,
  cluster_id bigint not null,
  changed_at timestamptz not null default now(),
  motif text not null,
  old_values jsonb not null,
  new_values jsonb not null
);
create index if not exists score_history_cluster_idx on score_history (cluster_id, changed_at desc);
create index if not exists score_history_changed_idx on score_history (changed_at);

alter table score_history enable row level security;
revoke all on table score_history from anon, authenticated;
grant select, insert, delete on table score_history to service_role;

create or replace function score_history_log() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := jsonb_build_object(
    'relevance', old.relevance, 'scope', old.scope, 'consequence', old.consequence,
    'profile_fit', old.profile_fit, 'reading_value', old.reading_value, 'kind', old.kind,
    'category', old.category, 'ai_hidden', old.ai_hidden);
  v_new jsonb := jsonb_build_object(
    'relevance', new.relevance, 'scope', new.scope, 'consequence', new.consequence,
    'profile_fit', new.profile_fit, 'reading_value', new.reading_value, 'kind', new.kind,
    'category', new.category, 'ai_hidden', new.ai_hidden);
  v_motif text := nullif(current_setting('pulse.motif', true), '');
  k text;
  v_o jsonb := '{}';
  v_n jsonb := '{}';
begin
  -- seulement les champs qui avaient déjà une valeur et qui changent
  for k in select jsonb_object_keys(v_old) loop
    if v_old->k <> 'null'::jsonb and (v_old->k) is distinct from (v_new->k) then
      v_o := v_o || jsonb_build_object(k, v_old->k);
      v_n := v_n || jsonb_build_object(k, v_new->k);
    end if;
  end loop;
  if v_o = '{}'::jsonb then
    return new;
  end if;
  if v_motif is null then
    v_motif := case
      when new.scored_at is distinct from old.scored_at then 'renotation'
      when new.magnitude_at is distinct from old.magnitude_at then 'ampleur'
      when new.verdict_at is distinct from old.verdict_at then 'verdict'
      when new.ai_extra_at is distinct from old.ai_extra_at then 'annexes'
      else 'autre'
    end;
  end if;
  insert into score_history (cluster_id, motif, old_values, new_values) values (new.id, v_motif, v_o, v_n);
  return new;
end;
$$;
revoke execute on function score_history_log() from public, anon, authenticated;

drop trigger if exists clusters_score_history on clusters;
create trigger clusters_score_history
  after update of relevance, scope, consequence, profile_fit, reading_value, kind, category, ai_hidden on clusters
  for each row
  when (old.relevance is distinct from new.relevance or old.scope is distinct from new.scope
     or old.consequence is distinct from new.consequence or old.profile_fit is distinct from new.profile_fit
     or old.reading_value is distinct from new.reading_value or old.kind is distinct from new.kind
     or old.category is distinct from new.category or old.ai_hidden is distinct from new.ai_hidden)
  execute function score_history_log();
