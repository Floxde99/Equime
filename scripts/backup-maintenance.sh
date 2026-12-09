#!/usr/bin/env bash
# Fonctions privées du producteur : une seule maintenance par projet/compte.
# Le répertoire de verrou doit être commun aux destinations de sauvegarde.
# Un verrou abandonné après SIGKILL demande une vérification administrative.
BACKUP_LOCK_OWNED=0
BACKUP_RESUME_REQUIRED=0

release_backup_lock() {
  if [ "$BACKUP_LOCK_OWNED" = 1 ]; then
    rm -f -- "$BACKUP_PROJECT_LOCK/owner" || return 1
    rmdir -- "$BACKUP_PROJECT_LOCK" || return 1
    BACKUP_LOCK_OWNED=0
  fi
}

resume_backup_api() {
  if [ "$BACKUP_RESUME_REQUIRED" != 1 ]; then return 0; fi
  # Une seule tentative de reprise, y compris depuis le trap. Un échec doit
  # rester visible et ne doit jamais être présenté comme une sauvegarde finie.
  BACKUP_RESUME_REQUIRED=0
  echo "▸ Reprise du service API existant"
  if ! docker start "$API_ID" > /dev/null; then
    echo "Échec de reprise API : intervention requise." >&2
    return 1
  fi
  local attempt state
  for ((attempt=0;attempt<30;attempt++)); do
    state="$(docker inspect --format '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$API_ID")" || return 1
    case "$state" in
      'true healthy') return 0 ;;
      'true starting') sleep 1 ;;
      *) echo "Readiness API non rétablie : intervention requise." >&2; return 1 ;;
    esac
  done
  echo "Délai de readiness API dépassé : intervention requise." >&2
  return 1
}

begin_backup_maintenance() {
  local lock_root state
  lock_root="${BACKUP_LOCK_DIRECTORY:-${XDG_STATE_HOME:-$HOME/.local/state}/equime-backups}"
  if [ -L "$lock_root" ]; then echo "Répertoire de verrou symbolique refusé." >&2; return 1; fi
  mkdir -p -m 700 -- "$lock_root" || return 1
  lock_root="$(cd -- "$lock_root" && pwd -P)" || return 1
  if [ "$lock_root" = / ] || [ ! -O "$lock_root" ]; then
    echo "Répertoire de verrou non détenu par cet opérateur." >&2; return 1
  fi
  chmod 700 -- "$lock_root" || return 1
  BACKUP_PROJECT_LOCK="$lock_root/$PROJECT.lock"
  if ! mkdir -m 700 -- "$BACKUP_PROJECT_LOCK" 2>/dev/null; then
    echo "Sauvegarde déjà en maintenance ou verrou abandonné : aucune écriture de sauvegarde." >&2
    return 1
  fi
  BACKUP_LOCK_OWNED=1
  printf '%s\n' "$$" > "$BACKUP_PROJECT_LOCK/owner" || return 1
  # L'identité vient de Compose ; reprendre exactement ce conteneur évite de
  # déclencher build, migrations ou changement d'image lors du nettoyage.
  API_IMAGE="$(docker inspect --format '{{.Image}}' "$API_ID")" || return 1
  if [[ ! "$API_IMAGE" =~ ^sha256:[a-f0-9]{64}$ ]]; then
    echo "Image API locale non identifiable." >&2; return 1
  fi
  echo "▸ Maintenance : arrêt propre de l'API et de ses tâches"
  BACKUP_RESUME_REQUIRED=1
  compose stop -t 15 api || return 1
  state="$(docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' "$API_ID")" || return 1
  if [ "$state" != 'exited 0 false' ]; then
    echo "L'API ne s'est pas arrêtée normalement ($state) : sauvegarde refusée." >&2
    return 1
  fi
}

assert_backup_api_stopped() {
  local state
  state="$(docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' "$API_ID")" || return 1
  if [ "$state" != 'exited 0 false' ]; then
    echo "L'API a changé d'état pendant la sauvegarde : paire refusée." >&2
    return 1
  fi
}
