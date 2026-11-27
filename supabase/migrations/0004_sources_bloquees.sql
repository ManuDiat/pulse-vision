-- Pulse Vision : ajustements après la collecte du 2026-11-27 (13 h 12 UTC).
-- Ces sites refusent les serveurs de GitHub Actions (HTTP 403) alors qu'ils répondent depuis un PC.

-- Zvi publie aussi ses articles sur WordPress, qui ne bloque pas
update sources set url = 'https://thezvi.wordpress.com/feed/', etag = null, last_modified = null
  where name = 'Zvi (Don''t Worry About the Vase)';

-- Pas d'autre adresse connue pour l'instant : en pause (à rallumer depuis Réglages si ça change)
update sources set active = false
  where name in ('Gary Marcus', 'ChinAI', 'EU AI Act Newsletter', 'The Guardian Technology', 'L''Usine Digitale');
