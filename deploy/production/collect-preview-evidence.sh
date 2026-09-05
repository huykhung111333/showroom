#!/usr/bin/env bash
set -euo pipefail
umask 077

# Read-only observation; never backfills, repairs or deletes data.
ROOT=/opt/vuhera
OUT="$ROOT/evidence/preview-soak"
mkdir -p "$OUT"
chmod 700 "$OUT"
exec 9>"$OUT/collector.lock"
flock -n 9 || exit 0
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="$OUT/$STAMP.json"
TMP=$(mktemp "$OUT/.sample.XXXXXX")
trap 'rm -f "$TMP"' EXIT
if timeout 120 docker exec vuhera-preview-worker-1 node \
  scripts/verifyPreviewV2Canary.js --environment production --allow-production-read > "$TMP"; then
  RESULT=0
else
  RESULT=$?
fi
# Only accept the verifier's JSON summary; raw error output is not evidence.
python3 - "$TMP" "$FILE" "$ROOT/current/.release-tag" "$RESULT" <<'PY'
import datetime, json, pathlib, sys
source, target, release, result = sys.argv[1:]
try:
    data = json.loads(pathlib.Path(source).read_text())
except (ValueError, OSError):
    data = {"ready": False, "failures": ["COLLECTOR_NO_VALID_SUMMARY"]}
allowed = {"environment", "ready", "failures", "audited", "findings", "heartbeatAgeMs", "queue", "findingCodes"}
data = {k: v for k, v in data.items() if k in allowed}
data.update(observedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
            release=pathlib.Path(release).read_text().strip(), exitCode=int(result))
with open(target, "x") as output:
    json.dump(data, output)
    output.write("\n")
print(json.dumps({"sample": pathlib.Path(target).name, "ready": data.get("ready"), "exitCode": int(result)}))
PY
exit "$RESULT"
