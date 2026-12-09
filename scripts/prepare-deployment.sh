#!/usr/bin/env bash
# Reçoit le SHA testé par la CI ; aucune synchronisation sur une branche mobile.
# Usage : bash scripts/prepare-deployment.sh preprod|prod SHA_COMPLET DOSSIER
set -euo pipefail

ENVIRONMENT="${1:?environnement requis}"
EXPECTED_SHA="${2:?SHA testé requis}"
WORKSPACE="${3:?dossier de déploiement requis}"
case "$ENVIRONMENT" in preprod|prod) ;; *) echo "Environnement invalide" >&2; exit 1 ;; esac
if [[ ! "$EXPECTED_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Le SHA testé doit comporter exactement 40 caractères hexadécimaux" >&2
  exit 1
fi
cd "$WORKSPACE"

# Le verrou couvre fetch, checkout, sauvegarde, build et démarrage.
exec 9>"$(git rev-parse --git-path equime-deploy.lock)"
if ! flock -n 9; then
  echo "Un déploiement utilise déjà ce checkout" >&2
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=normal)" ]; then
  echo "Checkout modifié : déploiement refusé, aucune modification locale n'est écrasée" >&2
  exit 1
fi
git fetch --no-tags origin "$EXPECTED_SHA"
git checkout --detach "$EXPECTED_SHA"
bash scripts/deploy-vps.sh "$ENVIRONMENT" "$EXPECTED_SHA"
