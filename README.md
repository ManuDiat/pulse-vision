# Pulse Vision

Fil de veille personnel sur l'IA, les LLM et la robotique : collecte horaire de dizaines
de sources, regroupement des doublons, popularité et pertinence notées séparément,
résumés en français, et apprentissage des goûts via 👍 / 👎.

## Architecture

| Élément | Rôle |
|---|---|
| `scripts/collect.ts` | Collecte toutes les sources actives, dédoublonne, regroupe, calcule la popularité. Lancé toutes les heures par `.github/workflows/collect.yml`. |
| `scripts/ai/pending.ts` / `apply.ts` | Entrée et sortie de la tâche planifiée Claude qui note la pertinence et écrit les résumés FR (voir `docs/tache-notation.md`). |
| `supabase/schema.sql`, `seed.sql` | Tables, catégories et sources de départ. |
| `src/app` | Site Next.js (fil, filtres, 👍/👎, page Réglages), protégé par mot de passe. |

## Mise en route

1. **Supabase** : créer un projet gratuit, puis dans *SQL Editor* exécuter `supabase/schema.sql`, puis `supabase/seed.sql`.
2. **GitHub** : *Settings > Secrets and variables > Actions*, ajouter `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`.
   Lancer une première collecte depuis l'onglet *Actions* (« Collecte des news » > *Run workflow*).
3. **Vercel** : importer le repo, ajouter les variables de `.env.example`, déployer.

## Développement local

```bash
cp .env.example .env.local   # puis remplir
npm install
npm run dev
npx tsx --env-file=.env.local scripts/collect.ts
```
