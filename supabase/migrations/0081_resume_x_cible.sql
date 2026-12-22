-- Rattachement X et regroupement : le résumé X (nombre de posts, vues, « posts seuls ») n'est recalculé que pour les news
-- touchées par les fusions du lot. Avant, refresh_x_stats(5) relisait toutes les news de 5 jours (~5 900) après chaque
-- lot : 2 ou 3 lots de rattachements par tri dépassaient les 3 s de la clé publique et étaient perdus, puis refaits.
-- La collecte X continue d'appeler refresh_x_stats pour l'ensemble, chaque heure.

-- Même calcul que refresh_x_stats (0023), limité à une liste de news. Une news absente (fusionnée) est ignorée.
create or replace function _refresh_x_stats_of(p_ids bigint[])
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n int;
begin
  with agg as (
    select a.cluster_id as id,
           count(distinct xp.tweet_id)::int as posts,
           coalesce(sum(xp.views), 0)::bigint as views,
           count(*) filter (where s.kind <> 'x') as other_mentions,
           count(*) filter (where s.kind = 'x') as x_mentions
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    left join x_posts xp on xp.article_id = a.id and s.kind = 'x'
    where a.cluster_id = any (p_ids)
    group by a.cluster_id
  )
  update clusters c
     set x_count = agg.posts,
         x_views = agg.views,
         x_only  = agg.x_mentions > 0 and agg.other_mentions = 0
    from agg
   where c.id = agg.id
     and (c.x_count, c.x_views, c.x_only) is distinct from (agg.posts, agg.views, agg.x_mentions > 0 and agg.other_mentions = 0);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function _refresh_x_stats_of(bigint[]) from public, anon, authenticated, service_role;

-- Seuls changements des deux fonctions : v_touched (news de chaque fusion réussie) et le recalcul limité à cette liste.
create or replace function xlink_apply(p_token text, p_pairs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text;
  v_src bigint;
  v_dst bigint;
  v_cands bigint[];
  v_as_of timestamptz;
  v_merged int := 0;
  v_touched bigint[] := '{}';
  v_none int := 0;
  v_refused jsonb := '[]'::jsonb;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_pairs) <> 'object' then
    raise exception 'les décisions doivent être un objet JSON';
  end if;
  for v_key in select jsonb_object_keys(p_pairs) loop
    begin
      -- 3 s au plus pour chaque verrou de ligne (post, news, fusion) : sinon le post reste à part
      set local lock_timeout = '3s';
      if v_key !~ '^[0-9]{1,18}$' then raise exception 'id invalide'; end if;
      v_src := v_key::bigint;
      v_dst := null;
      if jsonb_typeof(p_pairs->v_key) = 'number' then
        v_dst := (p_pairs->>v_key)::bigint;
      elsif jsonb_typeof(p_pairs->v_key) <> 'null' then
        raise exception 'décision invalide';
      end if;
      select x_link_candidates, x_link_as_of into v_cands, v_as_of from clusters where id = v_src and x_only for update;
      if not found then raise exception 'post absent ou déjà rattaché'; end if;
      update clusters set x_link_checked_at = coalesce(v_as_of, now()), x_link_candidates = '{}' where id = v_src;
      if v_dst is null then
        v_none := v_none + 1;
      elsif not (v_dst = any(v_cands)) then
        raise exception 'news non proposée';
      else
        if _merge_cluster(v_src, v_dst) then
          v_merged := v_merged + 1;
          v_touched := v_touched || array[v_src, v_dst];
        else
          raise exception 'fusion refusée';
        end if;
      end if;
    exception when others then
      v_refused := v_refused || jsonb_build_array(jsonb_build_object('post', v_key, 'news', v_dst, 'raison', sqlerrm));
    end;
  end loop;
  set local lock_timeout = 0;
  if v_merged > 0 then
    perform _refresh_x_stats_of(v_touched);
  end if;
  insert into runs (kind, status, finished_at, summary)
  values ('xlink', 'ok', now(), jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused));
  return jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused);
end;
$$;
revoke execute on function xlink_apply(text, jsonb) from public, authenticated;
grant execute on function xlink_apply(text, jsonb) to anon;

create or replace function regroup_apply(p_token text, p_pairs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text;
  v_id bigint;
  v_other bigint;
  v_cands bigint[];
  v_as_of timestamptz;
  a clusters%rowtype;
  b clusters%rowtype;
  v_keep_a boolean;
  v_merged int := 0;
  v_touched bigint[] := '{}';
  v_none int := 0;
  v_refused jsonb := '[]'::jsonb;
begin
  perform _check_scorer(p_token);
  if jsonb_typeof(p_pairs) <> 'object' then
    raise exception 'les décisions doivent être un objet JSON';
  end if;
  for v_key in select jsonb_object_keys(p_pairs) loop
    begin
      set local lock_timeout = '3s';
      v_other := null;
      if v_key !~ '^[0-9]{1,18}$' then raise exception 'id invalide'; end if;
      v_id := v_key::bigint;
      if jsonb_typeof(p_pairs->v_key) = 'number' then
        v_other := (p_pairs->>v_key)::bigint;
      elsif jsonb_typeof(p_pairs->v_key) <> 'null' then
        raise exception 'décision invalide';
      end if;
      select regroup_candidates, regroup_as_of into v_cands, v_as_of from clusters where id = v_id and not x_only for update;
      if not found then raise exception 'news absente ou déjà regroupée'; end if;
      update clusters set regroup_checked_at = coalesce(v_as_of, now()), regroup_candidates = '{}' where id = v_id;
      -- Bloc à part : la news reste marquée examinée même si la fusion est refusée (pas reproposée chaque heure)
      begin
        if v_other is null then
          v_none := v_none + 1;
        elsif not (v_other = any(v_cands)) then
          raise exception 'news non proposée';
        else
          select * into a from clusters where id = v_id;
          select * into b from clusters where id = v_other;
          if b.id is null then raise exception 'doublon déjà regroupé'; end if;
          v_keep_a := case
            when (a.verdict is not null) <> (b.verdict is not null) then a.verdict is not null
            when exists (select 1 from topic_milestones where source_cluster_key = a.id::text)
              <> exists (select 1 from topic_milestones where source_cluster_key = b.id::text)
              then exists (select 1 from topic_milestones where source_cluster_key = a.id::text)
            when a.source_count <> b.source_count then a.source_count > b.source_count
            else a.first_at <= b.first_at
          end;
          if (v_keep_a and _merge_cluster(b.id, a.id)) or (not v_keep_a and _merge_cluster(a.id, b.id)) then
            v_merged := v_merged + 1;
            v_touched := v_touched || array[v_id, v_other];
          else
            raise exception 'fusion refusée';
          end if;
        end if;
      exception when others then
        v_refused := v_refused || jsonb_build_array(jsonb_build_object('news', v_key, 'dst', v_other, 'raison', sqlerrm));
      end;
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_refused := v_refused || jsonb_build_array(jsonb_build_object('news', v_key, 'dst', v_other, 'raison', sqlerrm));
    end;
  end loop;
  set local lock_timeout = 0;
  if v_merged > 0 then
    perform _refresh_x_stats_of(v_touched);
  end if;
  insert into runs (kind, status, finished_at, summary)
  values ('regroup', 'ok', now(), jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused));
  return jsonb_build_object('merged', v_merged, 'none', v_none, 'refused', v_refused);
end;
$$;
revoke execute on function regroup_apply(text, jsonb) from public, authenticated;
grant execute on function regroup_apply(text, jsonb) to anon;
