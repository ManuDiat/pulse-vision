-- 0037 retirait les droits par défaut sans les rendre au rôle de la collecte et du site :
-- la photo du classement et le nettoyage échouaient (« permission denied »). Appliqué à la main le 29/11, rejoué ici.
grant select, insert, update, delete on public.publishers, public.source_days, public.rank_snapshots, public.cluster_first_rank, public.revisions, public.x_post_snapshots, public.x_thread_parts to service_role;
grant usage, select on sequence public.revisions_id_seq to service_role;
