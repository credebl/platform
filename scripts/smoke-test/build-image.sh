#!/usr/bin/env bash
# Builds one platform image as cred-smoke/<service>:local (called in parallel by run-smoke.sh --build).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
docker build -q -f "$ROOT/Dockerfiles/Dockerfile.$1" -t "cred-smoke/$1:local" "$ROOT" >/dev/null
echo "built $1"
