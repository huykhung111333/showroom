#!/usr/bin/env bash
set -euo pipefail

umask 077

ROOT_DIR="/opt/vuhera"
RELEASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="${VUHERA_ENV_FILE:-${ROOT_DIR}/shared/.env.production}"
RELEASE_TAG="${RELEASE_TAG:-$(basename "${RELEASE_DIR}")}"
LOCK_FILE="${ROOT_DIR}/shared/deploy.lock"

case "${RELEASE_DIR}" in
  "${ROOT_DIR}/releases/"*) ;;
  *) echo "Release directory must be inside ${ROOT_DIR}/releases" >&2; exit 1 ;;
esac

if [[ ! "${RELEASE_TAG}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]]; then
  echo "Invalid immutable release tag" >&2
  exit 1
fi
if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Production environment file is missing" >&2
  exit 1
fi
if [[ "$(stat -c '%a' "${ENV_FILE}")" != "600" ]]; then
  echo "Production environment file must have mode 600" >&2
  exit 1
fi

export RELEASE_TAG
export VUHERA_ENV_FILE="${ENV_FILE}"
for script in backup-db.sh prune-backups.sh upload-offsite-backup.sh verify-backup-restore.sh verify-offsite-backup-restore.sh rollback.sh collect-preview-evidence.sh; do
  path="${RELEASE_DIR}/deploy/production/${script}"
  [[ -f "${path}" && -x "${path}" ]] || { echo "Missing executable release script: ${script}" >&2; exit 1; }
  [[ "$(head -c 2 "${path}")" == '#!' ]] || { echo "Missing script interpreter: ${script}" >&2; exit 1; }
  if LC_ALL=C grep -q $'\r' "${path}"; then echo "CRLF in release script: ${script}" >&2; exit 1; fi
  bash -n "${path}"
done
COMPOSE=(docker compose --env-file "${ENV_FILE}" -f "${RELEASE_DIR}/compose.production.yaml")
PREVIOUS_RELEASE="$(readlink -f "${ROOT_DIR}/current" 2>/dev/null || true)"

rollback_previous_release() {
  trap - ERR
  if [[ -n "${PREVIOUS_RELEASE}" && -f "${PREVIOUS_RELEASE}/.release-tag" ]]; then
    local previous_tag
    previous_tag="$(<"${PREVIOUS_RELEASE}/.release-tag")"
    echo "Deploy failed; restoring application images from ${previous_tag}" >&2
    RELEASE_TAG="${previous_tag}" docker compose \
      --env-file "${ENV_FILE}" \
      -f "${PREVIOUS_RELEASE}/compose.production.yaml" \
      up -d --no-build postgres api frontend preview-worker
  else
    echo "Deploy failed and no prior release is available" >&2
  fi
}

mkdir -p "${ROOT_DIR}/shared" "${ROOT_DIR}/backups/postgres"
exec 9>"${LOCK_FILE}"
flock -n 9 || { echo "Another deployment is running" >&2; exit 1; }
trap rollback_previous_release ERR

"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" build api migrate frontend preview-worker
"${COMPOSE[@]}" up -d postgres

for _ in {1..30}; do
  postgres_id="$("${COMPOSE[@]}" ps -q postgres)"
  if [[ -n "${postgres_id}" ]] && [[ "$(docker inspect -f '{{.State.Health.Status}}' "${postgres_id}")" == "healthy" ]]; then
    break
  fi
  sleep 2
done
postgres_id="$("${COMPOSE[@]}" ps -q postgres)"
[[ -n "${postgres_id}" && "$(docker inspect -f '{{.State.Health.Status}}' "${postgres_id}")" == "healthy" ]]

"${RELEASE_DIR}/deploy/production/backup-db.sh" "${RELEASE_DIR}" "${ENV_FILE}"
"${COMPOSE[@]}" --profile tools run --rm migrate npm run prisma:migrate:deploy
"${COMPOSE[@]}" --profile tools run --rm migrate npm run seed:admin
"${COMPOSE[@]}" up -d api frontend preview-worker

for _ in {1..60}; do
  if curl --fail --silent --show-error http://127.0.0.1:4000/api/ready >/dev/null \
    && curl --fail --silent --show-error http://127.0.0.1:8080/healthz >/dev/null; then
    break
  fi
  sleep 2
done
curl --fail --silent --show-error http://127.0.0.1:4000/api/ready >/dev/null
curl --fail --silent --show-error http://127.0.0.1:8080/healthz >/dev/null

preview_worker_id="$("${COMPOSE[@]}" ps -q preview-worker)"
[[ -n "${preview_worker_id}" ]]
sleep 10
[[ "$(docker inspect -f '{{.State.Status}}' "${preview_worker_id}")" == "running" ]]
[[ "$(docker inspect -f '{{.RestartCount}}' "${preview_worker_id}")" == "0" ]]

printf '%s\n' "${RELEASE_TAG}" > "${RELEASE_DIR}/.release-tag"
ln -sfn "${RELEASE_DIR}" "${ROOT_DIR}/current.next"
mv -Tf "${ROOT_DIR}/current.next" "${ROOT_DIR}/current"
trap - ERR

"${COMPOSE[@]}" ps
echo "Deployment ${RELEASE_TAG} is healthy"
