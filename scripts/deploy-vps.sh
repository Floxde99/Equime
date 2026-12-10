#!/usr/bin/env bash
#
# Déploiement d'un environnement Equime sur le VPS.
#
# Exécuté après prepare-deployment.sh, avec la révision attendue explicite.
# Le fichier d'environnement non suivi par git doit être présent.
#
# Usage interne : bash scripts/deploy-vps.sh preprod|prod SHA_COMPLET
#
set -euo pipefail

ENVIRONMENT="${1:?usage: deploy-vps.sh preprod|prod}"
EXPECTED_SHA="${2:?SHA testé requis}"
if [[ ! "$EXPECTED_SHA" =~ ^[0-9a-f]{40}$ ]] || [ "$(git rev-parse HEAD)" != "$EXPECTED_SHA" ]; then
  echo "La révision du checkout ne correspond pas au SHA testé : déploiement refusé" >&2
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=normal)" ]; then
  echo "Checkout modifié : déploiement refusé" >&2
  exit 1
fi

case "$ENVIRONMENT" in
  preprod)
    COMPOSE_FILE=docker-compose.preprod.yml
    ENV_FILE=.env.preprod
    HEALTH_URL=http://127.0.0.1:3002/health/ready
    WEB_URL=http://127.0.0.1:8080/
    ;;
  prod)
    COMPOSE_FILE=docker-compose.prod.yml
    ENV_FILE=.env.prod
    HEALTH_URL=http://127.0.0.1:3001/health/ready
    WEB_URL=http://127.0.0.1:8081/
    ;;
  *)
    echo "Environnement inconnu : $ENVIRONMENT (attendu : preprod ou prod)" >&2
    exit 1
    ;;
esac

if [ ! -f "$ENV_FILE" ]; then
  echo "$ENV_FILE introuvable dans $(pwd) — le déploiement est annulé." >&2
  exit 1
fi

if [ "$ENVIRONMENT" = preprod ]; then
  bash scripts/provision-preprod-db.sh
fi

if [ -z "${SENTRY_DSN:-}" ]; then unset SENTRY_DSN; fi
export SENTRY_RELEASE="$EXPECTED_SHA"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" config --quiet

echo "▸ Déploiement $ENVIRONMENT — $(git rev-parse --short HEAD) ($(git log -1 --format=%s))"

# La production est sauvegardée avant toute reconstruction : c'est le seul
# moment où l'on peut encore revenir en arrière sans perte de données. Un échec
# de sauvegarde annule le déploiement (set -e).
if [ "$ENVIRONMENT" = "prod" ]; then
  POSTGRES_CONTAINER=$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps --status running -q postgres)
  if [ -n "$POSTGRES_CONTAINER" ]; then
    echo "▸ Sauvegarde préalable"
    bash scripts/backup-instance.sh "$COMPOSE_FILE" "$ENV_FILE"
  else
    echo "▸ Première installation : aucune base en service, rien à sauvegarder"
  fi
fi

echo "▸ Build des images (images de base rafraîchies)"
# --pull : sans lui, `node:22-alpine` et `nginx` restent figés sur la version en
# cache du VPS et les correctifs de sécurité publiés depuis ne sont jamais
# intégrés (docs/veille-securite.md).
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" build --pull

echo "▸ Démarrage des conteneurs"
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d

# Le service `migrate` joue les migrations Prisma avant que l'API ne démarre
# (depends_on: service_completed_successfully), il n'y a rien à lancer ici.

echo "▸ Vérification de santé"
for attempt in $(seq 1 45); do
  if curl -fsS --max-time 5 -o /dev/null "$HEALTH_URL" 2>&1 &&
    curl -fsS --max-time 5 -o /dev/null "$WEB_URL" 2>&1; then
    echo "  API et front en ligne après ${attempt} tentative(s)"
    if [ "$ENVIRONMENT" = preprod ] && [ "${SENTRY_SMOKE:-}" = 1 ]; then
      docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T api node apps/api/src/lib/errorMonitoringSmoke.js
    fi
    docker image prune -f > /dev/null
    echo "▸ Déploiement $ENVIRONMENT terminé"
    exit 0
  fi
  sleep 2
done

echo "Disponibilité de l’API ($HEALTH_URL) ou du front ($WEB_URL) non confirmée après 45 tentatives." >&2
echo "--- 60 dernières lignes du service api ---" >&2
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=60 api >&2 || true
echo "--- service migrate ---" >&2
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=30 migrate >&2 || true
echo "--- service web ---" >&2
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" logs --tail=30 web >&2 || true
exit 1
