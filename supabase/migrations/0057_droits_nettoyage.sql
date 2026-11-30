-- Le nettoyage de fin de collecte (prune, 0053) efface les scoring_runs de plus de 180 jours, mais le rôle
-- service_role n'avait que SELECT sur cette table : prune échouait en entier (« permission denied for table
-- scoring_runs ») et chaque collecte finissait « partielle » depuis le 30/11. On rend le droit d'effacer.
grant delete on table scoring_runs to service_role;
