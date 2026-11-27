# Tâche planifiée : notation et résumés en français

Cette tâche tourne toutes les 3 heures dans le projet Claude « Meta Web News ».
Elle a besoin des variables `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`.

## Étapes

1. `npm ci` (si besoin), puis `npx tsx scripts/ai/pending.ts ai-pending.json 80`
2. Lire `ai-pending.json`. Pour **chaque** élément de `items`, produire :
   - `id` : l'id de l'élément, inchangé ;
   - `category` : un `slug` de `categories` (ou `null` si rien ne colle) ;
   - `relevance` : 0 à 100, **pertinence pour Emmanuel**, pas popularité (voir barème) ;
   - `title_fr` : titre clair en français, 120 caractères max, sans putaclic ;
   - `summary_fr` : 2 à 3 phrases en français, factuelles : ce qui s'est passé, pourquoi ça compte ;
   - `reason` : une phrase expliquant la note de pertinence.
3. Écrire le tableau JSON dans `ai-results.json`, puis `npx tsx scripts/ai/apply.ts ai-results.json`.
4. S'il reste des news non notées, recommencer à l'étape 1 (au plus 3 tours).

## Barème de pertinence

- S'appuyer d'abord sur `taste_examples` : rapprocher chaque news de ce qu'Emmanuel
  a trouvé intéressant ou non. Ces exemples priment sur le barème ci-dessous.
- 80-100 : annonce majeure (nouveau modèle de premier plan, avancée de recherche
  marquante, décision réglementaire importante, robotique qui change la donne).
- 50-79 : utile à suivre (sortie d'outil notable, papier solide, levée importante).
- 20-49 : secondaire (mise à jour mineure, opinion, tutoriel, rumeur).
- 0-19 : hors sujet, promotionnel, doublon, ou sans rapport avec l'IA.
- Une news peut être populaire et peu pertinente (polémique, mème) : la popularité
  ne doit pas faire monter la note.
- Tenir compte de `reliability` (1 à 5) : une info venant seulement de sources peu
  fiables est notée plus bas et le résumé le signale (« selon … », « non confirmé »).

## Exemple de résultat

```json
[
  {
    "id": 123,
    "category": "llm",
    "relevance": 85,
    "title_fr": "Anthropic publie un nouveau modèle Claude",
    "summary_fr": "Anthropic a lancé … Le modèle progresse surtout en … Il est disponible dès aujourd'hui via …",
    "reason": "Sortie d'un modèle de premier plan, sujet qu'Emmanuel suit de près."
  }
]
```
