# Pulse Vision

Fil de veille personnel sur l'IA, les LLM et la robotique : collecte horaire de dizaines
de sources, regroupement des doublons, popularité et pertinence notées séparément,
résumés en français, et apprentissage des goûts via 👍 / 👎.

## Architecture

| Élément | Rôle |
|---|---|
| `collector/collect.ts` | Lit toutes les sources actives, dédoublonne, regroupe, calcule la popularité. Lancé toutes les heures par `.github/workflows/collect.yml`. |
| `collector/ai/pending.ts`, `apply.ts` | Entrée et sortie de la tâche planifiée Claude qui note la pertinence et écrit les résumés FR (voir `docs/tache-notation.md`). Accès limité, sans clé secrète. |
| `supabase/migrations/` | Tables, fonctions SQL (ingestion atomique, popularité, nettoyage, notation), catégories et sources. Appliquées automatiquement par `.github/workflows/migrate.yml` à chaque push. |
| `src/app` | Site Next.js (fil, filtres, 👍/👎, page Réglages), protégé par mot de passe. |

Modèle de données : une **news** (`clusters`) regroupe des **articles** (une URL unique chacun),
et chaque article a une **mention** par source qui l'a publié, avec ses votes et commentaires.
La popularité vaut `10 × nombre de sources + 12 × Σ(log10(1+votes) + 0,6 × log10(1+commentaires))`,
plafonnée à 100.

## Mise en route

1. **Supabase** : ajouter le secret GitHub `SUPABASE_DB_URL` (Supabase > Connect > Session pooler, avec le mot de passe de la base) ;
   les migrations s'appliquent toutes seules. Puis lancer `supabase/scorer-token.sql` à la main (après y avoir mis un jeton).
   Pour changer la base : ajouter un fichier `supabase/migrations/NNNN_nom.sql`, jamais modifier un fichier déjà appliqué.
2. **GitHub** : *Settings > Secrets and variables > Actions*, ajouter `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`. Lancer une première
   collecte depuis l'onglet *Actions* (« Collecte des news » > *Run workflow*).
3. **Vercel** : importer le repo, ajouter `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   `SITE_PASSWORD`, `AUTH_SECRET`, déployer.

## Quotas gratuits à surveiller

- **GitHub Actions** (repo privé : 2 000 min/mois) : chaque passage est arrondi à la minute
  supérieure, donc 24 × 30 = 720 min/mois si la collecte dure moins d'une minute. À vérifier dans
  *Settings > Billing*. Si ça déborde, espacer le cron (`7 */2 * * *`).
- **Supabase** (500 Mo) : les news de plus de 90 jours sont supprimées, sauf celles notées 👍.
  Taille visible dans *Database > Usage*.
- Le site affiche un bandeau si la dernière collecte a plus de 3 h, ou si des sources sont en erreur.

## Développement local

```bash
cp .env.example .env.local   # puis remplir
npm install && npm run dev
cd collector && npm install && npx tsx --env-file=../.env.local collect.ts
```
