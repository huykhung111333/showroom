#!/usr/bin/env bash
set -euo pipefail

umask 077

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <release-tag>" >&2
  exit 1
fi

ROOT_DIR="/opt/vuhera"
RELEASE_TAG="$1"
RELEASE_DIR="${ROOT_DIR}/releases/${RELEASE_TAG}"
ENV_FILE="${VUHERA_ENV_FILE:-${ROOT_DIR}/shared/.env.production}"

if [[ ! "${RELEASE_TAG}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || [[ ! -d "${RELEASE_DIR}" ]]; then
  echo "Unknown release tag" >&2
  exit 1
fi

export RELEASE_TAG
export VUHERA_ENV_FILE="${ENV_FILE}"
COMPOSE=(docker compose --env-file "${ENV_FILE}" -f "${RELEASE_DIR}/compose.production.yaml")

"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" up -d --no-build postgres api frontend preview-worker

for _ in {1..60}; do
  if curl --fail --silent http://127.0.0.1:4000/api/ready >/dev/null \
    && curl --fail --silent http://127.0.0.1:8080/healthz >/dev/null; then
    break
  fi
  sleep 2
done
curl --fail --silent --show-error http://127.0.0.1:4000/api/ready >/dev/null
curl --fail --silent --show-error http://127.0.0.1:8080/healthz >/dev/null

ln -sfn "${RELEASE_DIR}" "${ROOT_DIR}/current.next"
mv -Tf "${ROOT_DIR}/current.next" "${ROOT_DIR}/current"
echo "Rolled back application images to ${RELEASE_TAG}; database was preserved"
