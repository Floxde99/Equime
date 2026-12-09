#!/usr/bin/env bash
#
# Sauvegarde d'une instance Equime (une instance par club, ADR 010) : base
# PostgreSQL + fichiers téléversés (licences, photos de chevaux).
#
# Usage : bash scripts/backup-instance.sh <compose-file> <env-file> [destination]
#   ex. : bash scripts/backup-instance.sh docker-compose.prod.yml .env.prod
#
# Variables facultatives :
#   BACKUP_LOCK_DIRECTORY répertoire privé dédié, commun aux sauvegardes du
#                          projet/compte (défaut ~/.local/state/equime-backups)
#   BACKUP_RETENTION_DAYS  jours de conservation locale (défaut 14)
#   BACKUP_DIRECTORY       destination commune au producteur/lecteur ; l'argument
#                          destination reste prioritaire (défaut ~/backups/projet)
#   BACKUP_RCLONE_REMOTE   copie hors du VPS, ex. « equime-crypt: » (remote rclone
#                          de type crypt : les archives partent chiffrées)
#
# Code de sortie non nul si une étape échoue : cron le journalise, et
# deploy-vps.sh refuse alors de déployer la production.
# Maintenance : API et tâches arrêtées proprement pendant les captures ;
# consultations également interrompues. Reprise vérifiée avant publication.
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/backup-files.sh"
source "$(dirname -- "${BASH_SOURCE[0]}")/backup-maintenance.sh"

COMPOSE_FILE="${1:?usage: backup-instance.sh <compose-file> <env-file> [destination]}"
ENV_FILE="${2:?usage: backup-instance.sh <compose-file> <env-file> [destination]}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
if [[ ! "$RETENTION_DAYS" =~ ^[1-9][0-9]{0,3}$ ]] || (( RETENTION_DAYS > 3650 )); then
  echo "BACKUP_RETENTION_DAYS doit être un entier de 1 à 3650." >&2
  exit 1
fi
if [ ! -r "$ENV_FILE" ]; then
  echo "Fichier d'environnement illisible." >&2
  exit 1
fi

compose() { docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }

# Pas de `source` : une valeur non quotée contenant des espaces (CLUB_ADDRESS…)
# serait exécutée comme une commande par le shell.
read_env() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true; }

PROJECT="$(compose config 2>/dev/null | sed -n 's/^name: //p')"
if [[ ! "$PROJECT" =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
  echo "Nom de projet Compose invalide." >&2
  exit 1
fi
DEST="${3:-${BACKUP_DIRECTORY:-$HOME/backups/$PROJECT}}"
PG_USER="$(read_env POSTGRES_USER)"
PG_DB="$(read_env POSTGRES_DB)"
PG_USER="${PG_USER:-equime}"
PG_DB="${PG_DB:-equime}"
if [[ ! "$PG_USER" =~ ^[A-Za-z_][A-Za-z0-9_-]{0,62}$ ]] ||
   [[ ! "$PG_DB" =~ ^[A-Za-z_][A-Za-z0-9_-]{0,62}$ ]]; then
  echo "Identifiants PostgreSQL non pris en charge par la sauvegarde." >&2
  exit 1
fi
API_ID="$(compose ps --status running -q api)"
if [ -z "$API_ID" ]; then
  echo "Service api arrêté : sauvegarde complète impossible." >&2
  exit 1
fi

# Archives lisibles par le seul propriétaire : elles contiennent des données personnelles.
umask 077
mkdir -p -- "$DEST"
DEST="$(cd -- "$DEST" && pwd -P)"
if [ "$DEST" = / ]; then echo "La racine ne peut pas servir de destination." >&2; exit 1; fi

DATE="$(date +%F_%H%M%S)"
STAGE="$(mktemp -d "$DEST/.${PROJECT}_backup_${DATE}.XXXXXX")"
STAGE="$(cd -- "$STAGE" && pwd -P)"
STAMP="${DATE}_${STAGE##*.}"
DB_NAME="${PROJECT}_db_${STAMP}.sql.gz"
UPLOADS_NAME="${PROJECT}_uploads_${STAMP}.tar.gz"
MANIFEST_NAME="${PROJECT}_${STAMP}.sha256"
DB_FILE="$DEST/$DB_NAME"
UPLOADS_FILE="$DEST/$UPLOADS_NAME"
MANIFEST_FILE="$DEST/$MANIFEST_NAME"
cleanup() {
  local status=$? name
  trap - EXIT
  if ! resume_backup_api; then status=1; fi
  if ! release_backup_lock; then status=1; fi
  if [[ "$STAGE" != "$DEST"/."${PROJECT}"_backup_* ]] || [ ! -d "$STAGE" ]; then
    echo "Chemin temporaire inattendu : nettoyage refusé." >&2
    return 1
  fi
  # Le manifeste est le marqueur de publication ; un échec distant ne retire
  # pas une paire locale valide. Sinon, ne retirer que les liens de CET essai.
  if [ ! "$MANIFEST_FILE" -ef "$STAGE/$MANIFEST_NAME" ]; then
    for name in "$DB_NAME" "$UPLOADS_NAME" "$MANIFEST_NAME"; do
      if [ -f "$STAGE/$name" ] && [ "$DEST/$name" -ef "$STAGE/$name" ]; then
        if ! rm -f -- "$DEST/$name"; then status=1; fi
      fi
    done
  fi
  if ! rm -rf -- "$STAGE"; then status=1; fi
  return "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "▸ Sauvegarde $PROJECT — $STAMP"

begin_backup_maintenance

echo "  base $PG_DB"
# Les rôles de l'instance cible sont provisionnés séparément après restauration.
compose exec -T postgres pg_dump -U "$PG_USER" -d "$PG_DB" --no-owner --no-acl | gzip > "$STAGE/$DB_NAME"
gzip -t "$STAGE/$DB_NAME"

echo "  fichiers téléversés"
# L'API est arrêtée : lecteur éphémère de la même image, sans réseau,
# sans secrets d'environnement et avec tous ses volumes en lecture seule.
docker run --rm --pull never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --volumes-from "$API_ID:ro" \
  --entrypoint tar "$API_IMAGE" czf - -C /app/uploads . > "$STAGE/$UPLOADS_NAME"
gzip -t "$STAGE/$UPLOADS_NAME"
validate_upload_archive "$STAGE/$UPLOADS_NAME" "$STAGE"
assert_backup_api_stopped
# La maintenance couvre la capture, jamais le transfert hors site ni la rotation.
resume_backup_api
release_backup_lock
(cd -- "$STAGE" && sha256sum "$DB_NAME" "$UPLOADS_NAME" > "$MANIFEST_NAME")

# Liens exclusifs, sur le même système de fichiers : jamais d'écrasement d'un
# nom préexistant. Le lecteur ne découvre la paire qu'après le dernier lien.
ln -T -- "$STAGE/$DB_NAME" "$DB_FILE"
ln -T -- "$STAGE/$UPLOADS_NAME" "$UPLOADS_FILE"
ln -T -- "$STAGE/$MANIFEST_NAME" "$MANIFEST_FILE"
echo "  paire locale publiée : $STAMP"
ls -lh -- "$DB_FILE" "$UPLOADS_FILE" "$MANIFEST_FILE"

if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  echo "▸ Copie hors site (manifeste en dernier)"
  rclone copyto --immutable "$DB_FILE" "${BACKUP_RCLONE_REMOTE%/}/$PROJECT/$DB_NAME"
  rclone copyto --immutable "$UPLOADS_FILE" "${BACKUP_RCLONE_REMOTE%/}/$PROJECT/$UPLOADS_NAME"
  rclone copyto --immutable "$MANIFEST_FILE" "${BACKUP_RCLONE_REMOTE%/}/$PROJECT/$MANIFEST_NAME"
fi

echo "▸ Rotation des anciennes paires complètes du projet"
shopt -s nullglob
for expired in "$DEST/${PROJECT}"_*.sha256; do
  expired_name="$(basename -- "$expired")"
  if [[ ! "$expired_name" =~ ^${PROJECT}_([0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}([0-9]{2})?(_[A-Za-z0-9]+)*)\.sha256$ ]]; then continue; fi
  expired_stamp="${BASH_REMATCH[1]}"
  if [ "$expired_stamp" = "$STAMP" ] || [ -L "$expired" ]; then continue; fi
  if [ -z "$(find "$expired" -maxdepth 0 -type f -mtime +"$RETENTION_DAYS" -print)" ]; then continue; fi
  expired_db="$DEST/${PROJECT}_db_${expired_stamp}.sql.gz"
  expired_uploads="$DEST/${PROJECT}_uploads_${expired_stamp}.tar.gz"
  if [ -f "$expired_db" ] && [ ! -L "$expired_db" ] && [ -f "$expired_uploads" ] && [ ! -L "$expired_uploads" ]; then
    # Retirer d'abord le marqueur pour que le lecteur ne sélectionne plus cette paire.
    rm -f -- "$expired"
    rm -f -- "$expired_db" "$expired_uploads"
  fi
done

cleanup
echo "▸ Sauvegarde terminée : $STAMP"
