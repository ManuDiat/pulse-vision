-- Titre des news : jamais un post X quand la news a des articles de presse.
-- Cause (vu le 2026-11-28, OpenAI contre Apple) : pendant la notation, une news de presse pouvait être
-- rattachée à un post X seul déjà noté ; la news gardée était alors le post X, avec son texte brut pour titre.
-- 1. _merge_cluster inverse le sens quand la news d'arrivée n'est faite que de posts X et que l'autre a
--    des articles de presse : c'est la news de presse qui est gardée (titre, note, résumé), le post la rejoint.
-- 2. La collecte peut aussi rattacher un article de presse à un post X seul (titres proches) : dès qu'une
--    news faite d'un post X reçoit un article de presse, elle prend le titre de la presse, et si elle avait
--    été notée en traitement léger (sans résumé), elle repasse à la notation pour avoir un vrai résumé.
-- 3. Les news déjà touchées reprennent le titre de leur article de presse le plus fiable.

create or replace function _is_x_only(p_cluster bigint)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from articles a join mentions m on m.article_id = a.id join sources s on s.id = m.source_id
                 where a.cluster_id = p_cluster and s.kind = 'x')
     and not exists (select 1 from articles a join mentions m on m.article_id = a.id join sources s on s.id = m.source_id
                     where a.cluster_id = p_cluster and s.kind <> 'x');
$$;
revoke execute on function _is_x_only(bigint) from public, anon, authenticated;

create or replace function _merge_cluster(p_src bigint, p_dst bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  s clusters%rowtype;
  d clusters%rowtype;
  v_tmp bigint;
begin
  if p_src = p_dst then return false; end if;
  -- Toujours dans le même ordre, pour éviter deux fusions croisées bloquées l'une par l'autre
  perform 1 from clusters where id in (p_src, p_dst) order by id for update;
  -- Un post X seul ne garde jamais la place d'une news de presse : on inverse le sens
  if _is_x_only(p_dst) and not _is_x_only(p_src) then
    v_tmp := p_src; p_src := p_dst; p_dst := v_tmp;
  end if;
  select * into s from clusters where id = p_src;
  select * into d from clusters where id = p_dst;
  if s.id is null or d.id is null then return false; end if;
  if s.verdict is not null then return false; end if;
  -- La news d'arrivée doit être notée : sinon on perdrait la seule notation disponible
  if d.scored_at is null then return false; end if;
  if abs(extract(epoch from (s.first_at - d.first_at))) > 5 * 86400 then return false; end if;
  if exists (select 1 from topic_milestones where source_cluster_key = p_src::text) then return false; end if;

  update articles set cluster_id = p_dst where cluster_id = p_src;
  insert into cluster_topics (cluster_id, topic_id)
    select p_dst, topic_id from cluster_topics where cluster_id = p_src
    on conflict do nothing;
  delete from clusters where id = p_src;
  perform refresh_clusters(array[p_dst]);
  -- La news d'arrivée garde sa note, et gagne les sources de l'autre
  return true;
end;
$$;
revoke execute on function _merge_cluster(bigint, bigint) from public, anon, authenticated;

-- Titre de presse pour une news dont le titre est encore celui d'un post X (« @compte : … »)
create or replace function _press_title(p_cluster bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
begin
  if not exists (select 1 from clusters where id = p_cluster and title ~ '^@\w+\s*:') then return; end if;
  select a.title into v_title
  from articles a join mentions m on m.article_id = a.id join sources s on s.id = m.source_id
  where a.cluster_id = p_cluster and s.kind <> 'x' and coalesce(trim(a.title), '') <> ''
  order by s.reliability desc, a.id
  limit 1;
  if v_title is null then return; end if;
  -- Noté comme un post X (sans résumé) et encore récent : à renoter comme une vraie news,
  -- en gardant l'avis d'Emmanuel (la notation ne reprend que les news des 72 dernières heures)
  update clusters set
    title = v_title,
    scored_at = case when v_rescore then null else scored_at end,
    score_attempts = case when v_rescore then 0 else score_attempts end,
    score_batch = case when v_rescore then null else score_batch end,
    score_reserved_at = case when v_rescore then null else score_reserved_at end
  from (select summary_fr is null and scored_at is not null and latest_at > now() - interval '48 hours' as v_rescore
        from clusters where id = p_cluster) r
  where id = p_cluster;
end;
$$;
revoke execute on function _press_title(bigint) from public, anon, authenticated;

create or replace function _press_title_on_mention()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from sources where id = new.source_id and kind <> 'x') then
    perform _press_title((select cluster_id from articles where id = new.article_id));
  end if;
  return null;
end;
$$;
drop trigger if exists mentions_press_title on mentions;
create trigger mentions_press_title after insert on mentions
  for each row execute function _press_title_on_mention();

create or replace function _press_title_on_move()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.cluster_id is distinct from old.cluster_id then
    perform _press_title(new.cluster_id);
  end if;
  return null;
end;
$$;
drop trigger if exists articles_press_title on articles;
create trigger articles_press_title after update of cluster_id on articles
  for each row execute function _press_title_on_move();

-- News déjà touchées : titre de post X alors qu'elles ont des articles de presse (même règle)
select _press_title(c.id) from clusters c
where c.title ~ '^@\w+\s*:'
  and exists (select 1 from articles a join mentions m on m.article_id = a.id join sources s on s.id = m.source_id
              where a.cluster_id = c.id and s.kind <> 'x');
