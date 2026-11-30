-- Le nettoyage de fin de collecte (prune, 0053) efface les scoring_runs de plus de 180 jours, mais le rôle
-- service_role n'avait que SELECT sur cette table : prune échouait en entier (« permission denied for table
-- scoring_runs ») et chaque collecte finissait « partielle » depuis le 30/11. On rend le droit d'effacer.
grant delete on table scoring_runs to service_role;

-- Tables de la mémoire longue (0055) : les droits par défaut du schéma ne donnent rien à service_role, qui
-- appelle prune (collecte), l'archive (archive.ts) et les lectures du site. Les fonctions s'exécutent avec ses droits.
grant select, insert, update, delete on archive_days, archive_manifest, archive_attempts, news_memory, daily_counts_long to service_role;
-- archive_export_page lit le titre des dossiers
grant select on dossiers to service_role;
