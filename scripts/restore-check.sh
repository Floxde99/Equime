#!/usr/bin/env bash
#
# Vérification sans écriture dans la base en service : contrôle les empreintes
# de la paire base/fichiers, restaure dans une base et un dossier temporaires,
# vérifie les tables clés et les migrations, puis nettoie ces deux cibles.
# Nécessite Bash, GNU tar, gzip, sha256sum et les droits CREATE/DROP DATABASE.
# Les archives SQL doivent provenir d'une source de confiance : un hash local
# détecte une altération, mais n'authentifie pas l'émetteur d'un script SQL.
#
# Usage : bash scripts/restore-check.sh <compose-file> <env-file> [archive.sql.gz]
#   Sans archive : la plus récente du dossier de sauvegarde de l'instance.
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/backup-files.sh"

COMPOSE_FILE="${1:?usage: restore-check.sh <compose-file> <env-file> [archive.sql.gz]}"
ENV_FILE="${2:?usage: restore-check.sh <compose-file> <env-file> [archive.sql.gz]}"

compose() { docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }
read_env() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true; }

PROJECT="$(compose config 2>/dev/null | sed -n 's/^name: //p')"
if [[ ! "$PROJECT" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
  echo "Nom de projet Compose invalide." >&2
  exit 1
fi
PG_USER="$(read_env POSTGRES_USER)"
PG_DB="$(read_env POSTGRES_DB)"
PG_USER="${PG_USER:-equime}"
PG_DB="${PG_DB:-equime}"
if [[ ! "$PG_USER" =~ ^[A-Za-z_][A-Za-z0-9_-]{0,62}$ ]] ||
   [[ ! "$PG_DB" =~ ^[A-Za-z_][A-Za-z0-9_-]{0,62}$ ]]; then
  echo "Identifiants PostgreSQL non pris en charge par la vérification." >&2
  exit 1
fi

ARCHIVE="${3:-}"
if [ -z "$ARCHIVE" ]; then
  BACKUP_ROOT="${BACKUP_DIRECTORY:-$HOME/backups/$PROJECT}"
  shopt -s nullglob
  for candidate in "$BACKUP_ROOT/${PROJECT}"_db_*.sql.gz; do
    candidate_name="$(basename -- "$candidate")"
    if [[ ! "$candidate_name" =~ ^${PROJECT}_db_([0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}([0-9]{2})?(_[A-Za-z0-9]+)*)\.sql\.gz$ ]]; then continue; fi
    candidate_stamp="${BASH_REMATCH[1]}"
    if [ ! -f "$BACKUP_ROOT/${PROJECT}_${candidate_stamp}.sha256" ] ||
       [ ! -f "$BACKUP_ROOT/${PROJECT}_uploads_${candidate_stamp}.tar.gz" ]; then continue; fi
    if [ -z "$ARCHIVE" ] || [ "$candidate" -nt "$ARCHIVE" ]; then ARCHIVE="$candidate"; fi
  done
fi
if [ -z "$ARCHIVE" ] || [ ! -f "$ARCHIVE" ]; then
  echo "Aucune archive à tester." >&2
  exit 1
fi

ARCHIVE_DIR="$(cd -- "$(dirname -- "$ARCHIVE")" && pwd -P)"
ARCHIVE_NAME="$(basename -- "$ARCHIVE")"
if [[ ! "$ARCHIVE_NAME" =~ ^${PROJECT}_db_([0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}([0-9]{2})?(_[A-Za-z0-9]+)*)\.sql\.gz$ ]]; then
  echo "L'archive ne correspond pas au projet et au format de sauvegarde." >&2
  exit 1
fi
STAMP="${BASH_REMATCH[1]}"
UPLOADS_NAME="${PROJECT}_uploads_${STAMP}.tar.gz"
MANIFEST_NAME="${PROJECT}_${STAMP}.sha256"
for member in "$UPLOADS_NAME" "$MANIFEST_NAME"; do
  if [ ! -f "$ARCHIVE_DIR/$member" ]; then
    echo "Paire de sauvegarde incomplète : $member absent." >&2
    exit 1
  fi
done

umask 077
WORK_PARENT="$(cd -- "${TMPDIR:-/tmp}" && pwd -P)"
WORK="$(mktemp -d "$WORK_PARENT/equime-restore-check.XXXXXX")"
CHECK_DB="restore_check_$(date +%s)_${RANDOM}_${RANDOM}"
CREATED=0
psql_in() { compose exec -T postgres psql -X -U "$PG_USER" -v ON_ERROR_STOP=1 -q "$@"; }
cleanup() {
  local status=$?
  trap - EXIT
  if [ "$CREATED" = 1 ]; then
    if ! psql_in -d postgres -c "DROP DATABASE \"$CHECK_DB\"" > /dev/null; then
      echo "Échec du nettoyage de la base temporaire $CHECK_DB." >&2
      status=1
    fi
  fi
  # Chemin absolu, alloué par mktemp et limité à son parent vérifié.
  if [[ "$WORK" == "$WORK_PARENT"/equime-restore-check.* ]] && [ -d "$WORK" ]; then
    if ! rm -rf -- "$WORK"; then status=1; fi
  else
    echo "Chemin temporaire inattendu : nettoyage refusé." >&2
    status=1
  fi
  return "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Copies privées : les contrôles et le rejeu portent sur les mêmes octets.
cp -- "$ARCHIVE_DIR/$ARCHIVE_NAME" "$WORK/db.sql.gz"
cp -- "$ARCHIVE_DIR/$UPLOADS_NAME" "$WORK/uploads.tar.gz"
cp -- "$ARCHIVE_DIR/$MANIFEST_NAME" "$WORK/manifest.sha256"
verify_member() {
  local name="$1" copy="$2" expected actual
  # sha256sum marque parfois le mode binaire par * (notamment sous Windows).
  expected="$(awk -v name="$name" '$2 == name || $2 == "*" name { print $1 }' "$WORK/manifest.sha256")"
  if [[ ! "$expected" =~ ^[a-fA-F0-9]{64}$ ]]; then
    echo "Empreinte absente, dupliquée ou invalide pour $name." >&2
    return 1
  fi
  actual="$(sha256sum "$copy")"
  actual="${actual%% *}"
  if [ "$actual" != "${expected,,}" ]; then
    echo "Empreinte incorrecte pour $name." >&2
    return 1
  fi
}
verify_member "$ARCHIVE_NAME" "$WORK/db.sql.gz"
verify_member "$UPLOADS_NAME" "$WORK/uploads.tar.gz"
gzip -t "$WORK/db.sql.gz" "$WORK/uploads.tar.gz"

# Même politique que le producteur : pas d'archive publiée puis impossible à extraire.
validate_upload_archive "$WORK/uploads.tar.gz" "$WORK"
mkdir "$WORK/uploads"
tar --extract --gzip --file "$WORK/uploads.tar.gz" --directory "$WORK/uploads" \
  --no-same-owner --no-same-permissions
FILE_COUNT="$(find "$WORK/uploads" -type f | wc -l | tr -d '[:space:]')"

echo "▸ Test de restauration de $ARCHIVE_NAME dans $CHECK_DB"
psql_in -d postgres -c "CREATE DATABASE \"$CHECK_DB\" TEMPLATE template0"
CREATED=1
gunzip -c "$WORK/db.sql.gz" | psql_in -d "$CHECK_DB" > /dev/null

COUNT_SQL="SELECT * FROM (SELECT 'users' AS label, count(*) AS total FROM users
  UNION ALL SELECT 'riders', count(*) FROM riders
  UNION ALL SELECT 'horses', count(*) FROM horses
  UNION ALL SELECT 'courses', count(*) FROM courses
  UNION ALL SELECT 'invoices', count(*) FROM invoices
  UNION ALL SELECT 'migrations', count(*) FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  UNION ALL SELECT 'unfinished_migrations', count(*) FROM _prisma_migrations
    WHERE finished_at IS NULL AND rolled_back_at IS NULL
  UNION ALL SELECT 'journal_migration', count(*) FROM _prisma_migrations
    WHERE migration_name = '20261110100000_financial_events'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL) counts
  ORDER BY array_position(ARRAY['users','riders','horses','courses','invoices','migrations','unfinished_migrations','journal_migration'], label)"

# Affectations séquentielles : une erreur psql est propagée par set -e,
# contrairement aux anciennes substitutions de processus passées à paste.
RESTORED_COUNTS="$(psql_in -d "$CHECK_DB" -At -F '|' -c "$COUNT_SQL")"
LIVE_COUNTS="$(psql_in -d "$PG_DB" -At -F '|' -c "$COUNT_SQL")"
validate_counts() {
  local values="$1" i label value
  local -a rows labels=(users riders horses courses invoices migrations unfinished_migrations journal_migration)
  mapfile -t rows <<< "$values"
  if [ "${#rows[@]}" != "${#labels[@]}" ]; then return 1; fi
  for i in "${!labels[@]}"; do
    IFS='|' read -r label value <<< "${rows[$i]}"
    if [ "$label" != "${labels[$i]}" ] || [[ ! "$value" =~ ^[0-9]+$ ]]; then return 1; fi
    if [ "$label" = migrations ] && [ "$value" = 0 ]; then return 1; fi
    if [ "$label" = unfinished_migrations ] && [ "$value" != 0 ]; then return 1; fi
    if [ "$label" = journal_migration ] && [[ "$value" != 0 && "$value" != 1 ]]; then return 1; fi
  done
}
if ! validate_counts "$RESTORED_COUNTS" || ! validate_counts "$LIVE_COUNTS"; then
  echo "Tables ou état des migrations incompatibles avec la vérification." >&2
  exit 1
fi

validate_journal() {
  local database="$1" counts="$2" result
  if [[ "$counts" != *$'\njournal_migration|1' ]]; then return 0; fi
  result="$(psql_in -d "$database" -At -c "SELECT count(*)::text || '|' || COALESCE((
    SELECT tgenabled::text FROM pg_trigger
      WHERE tgrelid = 'public.financial_events'::regclass
        AND tgname = 'financial_events_append_only' AND NOT tgisinternal
  ), '') FROM public.financial_events")" || return 1
  [[ "$result" =~ ^[0-9]+\|[OA]$ ]]
}
if ! validate_journal "$CHECK_DB" "$RESTORED_COUNTS" || ! validate_journal "$PG_DB" "$LIVE_COUNTS"; then
  echo "Journal financier absent ou protection SQL inactive après migration." >&2
  exit 1
fi
printf '%s\n' "$RESTORED_COUNTS" > "$WORK/restored-counts"
printf '%s\n' "$LIVE_COUNTS" > "$WORK/current-counts"
printf '  %-22s %10s %10s\n' table sauvegarde actuelle
paste -d '|' "$WORK/restored-counts" "$WORK/current-counts" |
  while IFS='|' read -r table restored _ live; do
    printf '  %-22s %10s %10s\n' "$table" "$restored" "$live"
  done

cleanup
echo "▸ Restauration vérifiée (base temporaire supprimée ; $FILE_COUNT fichier(s) extrait(s) puis supprimé(s))."
echo "  Les comptes actuels sont indicatifs : leurs écarts restent à analyser."
echo "  Ce contrôle ne prouve ni la cohérence entre base et fichiers à la capture, ni un redémarrage applicatif."
