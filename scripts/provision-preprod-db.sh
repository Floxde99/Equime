#!/usr/bin/env bash
# Bootstrap the API login on the existing preproduction database.
# Called by deploy-vps.sh under the deployment lock.
set -euo pipefail

env_file=.env.preprod
setting='^[[:space:]]*(export[[:space:]]+)?DATABASE_APP_URL[[:space:]]*='
blank="${setting}[[:space:]]*(\"\"|'')?[[:space:]]*(#.*)?$"
if grep -E "$setting" "$env_file" | grep -Eqv "$blank"; then
  # A manually supplied URL takes precedence.
  exit 0
fi

containers=$(docker ps --filter label=com.docker.compose.project=equime-preprod \
  --filter label=com.docker.compose.service=postgres --format '{{.ID}}')
if [[ ! "$containers" =~ ^[0-9a-f]{12,64}$ ]]; then
  echo 'PostgreSQL de préproduction introuvable ou plusieurs conteneurs correspondent.' >&2
  exit 1
fi

database=$(docker exec "$containers" sh -ec 'printf "%s" "$POSTGRES_DB"')
if [[ ! "$database" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo 'Nom de base de préproduction incompatible avec le provisionnement.' >&2
  exit 1
fi

password=$(openssl rand -hex 32)
umask 077
pending=$(mktemp .env.preprod.pending.XXXXXX)
trap 'rm -f -- "$pending"' EXIT
sed -E "/${blank}/d" "$env_file" > "$pending"
printf '\nDATABASE_APP_URL=postgresql://equime_preprod_api:%s@postgres:5432/%s\n' \
  "$password" "$database" >> "$pending"
docker compose -f docker-compose.preprod.yml --env-file "$pending" config --quiet

# The password travels over stdin. Suppress statement logging for this session.
if ! printf "SET log_statement = 'none';\nSET log_min_error_statement = 'panic';\nCREATE ROLE equime_preprod_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '%s';\n" "$password" |
  docker exec -i "$containers" sh -ec 'exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null 2>&1; then
  echo 'Création du rôle API de préproduction refusée. Vérifier les droits et l’existence du rôle.' >&2
  exit 1
fi

mv -- "$pending" "$env_file"
echo 'Compte PostgreSQL dédié à l’API de préproduction configuré.'
