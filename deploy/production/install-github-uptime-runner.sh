#!/usr/bin/env bash
set -euo pipefail

# Install one repository-scoped, non-root runner for the 15-minute uptime job.
# Read the one-hour GitHub registration token from standard input so it never
# appears in a process argument, shell history, log, or repository file.
umask 077
read -r REGISTRATION_TOKEN
[[ "${REGISTRATION_TOKEN}" =~ ^[A-Za-z0-9._-]{20,}$ ]] || {
  echo "A GitHub registration token is required on standard input" >&2
  exit 1
}

RUNNER_USER=github-runner
RUNNER_HOME=/opt/github-actions/uptime-monitor
REPOSITORY_URL=https://github.com/huykhung111333/showroom
RUNNER_NAME=vuhera-uptime-monitor

id -u "${RUNNER_USER}" >/dev/null 2>&1 || useradd --system --home-dir "${RUNNER_HOME}" --create-home --shell /usr/sbin/nologin "${RUNNER_USER}"
install -d -o "${RUNNER_USER}" -g "${RUNNER_USER}" -m 700 "${RUNNER_HOME}"

metadata="$(curl --fail --silent --show-error https://api.github.com/repos/actions/runner/releases/latest)"
read -r download_url sha256_digest < <(python3 -c '
import json, re, sys
release = json.load(sys.stdin)
asset = next(item for item in release["assets"] if re.fullmatch(r"actions-runner-linux-x64-\d+\.\d+\.\d+\.tar\.gz", item["name"]))
digest = asset.get("digest", "")
if not digest.startswith("sha256:"):
    raise SystemExit("GitHub release asset did not include a SHA-256 digest")
print(asset["browser_download_url"], digest.removeprefix("sha256:"))
' <<<"${metadata}")

archive="$(mktemp)"
trap 'rm -f "${archive}"' EXIT
curl --fail --location --silent --show-error --output "${archive}" "${download_url}"
printf '%s  %s\n' "${sha256_digest}" "${archive}" | sha256sum --check --status
tar --extract --gzip --file "${archive}" --directory "${RUNNER_HOME}"
chown -R "${RUNNER_USER}:${RUNNER_USER}" "${RUNNER_HOME}"

cd "${RUNNER_HOME}"
runuser -u "${RUNNER_USER}" -- ./config.sh --unattended --replace --disableupdate \
  --url "${REPOSITORY_URL}" --token "${REGISTRATION_TOKEN}" \
  --name "${RUNNER_NAME}" --labels uptime-monitor --work _work
./svc.sh install "${RUNNER_USER}"
./svc.sh start
