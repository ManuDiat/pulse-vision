#!/usr/bin/env bash
# Applique dans l'ordre les fichiers de supabase/migrations/ pas encore appliqués.
# Chaque fichier passe dans une transaction ; l'historique est dans la table schema_migrations.
# Usage : SUPABASE_DB_URL=postgresql://... bash supabase/migrate.sh
set -euo pipefail
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL manquant}"
cd "$(dirname "$0")/migrations"
PSQL=(psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -X -q -t -A)

exists=$("${PSQL[@]}" -c "select to_regclass('public.schema_migrations') is not null")
if [ "$exists" != "t" ]; then
  "${PSQL[@]}" -c "create table schema_migrations (filename text primary key, applied_at timestamptz not null default now());
                   alter table schema_migrations enable row level security;"
  # Ces fichiers ont été lancés à la main dans SQL Editor avant la mise en place des migrations
  for f in 0001_schema.sql 0002_seed.sql 0003_sources_codex.sql 0004_sources_bloquees.sql; do
    "${PSQL[@]}" -c "insert into schema_migrations (filename) values ('$f') on conflict do nothing"
  done
  echo "Table schema_migrations créée (0001 à 0004 marquées comme déjà appliquées)."
fi

applied=0
for f in $(ls -1 *.sql | sort); do
  done_already=$("${PSQL[@]}" -c "select count(*) from schema_migrations where filename = '$f'")
  if [ "$done_already" = "0" ]; then
    echo "→ $f"
    "${PSQL[@]}" -1 -f "$f" -c "insert into schema_migrations (filename) values ('$f')"
    applied=$((applied + 1))
  fi
done
echo "$applied migration(s) appliquée(s)."
